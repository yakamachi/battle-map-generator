// Tests publish.sh without calling GitHub: `gh` is a stub on PATH that records every call in order
// and answers from canned JSON, through the script's own --jq filters. jq and the script are real.
//
// Run: node --test reviewer/publish.test.mjs
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "publish.sh");

const REVIEW = {
  implementationCorrectness: 8,
  idiomaticity: 7,
  complexity: 9,
  testRiskCoverage: 6,
  documentation: 5,
  securitySafety: 10,
  verdict: "pass",
  summary: "Looks good.",
};
const FAILING = { ...REVIEW, verdict: "fail", summary: "`a.ts:1` loses data." };

const MARKER = "<!-- ai-review -->";
const BOT = "github-actions[bot]";
const PASSED = "ai-cr:passed";
const FAILED = "ai-cr:failed";
const ISSUE = "repos/owner/repo/issues/7";
const MAX_BYTES = 60_000;

let dir, calls, temp;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "publish-")));
  calls = join(dir, "calls");
  temp = join(dir, "tmp");
  for (const d of [calls, temp, join(dir, "bin")]) mkdirSync(d);
  // Prints the comment back on a write, as GitHub does, so a leak into the job log would show.
  writeFileSync(
    join(dir, "bin", "gh"),
    `#!/usr/bin/env bash
jq -cn '$ARGS.positional' --args -- "$@" >>"$CALLS/log"
method=GET path= filter=.
[ "$1" = api ] || exit 9
shift
while [ $# -gt 0 ]; do
  case "$1" in
    -X) method=$2; shift ;;
    --jq) filter=$2; shift ;;
    -F) [[ $2 == body=@* ]] && cp "\${2#body=@}" "$CALLS/body"; shift ;;
    -f) shift ;;
    --paginate) ;;
    *) path=$1 ;;
  esac
  shift
done
if [ -n "$STUB_FAIL" ] && [[ "$method $path" =~ $STUB_FAIL ]]; then echo "gh: refused (HTTP 403)" >&2; exit 1; fi
if [ -n "$STUB_GONE" ] && [ "$method" = DELETE ]; then echo "[]" >"$CALLS/labels.json"; echo "gh: Not Found (HTTP 404)" >&2; exit 1; fi
case "$method $path" in
  "GET "*/labels) jq -r "$filter" "$CALLS/labels.json" ;;
  "GET "*/comments) jq -r "$filter" "$CALLS/comments.json" ;;
  *) [ -f "$CALLS/body" ] && cat "$CALLS/body"; true ;;
esac
`,
  );
  chmodSync(join(dir, "bin", "gh"), 0o755);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(args, { labels = [], comments = [], fail = "", env = {} } = {}) {
  writeFileSync(join(calls, "labels.json"), JSON.stringify(labels.map((name) => ({ name }))));
  writeFileSync(join(calls, "comments.json"), JSON.stringify(comments));
  return spawnSync(SCRIPT, args, {
    encoding: "utf8",
    env: {
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      HOME: dir,
      TMPDIR: temp,
      CALLS: calls,
      STUB_FAIL: fail,
      GH_TOKEN: "token",
      GH_REPO: "owner/repo",
      PR_NUMBER: "7",
      HEAD_SHA: "abc123",
      RUN_URL: "https://example.com/run/1",
      ...env,
    },
  });
}

// review: an object is written as JSON, a string as it is, undefined writes no file.
function publish(code, { review, log = "", ...opts } = {}) {
  if (review !== undefined) writeFileSync(join(dir, "review"), typeof review === "string" ? review : JSON.stringify(review));
  writeFileSync(join(dir, "log"), log);
  return run(["result", String(code), join(dir, "review"), join(dir, "log")], opts);
}

const log = () =>
  existsSync(join(calls, "log")) ? readFileSync(join(calls, "log"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
const body = () => readFileSync(join(calls, "body"), "utf8");
// Every call that changes something, for example "DELETE repos/.../labels/ai-cr%3Apassed".
const changes = () => log().filter((a) => a.includes("-X")).map((a) => a.slice(a.indexOf("-X") + 1).join(" "));
const removed = () => changes().filter((c) => c.startsWith("DELETE")).map((c) => decodeURIComponent(c.split("/").at(-1)));
const added = () => changes().filter((c) => c.includes("labels[]=")).map((c) => c.split("labels[]=")[1]);

function assertNoReview(r, reason) {
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^::error::AI review: no review\./);
  assert.match(body(), /## AI review: no review\n/);
  assert.match(body(), /\*\*not reviewed\*\*/);
  assert.match(body(), reason);
  assert.deepEqual(added(), []);
}

describe("outcomes", () => {
  test("a passed review is green, labelled and shows scores and summary", () => {
    const r = publish(0, { review: REVIEW, labels: [FAILED, "bug"] });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "AI review: passed\n");
    assert.deepEqual(removed(), [FAILED]);
    assert.deepEqual(added(), [PASSED]);
    assert.ok(body().startsWith(`${MARKER}\n## AI review: passed\n`));
    assert.match(body(), /\| 8 \| 7 \| 9 \| 6 \| 5 \| 10 \|/);
    assert.match(body(), /Commit abc123 · \[job log\]\(https:\/\/example\.com\/run\/1\) .*`ai-cr:review`/);
    assert.match(body(), /Looks good\./);
  });

  test("a failed review is red, labelled and shows the summary", () => {
    const r = publish(0, { review: FAILING, labels: [PASSED] });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /^::error::AI review: failed\./);
    assert.deepEqual(removed(), [PASSED]);
    assert.deepEqual(added(), [FAILED]);
    assert.match(body(), /## AI review: failed\n/);
    assert.match(body(), /`a\.ts:1` loses data\./);
  });

  test("nothing to review is green without a result label", () => {
    const r = publish(3, { log: "review.sh: nothing to review: no changes outside the skipped files.\n", labels: [PASSED, FAILED] });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "AI review: nothing to review\n");
    assert.deepEqual(removed(), [PASSED, FAILED]);
    assert.deepEqual(added(), []);
    assert.match(body(), /## AI review: nothing to review\n/);
    assert.match(body(), /\*\*Nothing was reviewed\.\*\*/);
  });

  for (const code of [1, 2, 4, 5, 6, 124, 137, 143, "", "00", " 0", "pass"]) {
    test(`exit code "${code}" is red without a label and gives the reason`, () => {
      const r = publish(code, { review: REVIEW, log: "review.sh: warning: first\nreview.sh: the reason\n\n", labels: [PASSED, FAILED] });
      assertNoReview(r, /```text\nthe reason\n```/);
      assert.deepEqual(removed(), [PASSED, FAILED]);
    });
  }

  test("without a log, the comment points to the job log", () => {
    assertNoReview(run(["result", "", join(dir, "none"), join(dir, "none")]), /did not finish\. See the job log\./);
  });

  const broken = {
    missing: undefined,
    empty: "",
    "not JSON": "{",
    "two reviews": JSON.stringify(REVIEW) + JSON.stringify(REVIEW),
    "a review and half of another": JSON.stringify(REVIEW) + JSON.stringify({ verdict: "fail" }),
    ...Object.fromEntries([0, 11, 7.5, "8"].map((score) => [`scored ${JSON.stringify(score)}`, { ...REVIEW, idiomaticity: score }])),
    "an unknown verdict": { ...REVIEW, verdict: "PASS" },
    "no verdict": { ...REVIEW, verdict: undefined },
    ...Object.fromEntries(
      Object.keys(REVIEW).filter((key) => typeof REVIEW[key] === "number").map((key) => [`missing ${key}`, { ...REVIEW, [key]: undefined }]),
    ),
    "an empty summary": { ...REVIEW, summary: " \n" },
  };
  for (const [name, review] of Object.entries(broken)) {
    test(`exit code 0 with a review file that is ${name} is no review`, () =>
      assertNoReview(publish(0, { review }), /did not finish/));
  }
});

describe("the comment", () => {
  const comment = (id, login, text) => ({ id, user: { login }, body: text });

  test("is created when there is none", () => {
    publish(0, { review: REVIEW });
    assert.ok(changes()[0].startsWith(`POST ${ISSUE}/comments `));
  });

  test("is updated when there is one", () => {
    const r = publish(0, { review: REVIEW, comments: [comment(1, "dev", "hi"), comment(2, BOT, `${MARKER}\nold`), comment(3, BOT, `${MARKER}\nold`)] });
    assert.equal(r.stdout, "AI review: passed\n", "GitHub's answer stays out of the job log");
    assert.equal(r.stderr, "");
    assert.ok(changes()[0].startsWith("PATCH repos/owner/repo/issues/comments/2 "));
    assert.equal(changes().filter((c) => c.includes("body=@")).length, 1);
  });

  test("is not somebody else's, even with our marker, nor another one from the same bot", () => {
    publish(0, { review: REVIEW, comments: [comment(1, "dev", `${MARKER}\nfake`), comment(2, BOT, `Coverage ${MARKER}`)] });
    assert.ok(changes()[0].startsWith(`POST ${ISSUE}/comments `));
  });

  test("and the labels are looked up on all pages", () => {
    publish(0, { review: REVIEW });
    const reads = log().filter((a) => !a.includes("-X"));
    assert.equal(reads.length, 2);
    for (const read of reads) assert.ok(read.includes("--paginate"), read.join(" "));
  });

  test("comes before the label", () => {
    publish(0, { review: REVIEW });
    assert.equal(changes().length, 2);
    assert.match(changes()[1], /labels\[\]=ai-cr:passed/);
  });

  test("is also written to the job summary", () => {
    const file = join(dir, "summary.md");
    writeFileSync(file, "before\n");
    publish(0, { review: REVIEW, env: { GITHUB_STEP_SUMMARY: file } });
    assert.equal(readFileSync(file, "utf8"), `before\n${body()}`);
  });
});

describe("untrusted text", () => {
  const nasty = "::error::planted\n$(touch pwned) `touch pwned`\nThanks @someone and @org/team\n```js\nnever closed";

  test("a summary is data: not run, not logged and notifies nobody", () => {
    const r = publish(0, { review: { ...REVIEW, summary: nasty } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "AI review: passed\n");
    assert.equal(r.stderr, "");
    assert.equal(existsSync("pwned"), false);
    assert.ok(body().includes("$(touch pwned) `touch pwned`"));
    assert.doesNotMatch(body(), /@[a-z]/);
    assert.match(body(), /@\u200bsomeone and @\u200borg\/team/);
    assert.ok(body().indexOf("job log") < body().indexOf("::error::planted"), "our part comes before the summary");
  });

  test("a reason stays inside its code block and notifies nobody", () => {
    const r = publish(5, { log: "``` @someone ::error::planted $(touch pwned)\r\n" });
    assertNoReview(r, /```text\n''' @\u200bsomeone ::error::planted \$\(touch pwned\)\n```\n/);
    assert.doesNotMatch(r.stdout + r.stderr, /planted/);
    assert.equal(existsSync("pwned"), false);
  });

  test("a very long reason does not push out the rest of the comment", () => {
    assertNoReview(publish(5, { log: "x".repeat(100_000) }), /job log/);
    assert.ok(body().length < 2000);
  });

  // One, two, three and four bytes per character, and @, which grows when it is defused.
  for (const char of ["a", "·", "→", "🎲", "@"]) {
    test(`a long summary of "${char}" is cut between characters`, () => {
      const r = publish(0, { review: { ...REVIEW, summary: char.repeat(70_000) } });
      assert.equal(r.status, 0, r.stderr);
      const bytes = readFileSync(join(calls, "body"));
      assert.ok(bytes.length <= MAX_BYTES + 100 && bytes.length > MAX_BYTES - 500, `${bytes.length} bytes`);
      assert.doesNotMatch(body(), /\ufffd/);
      assert.match(body(), /cut here\.$/);
      assert.match(body(), /## AI review: passed/);
    });
  }

  test("a short summary is not cut", () => {
    publish(0, { review: REVIEW });
    assert.doesNotMatch(body(), /cut here/);
  });
});

describe("start", () => {
  for (const labels of [[], [PASSED], [FAILED], [PASSED, FAILED], ["bug", "ai-cr:passed-not", "ai-cr:review"]]) {
    test(`removes only result labels from [${labels.join(", ")}]`, () => {
      const r = run(["start"], { labels });
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(removed(), labels.filter((l) => l === PASSED || l === FAILED));
      assert.equal(changes().length, removed().length, "nothing else changes");
    });
  }
});

test("a label that somebody else removes at the same moment is no failure", () => {
  const r = publish(0, { review: REVIEW, labels: [PASSED, FAILED], env: { STUB_GONE: "1" } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(added(), [PASSED]);
});

describe("failures are never green", () => {
  const calls = {
    "GET .*/comments": /could not read the comments/,
    "POST .*/comments": /could not post the comment/,
    "PATCH .*/comments": /could not update the comment/,
    "GET .*/labels": /could not read the labels/,
    "DELETE .*/labels": /could not remove the label/,
    "POST .*/labels": /could not add the label/,
  };
  for (const [fail, message] of Object.entries(calls)) {
    test(`a refused ${fail} exits 2`, () => {
      const comments = fail.startsWith("PATCH") ? [{ id: 1, user: { login: BOT }, body: MARKER }] : [];
      const r = publish(0, { review: REVIEW, labels: [FAILED], comments, fail });
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, message);
      assert.equal(r.stdout, "");
    });
  }

  for (const fail of ["GET .*/labels", "DELETE .*/labels"]) {
    test(`start exits 2 on a refused ${fail}`, () => {
      const r = run(["start"], { labels: [PASSED], fail });
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, /could not (read|remove) the label/);
    });
  }

  test("a job summary that cannot be written exits 2", () => {
    const r = publish(0, { review: REVIEW, env: { GITHUB_STEP_SUMMARY: join(dir, "none", "summary.md") } });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /could not write the job summary/);
  });

  test("a comment that could not be posted leaves no result label, not even an old one", () => {
    publish(0, { review: FAILING, labels: [PASSED], fail: "POST .*/comments" });
    assert.deepEqual(removed(), [PASSED]);
    assert.deepEqual(added(), []);
  });

  for (const args of [[], ["other"], ["start", "extra"], ["result"], ["result", "0", "review"]]) {
    test(`usage error for [${args.join(" ")}]`, () => {
      const r = run(args);
      assert.equal(r.status, 2);
      assert.match(r.stderr, /usage:/);
      assert.deepEqual(log(), []);
    });
  }

  for (const name of ["GH_TOKEN", "GH_REPO", "PR_NUMBER", "HEAD_SHA", "RUN_URL"]) {
    test(`a missing ${name} exits 2`, () => {
      const r = publish(0, { review: REVIEW, env: { [name]: "" } });
      assert.equal(r.status, 2);
      assert.match(r.stderr, new RegExp(`${name} is not set`));
      assert.deepEqual(log(), []);
    });
  }

  test("a PR_NUMBER that is not a number exits 2", () => {
    assert.equal(run(["start"], { env: { PR_NUMBER: "7/../8" } }).status, 2);
    assert.deepEqual(log(), []);
  });

  for (const missing of ["gh", "jq"]) {
    test(`a missing ${missing} exits 2`, () => {
      const bin = join(dir, "few-tools");
      mkdirSync(bin);
      for (const tool of ["bash", "gh", "jq"].filter((t) => t !== missing)) {
        writeFileSync(join(bin, tool), `#!/bin/sh\nexec ${tool === "bash" ? "/bin/bash" : "/bin/false"} "$@"\n`);
        chmodSync(join(bin, tool), 0o755);
      }
      const r = run(["start"], { env: { PATH: bin } });
      assert.equal(r.status, 2);
      assert.match(r.stderr, new RegExp(`needs ${missing}`));
    });
  }
});

test("no temporary files are left behind", () => {
  publish(0, { review: REVIEW });
  publish(5);
  publish(0, { review: REVIEW, fail: "POST" });
  assert.deepEqual(readdirSync(temp), []);
});
