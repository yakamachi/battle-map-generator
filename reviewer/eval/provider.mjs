// promptfoo provider: reviews one sample with one model through reviewer/review.sh, the script the
// pipeline runs. The prompt is the name of the sample.
//
// The answer is one of three things:
//   the review            exit code 0
//   { noReview: reason }  the model ran out of time or turns, or gave an invalid answer: a miss
//   an error              everything else, such as the plan limit: says nothing about the model, run it again
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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

// When promptfoo is stopped, the normal cleanup does not run. Node also skips "exit" when a signal ends
// the process, so a closed terminal and a kill need their own handlers. promptfoo handles Ctrl-C itself.
const running = new Set();
const open = new Map();
function cleanUp() {
  // review.sh passes the signal on to claude, which would otherwise keep using the plan limit.
  for (const child of running) child.kill("SIGTERM");
  for (const [dir, repo] of open) {
    if (!existsSync(dir)) continue;
    try {
      execFileSync("git", ["-C", repo, "worktree", "remove", "--force", join(dir, "tree")], { stdio: "pipe" });
      rmSync(dir, { recursive: true, force: true });
    } catch (error) {
      console.error(`Could not clean up ${dir}:`, error);
    }
  }
  open.clear();
}
process.on("exit", cleanUp);
for (const [signal, code] of [["SIGHUP", 129], ["SIGTERM", 143]]) process.once(signal, () => process.exit(code));

function review(repo, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(join(repo, "reviewer", "review.sh"), args, { env, stdio: ["ignore", "pipe", "pipe"] });
    running.add(child);
    const started = performance.now();
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (text) => (stdout += text));
    child.stderr.setEncoding("utf8").on("data", (text) => (stderr += text));
    child.on("error", (error) => {
      running.delete(child);
      reject(error);
    });
    child.on("close", (code) => {
      running.delete(child);
      resolve({ code, stdout, stderr: stderr.trim(), elapsedMs: Math.round(performance.now() - started) });
    });
  });
}

// Claude's full answer. Empty or cut off when claude was stopped, which is only worth a message after a
// finished review: summary.mjs then refuses to choose, because the cost is missing.
function readAnswer(file, finished) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (finished) console.error("A finished review has no readable full answer, so its cost is unknown:", error);
    return undefined;
  }
}

function usage(answer, elapsedMs) {
  const { usage: tokens, total_cost_usd: cost, duration_ms: durationMs = elapsedMs, modelUsage } = answer ?? {};
  const prompt = (tokens?.input_tokens ?? 0) + (tokens?.cache_creation_input_tokens ?? 0) + (tokens?.cache_read_input_tokens ?? 0);
  const completion = tokens?.output_tokens ?? 0;
  return {
    cost,
    tokenUsage: { prompt, completion, total: prompt + completion },
    metadata: { durationMs, models: Object.keys(modelUsage ?? {}) },
  };
}

// Everything on our side that decides a review. summary.mjs compares only reviews made under the same
// conditions. checks.mjs is not part of it, apart from the titles: saved answers can be graded again.
const CONDITIONS = [
  "reviewer/review.sh", "reviewer/prompt.md", "reviewer/schema.json", "AGENTS.md", "api/AGENTS.md", "web/AGENTS.md",
  "context/foundation/lessons.md", ...Object.keys(SAMPLES).map((sample) => `reviewer/samples/${sample}.diff`),
];
async function conditions(repo, base) {
  const hash = createHash("sha256").update(base);
  for (const file of CONDITIONS) hash.update(`\0${file}\0`).update(readFileSync(join(repo, file)));
  for (const { title } of Object.values(SAMPLES)) hash.update(`\0${title}`);
  const { stdout } = await run("claude", ["--version"]);
  return `Claude Code ${stdout.trim().split(" ")[0]}, reviewer ${hash.digest("hex").slice(0, 12)}`;
}

export default class ReviewProvider {
  // repo, base and env are only for the tests.
  constructor({ config = {} } = {}) {
    if (!config.model) throw new Error("The provider needs config.model.");
    this.model = config.model;
    this.repo = config.repo ?? REPO;
    this.base = config.base ?? BASE;
    this.env = config.env ?? {};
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
      const madeWith = await conditions(this.repo, this.base);
      await inTurn(async () => {
        await run("git", ["-C", this.repo, "worktree", "add", "--quiet", "--detach", tree, this.base]);
        open.set(dir, this.repo);
      });
      await run("git", ["-C", tree, "apply", diff]);

      const answerFile = join(dir, "answer.json");
      const { code, stdout, stderr, elapsedMs } = await review(this.repo, ["--diff", diff], {
        ...process.env,
        // The defaults of review.sh, whatever the shell has set.
        REVIEW_MAX_DIFF_BYTES: "",
        REVIEW_MAX_TURNS: "",
        REVIEW_TIMEOUT: "",
        REVIEW_ROOT: tree,
        REVIEW_MODEL: this.model,
        REVIEW_RESULT_FILE: answerFile,
        PR_TITLE: SAMPLES[sample].title,
        PR_BODY: "",
        ...this.env,
      });
      const answer = readAnswer(answerFile, code === 0);
      const measured = usage(answer, elapsedMs);
      measured.metadata.conditions = madeWith;
      if (code === 0) return { output: JSON.parse(stdout), ...measured };

      const reason = stderr || `review.sh ended with exit code ${code}`;
      const isMiss = code === 5 &&
        (/no review: (stopped at the time limit|claude's answer does not match)/.test(stderr) ||
          MODEL_GAVE_UP.includes(answer?.subtype));
      return isMiss ? { output: { noReview: reason }, ...measured } : { error: reason };
    } catch (error) {
      return { error: `${sample} could not be reviewed: ${error.stderr || error.message}` };
    } finally {
      // A failed cleanup must not replace a finished review. What is left stays in `open` for the exit.
      try {
        if (open.has(dir)) await inTurn(() => run("git", ["-C", this.repo, "worktree", "remove", "--force", tree]));
        open.delete(dir);
        rmSync(dir, { recursive: true, force: true });
      } catch (error) {
        console.error(`Could not clean up ${dir}, trying again at the end:`, error);
      }
    }
  }
}
