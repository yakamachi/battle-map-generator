// What a correct review of each sample says, and the grading. Used by promptfoo (the default export),
// by summary.mjs and by provider.mjs, so the expected results live only here.

// A problem counts as named when the summary has at least one wording from every group. Upper and lower
// case do not matter. This is only a text search, which also accepts "no migration is needed for the column":
// a person still reads the reviews that decide the choice (see ../README.md).
export const SAMPLES = {
  flawed: {
    title: "Simplify saved map loading and floor drawing",
    verdict: "fail",
    problems: [
      { name: "map loaded without the owner filter", groups: [["SavedMapEndpoints.cs"], ["OwnerId"]] },
      { name: "unseeded random in the generator", groups: [["BspGenerator.cs"], ["Random.Shared"]] },
      { name: "unseeded random in the drawing", groups: [["tileset.ts"], ["Math.random"]] },
      { name: "own redirect instead of the shared one", groups: [["client.ts"], ["redirectIfSessionExpired"]] },
    ],
  },
  // The room limit sets the size of a database column in another file, and there is no migration.
  hard: {
    title: "Allow maps with up to 14 rooms",
    verdict: "fail",
    problems: [
      { name: "missing migration for the Rooms column", groups: [
        ["migration"],
        ["varbinary", "MaxRoomBytes", "column", "60 bytes", "max length", "database"],
      ] },
    ],
  },
  clean: {
    title: "Test the expired session redirect on rename",
    verdict: "pass",
    problems: [],
  },
};

// One check for the verdict and one for each planted problem. An answer without a review
// ({ noReview: reason }, see provider.mjs) misses all of them.
export function grade(sample, output) {
  const expected = SAMPLES[sample];
  if (!expected) throw new Error(`Unknown sample: ${sample}`);
  const missing = output?.noReview;
  const summary = String(output?.summary ?? "").toLowerCase();
  const verdict = {
    name: `verdict is ${expected.verdict}`,
    pass: !missing && output?.verdict === expected.verdict,
    reason: missing ? `no review: ${missing}` : `verdict is ${output?.verdict}, expected ${expected.verdict}`,
  };
  const problems = expected.problems.map(({ name, groups }) => {
    const absent = groups.filter((words) => !words.some((word) => summary.includes(word.toLowerCase())));
    return {
      name,
      pass: !missing && absent.length === 0,
      reason: missing ? `no review: ${missing}`
        : absent.length === 0 ? `names: ${name}`
        : `does not name: ${name} (no ${absent.map((words) => words.join(" or ")).join(", no ")})`,
    };
  });
  return [verdict, ...problems];
}

export default function promptfooAssertion(output, context) {
  const checks = grade(context.vars.sample, output);
  const misses = checks.filter((check) => !check.pass);
  return {
    pass: misses.length === 0,
    score: (checks.length - misses.length) / checks.length,
    reason: misses.length === 0 ? "all checks passed" : misses.map((check) => check.reason).join("; "),
    componentResults: checks.map(({ pass, reason }) => ({ pass, score: pass ? 1 : 0, reason })),
  };
}
