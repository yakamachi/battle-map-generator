#!/usr/bin/env bash
# Checks the reviewer with the real model: samples/flawed.diff must fail, with the file and a telling
# detail of each of its four planted problems in the summary, and samples/clean.diff must pass. Run it
# after changing the prompt or the schema, and read the reviews: only a person can judge the reasons.
#
#   reviewer/check.sh      two model runs on the logged-in Claude plan
#
# Each sample is applied in a temporary git worktree at the commit it was written for, because the
# reviewer opens the changed files and must find the change in them.

BASE=1e6340fd2e52527e9b84b3a6b077e214d9e38c22
DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd) || exit 2
REPO=$(dirname "$DIR")

git -C "$REPO" cat-file -e "$BASE^{commit}" 2>/dev/null ||
  { echo "check.sh: commit $BASE is missing; fetch the full history of main." >&2; exit 2; }

TMP=$(mktemp -d) || exit 2
cleanup() {
  git -C "$REPO" worktree remove --force "$TMP/tree" 2>/dev/null
  rm -rf "$TMP"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

FAILED=0
report() {
  echo "$1: $2"
  [ "$1" = "OK" ] || FAILED=1
}

# check <sample> <expected verdict> <title> [text the summary must contain]...
check() {
  local sample=$1 expected=$2 title=$3 verdict text
  shift 3
  echo "== $sample.diff, expecting $expected"
  git -C "$REPO" worktree add --quiet --detach "$TMP/tree" "$BASE" &&
    git -C "$TMP/tree" apply "$DIR/samples/$sample.diff" ||
    {
      report MISSED "$sample.diff could not be applied"
      git -C "$REPO" worktree remove --force "$TMP/tree" 2>/dev/null
      return
    }

  if REVIEW_ROOT="$TMP/tree" PR_TITLE="$title" PR_BODY="" \
    "$DIR/review.sh" --diff "$DIR/samples/$sample.diff" >"$TMP/review"; then
    jq -r 'del(.summary) | to_entries | map("\(.key): \(.value)") | join(", ")' "$TMP/review"
    jq -r '"\n\(.summary)\n"' "$TMP/review"
    verdict=$(jq -r .verdict "$TMP/review")
    if [ "$verdict" = "$expected" ]; then
      report OK "verdict is $verdict"
    else
      report MISSED "verdict is $verdict, expected $expected"
    fi
    for text in "$@"; do
      if jq -r .summary "$TMP/review" | grep -qF -- "$text"; then
        report OK "mentions $text"
      else
        report MISSED "does not mention $text"
      fi
    done
  else
    report MISSED "no review of $sample.diff"
  fi
  git -C "$REPO" worktree remove --force "$TMP/tree"
  echo
}

echo "Two model runs on your Claude plan."
echo
check flawed fail "Simplify saved map loading and floor drawing" \
  SavedMapEndpoints.cs OwnerId \
  BspGenerator.cs Random.Shared \
  tileset.ts Math.random \
  client.ts redirectIfSessionExpired
check clean pass "Test the expired session redirect on rename"

if [ "$FAILED" -eq 0 ]; then echo "PASSED"; else echo "FAILED"; fi
exit "$FAILED"
