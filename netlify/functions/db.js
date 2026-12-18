// netlify/functions/db.js
// Turso-backed storage for the vault. Reads are public; writes need an editor session,
// which is issued in exchange for the admin passcode.
//
// Netlify environment variables:
//   TURSO_DATABASE_URL  e.g. libsql://your-db-name.turso.io
//   TURSO_AUTH_TOKEN    token from `turso db tokens create <db>`
//   ADMIN_PASSCODE      the passcode that unlocks editing (use a long random one)

const crypto = require('crypto');
const { checkOrigin, corsHeaders: cors, clientIp, rateLimit } = require('../lib/security');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_LIBRARY_ITEMS = 10000;
const LIMITS = {
    login: { limit: 10, windowMs: 15 * 60 * 1000 },   // passcode guesses per IP
    read: { limit: 120, windowMs: 10 * 60 * 1000 },
    write: { limit: 120, windowMs: 10 * 60 * 1000 }
};

const VAULT_ROW_ID = 1;

// Turso speaks HTTP on the same host as the libsql:// URL.
function httpEndpoint(rawUrl) {
    const url = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!url) return '';
    return url.replace(/^libsql:\/\//, 'https://').replace(/^http:\/\//, 'https://');
}

const textArg = value => ({ type: 'text', value: String(value) });

async function turso(statements) {
    const base = httpEndpoint(process.env.TURSO_DATABASE_URL);
    const token = process.env.TURSO_AUTH_TOKEN;
    if (!base || !token) throw new Error('Turso is not configured');

    const res = await fetch(`${base}/v2/pipeline`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            requests: [
                ...statements.map(stmt => ({ type: 'execute', stmt })),
                { type: 'close' }
            ]
        })
    });

    if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`Turso HTTP ${res.status}: ${detail.slice(0, 200)}`);
    }

    const body = await res.json();
    const failed = (body.results || []).find(r => r.type === 'error');
    if (failed) throw new Error(failed.error?.message || 'Turso query failed');
    return body.results || [];
}

// Turso returns rows as arrays of {type, value} cells.
function firstCell(result) {
    const rows = result?.response?.result?.rows;
    if (!rows || !rows.length) return null;
    const cell = rows[0][0];
    return cell && cell.type !== 'null' ? cell.value : null;
}

async function ensureTable() {
    await turso([{
        sql: `CREATE TABLE IF NOT EXISTS vault (
                id INTEGER PRIMARY KEY,
                data TEXT NOT NULL,
                updated_at TEXT NOT NULL
              )`,
        args: []
    }]);
}

// scrypt, not a fast hash: the session signing key is derived from the passcode, so anyone
// holding one token could otherwise test passcode guesses offline at billions per second.
// Each guess now costs tens of milliseconds of memory-hard work.
const deriveKey = value => crypto.scryptSync(String(value), 'watchvault-passcode-v1', 32);

let derived = { from: null, key: null };
function passcodeKey() {
    const passcode = process.env.ADMIN_PASSCODE || '';
    if (derived.from !== passcode) derived = { from: passcode, key: deriveKey(passcode) };
    return derived.key;
}

// Derive both sides first so the comparison is constant-time and doesn't leak the length.
function passcodeMatches(supplied) {
    if (!process.env.ADMIN_PASSCODE || typeof supplied !== 'string' || !supplied) return false;
    return crypto.timingSafeEqual(deriveKey(supplied), passcodeKey());
}

// Editor sessions are stateless signed tokens ("<expiry>.<hmac>"), so the browser keeps
// a token that expires instead of the passcode itself. The signing key is derived from
// the passcode: changing ADMIN_PASSCODE signs everyone out.
function sessionKey() {
    return crypto.createHmac('sha256', passcodeKey()).update('watchvault-session').digest();
}

function signSession(expiresAt) {
    return crypto.createHmac('sha256', sessionKey()).update(`wv1.${expiresAt}`).digest('base64url');
}

function issueSession() {
    const expiresAt = Date.now() + SESSION_TTL_MS;
    return { token: `${expiresAt}.${signSession(expiresAt)}`, expiresAt };
}

function sessionValid(token) {
    if (!process.env.ADMIN_PASSCODE || typeof token !== 'string') return false;
    const [exp, sig] = token.split('.');
    const expiresAt = Number(exp);
    if (!sig || !Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;
    const expected = Buffer.from(signSession(expiresAt));
    const given = Buffer.from(sig);
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

exports.handler = async (event, context) => {
    context.callbackWaitsForEmptyEventLoop = false;

    const corsHeaders = cors(event, 'GET, POST, OPTIONS');
    const json = (statusCode, payload, extra = {}) => ({
        statusCode,
        headers: { ...corsHeaders, 'Content-Type': 'application/json', ...extra },
        body: JSON.stringify(payload)
    });
    const ip = clientIp(event);
    const throttled = (bucket) => {
        const { limit, windowMs } = LIMITS[bucket];
        const r = rateLimit(`db-${bucket}:${ip}`, limit, windowMs);
        return r.ok ? null : json(429, { error: 'Too many requests — try again later' }, { 'Retry-After': String(r.retryAfter) });
    };

    if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: corsHeaders, body: '' };
    if (!checkOrigin(event)) {
        return json(403, { error: 'Forbidden Origin' });
    }

    const configured = Boolean(process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN);

    try {
        // ── Status: lets the frontend decide whether to show cloud features at all.
        // Only an explicit ?action=status asks for this; a plain GET reads the vault.
        if (event.httpMethod === 'GET' && event.queryStringParameters?.action === 'status') {
            return json(200, { configured, canLogin: Boolean(process.env.ADMIN_PASSCODE) });
        }

        if (!configured) return json(503, { error: 'Cloud sync is not configured' });

        // ── Read the vault (public).
        if (event.httpMethod === 'GET') {
            const busy = throttled('read');
            if (busy) return busy;
            await ensureTable();
            const [row] = await turso([
                { sql: 'SELECT data FROM vault WHERE id = ?', args: [{ type: 'integer', value: String(VAULT_ROW_ID) }] }
            ]);
            const raw = firstCell(row);
            if (!raw) return json(200, { library: [], syncMeta: {}, updatedAt: null });

            const parsed = JSON.parse(raw);
            return json(200, {
                library: Array.isArray(parsed.library) ? parsed.library : [],
                syncMeta: parsed.syncMeta || {},
                updatedAt: parsed.updatedAt || null
            });
        }

        if (event.httpMethod !== 'POST') {
            return json(405, { error: 'Method Not Allowed' });
        }

        if ((event.body || '').length > MAX_BODY_BYTES) return json(413, { error: 'Vault too large' });

        let body;
        try { body = JSON.parse(event.body || '{}'); }
        catch { return json(400, { error: 'Invalid JSON' }); }
        if (!body || typeof body !== 'object') return json(400, { error: 'Invalid JSON' });

        // ── Login: verify the passcode and hand back a short-lived editor session.
        if (body.action === 'login') {
            const busy = throttled('login');
            if (busy) return busy;
            if (!process.env.ADMIN_PASSCODE) return json(503, { error: 'No admin passcode configured' });
            return passcodeMatches(body.passcode)
                ? json(200, { ok: true, ...issueSession() })
                : json(401, { error: 'Incorrect passcode' });
        }

        // ── Save: writes need a valid session. A raw passcode is still accepted (but
        // rate-limited like a login) so tabs running the previous build keep working.
        if (body.action === 'save') {
            const busy = throttled('write');
            if (busy) return busy;
            let authorised = sessionValid(body.token);
            if (!authorised && body.passcode !== undefined) {
                const guessing = throttled('login');
                if (guessing) return guessing;
                authorised = passcodeMatches(body.passcode);
            }
            if (!authorised) return json(401, { error: 'Session expired — log in again' });
            if (!Array.isArray(body.library)) return json(400, { error: 'library must be an array' });
            if (body.library.length > MAX_LIBRARY_ITEMS) return json(413, { error: 'Vault too large' });
            const syncMeta = body.syncMeta && typeof body.syncMeta === 'object' && !Array.isArray(body.syncMeta)
                ? body.syncMeta : {};

            await ensureTable();
            const updatedAt = new Date().toISOString();
            const payload = JSON.stringify({
                library: body.library,
                syncMeta,
                updatedAt
            });

            await turso([{
                sql: `INSERT INTO vault (id, data, updated_at) VALUES (?, ?, ?)
                      ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
                args: [{ type: 'integer', value: String(VAULT_ROW_ID) }, textArg(payload), textArg(updatedAt)]
            }]);

            return json(200, { ok: true, updatedAt, count: body.library.length });
        }

        return json(400, { error: 'Unknown action' });
    } catch (err) {
        // Details stay in the function log; the client only needs to know it failed.
        console.error('[db]', err);
        return json(500, { error: 'Cloud database error' });
    }
};
