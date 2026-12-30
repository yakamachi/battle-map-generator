#!/usr/bin/env bash
# Reviews a git diff with Claude and prints the review as JSON (contract: schema.json).
#
#   reviewer/review.sh --base origin/main     review <base>...HEAD, minus exclude.txt
#   reviewer/review.sh --diff change.diff     review a diff file as it is ("-" reads stdin)
#
# Runs `claude -p` on the logged-in Claude plan. API keys and other provider settings are removed from
# its environment, because Claude Code would prefer them over the plan and bill per token.
#
# The script, prompt, schema and project rules come from this checkout. The code being reviewed is
# REVIEW_ROOT, which can be another checkout, so a change cannot rewrite its own reviewer.
#
# Settings (environment): REVIEW_ROOT, REVIEW_MODEL, REVIEW_MAX_DIFF_BYTES, REVIEW_MAX_TURNS,
# REVIEW_TIMEOUT (seconds), PR_TITLE and PR_BODY to describe the change, and REVIEW_RESULT_FILE, a file
# that gets Claude's full answer with its cost, time and exact model, even if it is no valid review.
#
# Exit codes: 0 reviewed (the verdict may still be "fail"), 2 wrong usage or setup, 3 nothing to
# review, 4 diff too large, 5 the review failed. Any other code means it was interrupted. Only 0 is a
# review; never read another code as a pass.

REVIEWER_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd) || exit 2
RULES_ROOT=$(dirname "$REVIEWER_DIR")
ROOT=${REVIEW_ROOT:-$RULES_ROOT}
MODEL=${REVIEW_MODEL:-sonnet}
MAX_BYTES=${REVIEW_MAX_DIFF_BYTES:-150000}
MAX_TURNS=${REVIEW_MAX_TURNS:-20}
TIME_LIMIT=${REVIEW_TIMEOUT:-300}

die() {
  local code=$1
  shift
  printf 'review.sh: %s\n' "$*" >&2
  exit "$code"
}

USAGE="usage: review.sh --base <ref> | --diff <file|->"
[ $# -eq 2 ] && [ -n "$2" ] || die 2 "$USAGE"
MODE=$1
SOURCE=$2
case "$MODE" in --base | --diff) ;; *) die 2 "$USAGE" ;; esac

for tool in claude jq git timeout; do
  command -v "$tool" >/dev/null || die 2 "needs $tool, which is not installed."
done
for setting in "REVIEW_MAX_DIFF_BYTES=$MAX_BYTES" "REVIEW_MAX_TURNS=$MAX_TURNS" "REVIEW_TIMEOUT=$TIME_LIMIT"; do
  [[ ${setting#*=} =~ ^[1-9][0-9]*$ ]] || die 2 "${setting%%=*} must be a positive whole number."
done
[ -d "$ROOT" ] || die 2 "REVIEW_ROOT is not a directory: $ROOT"

TMP=$(mktemp -d) || die 2 "could not create a temporary directory."
trap 'rm -rf "$TMP"' EXIT
: >"$TMP/skipped"

# Fixed diff options, so the user's git config does not change the format and the reviewed tree
# cannot hide a submodule. Its .gitattributes can still mark a file as binary: see the check below.
git_diff() {
  git -C "$ROOT" -c core.quotePath=false diff --no-color --no-ext-diff --no-textconv \
    --ignore-submodules=none --src-prefix=a/ --dst-prefix=b/ "$@"
}

if [ "$MODE" = "--base" ]; then
  BASE=$(git -C "$ROOT" rev-parse --verify --quiet --end-of-options "$SOURCE^{commit}") ||
    die 2 "not a commit in $ROOT: $SOURCE"
  [ -r "$REVIEWER_DIR/exclude.txt" ] || die 2 "could not read exclude.txt."
  EXCLUDES=()
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in '' | '#'*) continue ;; esac
    EXCLUDES+=(":(exclude,top,glob)$line")
  done <"$REVIEWER_DIR/exclude.txt"
  RANGE="$BASE...HEAD"
  git_diff "$RANGE" -- ':(top)' "${EXCLUDES[@]}" >"$TMP/diff" &&
    git_diff --name-only --no-renames "$RANGE" -- >"$TMP/all" &&
    git_diff --name-only --no-renames "$RANGE" -- ':(top)' "${EXCLUDES[@]}" >"$TMP/kept" ||
    die 2 "git could not compute the diff for $SOURCE...HEAD."
  LC_ALL=C grep -aFxv -f "$TMP/kept" "$TMP/all" >"$TMP/skipped"
  [ -z "$(git -C "$ROOT" status --porcelain --untracked-files=no 2>/dev/null)" ] ||
    echo "review.sh: warning: uncommitted changes are not reviewed, but Claude sees them in the files it opens." >&2
elif [ "$SOURCE" = "-" ]; then
  cat >"$TMP/diff" || die 2 "could not read the diff from stdin."
else
  cat -- "$SOURCE" >"$TMP/diff" || die 2 "could not read the diff file: $SOURCE"
fi

LC_ALL=C grep -aq '[^[:space:]]' "$TMP/diff" || die 3 "nothing to review: no changes outside the skipped files."
BYTES=$(($(wc -c <"$TMP/diff")))
[ "$BYTES" -le "$MAX_BYTES" ] ||
  die 4 "the diff is $BYTES bytes and the limit is $MAX_BYTES. Split the change or raise REVIEW_MAX_DIFF_BYTES."

# git shows a binary file only as "Binary files ... differ". That is fine for images and fonts, but a
# .gitattributes line or a NUL byte does the same to source code, and code nobody saw gets no verdict.
ASSET='\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf)"?'
! LC_ALL=C grep -aqx 'GIT binary patch' "$TMP/diff" ||
  die 5 "no review: the diff contains binary patches. Create it without --binary."
HIDDEN=$(LC_ALL=C grep -aE '^Binary files .* differ$' "$TMP/diff" |
  LC_ALL=C grep -aivE "^Binary files (/dev/null|\"?a/.*$ASSET) and (/dev/null|\"?b/.*$ASSET) differ\$" | tr '\n\r' '  ')
[ -z "$HIDDEN" ] || die 5 "no review: the diff hides the content of files that are not images or fonts: $HIDDEN"

# The rules for each side go along only when the diff touches that side, to save plan usage.
touches() { LC_ALL=C grep -aEq "^diff --git (\"?a/($1)/|.* \"?b/($1)/)" "$TMP/diff"; }
RULES=(AGENTS.md context/foundation/lessons.md)
touches 'api|api\.Tests' && RULES+=(api/AGENTS.md)
touches 'web' && RULES+=(web/AGENTS.md)
touches 'e2e' && RULES+=(e2e/AGENTS.md)

cat "$REVIEWER_DIR/prompt.md" >"$TMP/system" || die 2 "could not read prompt.md."
for rule in "${RULES[@]}"; do
  { printf '\n<rules file="%s">\n' "$rule" && cat "$RULES_ROOT/$rule" && printf '\n</rules>\n'; } >>"$TMP/system" ||
    die 2 "could not read the project rules: $rule"
done
SCHEMA=$(jq -c . "$REVIEWER_DIR/schema.json") || die 2 "schema.json is not valid JSON."

# A random tag per run, so text inside the change cannot close its own section.
TAG=$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
{
  printf '<title-%s>\n%s\n</title-%s>\n\n' "$TAG" "${PR_TITLE:-}" "$TAG"
  printf '<description-%s>\n%s\n</description-%s>\n\n' "$TAG" "${PR_BODY:-}" "$TAG"
  printf '<skipped-files-%s>\n' "$TAG" && cat "$TMP/skipped" && printf '</skipped-files-%s>\n\n' "$TAG"
  printf '<diff-%s>\n' "$TAG" && cat "$TMP/diff" && printf '\n</diff-%s>\n' "$TAG"
} >"$TMP/input" || die 2 "could not write the review input."

# These flags are the security boundary: no settings, hooks, MCP servers or skills from the reviewed
# tree, no shell or network tools, and no reading outside REVIEW_ROOT. Keep every one of them.
# `--bare` is not an option: it ignores the Claude plan login.
UNSET=()
while IFS= read -r name; do
  case "$name" in ANTHROPIC_* | CLAUDE_CODE_USE_*) UNSET+=(-u "$name") ;; esac
done < <(compgen -e)
(
  cd "$ROOT" || exit 1
  exec timeout -k 10 "$TIME_LIMIT" env "${UNSET[@]}" \
    claude -p "Review the change on stdin. Its sections are marked with the tag $TAG." \
    --model "$MODEL" \
    --restricted \
    --strict-mcp-config \
    --tools "Read,Grep,Glob" \
    --disable-slash-commands \
    --no-session-persistence \
    --permission-prompts none \
    --max-turns "$MAX_TURNS" \
    --system-prompt-file "$TMP/system" \
    --output-format json \
    --json-schema "$SCHEMA"
) <"$TMP/input" >"$TMP/result" 2>"$TMP/errors" &
CLAUDE=$!
# In the background, so that stopping this script also stops claude instead of leaving it running.
stop() {
  trap '' HUP INT TERM
  kill -TERM "$CLAUDE" 2>/dev/null
  wait "$CLAUDE"
  exit "$1"
}
trap 'stop 129' HUP
trap 'stop 130' INT
trap 'stop 143' TERM
wait "$CLAUDE"
RC=$?
trap - HUP INT TERM

if [ -n "${REVIEW_RESULT_FILE:-}" ]; then
  cat "$TMP/result" >"$REVIEW_RESULT_FILE" || die 5 "no review: could not write REVIEW_RESULT_FILE: $REVIEW_RESULT_FILE"
fi

# 137: it ignored the request to stop and was killed, or something else killed it.
case "$RC" in 124 | 137) die 5 "no review: stopped at the time limit of $TIME_LIMIT seconds, or killed." ;; esac

# is_error comes first: after an API error, subtype can still say "success".
if [ "$RC" -ne 0 ] || ! jq -es 'length == 1 and (.[0] | type == "object" and .is_error == false)' "$TMP/result" >/dev/null 2>&1; then
  REASON=$(jq -r '[.subtype, (.errors // [] | .[]), .result] | map(select(. != null) | tostring) | join("; ")' "$TMP/result" 2>/dev/null)
  [ -n "$REASON" ] || REASON=$(cat "$TMP/errors" "$TMP/result")
  # On one line: GitHub Actions would run a line that starts with "::" as a command.
  REASON=$(printf '%s' "$REASON" | tr '\n\r' '  ')
  die 5 "no review: claude failed (exit $RC): ${REASON:0:1000}"
fi

jq -e '
  .structured_output
  | select(type == "object")
  | select(
      ([.implementationCorrectness, .idiomaticity, .complexity, .testRiskCoverage, .documentation, .securitySafety]
        | all(type == "number" and . == floor and . >= 1 and . <= 10))
      and (.verdict == "pass" or .verdict == "fail")
      and (.summary | type == "string" and test("[^[:space:]]"))
    )
' "$TMP/result" >"$TMP/review" 2>/dev/null ||
  die 5 "no review: claude's answer does not match schema.json."

cat "$TMP/review" || die 5 "could not write the review."
