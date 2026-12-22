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
