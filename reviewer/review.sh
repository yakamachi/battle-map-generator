#!/usr/bin/env bash
# Reviews a git diff with Claude and prints the review as JSON (contract: schema.json).
#
#   reviewer/review.sh --base origin/main     review <base>...HEAD, minus exclude.txt
#   reviewer/review.sh --diff change.diff     review a diff file as it is ("-" reads stdin)
#
# Runs `claude -p` on the logged-in Claude plan. API keys are removed from its environment, because
# Claude Code would prefer them over the plan and bill per token.
#
# The script, prompt, schema and project rules come from this checkout. The code being reviewed is
# REVIEW_ROOT, which can be another checkout, so a change cannot rewrite its own reviewer.
#
# Settings (environment): REVIEW_ROOT, REVIEW_MODEL, REVIEW_MAX_DIFF_BYTES, REVIEW_MAX_TURNS,
# REVIEW_TIMEOUT (seconds), and PR_TITLE and PR_BODY to describe the change.
#
# Exit codes: 0 reviewed (the verdict may still be "fail"), 2 wrong usage or setup, 3 nothing to
# review, 4 diff too large, 5 the review failed. Only 0 prints anything on stdout.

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

# Fixed diff options, so neither the user's git config nor the reviewed tree changes the format.
git_diff() {
  git -C "$ROOT" -c core.quotePath=false diff --no-color --no-ext-diff --no-textconv \
    --src-prefix=a/ --dst-prefix=b/ "$@"
}

if [ "$MODE" = "--base" ]; then
  git -C "$ROOT" rev-parse --verify --quiet --end-of-options "$SOURCE^{commit}" >/dev/null ||
    die 2 "not a commit in $ROOT: $SOURCE"
  EXCLUDES=()
  while IFS= read -r line; do
    case "$line" in '' | '#'*) continue ;; esac
    EXCLUDES+=(":(exclude,top,glob)$line")
  done <"$REVIEWER_DIR/exclude.txt"
  RANGE="$SOURCE...HEAD"
  git_diff "$RANGE" -- ':(top)' "${EXCLUDES[@]}" >"$TMP/diff" &&
    git_diff --name-only "$RANGE" -- >"$TMP/all" &&
    git_diff --name-only "$RANGE" -- ':(top)' "${EXCLUDES[@]}" >"$TMP/kept" ||
    die 2 "git could not compute the diff for $RANGE."
  grep -Fxv -f "$TMP/kept" "$TMP/all" >"$TMP/skipped"
elif [ "$SOURCE" = "-" ]; then
  cat >"$TMP/diff" || die 2 "could not read the diff from stdin."
else
  cat -- "$SOURCE" >"$TMP/diff" || die 2 "could not read the diff file: $SOURCE"
fi

grep -q '[^[:space:]]' "$TMP/diff" || die 3 "nothing to review: no changes outside the skipped files."
BYTES=$(($(wc -c <"$TMP/diff")))
[ "$BYTES" -le "$MAX_BYTES" ] ||
  die 4 "the diff is $BYTES bytes and the limit is $MAX_BYTES. Split the change or raise REVIEW_MAX_DIFF_BYTES."

# The rules for each side go along only when the diff touches that side, to save plan usage.
touches() { grep -Eq "^diff --git (\"?a/($1)/|.* \"?b/($1)/)" "$TMP/diff"; }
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
(
  cd "$ROOT" || exit 1
  timeout "$TIME_LIMIT" env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN \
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
) <"$TMP/input" >"$TMP/result" 2>"$TMP/errors"
RC=$?

[ "$RC" -ne 124 ] || die 5 "no review: stopped after $TIME_LIMIT seconds."

# is_error comes first: after an API error, subtype can still say "success".
if [ "$RC" -ne 0 ] || ! jq -es 'length == 1 and (.[0] | type == "object" and .is_error == false)' "$TMP/result" >/dev/null 2>&1; then
  REASON=$(jq -r '[.subtype, (.errors // [] | .[]), .result] | map(select(. != null) | tostring) | join("; ")' "$TMP/result" 2>/dev/null)
  [ -n "$REASON" ] || REASON=$(cat "$TMP/errors" "$TMP/result")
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

cat "$TMP/review"
