# Fast regression harness

`test-fast` is an isolated development gate. It launches one browser, one
server and one game page, then runs a sequence of high-value invariant checks
through the existing read-only debug API. It does not modify the existing
Playwright suites and it is not a replacement for `npm test` before a commit.

Run it from `tools/pixi-port` with:

```powershell
npm run test:fast
```

After source changes, use `npm run test:fast:build` to rebuild first. A plain
`test:fast` intentionally tests the already-built `dist/game.js`, which makes
repeated checks quick and makes stale-build mistakes visible in the command
sequence.

The fast gate is intended for repeated development iterations. It checks the
current build, world initialization, AI movement and blocking, Battle/
CombatPair creation, read-only formulas, equipment mapping, combat transaction
refusal and inventory invariants in one browser session. The full 114-test
regression remains the final submission gate.
