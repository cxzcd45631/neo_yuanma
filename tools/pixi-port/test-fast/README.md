# Fast test gates

`test-fast` contains two different gates:

- `npm run test:fast` — the quick smoke gate. It launches one browser, one
  server and one game page, then runs the 5 high-value invariant checks through
  the existing read-only debug API. It is **not** a replacement for the full
  regression.
- `npm run test:full:fast` — the equivalent full regression gate. It discovers
  every `test/*.test.mjs` file (currently 36 files / 171 tests), shards them
  across 4 workers, and requires all 171 tests to pass with 0 skipped, 0
  failed, no duplicate or missing files, and no fixture errors. A mismatch or
  any failure returns a non-zero exit code.

Run from `tools/pixi-port`:

```powershell
npm run test:fast          # 5-check smoke gate against the existing dist/game.js
npm run test:fast:build    # rebuild, then run the smoke gate
npm run test:full:fast     # equivalent full regression, 4 workers, PNG cache enabled
npm run test:full:shard    # equivalent full regression, configurable workers
npm test                   # legacy full gate: node --test --test-concurrency=4 test/*.test.mjs
```

After source changes, use `npm run test:fast:build` or `npm run build` first.
A plain `test:fast` intentionally tests the already-built `dist/game.js`.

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
its original behavior. Worker stdout/stderr is streamed with `[wN]` prefixes and
saved to a temporary log directory together with `summary.json`.

The full fast runner reports files, workers, tests, passed, failed, skipped,
total duration, per-worker timings, and per-file timings. It defaults to
expecting 171 tests; override with `--expected-tests=N` only when intentionally
changing the suite.

## Categories

Category commands use the same worker fixture and sharding runner with
`test-infra/categories.json`:

| Command | Coverage |
|---|---|
| `npm run test:unit` | `http-security` + 5 pure Node suites (XML/GameData parsing, BattleMove/runtime formulas, CheckAttack/CheckTrip/retreat, combat transaction state machine/RNG rollback, creature equipment mapping/EquipBestWeapon read-only) — 6 files / 27 tests, no browser |
| `npm run test:combat` | `battle-stage` and all `combat-*` browser suites — 19 files |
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
