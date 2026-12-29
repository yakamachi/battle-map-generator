// Tests review.sh without calling the model: `claude` is a stub on PATH that records how it was
// called and prints a canned result. git, jq and the script itself are real. Each case runs on a
// throwaway git repo, never on this checkout. The real model is checked by check.sh.
//
// Run: node --test reviewer/review.test.mjs
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const REVIEWER_DIR = dirname(fileURLToPath(import.meta.url));

const REVIEW = {
  implementationCorrectness: 8,
  idiomaticity: 8,
  complexity: 9,
  testRiskCoverage: 7,
  documentation: 8,
  securitySafety: 10,
  verdict: "pass",
  summary: "Looks good.",
};
const success = (review) => ({ is_error: false, subtype: "success", structured_output: review });

const RULE_FILES = {
  "AGENTS.md": "ROOT-RULES",
  "context/foundation/lessons.md": "LESSONS-RULES",
  "api/AGENTS.md": "API-RULES",
  "web/AGENTS.md": "WEB-RULES",
  "e2e/AGENTS.md": "E2E-RULES",
};

const SCORES = Object.keys(REVIEW).filter((key) => typeof REVIEW[key] === "number");

// The developer's own git settings (forced signing, hooks) must not reach the throwaway repos.
const GIT_ENV = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

let dir, repo, calls, temp;

function git(cwd, ...args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...GIT_ENV } });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

function write(root, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

function initRepo(root, files) {
  mkdirSync(root, { recursive: true });
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "Reviewer Test");
  write(root, files);
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "switch", "-q", "-c", "change");
}

function commit(root, files) {
  write(root, files);
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "change");
}

function diffFor(...paths) {
  return paths
    .map((p) => `diff --git a/${p} b/${p}\n--- a/${p}\n+++ b/${p}\n@@ -1 +1 @@\n-old\n+new\n`)
    .join("");
}

// result: an object is printed as JSON, a string as it is.
function options({ env = {}, input = "", result = success(REVIEW), exit = 0, sleep = 0, ignoreTerm = false, cwd = repo } = {}) {
  writeFileSync(join(calls, "result"), typeof result === "string" ? result : JSON.stringify(result));
  return {
    cwd,
    input,
    encoding: "utf8",
    env: {
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      HOME: dir,
      TMPDIR: temp,
      CALLS: calls,
      STUB_EXIT: String(exit),
      STUB_SLEEP: String(sleep),
      STUB_IGNORE_TERM: ignoreTerm ? "1" : "",
      ...GIT_ENV,
      ...env,
    },
  };
}

const review = (args, opts) => spawnSync(join(repo, "reviewer", "review.sh"), args, options(opts));

const called = () => existsSync(join(calls, "args"));
const recorded = (name) => readFileSync(join(calls, name), "utf8");
const claudeArgs = () => recorded("args").split("\0").slice(0, -1);

function assertNoReview(r, code, message) {
  assert.equal(r.status, code, r.stderr);
  assert.equal(r.stdout, "", "stdout must stay empty when there is no review");
  assert.match(r.stderr, message);
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "reviewer-")));
  repo = join(dir, "repo");
  calls = join(dir, "calls");
  temp = join(dir, "tmp");
  for (const d of [calls, temp, join(dir, "bin")]) mkdirSync(d);
  writeFileSync(
    join(dir, "bin", "claude"),
    `#!/usr/bin/env bash
[ -n "$STUB_IGNORE_TERM" ] && trap '' TERM
echo $$ >"$CALLS/pid"
printf '%s\\0' "$@" >"$CALLS/args"
env >"$CALLS/env"
pwd -P >"$CALLS/cwd"
cat >"$CALLS/stdin"
while [ $# -gt 0 ]; do
  [ "$1" = "--system-prompt-file" ] && cat "$2" >"$CALLS/system"
  shift
done
sleep "$STUB_SLEEP"
if [ -f "$CALLS/result.flawed" ] && grep -q PLANTED "$CALLS/stdin"; then
  cat "$CALLS/result.flawed"
else
  cat "$CALLS/result"
fi
exit "$STUB_EXIT"
`,
  );
  chmodSync(join(dir, "bin", "claude"), 0o755);
  // Copied before the baseline commit, so the reviewer itself is not part of the reviewed change.
  cpSync(REVIEWER_DIR, join(repo, "reviewer"), { recursive: true });
  initRepo(repo, { ...RULE_FILES, "api/Maps/A.cs": "old\n", "web/app/a.ts": "old\n" });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("project rules", () => {
  const cases = [
    ["api only", ["api/Maps/A.cs"], ["API-RULES"]],
    ["API tests only", ["api.Tests/ATests.cs"], ["API-RULES"]],
    ["web only", ["web/app/a.ts"], ["WEB-RULES"]],
    ["e2e only", ["e2e/tests/a.spec.ts"], ["E2E-RULES"]],
    ["api and web", ["api/Maps/A.cs", "web/app/a.ts"], ["API-RULES", "WEB-RULES"]],
    ["neither side", ["compose.yaml"], []],
    ["a nested folder named like a side", ["docs/web/a.md"], []],
  ];
  for (const [name, paths, sideRules] of cases) {
    test(name, () => {
      const r = review(["--diff", "-"], { input: diffFor(...paths) });
      assert.equal(r.status, 0, r.stderr);
      const sent = Object.values(RULE_FILES).filter((rule) => recorded("system").includes(rule));
      assert.deepEqual(sent.sort(), ["ROOT-RULES", "LESSONS-RULES", ...sideRules].sort());
    });
  }

  test("a file moved between sides brings both rule files", () => {
    const input = "diff --git a/web/a.txt b/api/a.txt\nsimilarity index 100%\nrename from web/a.txt\nrename to api/a.txt\n";
    assert.equal(review(["--diff", "-"], { input }).status, 0);
    assert.match(recorded("system"), /API-RULES/);
    assert.match(recorded("system"), /WEB-RULES/);
  });
});

describe("input", () => {
  test("--base leaves out skipped files but names them", () => {
    commit(repo, {
      "web/app/a.ts": "KEPT-CHANGE\n",
      "web/package-lock.json": "LOCK-CHANGE\n",
      "web/app/api/schema.d.ts": "TYPES-CHANGE\n",
      "api/BattleMapGenerator.Api.json": "OPENAPI-CHANGE\n",
      "fixtures/grids/seed-1.json": "GRID-CHANGE\n",
      "web/app/map/tileset/scribble-atlas.json": "ATLAS-CHANGE\n",
      "context/changes/x/plan.md": "PLAN-CHANGE\n",
      "context/archive/2026-01-01-y/reviews/r.md": "ARCHIVE-CHANGE\n",
      "context/foundation/lessons.md": "LESSONS-CHANGE\n",
      "context/changes/x/tool.mjs": "CODE-IN-CONTEXT\n",
      "api/Migrations/1_Init.cs": "MIGRATION-CHANGE\n",
    });
    const r = review(["--base", "main"]);
    assert.equal(r.status, 0, r.stderr);
    const sent = recorded("stdin");
    assert.match(sent, /KEPT-CHANGE/);
    assert.match(sent, /MIGRATION-CHANGE/);
    assert.match(sent, /LESSONS-CHANGE/, "the reviewer's own rules are reviewed");
    assert.match(sent, /CODE-IN-CONTEXT/);
    assert.doesNotMatch(sent, /(LOCK|TYPES|OPENAPI|GRID|ATLAS|PLAN|ARCHIVE)-CHANGE/);
    const skipped = sent.match(/<skipped-files-\w+>\n([\s\S]*?)<\/skipped-files/)[1].trim().split("\n");
    assert.deepEqual(skipped.sort(), [
      "api/BattleMapGenerator.Api.json",
      "context/archive/2026-01-01-y/reviews/r.md",
      "context/changes/x/plan.md",
      "fixtures/grids/seed-1.json",
      "web/app/api/schema.d.ts",
      "web/app/map/tileset/scribble-atlas.json",
      "web/package-lock.json",
    ]);
  });

  test("the last skip list line counts without a final newline", () => {
    writeFileSync(join(repo, "reviewer", "exclude.txt"), "api/**\nweb/**");
    git(repo, "commit", "-qam", "shorter skip list");
    git(repo, "branch", "-f", "main");
    commit(repo, { "web/app/a.ts": "WEB-CHANGE\n", "compose.yaml": "COMPOSE-CHANGE\n" });
    assert.equal(review(["--base", "main"]).status, 0);
    assert.match(recorded("stdin"), /COMPOSE-CHANGE/);
    assert.doesNotMatch(recorded("stdin"), /WEB-CHANGE/);
  });

  test("a skipped file that is moved is named under both paths", () => {
    const lock = "a line long enough for git to see a rename\n".repeat(5);
    commit(repo, { "web/package-lock.json": lock });
    git(repo, "branch", "-f", "main");
    git(repo, "mv", "web/package-lock.json", "e2e/package-lock.json");
    commit(repo, { "web/app/a.ts": "new\n" });
    assert.equal(review(["--base", "main"]).status, 0);
    assert.match(recorded("stdin"), /^web\/package-lock\.json$/m);
    assert.match(recorded("stdin"), /^e2e\/package-lock\.json$/m);
  });

  test("added, changed, moved and deleted images are allowed", () => {
    const image = (text) => "\0" + `${text}\n`.repeat(50);
    commit(repo, { "web/a.png": image("a"), "web/b.png": image("b"), "web/c.woff2": image("c") });
    git(repo, "branch", "-f", "main");
    git(repo, "mv", "web/b.png", "web/moved.png");
    git(repo, "rm", "-q", "web/c.woff2");
    commit(repo, { "web/a.png": image("new"), "web/moved.png": image("b") + "more", "web/D.PNG": image("d") });
    const r = review(["--base", "main"]);
    assert.equal(r.status, 0, r.stderr);
    for (const name of ["a.png", "moved.png", "c.woff2", "D.PNG"]) {
      assert.match(recorded("stdin"), new RegExp(`Binary files .*${name.replace(".", "\\.")}.* differ`));
    }
  });

  test("--base warns about uncommitted changes, and only then", () => {
    commit(repo, { "web/app/a.ts": "new\n" });
    assert.equal(review(["--base", "main"]).stderr, "");
    write(repo, { "web/app/a.ts": "newer\n" });
    const r = review(["--base", "main"]);
    assert.equal(r.status, 0);
    assert.match(r.stderr, /warning: uncommitted changes/);
    assert.deepEqual(JSON.parse(r.stdout), REVIEW);
  });

  test("a submodule change is shown even if the tree asks git to ignore it", () => {
    const link = (sha) => git(repo, "update-index", "--add", "--cacheinfo", `160000,${sha},lib`);
    write(repo, { ".gitmodules": '[submodule "lib"]\n\tpath = lib\n\turl = ./lib\n\tignore = all\n' });
    git(repo, "add", ".gitmodules");
    link("1".repeat(40));
    git(repo, "commit", "-qm", "submodule");
    git(repo, "branch", "-f", "main");
    link("2".repeat(40));
    git(repo, "commit", "-qm", "move submodule");
    const r = review(["--base", "main"]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(recorded("stdin"), /\+Subproject commit 2{40}/);
  });

  test("--base covers the whole repo when run from a subfolder", () => {
    commit(repo, { "web/app/a.ts": "WEB-CHANGE\n", "api/Maps/A.cs": "API-CHANGE\n" });
    assert.equal(review(["--base", "main"], { cwd: join(repo, "web") }).status, 0);
    assert.match(recorded("stdin"), /WEB-CHANGE/);
    assert.match(recorded("stdin"), /API-CHANGE/);
  });

  test("the user's git diff settings do not change the format", () => {
    git(repo, "config", "diff.noprefix", "true");
    git(repo, "config", "color.ui", "always");
    commit(repo, { "web/app/a.ts": "new\n" });
    assert.equal(review(["--base", "main"]).status, 0);
    assert.match(recorded("stdin"), /^diff --git a\/web\/app\/a\.ts b\/web\/app\/a\.ts$/m);
    assert.match(recorded("system"), /WEB-RULES/);
  });

  test("--diff reads a file relative to the caller", () => {
    write(repo, { "web/my.diff": diffFor("web/app/a.ts") });
    assert.equal(review(["--diff", "my.diff"], { cwd: join(repo, "web") }).status, 0);
    assert.match(recorded("stdin"), /\+new/);
  });

  test("the title and description are passed as text, never run", () => {
    const env = { PR_TITLE: "Fix $(touch pwned) %s", PR_BODY: "`touch pwned`" };
    assert.equal(review(["--diff", "-"], { input: diffFor("web/app/a.ts"), env }).status, 0);
    assert.ok(recorded("stdin").includes(env.PR_TITLE));
    assert.ok(recorded("stdin").includes(env.PR_BODY));
    assert.equal(existsSync(join(repo, "pwned")), false);
  });

  test("the section tag changes on every run", () => {
    const tag = () => {
      assert.equal(review(["--diff", "-"], { input: diffFor("web/app/a.ts") }).status, 0);
      return recorded("stdin").match(/<diff-([0-9a-f]{16})>/)[1];
    };
    assert.notEqual(tag(), tag());
  });
});

describe("isolation", () => {
  test("every locked-down flag is passed", () => {
    assert.equal(review(["--diff", "-"], { input: diffFor("web/app/a.ts") }).status, 0);
    const args = claudeArgs();
    for (const flag of ["-p", "--restricted", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"]) {
      assert.ok(args.includes(flag), `missing ${flag}`);
    }
    const value = (flag) => args[args.indexOf(flag) + 1];
    assert.equal(value("--tools"), "Read,Grep,Glob");
    assert.equal(value("--permission-prompts"), "none");
    assert.equal(value("--model"), "sonnet");
    assert.equal(value("--max-turns"), "20");
    assert.equal(value("--output-format"), "json");
    assert.deepEqual(JSON.parse(value("--json-schema")), JSON.parse(readFileSync(join(REVIEWER_DIR, "schema.json"), "utf8")));
  });

  test("nothing that changes the provider or the bill reaches claude, the plan token does", () => {
    const env = {
      ANTHROPIC_API_KEY: "x",
      ANTHROPIC_AUTH_TOKEN: "x",
      ANTHROPIC_BASE_URL: "x",
      ANTHROPIC_DEFAULT_SONNET_MODEL: "x",
      CLAUDE_CODE_USE_BEDROCK: "1",
      CLAUDE_CODE_USE_VERTEX: "1",
      CLAUDE_CODE_OAUTH_TOKEN: "plan",
    };
    assert.equal(review(["--diff", "-"], { input: diffFor("web/app/a.ts"), env }).status, 0);
    assert.doesNotMatch(recorded("env"), /^(ANTHROPIC_|CLAUDE_CODE_USE_)/m);
    assert.match(recorded("env"), /^CLAUDE_CODE_OAUTH_TOKEN=plan$/m);
  });

  test("a separate REVIEW_ROOT supplies the code but not the rules, prompt or skip list", () => {
    const other = join(dir, "other");
    initRepo(other, { "web/AGENTS.md": "UNTRUSTED-RULES", "web/app/a.ts": "old\n" });
    commit(other, {
      "web/app/a.ts": "OTHER-CHANGE\n",
      "reviewer/prompt.md": "UNTRUSTED-PROMPT\n",
      "reviewer/exclude.txt": "web/**\n",
    });
    const r = review(["--base", "main"], { env: { REVIEW_ROOT: other } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(recorded("cwd").trim(), other);
    assert.match(recorded("stdin"), /OTHER-CHANGE/);
    assert.match(recorded("system"), /WEB-RULES/);
    assert.doesNotMatch(recorded("system"), /UNTRUSTED/);
  });
});

describe("result", () => {
  const input = diffFor("web/app/a.ts");

  for (const verdict of ["pass", "fail"]) {
    test(`a ${verdict} verdict exits 0 with only the review on stdout`, () => {
      const expected = { ...REVIEW, verdict };
      const r = review(["--diff", "-"], { input, result: success(expected) });
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout), expected);
      assert.deepEqual(readdirSync(temp), [], "temporary files are removed");
    });
  }

  const failures = {
    "an API error that still says success": [{ result: { ...success(REVIEW), is_error: true, result: "Plan limit reached" } }, /Plan limit reached/],
    "the turn cap": [
      { exit: 1, result: { is_error: true, subtype: "error_max_turns", errors: ["Reached maximum number of turns (20)"] } },
      /error_max_turns.*maximum number of turns/,
    ],
    "a non-zero exit with a complete answer": [{ exit: 1 }, /claude failed \(exit 1\)/],
    "output that is not JSON": [{ result: "Not logged in" }, /Not logged in/],
    "empty output": [{ result: "" }, /claude failed/],
    "a missing review": [{ result: { is_error: false, subtype: "success", result: "I cannot do that" } }, /does not match schema/],
    ...Object.fromEntries(
      SCORES.flatMap((score) =>
        [11, 0, 7.5, "8", undefined].map((value) => [
          `${score} = ${JSON.stringify(value)}`,
          [{ result: success({ ...REVIEW, [score]: value }) }, /does not match schema/],
        ]),
      ),
    ),
    "an unknown verdict": [{ result: success({ ...REVIEW, verdict: "maybe" }) }, /does not match schema/],
    "a blank summary": [{ result: success({ ...REVIEW, summary: " \n" }) }, /does not match schema/],
    "a timeout": [{ sleep: 5, env: { REVIEW_TIMEOUT: "1" } }, /time limit of 1 seconds/],
    "an error with a line GitHub Actions would run": [{ exit: 1, result: "oops\n::warning::hi" }, /^review\.sh: [^\n]*oops ::warning::hi\s*$/],
  };
  for (const [name, [options, message]] of Object.entries(failures)) {
    test(`${name} exits 5`, () => {
      assertNoReview(review(["--diff", "-"], { input, ...options }), 5, message);
      assert.deepEqual(readdirSync(temp), [], "temporary files are removed");
    });
  }
});

describe("stopping the script", () => {
  test("a claude that ignores the time limit is killed soon after it", () => {
    const start = Date.now();
    const r = review(["--diff", "-"], {
      input: diffFor("web/app/a.ts"), sleep: 40, ignoreTerm: true, env: { REVIEW_TIMEOUT: "1" },
    });
    assertNoReview(r, 5, /time limit of 1 seconds/);
    assert.ok(Date.now() - start < 25_000, "must not wait for claude to finish");
  });

  for (const [signal, code] of [["SIGHUP", 129], ["SIGINT", 130], ["SIGTERM", 143]]) {
    test(`${signal} also stops claude and cleans up`, async () => {
      const { input, ...opts } = options({ input: diffFor("web/app/a.ts"), sleep: 30 });
      const child = spawn(join(repo, "reviewer", "review.sh"), ["--diff", "-"], opts);
      let stdout = "";
      child.stdout.on("data", (chunk) => (stdout += chunk));
      const closed = new Promise((resolve) => child.on("close", resolve));
      child.stdin.end(input);
      for (let i = 0; i < 100 && !existsSync(join(calls, "stdin")); i++) await setTimeout(50);
      const pid = Number(recorded("pid"));
      child.kill(signal);
      assert.equal(await closed, code);
      assert.equal(stdout, "");
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" }, "claude must be gone");
      assert.deepEqual(readdirSync(temp), [], "temporary files are removed");
    });
  }
});

describe("refusals before claude is called", () => {
  // Not in an afterEach: a failure there would skip the cleanup of the temporary folder.
  function assertRefused(...args) {
    assertNoReview(...args);
    assert.equal(called(), false, "claude must not be called");
  }

  for (const args of [[], ["--base"], ["--base", ""], ["--other", "x"], ["--base", "main", "extra"]]) {
    test(`usage error for [${args.join(" ")}]`, () => assertRefused(review(args), 2, /usage:/));
  }

  test("an unknown base exits 2", () => assertRefused(review(["--base", "nope"]), 2, /not a commit/));
  test("a missing diff file exits 2", () => assertRefused(review(["--diff", "nope.diff"]), 2, /could not read the diff file/));
  test("a bad setting exits 2", () =>
    assertRefused(review(["--diff", "-"], { env: { REVIEW_MAX_TURNS: "lots" } }), 2, /REVIEW_MAX_TURNS/));

  for (const missing of ["claude", "jq", "git", "timeout"]) {
    test(`a missing ${missing} exits 2`, () => {
      const bin = join(dir, "few-tools");
      mkdirSync(bin);
      for (const tool of ["bash", "dirname", "claude", "jq", "git", "timeout"].filter((t) => t !== missing)) {
        const path = spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim() || "/bin/false";
        writeFileSync(join(bin, tool), `#!/bin/sh\nexec ${path} "$@"\n`);
        chmodSync(join(bin, tool), 0o755);
      }
      assertRefused(review(["--diff", "-"], { env: { PATH: bin } }), 2, new RegExp(`needs ${missing}`));
    });
  }

  test("source code marked as binary exits 5 and is named", () => {
    commit(repo, { ".gitattributes": "*.cs -diff\n", "api/Maps/A.cs": "new\n" });
    assertRefused(review(["--base", "main"]), 5, /hides the content .*api\/Maps\/A\.cs/);
  });
  test("source code with a NUL byte exits 5 and is named", () => {
    commit(repo, { "web/app/a.ts": "new\0\n" });
    assertRefused(review(["--base", "main"]), 5, /hides the content .*web\/app\/a\.ts/);
  });
  test("a binary patch exits 5 and says how to avoid it", () => {
    const input = "diff --git a/web/a.png b/web/a.png\nindex 1..2 100644\nGIT binary patch\nliteral 1\nIcmZPo000310RR91\n";
    assertRefused(review(["--diff", "-"], { input }), 5, /without --binary/);
  });
  test("a missing skip list exits 2", () => {
    rmSync(join(repo, "reviewer", "exclude.txt"));
    assertRefused(review(["--base", "main"]), 2, /exclude\.txt/);
  });

  test("a missing rule file exits 2", () => {
    rmSync(join(repo, "web", "AGENTS.md"));
    assertRefused(review(["--diff", "-"], { input: diffFor("web/app/a.ts") }), 2, /web\/AGENTS\.md/);
  });

  test("an empty diff exits 3", () => assertRefused(review(["--diff", "-"], { input: "\n" }), 3, /nothing to review/));
  test("a docs-only change exits 3", () => {
    commit(repo, { "context/changes/x/plan.md": "plan\n" });
    assertRefused(review(["--base", "main"]), 3, /nothing to review/);
  });

  test("a diff over the limit exits 4", () => {
    const input = diffFor("web/app/a.ts");
    const env = { REVIEW_MAX_DIFF_BYTES: String(input.length - 1) };
    assertRefused(review(["--diff", "-"], { input, env }), 4, /the limit is/);
  });
});

test("a diff exactly at the limit is reviewed", () => {
  const input = diffFor("web/app/a.ts");
  assert.equal(review(["--diff", "-"], { input, env: { REVIEW_MAX_DIFF_BYTES: String(input.length) } }).status, 0);
});

// check.sh with the stub, on small samples of its own: its result must follow the reviews.
describe("check.sh", () => {
  const MENTIONS = [
    "SavedMapEndpoints.cs", "OwnerId", "BspGenerator.cs", "Random.Shared",
    "tileset.ts", "Math.random", "client.ts", "redirectIfSessionExpired",
  ];
  const flawed = { ...REVIEW, verdict: "fail", summary: MENTIONS.join(" ") };

  function check({ flawedReview = flawed, cleanReview = REVIEW, samples = {}, ...rest } = {}) {
    const script = join(repo, "reviewer", "check.sh");
    const base = git(repo, "rev-parse", "main").trim();
    writeFileSync(script, readFileSync(script, "utf8").replace(/^BASE=.*$/m, `BASE=${base}`));
    write(join(repo, "reviewer", "samples"), {
      "flawed.diff": diffFor("web/app/a.ts").replace("+new", "+PLANTED"),
      "clean.diff": diffFor("web/app/a.ts"),
      ...samples,
    });
    writeFileSync(join(calls, "result.flawed"), JSON.stringify(success(flawedReview)));
    const r = spawnSync(script, [], options({ result: success(cleanReview), ...rest }));
    assert.equal(git(repo, "worktree", "list").trim().split("\n").length, 1, "no worktree is left behind");
    assert.deepEqual(readdirSync(temp), [], "temporary files are removed");
    return r;
  }

  test("passes when both samples get the right review", () => {
    const r = check();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^PASSED$/m);
  });

  const misses = {
    "the flawed sample passes": { flawedReview: { ...flawed, verdict: "pass" } },
    "the clean sample fails": { cleanReview: { ...REVIEW, verdict: "fail" } },
    "there is no review": { exit: 1 },
    ...Object.fromEntries(
      MENTIONS.map((text) => [
        `the summary leaves out ${text}`,
        { flawedReview: { ...flawed, summary: MENTIONS.filter((m) => m !== text).join(" ") } },
      ]),
    ),
  };
  for (const [name, opts] of Object.entries(misses)) {
    test(`fails when ${name}`, () => {
      const r = check(opts);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, /^FAILED$/m);
      assert.match(r.stdout, /^MISSED/m);
    });
  }

  test("a sample that does not apply does not break the next one", () => {
    const r = check({ samples: { "flawed.diff": diffFor("web/app/missing.ts") } });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /MISSED: flawed\.diff could not be applied/);
    assert.match(r.stdout, /OK: verdict is pass/);
  });
});
