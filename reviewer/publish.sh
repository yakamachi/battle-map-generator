#!/usr/bin/env bash
# Shows the outcome of review.sh on a pull request: one comment, one label and an exit code that is
# the colour of the check. This is the only place that decides between green and red.
#
#   reviewer/publish.sh start                                       remove the previous result label
#   reviewer/publish.sh result <exit code> <review file> <log file>  publish what review.sh returned
#
# The exit code is the one from review.sh. Pass an empty one if review.sh never finished: that counts as
# no review. The log file is what review.sh wrote to stderr.
#
#   review.sh          check   label          comment
#   0, verdict pass    green   ai-cr:passed   scores and summary
#   0, verdict fail    red     ai-cr:failed   scores and summary
#   3                  green   none           nothing to review
#   anything else      red     none           no review, and why
#
# Environment: GH_TOKEN, GH_REPO (owner/name), PR_NUMBER, HEAD_SHA, RUN_URL. If GITHUB_STEP_SUMMARY is
# set, the comment is also written there.
#
# Exit codes: 0 green, 1 red, 2 wrong usage or setup, or GitHub refused a call. Only 0 is green.

MARKER='<!-- ai-review -->'
AUTHOR='github-actions[bot]'
PASSED=ai-cr:passed
FAILED=ai-cr:failed
RERUN=ai-cr:review
# GitHub refuses a comment over 65,536 characters. Counted in bytes, to stay on the safe side.
MAX_BYTES=60000

die() {
  printf 'publish.sh: %s\n' "$*" >&2
  exit 2
}

USAGE="usage: publish.sh start | result <exit code> <review file> <log file>"
case "${1:-}" in
  start) [ $# -eq 1 ] || die "$USAGE" ;;
  result) [ $# -eq 4 ] || die "$USAGE" ;;
  *) die "$USAGE" ;;
esac
for tool in gh jq; do
  command -v "$tool" >/dev/null || die "needs $tool, which is not installed."
done
for name in GH_TOKEN GH_REPO PR_NUMBER HEAD_SHA RUN_URL; do
  [ -n "${!name:-}" ] || die "$name is not set."
done
[[ $PR_NUMBER =~ ^[1-9][0-9]*$ ]] || die "PR_NUMBER must be a number."

ISSUE="repos/$GH_REPO/issues/$PR_NUMBER"

# GitHub's answers repeat the comment, so they never go to the job log.
remove_labels() {
  local labels label
  labels=$(gh api --paginate "$ISSUE/labels" --jq '.[].name') || die "could not read the labels."
  for label in "$PASSED" "$FAILED"; do
    if grep -qxF -- "$label" <<<"$labels"; then
      gh api -X DELETE "$ISSUE/labels/${label/:/%3A}" >/dev/null && continue
      # Somebody else may have removed it in the meantime.
      labels=$(gh api --paginate "$ISSUE/labels" --jq '.[].name') || die "could not read the labels."
      ! grep -qxF -- "$label" <<<"$labels" || die "could not remove the label $label."
    fi
  done
}

if [ "$1" = start ]; then
  remove_labels
  exit 0
fi

CODE=$2
REVIEW=$3
LOG=$4
TMP=$(mktemp -d) || die "could not create a temporary directory."
trap 'rm -rf "$TMP"' EXIT

VERDICT=
if [ "$CODE" = 0 ]; then
  # review.sh has checked this already. Checked again, because a pass must never come from a broken file.
  VERDICT=$(jq -ers '
    select(length == 1) | .[0]
    | select(type == "object")
    | select(
        ([.implementationCorrectness, .idiomaticity, .complexity, .testRiskCoverage, .documentation, .securitySafety]
          | all(type == "number" and . == floor and . >= 1 and . <= 10))
        and (.summary | type == "string" and test("[^[:space:]]"))
        and (.verdict == "pass" or .verdict == "fail")
      )
    | .verdict' "$REVIEW" 2>/dev/null) || VERDICT=
fi

LABEL=
case "$CODE:$VERDICT" in
  0:pass) RESULT=passed LABEL=$PASSED STATUS=0 ;;
  0:fail) RESULT=failed LABEL=$FAILED STATUS=1 ;;
  3:) RESULT="nothing to review" STATUS=0 ;;
  *) RESULT="no review" STATUS=1 ;;
esac

# Everything we write comes before the summary, so an unclosed code block in it cannot hide our part.
{
  printf '%s\n## AI review: %s\n\n' "$MARKER" "$RESULT"
  case "$RESULT" in
    passed | failed)
      jq -r '
        "| Correctness | Idiomatic | Simplicity | Tests | Documentation | Security |",
        "| --- | --- | --- | --- | --- | --- |",
        "| \(.implementationCorrectness) | \(.idiomaticity) | \(.complexity) | \(.testRiskCoverage) | \(.documentation) | \(.securitySafety) |",
        "",
        "Scores from 1 (worst) to 10 (best). Only the result decides the check.",
        ""' "$REVIEW" || die "could not read the review."
      ;;
    "nothing to review")
      printf 'This change only touches files that the reviewer skips, such as planning documents, lock files or generated files. **Nothing was reviewed.**\n\n'
      ;;
    *)
      REASON=$(grep -a '[^[:space:]]' "$LOG" 2>/dev/null | tail -n 1 | tr -d '\r')
      REASON=${REASON#review.sh: }
      # One line without backticks, so the text cannot close its code block.
      REASON=${REASON//\`/\'}
      REASON=${REASON:0:1000}
      printf 'The code was **not reviewed**. This says nothing about its quality.\n\n```text\n%s\n```\n\n' \
        "${REASON:-The review step did not finish. See the job log.}"
      ;;
  esac
  printf 'Commit %s · [job log](%s) · to run it again, add the label `%s`\n' "$HEAD_SHA" "$RUN_URL" "$RERUN"
  [ -z "$LABEL" ] || jq -r '"\n---\n\n\(.summary)"' "$REVIEW" || die "could not read the summary."
} >"$TMP/text" || die "could not write the comment."

# A zero-width space after each @, so that a review never notifies anybody.
# --rawfile and not -R: with -R, jq 1.7 (Ubuntu 24.04) damages multi-byte characters in long lines.
jq -nrj --rawfile text "$TMP/text" --argjson max "$MAX_BYTES" '
  $text | split("@") | join("@\u200b")
  | if utf8bytelength <= $max then .
    else until(utf8bytelength <= $max; .[:length - ([(utf8bytelength - $max) / 4 | floor, 1] | max)])
      + "\n\n… The review was too long and is cut here."
    end' >"$TMP/comment" || die "could not write the comment."

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  cat "$TMP/comment" >>"$GITHUB_STEP_SUMMARY" || die "could not write the job summary."
fi

# Old labels go first and the new one comes last, so a label never contradicts the comment, even if GitHub
# refuses a call in between.
remove_labels

# The author check keeps us from editing somebody else's comment that starts with the same marker.
IDS=$(gh api --paginate "$ISSUE/comments" \
  --jq ".[] | select(.user.login == \"$AUTHOR\" and (.body | startswith(\"$MARKER\"))) | .id") ||
  die "could not read the comments."
ID=${IDS%%$'\n'*}
if [ -n "$ID" ]; then
  gh api -X PATCH "repos/$GH_REPO/issues/comments/$ID" -F "body=@$TMP/comment" >/dev/null || die "could not update the comment."
else
  gh api -X POST "$ISSUE/comments" -F "body=@$TMP/comment" >/dev/null || die "could not post the comment."
fi

if [ -n "$LABEL" ]; then
  gh api -X POST "$ISSUE/labels" -f "labels[]=$LABEL" >/dev/null || die "could not add the label $LABEL."
fi

if [ "$STATUS" -eq 0 ]; then
  echo "AI review: $RESULT"
else
  echo "::error::AI review: $RESULT. See the review comment on the pull request."
fi
exit "$STATUS"
