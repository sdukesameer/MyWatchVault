// js/cloud.js
// Talks to the Turso-backed Netlify function. Reading is open to anyone; writing needs
// an editor session. The passcode is exchanged for a signed, expiring session token at
// login and is never stored — only the token is kept in sessionStorage for the tab.

const DB_ENDPOINT = '/.netlify/functions/db';
const SESSION_KEY = 'watchvault_editor_session';
const LEGACY_PASSCODE_KEY = 'watchvault_admin_passcode';

let status = { configured: false, canLogin: false, checked: false };

export function cloudStatus() { return status; }
export function isCloudEnabled() { return status.configured; }

// Earlier builds kept the raw passcode here; drop it so it doesn't linger in storage.
try { sessionStorage.removeItem(LEGACY_PASSCODE_KEY); } catch { /* storage unavailable */ }

function readSession() {
    try {
        const s = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
        if (s && typeof s.token === 'string' && Number(s.expiresAt) > Date.now()) return s;
    } catch { /* corrupt or unavailable — treat as logged out */ }
    return null;
}

export function getSessionToken() { return readSession()?.token || ''; }
export function isEditor() { return Boolean(readSession()); }

function setSession(session) {
    try {
        if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
        else sessionStorage.removeItem(SESSION_KEY);
    } catch { /* private mode — editing just won't persist across reloads */ }
}

export function logout() { setSession(null); }

// Probes whether cloud sync is set up at all, so the UI can stay local-only otherwise.
export async function checkCloud() {
    try {
        const res = await fetch(`${DB_ENDPOINT}?action=status`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        status = { configured: Boolean(data.configured), canLogin: Boolean(data.canLogin), checked: true };
    } catch {
        status = { configured: false, canLogin: false, checked: true };
    }
    return status;
}

export async function login(passcode) {
    const res = await fetch(DB_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', passcode })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Login failed (${res.status})`);
    if (!data.token) throw new Error('Login failed — no session returned');
    setSession({ token: data.token, expiresAt: Number(data.expiresAt) || Date.now() + 60 * 60 * 1000 });
    return true;
}

export async function pull() {
    const res = await fetch(DB_ENDPOINT);
    if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Could not read cloud data (${res.status})`);
    }
    return res.json();
}

// Artwork is deliberately left out of the database — it is re-fetched locally from the
// keyless poster sources, so the rows stay small and hold only the text you typed.
function stripArtwork(library) {
    return library.map(({ poster, posterTried, posterTriedAt, ...rest }) => rest);
}

export async function push(library, syncMeta = {}) {
    const token = getSessionToken();
    if (!token) throw new Error('Not logged in');

    const res = await fetch(DB_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save', token, library: stripArtwork(library), syncMeta })
    });

    if (res.status === 401) { logout(); throw new Error('Session expired — log in again'); }
    if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Could not save to cloud (${res.status})`);
    }
    return res.json();
}
