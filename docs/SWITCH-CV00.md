# CV00 — Switch Edition feasibility

Upstream: https://github.com/openciv2/openciv2. Preserve MIT notices and third-party asset attribution. Never distribute original commercial game files or build with GAME=1.

## Architecture audit

- `tools/build_web.py` produces a static WASI/Asyncify WebAssembly build. `src/web/main.js` starts the game; `src/web/host.js` renders the canvas and queues native keyboard/pointer events. `src/host/host.h` defines the host boundary. `src/platform` contains the portable window system; `src/game` and `src/auto` contain game logic. Existing browser tests live in `src/web/test`.
- Native UI is not an HTML accessibility tree. Do not implement coordinate-based clicking as the final interface. Prefer semantic state snapshots at safe game-loop boundaries and context-validated action requests through the existing event queue; do not invoke arbitrary WASM functions during Asyncify suspension.
- Keep ordinary play unchanged. Switch UI is opt-in during experiments. Use the no-install assets only; audit individual third-party notices before public distribution.

## Build gate

Enable Actions on this fork if disabled. Run inherited CI (including standalone web start and parity). Configure Pages source as GitHub Actions; deploy only after main CI succeeds. Verify the fork's URL and clean-profile startup. The upstream Pages workflow already checks for original commercial files. No build or deployment is claimed until observed.

## Prototype gate

Expose a read-only snapshot with phase, active unit ID/type/location, remaining movement, legal actions and turn; use a generation token to reject stale selections. Start with a single unit movement and end-turn path, using actual engine state rather than a mock. Validate direction through the engine; do not infer legal actions solely from the canvas. Record before/after unit position and turn in an automated browser test.

## Accessibility gate

Use the hub's current accessibility.md as normative guidance (https://github.com/NARBEHOUSE/Benny-s-Accessibility-Hub-2.0). Verify one/two switch scanning, neutral entry, Space Brake, parking, speech wait, preference inheritance and no scrolling. No mandatory timed actions or sustained holds. Physical switch testing is a separate acceptance gate.

## Status

Fork and source audit complete. Independent build, semantic bridge, actual movement, turn completion and physical switch tests remain unverified. Do not represent this branch as a playable accessible edition.

## Baseline verification procedure

Fork owner reports Actions and Pages configured. A fresh PR commit triggers inherited CI; require the web job and all other CI jobs to pass. On merge, verify the main push CI and subsequent Pages workflow separately. Expected deployment path: https://southernadd-cmyk.github.io/civ2/ (not yet verified). If no checks appear, run CI manually from the Actions tab; do not interpret missing checks as success.
