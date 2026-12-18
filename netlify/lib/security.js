// netlify/lib/security.js
// Shared guards for the serverless functions: an exact Origin allow-list, CORS headers
// and a best-effort per-IP rate limiter. Lives outside netlify/functions so Netlify
// doesn't deploy it as an endpoint; esbuild bundles it into each function.

const ALLOWED_ORIGINS = ['https://mywatchvault.netlify.app'];
// Local dev servers on any port, and this site's own deploy previews / branch deploys.
const ALLOWED_ORIGIN_PATTERNS = [
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/,
    /^https:\/\/[a-z0-9-]+--mywatchvault\.netlify\.app$/
];

function headerOf(event, name) {
    const headers = event.headers || {};
    return headers[name] || headers[name.toLowerCase()] || '';
}

function isAllowedOrigin(origin) {
    return ALLOWED_ORIGINS.includes(origin) || ALLOWED_ORIGIN_PATTERNS.some(re => re.test(origin));
}

// Browsers always send Origin on cross-origin requests and on same-origin POSTs; a
// same-origin GET instead carries Sec-Fetch-Site. A request with neither is a script,
// not this app. (Both headers can be forged by a non-browser client, so this only keeps
// casual abuse out — the rate limiter and the passcode are the real controls.)
function checkOrigin(event) {
    const origin = headerOf(event, 'origin');
    if (origin) return isAllowedOrigin(origin);
    return headerOf(event, 'sec-fetch-site') === 'same-origin';
}

function corsHeaders(event, methods) {
    const origin = headerOf(event, 'origin');
    return {
        'Access-Control-Allow-Origin': isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0],
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': methods,
        'Vary': 'Origin',
        'Cache-Control': 'no-store'
    };
}

function clientIp(event) {
    return headerOf(event, 'x-nf-client-connection-ip')
        || String(headerOf(event, 'x-forwarded-for')).split(',')[0].trim()
        || 'unknown';
}

// Fixed-window counter per key. State lives in the function instance's memory, so it
// resets on cold starts and isn't shared between instances — it caps bursts from one
// client, it is not a hard quota. Pair it with spend limits at each API provider.
const buckets = new Map();
const MAX_BUCKETS = 5000;

function rateLimit(key, limit, windowMs) {
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || now - b.start >= windowMs) {
        if (buckets.size >= MAX_BUCKETS) {
            for (const [k, v] of buckets) if (now - v.start >= windowMs) buckets.delete(k);
            if (buckets.size >= MAX_BUCKETS) buckets.clear();
        }
        b = { start: now, count: 0 };
        buckets.set(key, b);
    }
    b.count++;
    return {
        ok: b.count <= limit,
        retryAfter: Math.max(1, Math.ceil((b.start + windowMs - now) / 1000))
    };
}

module.exports = { checkOrigin, corsHeaders, clientIp, rateLimit, headerOf };
