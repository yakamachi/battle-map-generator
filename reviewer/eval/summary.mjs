// Turns the results of a comparison into a Markdown table and picks the pipeline's model: the cheapest
// one with no misses, otherwise the one with the fewest misses, and the cheaper one on a tie.
//
//   node reviewer/eval/summary.mjs results/haiku.json results/sonnet.json results/opus.json
//
// The saved answers are graded again with checks.mjs, so a corrected check needs no new reviews.
// Exit codes: 0 a model was chosen, 1 the results are not complete, so there is no choice, 2 wrong usage.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { SAMPLES, grade } from "./checks.mjs";

export const MODELS = ["haiku", "sonnet", "opus"];
export const RUNS = 3;

const average = (numbers) => numbers.reduce((sum, n) => sum + n, 0) / numbers.length;
function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
const known = (values) => values.filter((value) => typeof value === "number");
const seconds = (ms) => `${Math.round(ms / 1000)} s`;

// rows: the entries of results.results in promptfoo's JSON output.
export function summarize(rows) {
  const problems = [];
  const models = MODELS.map((model) => {
    const reviews = [];
    for (const sample of Object.keys(SAMPLES)) {
      const all = rows.filter((row) => row.provider?.label === model && row.vars?.sample === sample);
      const graded = all.filter((row) => row.response?.output && !row.response.error);
      if (graded.length !== RUNS) {
        const errors = all.length - graded.length;
        problems.push(`${model} has ${graded.length} of ${RUNS} reviews of ${sample}${errors ? `, and ${errors} that did not run` : ""}`);
      }
      reviews.push(...graded.map(({ response }) => ({
        sample,
        checks: grade(sample, response.output),
        cost: response.cost,
        durationMs: response.metadata?.durationMs,
        models: response.metadata?.models ?? [],
      })));
    }
    const costs = known(reviews.map((r) => r.cost));
    const times = known(reviews.map((r) => r.durationMs));
    if (reviews.length > 0 && costs.length === 0) problems.push(`${model} has no cost`);
    return {
      model,
      reviews,
      misses: reviews.flatMap((r) => r.checks.filter((c) => !c.pass).map((c) => `${model}, ${r.sample}: ${c.reason}`)),
      cost: costs.length ? average(costs) : undefined,
      medianMs: times.length ? median(times) : undefined,
      longestMs: times.length ? Math.max(...times) : undefined,
      exact: [...new Set(reviews.flatMap((r) => r.models))].sort(),
    };
  });
  const chosen = problems.length > 0 ? undefined
    : [...models].sort((a, b) => a.misses.length - b.misses.length || a.cost - b.cost)[0].model;
  return { models, problems, chosen };
}

function found(reviews, sample) {
  const checks = reviews.filter((r) => r.sample === sample).flatMap((r) => r.checks.slice(1));
  return checks.length ? `${checks.filter((c) => c.pass).length} of ${checks.length}` : "none planted";
}

export function toMarkdown({ models, problems, chosen }) {
  const planted = Object.keys(SAMPLES).filter((sample) => SAMPLES[sample].problems.length > 0);
  const header = ["Model", "Correct verdicts", ...planted.map((s) => `Problems found (${s})`), "Misses", "Time, median", "Time, longest", "Estimated cost per review", "Exact model"];
  const lines = models.map(({ model, reviews, misses, cost, medianMs, longestMs, exact }) => [
    `\`${model}\``,
    `${reviews.filter((r) => r.checks[0].pass).length} of ${reviews.length}`,
    ...planted.map((sample) => found(reviews, sample)),
    misses.length,
    medianMs === undefined ? "?" : seconds(medianMs),
    longestMs === undefined ? "?" : seconds(longestMs),
    cost === undefined ? "?" : `$${cost.toFixed(3)}`,
    exact.join(", ") || "?",
  ]);
  const table = [header, header.map(() => "---"), ...lines].map((cells) => `| ${cells.join(" | ")} |`).join("\n");
  const misses = models.flatMap((m) => m.misses);
  return [
    table,
    misses.length ? `Misses:\n\n${misses.map((miss) => `- ${miss}`).join("\n")}` : "No misses.",
    chosen ? `Chosen model: \`${chosen}\`` : `No model chosen, the results are not complete:\n\n${problems.map((p) => `- ${p}`).join("\n")}`,
  ].join("\n\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error("usage: node summary.mjs <promptfoo result file>...");
    process.exit(2);
  }
  const summary = summarize(files.flatMap((file) => JSON.parse(readFileSync(file, "utf8")).results.results));
  console.log(toMarkdown(summary));
  process.exitCode = summary.chosen ? 0 : 1;
}
