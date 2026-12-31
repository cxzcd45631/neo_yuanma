# Fast test gates

`test-fast` contains two different gates:

- `npm run test:fast` — the quick smoke gate. It launches one browser, one
  server and one game page, then runs the 5 high-value invariant checks through
  the existing read-only debug API. It is **not** a replacement for the full
  regression.
- `npm run test:full:fast` — the equivalent full regression gate. It discovers
  every `test/*.test.mjs` file (currently 58 files / 249 tests), shards them
  across 6 workers, and requires all 249 tests to pass with 0 skipped, 0
  failed, no duplicate or missing files, and no fixture errors. A mismatch or
  any failure returns a non-zero exit code.

Run from `tools/pixi-port`:

```powershell
npm run test:fast          # 5-check smoke gate against the existing dist/game.js
npm run test:fast:build    # rebuild, then run the smoke gate
npm run test:full:fast     # equivalent full regression, 6 workers, PNG cache enabled
npm run test:full:shard    # equivalent full regression, configurable workers
npm test                   # legacy full gate: node --test --test-concurrency=4 test/*.test.mjs
```

After source changes, use `npm run test:fast:build` or `npm run build` first.
A plain `test:fast` intentionally tests the already-built `dist/game.js`.

## Mandatory run protocol for agent/AI sessions (Capy device threads)

On Capy device threads, a thread that parks in `waiting` (for example after
`wait` on a background command) does not receive the operation-completed wake
event on this setup; only a person's message wakes it. Therefore **every
`npm test` / `npm run test:*` run (full, fast, sharded, category, or infra)
MUST use background execution plus in-turn polling** instead of `wait`:

1. Start the command in the background, redirect output to a log file and append
   the exit code:

   ```sh
   rm -f ~/.capy/work/npm-test.log
   cd tools/pixi-port && { npm run test:full:fast > ~/.capy/work/npm-test.log 2>&1; echo "EXIT=$?" >> ~/.capy/work/npm-test.log; }
   ```

2. In the **same turn**, poll the log with short commands (each must finish in
   under 60 seconds so it does not auto-yield into a background operation):

   ```sh
   sleep 10; grep -q '^EXIT=' ~/.capy/work/npm-test.log && echo DONE || echo RUNNING
   ```

   Repeat until `DONE`, then read the log summary and report the result and exit
   code to the user.

3. Do not call `wait` on the background operation and do not rely on the user
   sending a message to wake the thread. If one `execute` program's time limit
   is reached, split the polling across consecutive `execute` calls while the
   background job keeps writing to the same log.

Verified 2026-12-30: `npm run test:full:fast` run this way finished in 105.3s
(6 workers, test-only fast modes) and 214.2s before those optimizations, with
171/171 tests passed, 36 files, 0 failures, 0 skipped, exit code 0, without
ever entering `waiting`. After adding the stage-19 AI equipment suite, the same
gate passed 175/175 tests across 37 files in 109.4s. After adding the
stage-20 AI selection suite, the same gate passed 179/179 tests across 38 files
in 116.7s (and `npm run test:combat` passed 53/53 tests across 21 files in 55.2s).
After adding the stage-21 exchange suite, the same gate passed 185/185 tests across
39 files in 119.7s (and `npm run test:combat` passed 59/59 tests across 22 files in
56.1s). After adding the stage-22 special-conditions suite, the same gate passed
188/188 tests across 40 files in 124.0s (and `npm run test:combat` passed 62/62
tests across 23 files in 62.2s). After adding the stage-23 combat-response suite,
the same gate passed 191/191 tests across 41 files in 130.3s (and
`npm run test:combat` passed 65/65 tests across 24 files in 68.0s). After adding
the stage-24 round-loop suite, the same gate passed 194/194 tests across 42 files
in 151.8s (and `npm run test:combat` passed 68/68 tests across 25 files in 78.7s).
After adding the stage-25 death-audit detail suite, the same gate passed 197/197
tests across 43 files in 150.1s (and `npm run test:combat` passed 71/71 tests
across 26 files in 87.8s).
After adding the stage-26 AI-death suite, the same gate passed 202/202 tests
across 44 files in 153.6s (and `npm run test:combat` passed 76/76 tests across
27 files in 97.6s).
After adding the stage-27 player-death/GameOver suite, the same gate passed
207/207 tests across 45 files in 146.2s (and `npm run test:combat` passed 81/81
tests across 28 files in 85.7s).
After adding the stage-28 multi-AI suite, the same gate passed 213/213 tests
across 46 files in 152.0s (and `npm run test:combat` passed 87/87 tests across
29 files in 91.3s).
After adding the stage-29 battle UI suite, the same gate passed 217/217 tests
across 47 files in 165.7s.
After adding the stage-30 save/load suite, the same gate passed 221/221 tests
across 48 files in 160.0s (and `npm run test:combat` passed 95/95 tests across
31 files in 106.6s).

## Test-only fast modes

`newPage` installs two opt-in flags before page scripts run; production/plain
page loads never see them:

- `window.__PIXI_TEST_FAST_LOAD__ = true` (all suites except `stage1.test.mjs`):
  - `DataHandler.tick(true)` drains consecutive synchronous loader steps in one
    call, and a `setTimeout(0)` pump in `main.ts` drives the loader while
    `phase === 'loading'`, removing the one-step-per-animation-frame wait.
  - Non-menu images skip `fetch`/`createImageBitmap` verification; menu images
    still load normally. `stage1.test.mjs` is the only suite that asserts image
    loading counts/failures, and it keeps the original path.
  - `window.__neoPort.getState()` syncs `WorldScreen` before snapshotting, so
    `state(page)` returns immediately instead of waiting two animation frames.
  - Boot helpers in the test files no longer sleep a fixed 50 ms after clicks.
- `window.__PIXI_TEST_NO_RENDER__ = true` (all suites except `stage1`–`stage4`):
  removes `app.render` from the Pixi ticker so the ticker still runs all game
  logic and state sync without WebGL draws. `stage1`–`stage4` keep rendering
  because they assert painted canvas pixels through `toDataURL()`.
- Set `PIXI_TEST_LEGACY=1` to disable both flags and compare against the legacy
  paced loader/rendering.

Measured on the same machine: 4 workers went from 214.2s to 133.1s after the
flags, and with the refreshed `weights.json` 6 workers run the full suite in
105.3s (all 171 tests passing). `stage1.test.mjs` intentionally remains on the
legacy loader and renderer (about 37s of the 6-worker run).

## Full fast regression

`test-infra/run-shards.mjs` automatically discovers `test/*.test.mjs`, assigns
files to workers using historical per-file weights (`test-infra/weights.json`,
LPT balance), and verifies that every file runs exactly once. Each worker runs
one HTTP server on an ephemeral port and one Chromium browser launched with
`chromium.launchServer` (`test-infra/worker-fixture.mjs`). Each test file still
runs in its own `node --test <file>` subprocess and connects over CDP via
`test/helpers.mjs`; every test still creates a fresh `BrowserContext` through
`newPage`, and `pageerror` collection is unchanged. No page is reused between
tests. The existing PNG memory cache/packed transport is enabled by default for
the fast gate (`--no-cache-png` disables it); the legacy `npm test` path keeps
its original behavior. Worker stdout/stderr is saved to a temporary log directory together with
`summary.json`; by default only the compact summary is printed, and
`--verbose` streams the full `[wN]`-prefixed worker output.

The full fast runner reports files, workers, tests, passed, failed, skipped,
total duration, per-worker timings, and per-file timings. It defaults to
expecting 249 tests; override with `--expected-tests=N` only when intentionally
changing the suite.

## Categories

Category commands use the same worker fixture and sharding runner with
`test-infra/categories.json`:

| Command | Coverage |
|---|---|
| `npm run test:unit` | `http-security` + 5 pure Node suites (XML/GameData parsing, BattleMove/runtime formulas, CheckAttack/CheckTrip/retreat, combat transaction state machine/RNG rollback, creature equipment mapping/EquipBestWeapon read-only) — 6 files / 27 tests, no browser |
| `npm run test:combat` | `battle-stage` and all `combat-*` browser suites — 38 files / 118 tests |
| `npm run test:ai` | `creature-ai` — 1 file |
| `npm run test:world` | `stage2`–`stage9`, `inventory-invariants`, `http-security` |
| `npm run test:ui` | `stage1`–`stage9` real UI flows |

The union of all categories covers every file under `test/`. The original 147
tests remain unchanged; the 5 pure Node suites add 24 tests (171 total) and
directly import real TypeScript modules bundled by esbuild in
`test-infra/build-unit.mjs` (no production logic is copied into tests). The
legacy browser suites and their end-to-end coverage are retained.

## Fixture self-test

```powershell
npm run test:infra
```

`test-infra/fixture-selftest.mjs` verifies independent worker ports, PNG cache
endpoint/offset completeness, shared-browser context isolation and pageerror
capture, cached-vs-direct image byte equality, shared browser survival after a
child disconnects, and that one failing test does not pollute the next test in
a shared worker.

## State isolation and known limits

- Browser and server processes are reused per worker; `BrowserContext`/page is
  never reused because there is no reliable in-game reset API.
- Each file still initializes its own world through the existing real UI
  flows; `test-infra/world-fixture.mjs` page reuse is intentionally not used.
- The fast gate uses the existing `PIXI_CACHE_PNG=1` transport; `stage1`
  remains excluded from the packed fetch override so its per-request error
  injection still exercises individual requests.
- `newPage` installs a deterministic per-page PRNG seed (derived from the test
  file name and page sequence) before page scripts run. Tests that explicitly
  override `Math.random` still do so; this removes the pre-existing
  nondeterministic world-ground-layout flake in `stage9` without changing any
  assertion or production code.
- `test:fast` is only a 5-check smoke gate and never substitutes for the full
  gate. See `test-infra/BASELINE.md` for measured timings and comparison data.


After the stages 19–30 audit fixes (issues 01–05), `npm run test:full:fast` passed 238/238 tests across 54 files in 200.6s (6 workers, 0 failures, 0 skipped); `npm test` passed 238/238 in 268.1s; `npm run test:fast` passed 5/5 in 11.2s; `npm run test:infra` passed all fixture checks. `PIXI_TEST_LEGACY=1 node --test --test-concurrency=3` over the 11 real-render files (combat-ui, combat-response, combat-ai-death, combat-player-death, combat-save plus the six new suites `combat-natural-contact`, `combat-production-rng`, `combat-lethal-attacks`, `save-restore-exploration`, `save-restore-metadata`, `combat-end-to-end`) passed 38/38 in 146.5s.

After the stages 19–30 second-round audit fixes (R2-01–R2-05), the suite has 58 files / 249 tests; the four new files are `combat-r2-default-moves` (2), `combat-r2-contact` (6), `combat-r2-death` (2) and `save-restore-r2-validation` (1). Final measured results: `npm run test:full:fast` 249/249 (58 files, 0 failures, 0 skipped, ~214.9s); `npm test` 249/249 (294.6s); `npm run test:fast` 5/5 (6.2s).
