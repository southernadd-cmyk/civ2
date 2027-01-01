// The site's files downloaded, a failure that may pass tried again: a
// connection lost for a moment, a site that is busy (429, 5xx: GitHub Pages
// says 429 to a visitor who has loaded much, or just after a deploy).

// The waits before each further try, in ms (a busy site's Retry-After
// instead where longer, up to RETRY_AFTER_MS)
export const WAITS = [500, 1500, 4000];
const RETRY_AFTER_MS = 10000;

// A file that could not be had; status: the site's answer (0: none came,
// or it broke off), missing: the site has no such file
export class DownloadError extends Error {
    constructor(url, status, cause) {
        super(url + ': ' + (status || (cause && cause.message) || 'no answer'));
        this.name = 'DownloadError';
        this.url = url;
        this.status = status;
        this.missing = status === 404 || status === 410;
    }
}

const passing = (status) => status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;

// url fetched and read (read: its Response -> what is wanted of it; a
// download that breaks off while it is read is tried again too)
export async function download(url, read, options = {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
    for (let n = 0; ; n++) {
        let error, after = 0;
        try {
            // (again: not a broken copy the browser may have kept)
            const r = await fetch(url, n ? {...options, cache: 'no-cache'} : options);
            if (r.ok)
                return await read(r);
            error = new DownloadError(url, r.status);
            after = Math.min(RETRY_AFTER_MS, 1000 * Number(r.headers.get('Retry-After')) || 0);
        } catch (e) {
            error = new DownloadError(url, 0, e);
        }
        if (n >= WAITS.length || !passing(error.status))
            throw error;
        // (many files at once: not all again at the same moment)
        await sleep(Math.max(after, WAITS[n] * (0.75 + Math.random() / 2)));
    }
}
// The explicit Hub snapshot uses only its verified, independent files.
// Keep online requests and URLs exactly as before.
export const offlineSnapshot = () => new URLSearchParams(globalThis.location?.search || '').get('hubOffline') === '1';
// Commas in crop names are intentionally not permitted by the Hub path
// validator. Exact aliases under a distinct directory avoid relaxing it.
export const artAssetURL = (path, offline = offlineSnapshot()) => {
    const alias = offline && path.includes(',');
    return (alias ? 'hd/offline-art/' : 'hd/f/') + (alias ? path.replaceAll(',', '_comma_') : path).split('/').map(encodeURIComponent).join('/');
};
export const gzipAssetURL = (url, offline = offlineSnapshot()) => offline ? url + '.bin' : url;
export const aaFontAsset = (name, offline = offlineSnapshot()) => ({
    url: 'data/fonts_aa/' + name + (offline ? '.bin' : ''),
    read: offline ? readGz : readBytes
});
export const readJson = (r) => r.json();
export const readBytes = async (r) => new Uint8Array(await r.arrayBuffer());
export const readGz = async (r) =>
    new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
// (a list the site need not have: empty where it has none)
export const none = (e) => {
    if (e.missing)
        return [];
    throw e;
};

// Adjacent wanted artwork is already byte-for-byte in hd/art.bin, in the
// order of hd/index.json. Group only contiguous entries (never fetch an
// unwanted picture) and limit multi-file requests to 1 MiB.
export function artRanges(index, wanted, limit = 1 << 20) {
    const groups = [];
    let at = 0;
    for (const [path, size] of index) {
        const first = at;
        at += size;
        if (!wanted.has(path))
            continue;
        const last = groups[groups.length - 1];
        if (last && last.end === first && at - last.start <= limit) {
            last.end = at;
            last.files.push({path, start: first, size});
        } else {
            groups.push({start: first, end: at, files: [{path, start: first, size}]});
        }
    }
    return {groups, total: at};
}

// The generated sidecar binds its exact range hashes to the art index.
// A cached sidecar from another deployment cannot be used with this index.
const sha256 = async (bytes) => {
    if (!globalThis.crypto?.subtle)
        return null;
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
};
const isHash = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
export async function readRangeManifest(index) {
    try {
        const r = await fetch('hd/start-ranges.json');
        if (!r.ok)
            return null;
        const manifest = await readJson(r);
        if (!isHash(manifest.index) || manifest.index !== await sha256(new TextEncoder().encode(JSON.stringify(index))) ||
            !Array.isArray(manifest.ranges))
            return null;
        const hashes = new Map();
        for (const [start, end, hash] of manifest.ranges) {
            if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start ||
                !isHash(hash) || hashes.has(start + ':' + end))
                return null;
            hashes.set(start + ':' + end, hash);
        }
        return hashes;
    } catch {
        return null;
    }
}

// Optional optimization only. Servers that do not support Range, return a
// different representation or fail to send the entire range fall back to
// the existing individual-file download (including its retry handling).
export async function readArtRange(start, end, total, hash) {
    if (!isHash(hash))
        return null;
    const spec = `bytes=${start}-${end - 1}`;
    try {
        const r = await fetch('hd/art.bin', {headers: {Range: spec}, priority: 'high'});
        if (r.status !== 206 || r.headers.get('Content-Range') !== `bytes ${start}-${end - 1}/${total}`) {
            await r.body?.cancel();
            return null;
        }
        const bytes = await readBytes(r);
        return bytes.length === end - start && hash === await sha256(bytes) ? bytes : null;
    } catch {
        return null;
    }
}
