#!/usr/bin/env bash
# Runs the reviewer with the real models on the samples (see ../README.md). Every review uses the limit
# of the logged-in Claude plan. Arguments go to `promptfoo eval`; paths are relative to this folder.
#
#   reviewer/eval/run.sh --filter-providers '^sonnet$'                          one model, 3 reviews
#   reviewer/eval/run.sh --filter-providers '^opus$' --repeat 3 -o results/opus.json    for a comparison
#   reviewer/eval/run.sh --retry-errors                                         repeat only what failed to run
#
# Exit codes: 0 everything as expected, 100 a review missed something or did not run, other: setup.

cd "$(dirname "${BASH_SOURCE[0]}")" || exit 2
[ -x node_modules/.bin/promptfoo ] || { echo "run.sh: run \"npm ci\" in reviewer/eval first." >&2; exit 2; }

# Nothing leaves this machine except the reviews themselves, which go to Claude.
export PROMPTFOO_DISABLE_TELEMETRY=1 PROMPTFOO_DISABLE_UPDATE=1 PROMPTFOO_DISABLE_SHARING=true
export PROMPTFOO_CONFIG_DIR="$PWD/results/promptfoo"
mkdir -p results || exit 2
exec node_modules/.bin/promptfoo eval --no-cache --no-share "$@"
