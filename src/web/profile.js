// Whose saves and settings these are.  The Switch Game Hub opens the game with
// ?hubProfile=<id>, a random identity for the player chosen there: everything
// the game keeps in the browser is then kept under that player's own names
// (the hub's docs/PROTOCOL.md, profile save contract v1), never the shared
// ones, so players do not see or overwrite each other's games.  The hub clears a
// player by those names.  On its own, or from another host, the game keeps
// its own names.  A launch that names a player but is not the hub's keeps
// nothing, so that it cannot overwrite anyone's games.
// (Logical separation between trusted games, not security.)

const GAME_ID = 'civ2';
// what is kept, and its name outside the hub: the database of the player's
// files (store.js: saved games, CIV.INI's options, the hall of fame), and
// in localStorage the music switch and the network games' relay
const RECORDS = {files: 'OpenCiv2', music: 'civ2-switch-music', relay: 'civ2.relay'};
export const NOT_KEPT = 'OpenCiv2-not-kept';

export function hubProfile(search, win) {
    const ids = new URLSearchParams(search).getAll('hubProfile');
    if (!ids.length)
        return {mode: 'standalone'};
    let hosted = false;
    try {
        hosted = win.parent !== win && win.parent.location.origin === win.location.origin &&
            /^\/switch\/(index\.html)?$/.test(win.parent.location.pathname);
    } catch (e) { /* another origin's page */ }
    return hosted && ids.length === 1 && /^[0-9a-f]{32}$/.test(ids[0]) ? {mode: 'profile', id: ids[0]} : {mode: 'invalid'};
}

// (null: not to be kept)
export function recordName(profile, record) {
    if (!Object.hasOwn(RECORDS, record))
        throw new Error('Unknown record: ' + record);
    if (profile.mode === 'invalid')
        return null;
    return profile.mode === 'profile' ? `switch-hub-save-v1:${profile.id}:${GAME_ID}:${record}` : RECORDS[record];
}

export const profile = typeof window === 'undefined' ? {mode: 'standalone'} : hubProfile(window.location.search, window);

// The player's settings in localStorage: null where there is none, or none can be read
export function getSetting(record) {
    const name = recordName(profile, record);
    try {
        return name && localStorage.getItem(name);
    } catch (e) {
        return null;
    }
}

export function setSetting(record, value) {
    const name = recordName(profile, record);
    try {
        if (name && value === null)
            localStorage.removeItem(name);
        else if (name)
            localStorage.setItem(name, value);
    } catch (e) { /* storage refused: not kept */ }
}
