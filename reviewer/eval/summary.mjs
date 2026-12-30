// Turns the results of a comparison into a Markdown table and picks the pipeline's model: the cheapest
// one with no misses, otherwise the one with the fewest misses, and the cheaper one on a tie.
//
//   node reviewer/eval/summary.mjs results/haiku.json results/sonnet.json results/opus.json
//
// The saved answers are graded again with checks.mjs, so a corrected check needs no new reviews.
// Exit codes: 0 a model was chosen, 1 the results are not complete or not comparable, so there is no choice, 2 wrong usage.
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
        finished: !response.output.noReview,
        conditions: response.metadata?.conditions ?? "unknown",
        cost: response.cost,
        durationMs: response.metadata?.durationMs,
        models: response.metadata?.models ?? [],
      })));
    }
    const costs = known(reviews.map((r) => r.cost));
    const times = known(reviews.map((r) => r.durationMs));
    const exact = [...new Set(reviews.flatMap((r) => r.models))].sort();
    // A review that ran out of time has no cost. A finished one without a cost means something is wrong.
    const unknown = reviews.filter((r) => r.finished && typeof r.cost !== "number").length;
    if (unknown > 0) problems.push(`${model} has ${unknown} finished reviews without a cost`);
    if (exact.length > 1) problems.push(`${model} was more than one exact model: ${exact.join(", ")}`);
    return {
      model,
      reviews,
      misses: reviews.flatMap((r) => r.checks.filter((c) => !c.pass).map((c) => `${model}, ${r.sample}: ${c.reason}`)),
      cost: costs.length ? average(costs) : undefined,
      costsKnown: costs.length,
      medianMs: times.length ? median(times) : undefined,
      longestMs: times.length ? Math.max(...times) : undefined,
      exact,
    };
  });
  const conditions = [...new Set(models.flatMap((m) => m.reviews.map((r) => r.conditions)))].sort();
  if (conditions.length > 1) problems.push(`the reviews were made under different conditions: ${conditions.join("; ")}`);
  const price = (m) => m.cost ?? Number.MAX_VALUE;
  const chosen = problems.length > 0 ? undefined
    : [...models].sort((a, b) => a.misses.length - b.misses.length || price(a) - price(b))[0].model;
  return { models, problems, conditions, chosen };
}

function found(reviews, sample) {
  const checks = reviews.filter((r) => r.sample === sample).flatMap((r) => r.checks.slice(1));
  return checks.length ? `${checks.filter((c) => c.pass).length} of ${checks.length}` : "no reviews";
}

export function toMarkdown({ models, problems, conditions, chosen }) {
  const planted = Object.keys(SAMPLES).filter((sample) => SAMPLES[sample].problems.length > 0);
  const header = ["Model", "Correct verdicts", ...planted.map((s) => `Problems found (${s})`), "Misses", "Time, median", "Time, longest", "Estimated cost per review", "Exact model"];
  const lines = models.map(({ model, reviews, misses, cost, costsKnown, medianMs, longestMs, exact }) => [
    `\`${model}\``,
    `${reviews.filter((r) => r.checks[0].pass).length} of ${reviews.length}`,
    ...planted.map((sample) => found(reviews, sample)),
    misses.length,
    medianMs === undefined ? "?" : seconds(medianMs),
    longestMs === undefined ? "?" : seconds(longestMs),
    cost === undefined ? "?" : `$${cost.toFixed(3)}${costsKnown < reviews.length ? ` (known for ${costsKnown} of ${reviews.length})` : ""}`,
    exact.join(", ") || "?",
  ]);
  const table = [header, header.map(() => "---"), ...lines].map((cells) => `| ${cells.join(" | ")} |`).join("\n");
  const misses = models.flatMap((m) => m.misses);
  return [
    table,
    `Conditions: ${conditions.join("; ") || "none"}`,
    misses.length ? `Misses:\n\n${misses.map((miss) => `- ${miss}`).join("\n")}` : "No misses.",
    chosen ? `Chosen model: \`${chosen}\`` : `No model chosen, the results are not complete or not comparable:\n\n${problems.map((p) => `- ${p}`).join("\n")}`,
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
