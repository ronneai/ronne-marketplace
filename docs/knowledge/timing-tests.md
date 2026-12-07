# Unit and database tests on a busy machine

Two tests passed alone and failed in the pre-commit hook in December 2026, while the machine's load
average was between 50 and 100. The hook runs every package's tests at once, next to whatever else
the machine runs (a Docker VM, browsers), and CI's runners are shared too. A test that depends on
time fails there first.

## Keep heavy work out of a test's 5 seconds

The gzip-bomb case in `packages/core/src/pack/pack.test.ts` compressed 50 MB of zeros to build its
bomb, which ran past Vitest's 5-second limit under load. What it checks, decompression stopping at
the size limit, doesn't need a big bomb: it now uses 1 MB with small limits, which takes the same
code path.

- **Make the input as small as the check allows,** and lower the limits under test rather than
  growing the input to the default limits.
- Raise a test's timeout only when the work can't be made smaller, and say why next to it.

## Measure a timing more than once

`sign-up.db.test.ts` checks that sign-up takes as long for an address that already has an account as
for a new one, so the answer can't tell them apart. It compares medians of nine alternated rounds,
and a busy moment can still sway one measurement. It now measures up to three times and passes when
one measurement is within the bound.

- A real difference, such as skipping the password hash for an existing address, shows in every
  measurement, so retrying the measurement doesn't hide it.
- Alternate the cases being compared, compare medians, and give the whole test a timeout that
  covers every attempt.
- Never retry the whole test file (`retry` in Vitest): it hides real failures in the other tests.
