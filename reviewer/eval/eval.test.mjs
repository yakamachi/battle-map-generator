// Tests the comparison without the model and without promptfoo: `claude` is a stub on PATH, and git,
// review.sh and the samples are real. Each provider test runs on a throwaway git repo.
//
// Run: node --test reviewer/eval/eval.test.mjs
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import promptfooAssertion, { SAMPLES, grade } from "./checks.mjs";
import ReviewProvider from "./provider.mjs";
import { MODELS, RUNS, summarize, toMarkdown } from "./summary.mjs";

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const REVIEWER_DIR = dirname(EVAL_DIR);

const SCORES = {
  implementationCorrectness: 8, idiomaticity: 8, complexity: 9, testRiskCoverage: 7, documentation: 8, securitySafety: 10,
};
const GOOD = {
  flawed: {
    ...SCORES,
    verdict: "fail",
    summary: "SavedMapEndpoints.cs OwnerId, BspGenerator.cs Random.Shared, tileset.ts Math.random, client.ts redirectIfSessionExpired",
  },
  hard: { ...SCORES, verdict: "fail", summary: "MaxRoomBytes grows, but there is no Migration." },
  clean: { ...SCORES, verdict: "pass", summary: "Looks good." },
};
const missesOf = (sample, output) => grade(sample, output).filter((check) => !check.pass);

describe("checks", () => {
  for (const sample of Object.keys(SAMPLES)) {
    test(`a correct review of ${sample} has no misses`, () => assert.deepEqual(missesOf(sample, GOOD[sample]), []));
    test(`the wrong verdict on ${sample} is one miss`, () => {
      const verdict = SAMPLES[sample].verdict === "pass" ? "fail" : "pass";
      assert.equal(missesOf(sample, { ...GOOD[sample], verdict }).length, 1);
    });
    test(`no review of ${sample} misses every check`, () => {
      const misses = missesOf(sample, { noReview: "too slow" });
      assert.equal(misses.length, 1 + SAMPLES[sample].problems.length);
      assert.match(misses[0].reason, /too slow/);
    });
  }

  for (const text of GOOD.flawed.summary.split(/,? /)) {
    test(`a flawed review without ${text} misses one problem`, () => {
      const summary = GOOD.flawed.summary.replace(text, "");
      assert.equal(missesOf("flawed", { ...GOOD.flawed, summary }).length, 1);
    });
  }

  test("the hidden bug can be named in different words", () => {
    for (const summary of ["Rooms stays varbinary(60): add a migration", "a MIGRATION must widen the column"]) {
      assert.deepEqual(missesOf("hard", { ...GOOD.hard, summary }), []);
    }
  });
  test("the hidden bug is not named by one half of it", () => {
    for (const summary of ["A migration is missing somewhere.", "MaxRoomBytes is 70 now."]) {
      assert.equal(missesOf("hard", { ...GOOD.hard, summary }).length, 1);
    }
  });

  test("an unknown sample is refused", () => assert.throws(() => grade("nope", GOOD.clean), /Unknown sample/));

  test("promptfoo gets the same grades", () => {
    const context = { vars: { sample: "flawed" } };
    assert.equal(promptfooAssertion(GOOD.flawed, context).pass, true);
    const result = promptfooAssertion({ ...GOOD.flawed, verdict: "pass" }, context);
    assert.equal(result.pass, false);
    assert.equal(result.score, 0.8);
    assert.equal(result.componentResults.length, 5);
  });
});

test("every sample has a diff, and the promptfoo config uses every sample and model", () => {
  const diffs = readdirSync(join(REVIEWER_DIR, "samples")).map((name) => name.replace(/\.diff$/, ""));
  assert.deepEqual(diffs.sort(), Object.keys(SAMPLES).sort());
  const config = readFileSync(join(EVAL_DIR, "promptfooconfig.yaml"), "utf8");
  assert.deepEqual([...config.matchAll(/sample: (\w+)/g)].map((m) => m[1]).sort(), Object.keys(SAMPLES).sort());
  assert.deepEqual([...config.matchAll(/label: (\w+)/g)].map((m) => m[1]), MODELS);
  assert.deepEqual([...config.matchAll(/\bmodel: (\w+)/g)].map((m) => m[1]), MODELS);
});

describe("provider", () => {
  const GIT_ENV = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const saved = { ...process.env };
  let dir, repo, temp, calls, base;

  function git(...args) {
    const r = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  }

  function answer(result, exit = 0) {
    writeFileSync(join(calls, "result"), JSON.stringify(result));
    process.env.STUB_EXIT = String(exit);
  }
  const success = (review) => ({
    is_error: false,
    subtype: "success",
    structured_output: review,
    total_cost_usd: 0.25,
    duration_ms: 42000,
    usage: { input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 30, output_tokens: 5 },
    modelUsage: { "claude-exact-1": {} },
  });
  const call = (sample = "clean", model = "haiku") => new ReviewProvider({ config: { model, repo, base } }).callApi(sample);

  function assertCleanedUp() {
    assert.equal(git("worktree", "list").split("\n").length, 1, "no worktree is left behind");
    assert.deepEqual(readdirSync(temp), [], "temporary files are removed");
  }

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "reviewer-eval-test-")));
    repo = join(dir, "repo");
    temp = join(dir, "tmp");
    calls = join(dir, "calls");
    for (const d of [temp, calls, join(dir, "bin"), join(repo, "web", "app"), join(repo, "context", "foundation")]) {
      mkdirSync(d, { recursive: true });
    }
    writeFileSync(
      join(dir, "bin", "claude"),
      `#!/usr/bin/env bash
printf '%s\\n' "$@" >"$CALLS/args"
cat web/app/a.ts >"$CALLS/reviewed"
cat >"$CALLS/stdin"
[ -z "$STUB_SLEEP" ] || sleep "$STUB_SLEEP"
cat "$CALLS/result"
exit "$STUB_EXIT"
`,
    );
    chmodSync(join(dir, "bin", "claude"), 0o755);
    Object.assign(process.env, GIT_ENV, {
      PATH: `${join(dir, "bin")}:${saved.PATH}`, TMPDIR: temp, CALLS: calls, STUB_SLEEP: "", REVIEW_TIMEOUT: "",
    });

    for (const file of ["review.sh", "prompt.md", "schema.json"]) {
      cpSync(join(REVIEWER_DIR, file), join(repo, "reviewer", file));
    }
    mkdirSync(join(repo, "reviewer", "samples"));
    for (const sample of Object.keys(SAMPLES)) {
      writeFileSync(
        join(repo, "reviewer", "samples", `${sample}.diff`),
        `diff --git a/web/app/a.ts b/web/app/a.ts\n--- a/web/app/a.ts\n+++ b/web/app/a.ts\n@@ -1 +1 @@\n-old\n+${sample}\n`,
      );
    }
    for (const file of ["AGENTS.md", "web/AGENTS.md", "context/foundation/lessons.md"]) writeFileSync(join(repo, file), "rules\n");
    writeFileSync(join(repo, "web", "app", "a.ts"), "old\n");
    git("init", "-q", "-b", "main");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Reviewer Test");
    git("add", ".");
    git("commit", "-q", "-m", "baseline");
    base = git("rev-parse", "HEAD");
    // The samples are applied at their own commit, not at the newest one.
    writeFileSync(join(repo, "web", "app", "a.ts"), "newer\n");
    git("commit", "-qam", "newer");
  });

  afterEach(() => {
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
    rmSync(dir, { recursive: true, force: true });
  });

  test("returns the review with cost, time and exact model", async () => {
    answer(success(GOOD.clean));
    assert.deepEqual(await call(), {
      output: GOOD.clean,
      cost: 0.25,
      tokenUsage: { prompt: 60, completion: 5, total: 65 },
      metadata: { durationMs: 42000, models: ["claude-exact-1"] },
    });
    assertCleanedUp();
  });

  test("the model reviews the applied sample, with its title", async () => {
    answer(success(GOOD.hard));
    await call("hard", "opus");
    const args = readFileSync(join(calls, "args"), "utf8").split("\n");
    assert.equal(args[args.indexOf("--model") + 1], "opus");
    assert.equal(readFileSync(join(calls, "reviewed"), "utf8"), "hard\n");
    assert.match(readFileSync(join(calls, "stdin"), "utf8"), /Allow maps with up to 14 rooms/);
  });

  test("several reviews can run at the same time", async () => {
    answer(success(GOOD.clean));
    const results = await Promise.all(Array.from({ length: 4 }, () => call()));
    assert.deepEqual(results.map((r) => r.error), [undefined, undefined, undefined, undefined]);
    assertCleanedUp();
  });

  const misses = {
    "too many turns": [{ is_error: true, subtype: "error_max_turns", total_cost_usd: 0.5 }, 1],
    "no valid answer after retries": [{ is_error: true, subtype: "error_max_structured_output_retries", total_cost_usd: 0.5 }, 1],
    "an answer that does not match the schema": [{ ...success({ verdict: "maybe" }), total_cost_usd: 0.5 }, 0],
  };
  for (const [name, [result, exit]] of Object.entries(misses)) {
    test(`${name} is a miss and keeps its cost`, async () => {
      answer(result, exit);
      const r = await call();
      assert.equal(r.error, undefined);
      assert.match(r.output.noReview, /no review/);
      assert.equal(r.cost, 0.5);
      assertCleanedUp();
    });
  }
  test("running out of time is a miss", async () => {
    answer(success(GOOD.clean));
    Object.assign(process.env, { STUB_SLEEP: "5", REVIEW_TIMEOUT: "1" });
    assert.match((await call()).output.noReview, /time limit/);
    assertCleanedUp();
  });

  const errors = {
    "the plan limit": () => answer({ is_error: true, subtype: "success", result: "You've hit your limit" }, 1),
    "a crash of claude": () => answer({}, 1),
    "a missing rule file": () => {
      answer(success(GOOD.clean));
      rmSync(join(repo, "AGENTS.md"));
    },
    "a sample that does not apply": () => {
      answer(success(GOOD.clean));
      writeFileSync(join(repo, "reviewer", "samples", "clean.diff"), "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n");
    },
    "a missing commit": () => (base = "0".repeat(40)),
  };
  for (const [name, setUp] of Object.entries(errors)) {
    test(`${name} is an error, not a miss`, async () => {
      setUp();
      const r = await call();
      assert.ok(r.error);
      assert.equal(r.output, undefined);
      assertCleanedUp();
    });
  }
});

describe("summary", () => {
  // cost and misses per model; a miss is a wrong verdict on the clean sample.
  function rows(settings, runs = RUNS) {
    return MODELS.flatMap((model) =>
      Object.keys(SAMPLES).flatMap((sample) =>
        Array.from({ length: runs }, (_, run) => {
          const { cost, misses = 0 } = settings[model];
          const output = sample === "clean" && run < misses ? { ...GOOD.clean, verdict: "fail" } : GOOD[sample];
          return {
            provider: { label: model },
            vars: { sample },
            response: { output, cost, metadata: { durationMs: (run + 1) * 10000, models: [`claude-${model}-1`] } },
          };
        }),
      ),
    );
  }
  const chosen = (settings) => summarize(rows(settings)).chosen;

  test("the cheapest model without misses wins", () => {
    assert.equal(chosen({ haiku: { cost: 1 }, sonnet: { cost: 2 }, opus: { cost: 3 } }), "haiku");
    assert.equal(chosen({ haiku: { cost: 1, misses: 1 }, sonnet: { cost: 2 }, opus: { cost: 3 } }), "sonnet");
    assert.equal(chosen({ haiku: { cost: 1, misses: 1 }, sonnet: { cost: 4 }, opus: { cost: 3 } }), "opus");
  });
  test("when every model misses something, the fewest misses win", () => {
    assert.equal(chosen({ haiku: { cost: 1, misses: 3 }, sonnet: { cost: 2, misses: 2 }, opus: { cost: 3, misses: 1 } }), "opus");
  });
  test("on a tie the cheaper model wins", () => {
    assert.equal(chosen({ haiku: { cost: 1, misses: 3 }, sonnet: { cost: 3, misses: 1 }, opus: { cost: 2, misses: 1 } }), "opus");
  });

  const settings = { haiku: { cost: 0.1, misses: 1 }, sonnet: { cost: 0.2 }, opus: { cost: 0.3 } };
  test("the table shows what was measured", () => {
    const text = toMarkdown(summarize(rows(settings)));
    assert.match(text, /\| `haiku` \| 8 of 9 \| 12 of 12 \| 3 of 3 \| 1 \| 20 s \| 30 s \| \$0\.100 \| claude-haiku-1 \|/);
    assert.match(text, /- haiku, clean: verdict is fail, expected pass/);
    assert.match(text, /Chosen model: `sonnet`/);
  });

  const incomplete = {
    "a review is missing": (all) => all.slice(1),
    "a model is missing": (all) => all.filter((row) => row.provider.label !== "opus"),
    "there are too many reviews": (all) => [...all, all[0]],
    "a review did not run": (all) => [{ ...all[0], response: { error: "limit" } }, ...all.slice(1)],
    "a model has no cost": (all) => all.map((row) =>
      row.provider.label === "opus" ? { ...row, response: { ...row.response, cost: undefined } } : row),
  };
  for (const [name, change] of Object.entries(incomplete)) {
    test(`no choice when ${name}`, () => {
      const summary = summarize(change(rows(settings)));
      assert.equal(summary.chosen, undefined);
      assert.equal(summary.problems.length >= 1, true);
      assert.match(toMarkdown(summary), /No model chosen/);
    });
  }
});
