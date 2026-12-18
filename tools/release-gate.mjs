// What must pass before tools/release.mjs builds a release. Kept apart from release.mjs so it can be tested
// without running anything that builds or publishes (tools/tests/unit/release-gate.test.mjs).

// The steps of "npm run check" (package.json), run one at a time so a failure names its step. The test keeps the
// two lists equal.
export const CHECK_STEPS = ['lint', 'size', 'types', 'test'];

// A reason the arguments are refused, or '' when they are fine.
export function argsProblem(args) {
  if (args.includes('--skip-tests') && !args.includes('--dry-run')) {
    return '--skip-tests works only with --dry-run. A real release always runs the checks (npm run check).';
  }
  return '';
}

// run(step) runs "npm run <step>" and returns its exit code. Stops at the first failing step.
export function runChecks(run) {
  for (const step of CHECK_STEPS) {
    const code = run(step);
    if (code !== 0) return { ok: false, step, error: `the checks failed at "npm run ${step}". Fix it, commit and release again.` };
  }
  return { ok: true };
}
