// Tests the scripts inside ai-review.yml and ai-review-rerun.yml without calling GitHub. They stay in the
// workflow files, so that the rerun needs no checkout. The test reads them from there and runs them as
// GitHub does, with a stub `gh` on PATH that answers through the scripts' own --jq filters.
//
// Run: node --test reviewer/workflows.test.mjs
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), "..", ".github", "workflows");
const OLD = "a".repeat(40);
const NEW = "b".repeat(40);

// The lines of "run: |" in the step with this name.
function script(workflow, step) {
  const lines = readFileSync(join(WORKFLOWS, workflow), "utf8").split("\n");
  const start = lines.findIndex((line) => line.trim() === `- name: ${step}`);
  assert.notEqual(start, -1, `${workflow} has no step "${step}"`);
  const run = lines.findIndex((line, i) => i > start && line.trim() === "run: |");
  const next = lines.findIndex((line, i) => i > start && line.trim().startsWith("- name: "));
  assert.ok(run !== -1 && (next === -1 || run < next), `the step "${step}" has no script`);
  const indent = lines[run].indexOf("run:") + 2;
  const end = lines.findIndex((line, i) => i > run && line.trim() !== "" && line.search(/\S/) < indent);
  return lines.slice(run + 1, end === -1 ? undefined : end).map((line) => line.slice(indent)).join("\n");
}

let dir;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "workflows-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(
    join(dir, "bin", "gh"),
    `#!/usr/bin/env bash
echo "$*" >>"$DIR/log"
if [ -n "$STUB_FAIL" ] && [[ "$*" =~ $STUB_FAIL ]]; then echo "gh: refused (HTTP 403)" >&2; exit 1; fi
args="$*" filter=.
while [ $# -gt 0 ]; do [ "$1" = --jq ] && filter=$2; shift; done
case "$args" in
  *"-X DELETE"*) echo '[{"name":"label"}]' ;;
  "api repos/owner/repo/pulls/7 "*) jq -r "$filter" "$DIR/pull.json" ;;
  "api repos/owner/repo/actions/workflows/ai-review.yml/runs?head_sha="*)
    sha=\${args#*head_sha=}
    jq --arg sha "\${sha%% *}" '.workflow_runs |= map(select(.head_sha == $sha))' "$DIR/runs.json" | jq -r "$filter" ;;
  "run rerun "*) ;;
  *) echo "unexpected call: $args" >&2; exit 9 ;;
esac
`,
  );
  chmodSync(join(dir, "bin", "gh"), 0o755);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(text, { head = NEW, runs = [], fail = "", env = {} } = {}) {
  writeFileSync(join(dir, "script.sh"), text);
  writeFileSync(join(dir, "pull.json"), JSON.stringify({ head: { sha: head } }));
  writeFileSync(join(dir, "runs.json"), JSON.stringify({ workflow_runs: runs }));
  return spawnSync("bash", ["--noprofile", "--norc", "-e", join(dir, "script.sh")], {
    encoding: "utf8",
    env: {
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      DIR: dir,
      STUB_FAIL: fail,
      GH_TOKEN: "token",
      GH_REPO: "owner/repo",
      PR_NUMBER: "7",
      ...env,
    },
  });
}

const log = () => (existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8").trim().split("\n") : []);
const reruns = () => log().filter((call) => call.startsWith("run rerun"));

describe("ai-review-rerun.yml", () => {
  const rerun = (opts) => run(script("ai-review-rerun.yml", "Run the review again"), opts);
  const review = (id, status = "completed", { sha = NEW, pr = 7 } = {}) => ({
    id, status, head_sha: sha, pull_requests: [{ number: pr }],
  });

  test("removes the label first, then restarts the newest review", () => {
    const r = rerun({ runs: [review(12), review(11)] });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(log()[0], "api -X DELETE repos/owner/repo/issues/7/labels/ai-cr%3Areview");
    assert.deepEqual(reruns(), ["run rerun 12"]);
  });

  test("ignores the reviews of older commits", () => {
    const r = rerun({ runs: [review(11, "completed", { sha: OLD })], env: { HEAD_SHA: OLD } });
    assert.equal(r.status, 1);
    assert.deepEqual(reruns(), []);
  });

  test("ignores a review of the same commit in another pull request", () => {
    rerun({ runs: [review(12, "completed", { pr: 8 }), review(11)] });
    assert.deepEqual(reruns(), ["run rerun 11"]);
  });

  for (const status of ["queued", "in_progress", "waiting"]) {
    test(`does not restart a review that is ${status}`, () => {
      const r = rerun({ runs: [review(12, status)] });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^::notice::.*still running/m);
      assert.deepEqual(reruns(), []);
    });
  }

  test("fails and asks for a push when there is no review", () => {
    const r = rerun();
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^::error::.*Push a commit/m);
    assert.deepEqual(reruns(), []);
  });

  test("goes on with a warning when the label cannot be removed", () => {
    const r = rerun({ runs: [review(12)], fail: "-X DELETE" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^::warning::/m);
    assert.deepEqual(reruns(), ["run rerun 12"]);
  });

  for (const fail of ["pulls/7", "head_sha=", "run rerun"]) {
    test(`fails when GitHub refuses "${fail}"`, () => {
      const r = rerun({ runs: [review(12)], fail });
      assert.notEqual(r.status, 0);
      assert.doesNotMatch(r.stdout, /Started/);
    });
  }
});

describe("ai-review.yml", () => {
  const check = (opts) => run(script("ai-review.yml", "Refuse outdated commits"), { ...opts, env: { HEAD_SHA: NEW } });

  test("reviews the newest commit", () => assert.equal(check().status, 0));

  test("stops when a newer commit was pushed", () => {
    const r = check({ head: OLD });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^::error::.*not the newest commit/m);
  });

  test("stops when GitHub does not answer", () => assert.notEqual(check({ fail: "pulls/7" }).status, 0));
});
