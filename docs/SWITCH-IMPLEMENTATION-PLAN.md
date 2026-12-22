# Switch Edition: implementation plan

This plan builds on [SWITCH-AUDIT.md](SWITCH-AUDIT.md), the inventory of what the game offers and what a switch reaches today. It maps every part of the game to one switch control mechanism, then orders the work. The design contract in [SWITCH-EDITION-PLAN.md](SWITCH-EDITION-PLAN.md) still applies.

## 1. Principles

1. **Two inputs, everywhere.** Space moves the highlight to the next choice, or pauses automatic scanning. Enter selects. This holds for every game in the hub, and a hub setting may remap them later. Nothing needs a hold, a double press, a timed reaction or a precise position.
2. **The game's own actions, not copies.** The panel invokes the game's own menu commands and answers its own dialogs. It does not re-implement orders one command number at a time. That way every legal action comes with the game's own rules, confirmations and messages.
3. **Few presses for common things.** The most likely choice comes first, "repeat last" is offered where it helps, and long lists are grouped so that no target is more than a few steps away.
4. **One scanner, shared with the hub.** Use the hub's shared scanner (`NarbeScanManager` and `NarbeChoiceScan`, as Merlin does). It brings groups, Back with focus restored, parking, brake and speech waits. It replaces the panel's own `Scan` class, so settings and behaviour match the other games.
5. **Always a way out and a way to pause.** Every screen, including while the computer players move, offers the global menu: music, settings, help and exit.

## 2. Control mechanisms

Every interaction in the game maps to one of these seven patterns.

| Pattern | Used for | How it scans |
| --- | --- | --- |
| **P1 Choice list** | Menus, the game's dialogs, orders, reports with actions | One column of choices. A fixed number per page, with "More…" and "Back" in reserved slots so pages never split twice (fixes D1) |
| **P2 Confirm** | Anything costly or irreversible: disband, buy, revolution, declare war, nuclear attack, retire, load over a game, exit | The action, then "Confirm *what it does*" / "Cancel". Cancel is scanned first |
| **P3 Target on the map** (Merlin's selector) | Move, go to a tile, paradrop, airlift, browse, city worked tiles, pillage | Only legal targets. Up to 8 are scanned directly (for example the 8 neighbours), named by direction and contents. More than 8: row first, then column, with "Back to rows". The highlighted target is shown on the real map |
| **P4 Value stepper** | Tax, science and luxury rates; numbers; buy amounts shown before confirming | Current value read out, then "Raise by 10%", "Lower by 10%", "Done". Locks are toggle choices |
| **P5 Name picker** | City names, rename, leader and tribe names, save names | "Use *suggested name*" first. Then "Choose from list": the game's own name lists (`CITY.TXT`, tribe names), grouped alphabetically. A scanning keyboard (letter groups, then letters, then Space/Delete/Done) is a last resort |
| **P6 Report reader** | Advisors, Civilopedia, score, demographics, unit and city status | Read the summary, then each line as a choice. A line that leads somewhere (a city, an advance, a Civilopedia link) is selectable |
| **P7 Waiting** | AI turns, animations, loading, network waits | "Please wait" with the global menu: Pause scanning, Music on/off, Settings, Help |

**The global menu** is reached from a fixed last item on every screen ("Menu…") and holds:

- Music on/off
- Sound effects on/off
- Speech on/off
- Settings
- Help
- Save game
- Exit (with P2 confirmation)

Music on/off sets the game's own Music option (the `@GAMEOPTIONS` flag), stops or starts playback at once, and is saved.

## 3. Bridge architecture

Three engine-side mirrors replace the per-command bridge. Commands still go through the validated, generation-checked queue.

1. **Menu mirror.** Publish the game's menu bar as it stands: every menu, each item's label from `MENU.TXT`, its command id and whether it is enabled. The game already works out enabled states (`menu_update_states`, `menu_update_unit_orders`, `menu_update_settler_orders`, `window_menu.cpp:1278-1604`). The panel runs an item by queueing its id. The engine calls `menu_command(menu, cmd)` at the same safe poll point `switch_command` uses today. This covers every order, View, Kingdom, Advisors, World, Civilopedia and the Game menu in one mechanism, and keeps the game's rules and dialogs.
2. **Dialog mirror, completed.** Extend `Dialog::run_modal` mirroring to cover:
   - extra `@BUTTON` buttons, as choices after the options
   - checkbox dialogs, as toggle choices plus "Done" (this brings Game Options, so Music)
   - lists over 40 items, paged
   - listbox panes
   - edit fields, through P5
   - timed dialogs, with their timers suspended in switch mode
3. **Window mirror.** For the game's non-dialog windows (city window, tax rates, advisors, throne room, spaceship, Civilopedia), publish each window's controls and data as a P1/P4/P6 screen, and invoke the window's own button handlers (`city_button_buy`, `city_window_toggle_worked_tile`, the tax scrollbars' setters). Mouse-only actions get engine entry points that take a target instead of a click position.

In switch mode the game's own popups and windows stay hidden behind the panel (fixes D5). The panel is the one place decisions appear.

## 4. Mapping by area

| Area | Mechanism |
| --- | --- |
| Setup, main menu, scenarios, premade worlds | P1 via the dialog mirror; Custom and Random as extra buttons; names via P5 |
| Unit orders | Menu mirror's Orders menu, filtered to enabled items, most-used first: Move, Fortify/Sleep, Build (road, irrigate, mine…), Found city, Go to, then the rest |
| Move | P3 direct: the 8 neighbours, labelled "North-east — Grassland, enemy Warriors" |
| Go to a tile, paradrop | P3 row/column over the reachable or legal tiles (new engine entry points in place of the mouse drag and click) |
| Go to a city, airlift | P1 lists (the game's `@GOTO` and `@AIRLIFTSELECT` dialogs, mirrored) |
| Caravans, diplomats, spies, nuclear attack | The game's dialog chains after the move, mirrored; P2 for the irreversible ones |
| Stacks, activate unit | P1 of the units on the tile (`unit_stack_select_dialog`) |
| End turn | "End turn now" always on offer (Ctrl+N's `cmd_end_player_turn`), with P2 when units still have moves (fixes D8) |
| Map browse | P3 over visible tiles; inspect reads terrain, city, units and improvements the player is allowed to know |
| City screen | P1 of: Change production, Buy (P2 with cost), Worked tiles (P3 over the city radius), Specialists, Units here, Units supported, Sell improvement (P2), Rename (P5), Happy/Info, Next/Previous city |
| Tax rates | P4 for each rate, locks as toggles |
| Revolution, government | Kingdom menu then the game's dialogs; P2 before the revolution starts |
| Advisors, World reports, score | P6, with the game's buttons (Goal, Intelligence, Envoy, Supply and Demand, City List) as choices |
| Diplomacy with the AI | The game's dialog chains, mirrored, with the leader window's text read |
| Throne room, spaceship | P1 of the items or parts; P2 for launch |
| Civilopedia | P6: category, then entry, then links |
| Game options, graphics, city report options | Checkbox mirror: toggles plus Done |
| Save, load, retire, quit | Game menu; P5 names; P2 for retire, quit and load-over |
| Multiplayer | Later phase (section 6) |
| Cheat menu, scenario editors | Documented exception (section 6) |

## 5. Tutorial rewrite

The game's hints come from `data/native/text/TUTORIAL.TXT` (OpenCiv2's own text, 31 sections). They tell the player to press keys and use menus ("press 'b', or pick 'Build New City' in the ORDERS menu").

- Write **`data/native/text/switch/TUTORIAL.TXT`**, with the same section names and the same events. Every instruction names the panel's choices instead, for example: "To found it here, choose **Unit orders**, then **Found city**."
- The page installs it in place of `TUTORIAL.TXT` when `?switch=1`. The keyboard and mouse game keeps its own.
- `data/native/text/switch/phrases.json` words the key and mouse instructions of the other files (`GAME`, `PEDIA`, `DESCRIBE`, `LABELS`) as the panel's choices, phrase by phrase. `switch-unit.mjs` checks each phrase is still in its file and that every choice named in quotes exists. English only: a translation (`data/native/lang`) keeps its own wording.
- Audit `GAME.TXT` for other key and mouse instructions shown during play ("press Enter", "click") and give the switch edition its own wording for those sections the same way.
- Fold the panel's 7 lessons into the same voice. The interactive tutorial practises the patterns: a choice list, a confirmation, a map target, a stepper.
- Wording is written last for each area, once that area's panel labels are final, so the tutorial never names a choice that doesn't exist.

## 6. Phases

Each phase ships as its own PRs with browser tests that check real engine state, not only the panel's labels. A phase is done when its row in the audit is ✅.

| Phase | Content | Fixes |
| --- | --- | --- |
| **0. Foundations** | Single pager with reserved slots. Engine reports success or failure for every order. Clear stuck pending commands. Hide the game's popups in switch mode. P7 waiting screen with the global menu. Music on/off. Exit that leaves switch mode, with a P2 warning. Remove the dead 5×5 grid. | D1–D7, D9 |
| **1. Shared scanner** | Move to the hub's `NarbeScanManager`/`NarbeChoiceScan`; voice and pitch choices; hub settings inherited as today | D10 |
| **2. Menu mirror and unit orders** | Engine publishes the menu bar with enabled states; panel's Orders, View, Kingdom, Advisors, World and Game menus run `menu_command`; End turn now | D8 |
| **3. Dialog mirror completed** | Extra buttons, checkbox dialogs, long lists, listbox panes, suspended timers, P5 name picker | — |
| **4. Map targets** | P3 selector on the real map: move, browse with contents, go to a tile, paradrop, airlift | — |
| **5. Cities** | City screen as in section 4, including worked tiles and units | — |
| **6. Empire and world** | Tax stepper, revolution, advisors and reports (P6), diplomacy chains, throne room, spaceship, Civilopedia | — |
| **7. Tutorial** | Switch `TUTORIAL.TXT` and `GAME.TXT` wording; lessons for each pattern | — |
| **8. Validation** | Full games by switch only, automatic and manual scanning, speech on and off, small and portrait windows, the hub iframe; then sessions with switch users on real hardware | — |
| **Later** | Multiplayer (dialogs, waits, parley as P1 and P4, chat as P5). The cheat menu and scenario editors are documented exceptions: they are tools for building scenarios rather than play, and are mouse-heavy custom windows | — |

Phases 0 and 1 come first because everything else is built on them. Music on/off and the tutorial's most common hints (found a city, first production, first unit) can ship early in Phase 0 and be completed in Phase 7.

### Phase 8: what is checked, and what is left

- `src/web/test/switch-soak.mjs` plays the game with Space and Enter only: a seeded player wanders through every menu for a set time. On every screen it checks that there is a choice to make, that each choice is named, distinct and fully visible, that the highlighted choice is the one spoken, and that the game goes on. CI plays five games side by side: a desktop window, a phone upright with speech, automatic scanning, a small window in a frame as in the hub, and a small phone (360x640). `--seed=N` replays a wandering, though the game's own random events differ.
- Any window the game waits on has a way out: those without a screen of their own (the city view, films, the end of the game) offer Continue. The words in those pictures are read out, and a caption the game would show for a few seconds waits for Continue instead.
- Not covered by the soak: revolution, disbanding, saving and loading (`switch-browser.mjs` saves and loads), and a whole game to its end.
- In the Switch Game Hub each player has their own saves, game options, hall of fame and music setting (`src/web/profile.js`); scanning and speech settings are the hub's own for that player.
- Left: sessions with switch users on real hardware.

## 7. Measures

Each phase reports these for its area, measured with automatic scanning at the default 2 s interval:

- presses and seconds for the common tasks: a move, a terrain order, founding a city, changing production, ending a turn
- that no screen has fewer than one choice
- that every choice is spoken the same way it is shown

The baseline from the live retest on 21 December 2026:

| Task | Presses | Seconds |
| --- | --- | --- |
| Setup | 17 | 81 |
| A move | 2 | 11 |
| Founding a city | 4 | 27 |
