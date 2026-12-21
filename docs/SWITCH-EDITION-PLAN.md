# Switch Edition: whole-game accessibility plan

Status: planning baseline, not a claim of complete or certified switch access.

The coverage audit is [SWITCH-AUDIT.md](SWITCH-AUDIT.md) and the work it leads to is [SWITCH-IMPLEMENTATION-PLAN.md](SWITCH-IMPLEMENTATION-PLAN.md).

## Product decisions

- Support one-switch automatic scanning and two-switch next/select, plus optional keyboard and pointer input.
- Use speech throughout for focused actions, relevant state, confirmations, and alerts. Speech is user-configurable; no essential information is audio-only.
- Preserve the original rules and legal actions. Simplified workflows may be offered as optional shortcuts, never as the only route.
- Make Switch Edition opt-in and leave standard OpenCiv2 play unchanged.

## Design contract

1. Every task that can be completed in the original game must have a switch-accessible path, including launch/setup, gameplay, dialogs, save/load, settings, multiplayer, and recovery.
2. Never require precise coordinates, a timed reaction, a sustained hold, or a sequence of simultaneous inputs.
3. Scanning is deterministic: stable item order, visible focus, adjustable interval, neutral entry, pause/resume, parking, repeat filtering, and safe resumption after context changes.
4. The spoken description and visible choice must identify the same action. Announce consequential effects before commit and provide confirmation or cancellation where feasible.
5. Context is explicit: active unit/city, location, resources, current phase, pending decision, and whether the game is waiting or processing.
6. Every command is validated against current engine state and a generation token. Stale, illegal, or duplicate requests fail safely and explain how to recover.
7. No information is conveyed by colour alone. Respect text sizing, contrast, reduced motion, and usable layout at supported viewport sizes.
8. Browser and hub integrations validate message origin/source, pause parent scanning while the game owns input, and restore focus on exit.

## Functional coverage inventory

| Area | Required switch path | Acceptance evidence |
| --- | --- | --- |
| First launch and setup | Start/continue, setup choices, difficulty/world/tribe, name entry, scenario and confirmation screens | End-to-end new-game and continue flows using switches only |
| Main menu and native dialogs | Discover all options, read message text, choose, cancel/back | Dialog inventory and flow test for every dialog family |
| Unit turns | Inspect unit and terrain; move/attack by legal direction; wait/fortify/skip; found city; resolve combat and movement results | Real-engine action tests; no canvas-coordinate commands |
| City management | Navigate cities, inspect production/resources, change production, name/edit text where allowed | Complete city workflows; announce changed values and retained production |
| Empire management | Advisors/reports, taxes/science/luxury, research, diplomacy, trade, government and end turn | Each accessible action validated against actual engine command semantics |
| World and map | Explore accessible tiles, identify units/cities/terrain, navigate without requiring map precision | Switchable map browse/inspect and contextual commands |
| Save, load, recovery | Save/load, overwrite confirmation, backup/export/import where supported, recover from interrupted interaction | Round-trip persistence and focus/scanner recovery tests |
| Settings and tutorial | Scan mode/timing, speech, voice/rate/volume, parking, contrast/text size, help, practice | Preference persistence, hub inheritance, keyboard and screen-reader audit |
| Multiplayer and setup errors | Connection choices, status/errors, waiting/leave/rejoin | Network state narration and switch-only cancellation/recovery |
| Browser/platform shell | Enter/exit, focus restoration, pause scanning on hidden/background, resize/zoom | Browser tests across keyboard-only and one/two-switch mappings |

## Next feature: actual-map navigator

The switch map uses a 5-by-5 semantic terrain neighbourhood around a logical focus, while the actual full map remains rendered by the game engine. Keep that local preview for spoken inspection, and add a distinct browse mode that pans the engine viewport without moving a unit:

1. **Overview:** keep the engine's real map visible in its normal game viewport. The switch overlay supplies map focus and instructions; it does not replace the map with a duplicate drawing.
2. **Browse:** move a logical focus independently of the active unit. Direction choices pan the engine viewport to a known adjacent tile; map wrapping and edges are resolved by engine topology. Preserve focus when returning from inspection.
3. **Inspect:** announce coordinates and discovered terrain in a semantic panel. Never reveal terrain that has not been discovered. More detailed city/unit/improvement identities can be added only after their fog-of-war semantics are audited.
4. **Act:** keep unit orders separate from browsing. Selecting a destination for an order must explicitly preview the intended unit/order and use the engine's normal legal-action path; map focus itself is never a move command.
5. **Return:** provide Back to command council and Center map on active unit. The user must not lose focus or accidentally move/end a turn when leaving browse mode.

### Map data contract

- Audit the engine's map dimensions, coordinate topology, terrain/improvement flags, city/unit occupancy, and the distinction between never-seen, explored-but-hidden, and currently-visible tiles before exposing data.
- Publish immutable map snapshots at safe game-loop boundaries. Include only information the active player is entitled to know. Use a map revision/generation token; reject actions based on an old revision.
- Prefer a compact tile array or viewport/region request processed at a safe engine boundary over thousands of synchronous DOM-to-WASM reads. No arbitrary WASM re-entry from browser event handlers.
- Preserve Civ II's map geometry and wrap/edge rules. Make cursor movement and neighbor selection use engine topology rather than assumed rectangular pixel adjacency.
- Keep current legal movement sourced from engine rules; do not guess legality based solely on terrain, distance, or the displayed map.

### Map acceptance tests

- Verify each browse focus request pans the engine viewport to the same coordinate shown in the overlay, with no unit movement or other game-state mutation.
- Verify fog-of-war on discovered, hidden, and never-seen tiles; hidden terrain must not appear among navigation choices.
- Test focus browsing independently from unit movement, including edges, horizontal map wrapping where enabled, zoom, resize, and returning to the active unit.
- Verify an order preview and confirmation do not mutate state; only the confirmed engine command does. Test stale revision, illegal destination, cancellation, and duplicate input.
- Complete a map task with one-switch scanning and two-switch navigation, at small and large windows, with speech both enabled and disabled.

## Implementation architecture

- Keep the native engine authoritative. Extend the semantic bridge with immutable snapshots at safe game-loop boundaries and validated commands queued through the existing input path. Do not call arbitrary WASM functions or re-enter the engine from DOM callbacks.
- Replace ad hoc screen-specific reads with a documented snapshot schema: game phase, active player/turn, active unit/city, available legal actions, dialog stack, map inspection context, and state generation.
- Build a reusable semantic action registry: stable IDs, concise visual label, spoken label/details, category, legal-state predicate, confirmation policy, and command encoder.
- Treat native dialogs as a stack of semantic choices; expose the complete text and stable choice IDs, and route selection back to the engine's expected dialog poll.
- Build consistent accessible views for map, unit, city, empire, reports, diplomacy, research, economy, save/load, setup, and errors. Maintain visible game context while the scan menu changes.
- Add optional action shortcuts (for example, “finish ready units”) only when effects are previewed and cancellation/review remains available.

## Delivery gates

### Gate A — Audit and inventory

Map every native dialog/action path and document its engine command, phase, side effects, undo/confirmation needs, and current test coverage. Establish a baseline without original commercial assets.

### Gate B — Interaction foundation

Define snapshot/action schemas; harden stale-state rejection, scanner transitions, speech cancellation/wait, pause/resume, focus ownership, and error recovery. Unit tests for all state transitions.

### Gate C — Core play

Complete launch/setup, unit orders, map inspection, city/empire management, research/economy, and end-turn workflows. Browser tests must verify real before/after engine state, not only DOM labels.

### Gate D — Long-tail coverage

Handle every remaining dialog, advisor, diplomacy/trade, text entry, saving/loading, network and error flow. Add a documented exception only where the original game itself offers no reachable action.

### Gate E — Access validation

Test at small/large windows, zoom and text scaling, and reduced motion; run keyboard and browser accessibility audits; then test with real one- and two-switch hardware and people who use switch access. No release claim based solely on keyboard-event emulation.

## Current repository baseline

The current branch has an experimental `?switch=1` browser overlay and a partial host bridge (`src/web/host.js`) exposing selected unit, tile, city, empire, production, research, battle and dialog data. The overlay already handles several common workflows. This is not yet proof of complete coverage: the inventory above must be checked against all engine screens and command paths. The recent visual patch improves some presentation and scanner tests but does not implement this plan by itself.
