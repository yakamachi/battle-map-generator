// promptfoo provider: reviews one sample with one model through reviewer/review.sh, the script the
// pipeline runs. The prompt is the name of the sample.
//
// The answer is one of three things:
//   the review            exit code 0
//   { noReview: reason }  the model ran out of time or turns, or gave an invalid answer: a miss
//   an error              everything else, such as the plan limit: says nothing about the model, run it again
import { execFile, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { SAMPLES } from "./checks.mjs";

const run = promisify(execFile);
const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
// The commit the samples were written for. The reviewer opens the changed files, so each sample is
// applied in a worktree at this commit.
const BASE = "1e6340fd2e52527e9b84b3a6b077e214d9e38c22";
// How Claude Code reports that the model itself did not finish.
const MODEL_GAVE_UP = ["error_max_turns", "error_max_structured_output_retries"];

// git worktree add and remove write to the same repository, so they take turns.
let queue = Promise.resolve();
function inTurn(task) {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

// Stopping promptfoo skips the normal cleanup.
const open = new Map();
process.on("exit", () => {
  for (const [dir, repo] of open) {
    try {
      execFileSync("git", ["-C", repo, "worktree", "remove", "--force", join(dir, "tree")], { stdio: "ignore" });
    } catch (error) {
      console.error(`Could not remove the worktree ${join(dir, "tree")}: ${error.message}`);
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

function review(repo, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(join(repo, "reviewer", "review.sh"), args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (text) => (stdout += text));
    child.stderr.setEncoding("utf8").on("data", (text) => (stderr += text));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr: stderr.trim() }));
  });
}

// Claude's full answer. Empty or cut off when it was stopped at the time limit.
function readAnswer(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

function usage(answer) {
  const { usage: tokens, total_cost_usd: cost, duration_ms: durationMs, modelUsage } = answer ?? {};
  const prompt = (tokens?.input_tokens ?? 0) + (tokens?.cache_creation_input_tokens ?? 0) + (tokens?.cache_read_input_tokens ?? 0);
  const completion = tokens?.output_tokens ?? 0;
  return {
    cost,
    tokenUsage: { prompt, completion, total: prompt + completion },
    metadata: { durationMs, models: Object.keys(modelUsage ?? {}) },
  };
}

export default class ReviewProvider {
  // repo and base are only for the tests.
  constructor({ config = {} } = {}) {
    if (!config.model) throw new Error("The provider needs config.model.");
    this.model = config.model;
    this.repo = config.repo ?? REPO;
    this.base = config.base ?? BASE;
  }

  id() {
    return `review.sh:${this.model}`;
  }

  async callApi(sample) {
    if (!SAMPLES[sample]) return { error: `Unknown sample: ${sample}` };
    const diff = join(this.repo, "reviewer", "samples", `${sample}.diff`);
    const dir = mkdtempSync(join(tmpdir(), "reviewer-eval-"));
    const tree = join(dir, "tree");
    try {
      await inTurn(async () => {
        await run("git", ["-C", this.repo, "worktree", "add", "--quiet", "--detach", tree, this.base]);
        open.set(dir, this.repo);
      });
      await run("git", ["-C", tree, "apply", diff]);

      const answerFile = join(dir, "answer.json");
      const { code, stdout, stderr } = await review(this.repo, ["--diff", diff], {
        ...process.env,
        REVIEW_ROOT: tree,
        REVIEW_MODEL: this.model,
        REVIEW_RESULT_FILE: answerFile,
        PR_TITLE: SAMPLES[sample].title,
        PR_BODY: "",
      });
      const answer = readAnswer(answerFile);
      if (code === 0) return { output: JSON.parse(stdout), ...usage(answer) };

      const reason = stderr || `review.sh ended with exit code ${code}`;
      const isMiss = code === 5 &&
        (/no review: (stopped at the time limit|claude's answer does not match)/.test(stderr) ||
          MODEL_GAVE_UP.includes(answer?.subtype));
      return isMiss ? { output: { noReview: reason }, ...usage(answer) } : { error: reason };
    } catch (error) {
      return { error: `${sample} could not be reviewed: ${error.stderr || error.message}` };
    } finally {
      if (open.has(dir)) {
        await inTurn(() => run("git", ["-C", this.repo, "worktree", "remove", "--force", tree]));
        open.delete(dir);
      }
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
