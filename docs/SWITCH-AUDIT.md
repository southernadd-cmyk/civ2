# Switch Edition: coverage audit

Audit of `main` at `6222e6d` (21 December 2026). This is the Gate A inventory that [SWITCH-EDITION-PLAN.md](SWITCH-EDITION-PLAN.md) calls for. It records everything the game lets a player do, what a switch user can reach today, and the defects found. [SWITCH-IMPLEMENTATION-PLAN.md](SWITCH-IMPLEMENTATION-PLAN.md) turns it into work.

**Input.** Every game in the Switch Game Hub uses **Space** (next, or pause while scanning automatically) and **Enter** (select). A hub-level remapping setting may come later. It is not a per-game concern.

**Key:** ✅ reachable by switch and tested · ◐ reachable but partial or untested · ✗ no switch path

## 1. How input reaches the engine today

| Path | Where | What it carries |
| --- | --- | --- |
| Command bridge | `switch_command`, `src/auto/game.cpp:170-257`; validation `civ2SwitchCommand`, `src/web/host.js` | 1–8 move, 9 wait, 10 fortify, 11 skip, 12 end turn, 13 found city (default name), 14 save, 15 load, 16–23 browse the map, 24 centre on unit, 1000+ production, 70000+ research |
| Native dialog mirror | `Dialog::run_modal`, `src/auto/window_dialog.cpp:3854-3985` | Modal single-player dialogs with up to 40 radio or list options and OK/Cancel |
| File picker mirror | `src/platform/filedlg.c:23-233, 440-479` | Save as the default name, open folders and files, Cancel |
| HTML dialogs | `src/web/switch.js` (`dialog[open]`) | The page's own message boxes |
| Snapshots | `switch_state`, `game.cpp:258-303` | Unit, health, the 5×5 neighbourhood, cities with buildable lists, research options, empire figures, map rectangle (`host_switch_view`) |

The game's own input paths are the menu bar (`menu_command`, `src/auto/window_menu.cpp:866`, command ids `src/include/enums.h:417-445`), keys (`map_window_key`, `src/auto/map.cpp:2216`, and `map_window_ascii`, `:1779`), mouse (`map_window_click`, `map.cpp:1371`) and dialogs. **The switch bridge uses none of the menu bar.** Every order the panel offers was added one by one as a command number.

## 2. Coverage by area

### Launch, setup, save and load

| Task | Status | Notes |
| --- | --- | --- |
| Start a new game, all setup dialogs | ✅ | Defaults only for name and tribe text |
| Custom world, custom tribe, scenario, premade world | ◐ | Mirrored as dialogs. The **Custom** and **Random** extra buttons (`SIZEOFMAP`, `TRIBE`, `ENEMIES`, `BARBARITY`) are not mirrored |
| Leader name, city style, tribe names | ◐ | "Accept default values" only. No text entry |
| Save (default name), load | ✅ | Cannot type a file name |
| Export and import saves (page) | ◐ | Import opens the browser's file chooser, which a switch cannot operate |
| Multiplayer, hotseat, PBEM, join | ✗ | The mirror and the command bridge refuse multiplayer |
| Hall of Fame, credits, game profile | ◐ | Shown as dialogs where modal. The Hall of Fame **Clear** button is not mirrored |

### Unit orders

The game's Orders menu has about 30 orders. The panel has 12.

| Order | Status | Game handler |
| --- | --- | --- |
| Move (8 directions) | ✅ | `unit_move_dir`. Attacks happen by moving into an enemy |
| Wait, fortify, skip | ✅ (fortify untested) | `unit_cmd_wait`, `unit_cmd_fortify`, `cmd_unit_skip_turn` |
| Found city | ◐ | Default name only; skips `@NAMECITY` |
| Join city | ✗ | `unit_cmd_build_city` handles both |
| Sleep (sentry) | ✗ | `unit_cmd_sleep` |
| Road, irrigate, mine, transform, airbase, fortress, clean pollution | ✗ | `unit_cmd_terraform` |
| Automate settler | ✗ | `unit_cmd_automate` |
| Pillage | ✗ | `unit_cmd_pillage` (`@PILLAGEMENU`) |
| Unload | ✗ | `unit_cmd_unload` |
| Go to a city | ✗ | `unit_cmd_goto_city` (`@GOTO` list) |
| Go to any tile | ✗ | **Mouse-only in the game** (`mapview.cpp:734-763`) |
| Paradrop | ✗ | **Target is mouse-only** (`map.cpp:1478`) |
| Airlift | ✗ | `unit_cmd_airlift` (`@AIRLIFTSELECT`) |
| Home city, disband | ✗ | `unit_cmd_home_city`, `unit_cmd_disband` |
| Activate unit / pick from a stack | ✗ | `unit_stack_select_dialog` |
| Caravan (trade route, help wonder) | ◐ | Dialog after moving into your city. Mirrored if the dialog qualifies; untested |
| Diplomat and spy missions, bribe | ◐ | Dialog chains after moving. Mirrored if qualifying; untested |
| Nuclear attack | ◐ | Move plus `@USEWEAPONS` confirmation; untested |
| End turn with units still to move | ✗ | Command 12 is accepted only in the end-of-turn phase. The game's Ctrl+N works any time |

### Map and view

| Task | Status | Notes |
| --- | --- | --- |
| See only the map beside the panel | ✅ | `switchCrop` (CVUX02) |
| Inspect the 5×5 neighbourhood | ✅ | Spoken terrain only; no units or cities named |
| Browse the map by focus | ◐ | Commands 16–24; untested end to end; only while a unit waits |
| View mode cursor, zoom, grid, centre, hidden terrain | ✗ | View menu |
| Terrain Civilopedia from the map | ✗ | Double-click only in the game |
| Open a city from the map, foreign city info | ✗ | Enter or click in the game |

### Cities

| Task | Status | Notes |
| --- | --- | --- |
| List cities, read resources, change production | ✅ | Production via command 1000+ |
| Buy, sell an improvement | ✗ | `city_button_buy`, sell via the clickmap |
| Rename | ✗ | Text entry `@RENAMECITY` |
| Worked tiles, specialists | ✗ | **Mouse-only clickmap** (`city_window.cpp:560, 245`) |
| Units present and supported (activate, fortify, home, disband) | ✗ | Mouse-only clickmap menus |
| Happy, info, map, view panels | ✗ | City window buttons |
| Production list's **Auto** and **Help** buttons | ✗ | Extra buttons not mirrored |

### Kingdom, advisors, world reports

| Task | Status | Notes |
| --- | --- | --- |
| Research choice | ✅ | Command 70000+ and the mirrored `@RESEARCH` dialog |
| Research goal | ✗ | The dialog's **Goal** button is an extra button |
| Tax, science, luxury rates | ✗ | Scrollbars, mouse-only (`city_advisors.cpp:489-554`) |
| Revolution, choose government | ◐ | Dialog chain; reachable only if the game opens it. Nothing in the panel starts a revolution |
| Find city, throne room | ✗ | Throne room choice is mouse-only |
| Advisors F1–F6, High Council, casualty timeline | ◐ | Panel speaks its own summaries (read-only). The game's advisor windows and their buttons are unreachable |
| Wonders, Top 5, score, demographics, spaceships | ✗ | World menu windows |
| Spaceship launch | ✗ | Launch hotspot is mouse-only |
| Civilopedia | ✗ | Hyperlinks are double-click only |

### Diplomacy and events

| Task | Status | Notes |
| --- | --- | --- |
| AI audiences (greetings, treaties, tribute, tech exchange) | ◐ | Chains of dialogs (`diplomacy.cpp`). Mirrored where they qualify; untested |
| Event notices (disasters, city growth, wonders, combat results) | ◐ | Mirrored as messages; the leader picture windows are not mirrored |
| Multiplayer parley and chat | ✗ | Out of the mirror |

### Game menu and settings

| Task | Status | Notes |
| --- | --- | --- |
| Panel scan settings (mode, interval, brake, parking, sensitivity) | ✅ | Pitch and voice cannot be chosen in the panel |
| **Music on or off** | ✗ | The game's switch is in the `@GAMEOPTIONS` checkbox dialog (`GAME.TXT` "Music"), which the mirror refuses |
| Game, graphic and city report options | ✗ | Checkbox dialogs |
| Retire, quit | ✗ | Game menu |
| Cheat menu, scenario editors | ✗ | Mouse-heavy tools |

### Tutorial

| Task | Status | Notes |
| --- | --- | --- |
| The panel's own 7 lessons | ✅ | `switch.js:12-20` |
| The game's tutorial hints | ◐ | 104 sections in `data/native/text/TUTORIAL.TXT`, written for keyboard and mouse ("press 'b', or pick 'Build New City' in the ORDERS menu"). They are shown to switch users unchanged |

## 3. Dialog mirror limits

The mirror (`window_dialog.cpp:3939-3985`) handles a dialog only when it is all of these: single-player, modal, not a checkbox dialog, with no `on_modal_poll`, at most 40 options, and an OK button. It never offers:

- **Extra `@BUTTON=` buttons.** These carry real actions: Auto and Help (PRODUCTION); Help and Goal (RESEARCH); Info and Goal (REPORTSCIENCE); See Intelligence and Send Envoy (REPORTFOREIGN); Supply and Demand; City List; Go To City; All Players (GOTO); Show Casualty Timeline; Confirm and Zoom; Close City Window and Proceed (CITYMODAL); Custom and Random (setup); Launch (spaceship).
- **Checkbox dialogs:** GAMEOPTIONS (including Music), GRAPHICOPTIONS, MESSAGEOPTIONS, ADVANCED and the multiplayer options.
- **Text entry:** city names, rename, leader and tribe names, passwords, file names, IP address, numbers.
- **Lists over 40 items.**
- **Timed dialogs.** PRODUCTION closes itself after 300 s.

While a dialog the mirror refused is open, the panel shows no choices (or the outer dialog's stale choices). **A switch user is then stuck.**

## 4. Defects found

| # | Defect | Where | Effect |
| --- | --- | --- | --- |
| D1 | Two pagers stack: the inner pager makes pages of `capacity−1` choices, then adds "Read message" and "Next choices", and the general pager splits that list again | `switch.js:467-474, 584-593` | Page 2 of the main menu holds only "Next choices" and "Next page". The same happens in Choose direction, production, research and inspect |
| D2 | `compassTiles` does not wrap x, but the engine publishes wrapped x | `switch.js:36` | Moves across the date line are missing |
| D3 | "Order requested" is spoken before the engine acts. A refused move, or an order with no moves left, says nothing more | `game.cpp:215`, `switch.js:451` | No feedback on failure |
| D4 | In phase 1, if the unit is not selectable, `switch_command` returns before taking the pending command | `game.cpp:189-193` | Every later order is refused until the stale one expires |
| D5 | The game's popup windows are still drawn on the canvas, which is now clipped to the map | `host.js` (`switchCrop` clip) | Popups appear over the map, cut off, duplicating the panel. Windows outside the map are invisible |
| D6 | No choices while the game is busy (AI turns, animations, loading); the loading heading reads "Command council" | `switch.js:485, 529, 628` | No pause, settings, music or help during waits |
| D7 | Exit switch mode reloads the page with `?switch=1` still set and no unsaved-game warning | `switch.js:442` | Exit restarts the switch edition and loses the game |
| D8 | End turn is refused while units still have moves | `host.js` (phase 1 refuses command 12) | Every unit must be skipped one at a time |
| D9 | The 5×5 terrain grid view and its target highlight are hidden by CSS but still built | `switch.js:259, 424, 636` | Dead code; targets are not shown on the real map |
| D10 | Pitch and voice are stored but cannot be changed in the panel | `switch.js:2, 6` | — |

## 5. What the tests cover

`switch-browser.mjs` drives a real Chromium session at 1280×800 with manual scanning, keys only and speech off:

- setup
- tutorial practice
- settings
- map-only layout
- a move after a 1.5 s pause
- found city
- production and research changes verified in engine state
- skip, end turn
- save, load and rollback

`switch-unit.mjs` and `unit.mjs` cover the scanner, the pagers' capacity and the crop.

**Not tested:**

- automatic scanning, parking and speech in a browser
- small and portrait layouts
- the hub iframe protocol and Exit
- map browse; fortify
- combat and battle announcements
- caravans, diplomats and diplomacy
- Cancel on native dialogs; picture and listbox dialogs
- export and import
- AI turns
- any dialog outside the test's allow-list

The live retest on 21 December 2026 confirmed one-switch play (automatic scan, Enter only) through setup (17 presses, 81 s), a move (2 presses, 11 s) and founding a city (4 presses, 27 s).

## 6. Merlin's selection system

Merlin (`southernadd-cmyk/merlin`) uses the hub's shared scanner (`shared/scan-manager.js`, `shared/choice-scan.js`: groups, Back with focus restored, parking, brake, speech waits). Its board selector (`board-selector.mjs`) works like this:

- It offers **only legal targets**.
- **Up to 8 targets** are scanned directly, each labelled with its coordinates and a description.
- **More than 8** are scanned **row first, then column**. "Back to rows" returns to the row the user came from.
- Targets are highlighted on the board while they are scanned.
- Lists page at 3 with Next page, Back and Pause.

This fits the game's mouse-only targets (go to a tile, paradrop, city worked tiles) and the map browse. The implementation plan adopts it.
