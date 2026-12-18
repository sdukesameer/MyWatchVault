// netlify/functions/tmdb-proxy.js
// Proxies TMDB requests to hide the API key. Only the handful of lookups the app makes
// are allowed, with validated parameters, so this can't be used as a general TMDB proxy.

const { checkOrigin, corsHeaders: cors, clientIp, rateLimit } = require('../lib/security');

const TMDB_BASE = 'https://api.themoviedb.org/3';
const MAX_QUERY_LENGTH = 200;
// A full sync makes a couple of lookups per title, so keep this generous.
const RATE_LIMIT = { limit: 600, windowMs: 10 * 60 * 1000 };

// endpoint → path builder. Search endpoints take `query`; the rest take a numeric id.
const ENDPOINTS = {
    'search-movie': () => '/search/movie',
    'search-tv': () => '/search/tv',
    'tv-details': id => `/tv/${id}`,
    'movie-details': id => `/movie/${id}`,
    'tv-similar': id => `/tv/${id}/recommendations`,
    'movie-similar': id => `/movie/${id}/recommendations`
};

exports.handler = async (event, context) => {
    context.callbackWaitsForEmptyEventLoop = false;

    const corsHeaders = cors(event, 'GET, OPTIONS');
    const json = (statusCode, payload, extra = {}) => ({
        statusCode,
        headers: { ...corsHeaders, 'Content-Type': 'application/json', ...extra },
        body: JSON.stringify(payload)
    });

    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 200, headers: corsHeaders, body: '' };
    }

    if (!checkOrigin(event)) {
        return json(403, { error: 'Forbidden Origin' });
    }

    if (event.httpMethod !== 'GET') {
        return json(405, { error: 'Method Not Allowed' });
    }

    const limited = rateLimit(`tmdb:${clientIp(event)}`, RATE_LIMIT.limit, RATE_LIMIT.windowMs);
    if (!limited.ok) {
        return json(429, { error: 'Too many requests' }, { 'Retry-After': String(limited.retryAfter) });
    }

    const tmdbKey = process.env.TMDB_API_KEY;
    if (!tmdbKey) {
        return json(503, { error: 'TMDB is not configured' });
    }

    const params = event.queryStringParameters || {};
    const endpoint = String(params.endpoint || '');
    const build = Object.prototype.hasOwnProperty.call(ENDPOINTS, endpoint) ? ENDPOINTS[endpoint] : null;
    if (!build) return json(400, { error: 'Invalid endpoint or parameters' });

    const url = new URL(TMDB_BASE);
    if (endpoint.startsWith('search-')) {
        const query = String(params.query || '').trim();
        if (!query || query.length > MAX_QUERY_LENGTH) return json(400, { error: 'Invalid endpoint or parameters' });
        url.pathname += build();
        url.searchParams.set('query', query);
    } else {
        // Ids are interpolated into the path, so anything but digits could walk to
        // another TMDB endpoint on our key.
        const id = String(params.tvId || '');
        if (!/^\d{1,10}$/.test(id)) return json(400, { error: 'Invalid endpoint or parameters' });
        url.pathname += build(id);
    }
    url.searchParams.set('api_key', tmdbKey);

    try {
        const res = await fetch(url);
        if (!res.ok) {
            console.warn(`[tmdb-proxy] ${endpoint} → TMDB ${res.status}`);
            return json(res.status === 404 ? 404 : 502, { error: `TMDB responded with ${res.status}` });
        }
        const data = await res.json();
        return json(200, data);
    } catch (err) {
        console.error('[tmdb-proxy]', err.message);
        return json(502, { error: 'TMDB request failed' });
    }
};
