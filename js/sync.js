// js/sync.js
// AI Sync Engine

import { callTMDB, getLastProvider, callAI, extractJSON, jikanFetch, fetchJSONRetry, resolveAnimeEpisodeCount, mapWithLimit, resolveAnime } from './api.js';
import { CAT_LABELS, CAT_EMOJI, STATUS_LABELS } from './constants.js';
import { escapeHTML, showToast } from './utils.js';
import { loadSyncMeta, normalizeTitle } from './library.js';

// Adds any season numbers up to `latest` that aren't tracked yet. Keyed on the season
// number rather than array length, so gaps never produce duplicate entries.
function ensureSeasonsUpTo(media, latest) {
    if (!latest || typeof latest !== 'number') return;
    if (!Array.isArray(media.seasons)) media.seasons = [];
    for (let n = 1; n <= latest; n++) {
        if (!media.seasons.some(s => Number(s.number) === n)) {
            media.seasons.push({ number: n, watched: 0, total: 0 });
        }
    }
    media.seasons.sort((a, b) => (a.number || 0) - (b.number || 0));
}

// One retry and a shorter deadline: a full sync fans out over the whole library, so
// a stalled upstream must not multiply into minutes of waiting.
const SYNC_FETCH = { retries: 1, timeoutMs: 9000 };

const watchedTotal = seasons =>
    (seasons || []).reduce((acc, s) => acc + (parseInt(s.watched) || 0), 0);

export async function runSync(library, config, onProgress) {
    if (!library.length) throw new Error('Add some titles first!');
    
    const newSyncResults = {};
    const updatedLibrary = [...library];
    
    // Jikan allows ~3 requests/sec, so a whole library fired at once just rate-limits
    // itself. Work through the list a few at a time instead.
    const SYNC_CONCURRENCY = 4;
    await mapWithLimit(updatedLibrary, SYNC_CONCURRENCY, async (media) => {
        let result = null;
        try {
            if (media.category === 'movie' || media.category === 'anime-movie') {
                result = { latestStatus: 'Released', isOngoing: false, upToDate: true };
            } else if (media.anilistId || media.jikanId || media.category.startsWith('anime')) {
                const info = await resolveAnime(media, SYNC_FETCH);
                if (info) {
                    // Keep the ids and freshly-learned metadata for next time.
                    if (info.anilistId) media.anilistId = info.anilistId;
                    if (info.jikanId) media.jikanId = info.jikanId;
                    if (info.runtime) media.runtime = info.runtime;
                    media.nextEpisode = info.nextEpisode || null;

                    result = {
                        latestStatus: info.isReleasing ? 'Currently Airing' : 'Finished Airing',
                        latestEpisodes: info.episodes || 0,
                        latestSeason: 1,
                        isOngoing: Boolean(info.isReleasing),
                        nextEpisode: info.nextEpisode || null,
                        upToDate: false
                    };
                    if (media.seasons.length > 0 && result.latestEpisodes) {
                        media.seasons[0].total = result.latestEpisodes;
                    }
                    const totalWatched = watchedTotal(media.seasons);
                    if (result.latestEpisodes && totalWatched >= result.latestEpisodes) result.upToDate = true;
                }
            } else if (media.tvmazeId) {
                const [showRes, seasonsRes] = await Promise.all([
                    fetchJSONRetry(`https://api.tvmaze.com/shows/${media.tvmazeId}?embed=nextepisode`, SYNC_FETCH),
                    fetchJSONRetry(`https://api.tvmaze.com/shows/${media.tvmazeId}/seasons`, SYNC_FETCH).then(r => r || [])
                ]);

                if (showRes && showRes.status) {
                    if (showRes.averageRuntime) media.runtime = parseInt(showRes.averageRuntime) || media.runtime;
                    const ne = showRes._embedded?.nextepisode;
                    media.nextEpisode = ne?.airstamp
                        ? { number: ne.number, season: ne.season, name: ne.name,
                            airingAt: Math.floor(new Date(ne.airstamp).getTime() / 1000) }
                        : null;

                    result = {
                        latestStatus: showRes.status,
                        isOngoing: showRes.status !== 'Ended',
                        nextEpisode: media.nextEpisode,
                        upToDate: false
                    };
                    
                    if (Array.isArray(seasonsRes) && seasonsRes.length > 0) {
                        const validSeasons = seasonsRes.filter(s => s.number > 0);
                        result.latestSeason = validSeasons.length;
                        
                        let totalAvailableEpisodes = 0;
                        validSeasons.forEach(s => {
                            if (s.episodeOrder) totalAvailableEpisodes += s.episodeOrder;
                            let ms = media.seasons.find(ms => ms.number === s.number);
                            if (ms) {
                                ms.total = s.episodeOrder || ms.total;
                            } else {
                                media.seasons.push({ number: s.number, watched: 0, total: s.episodeOrder || 0 });
                            }
                        });
                        
                        const totalWatched = watchedTotal(media.seasons);
                        if (totalAvailableEpisodes > 0 && totalWatched >= totalAvailableEpisodes) {
                            result.upToDate = true;
                        }
                        if (showRes.status === 'Ended' && totalWatched >= totalAvailableEpisodes) {
                            result.upToDate = true;
                        }
                    }
                }
            } else if (media.tmdbId) {
                if (media.category === 'movie') {
                    const res = (await callTMDB('movie-details', { tvId: media.tmdbId }, config).catch(() => null)) || {};
                    if (res.status) {
                        result = {
                            latestStatus: res.status,
                            isOngoing: res.status !== 'Released',
                            upToDate: true
                        };
                    }
                } else if (media.category === 'series' || media.category === 'anime-series') {
                    const res = (await callTMDB('tv-details', { tvId: media.tmdbId }, config).catch(() => null)) || {};
                    if (res.status) {
                        result = {
                            latestStatus: res.status,
                            latestSeason: res.number_of_seasons,
                            latestEpisodes: res.number_of_episodes,
                            isOngoing: res.status === 'Returning Series',
                            upToDate: false
                        };
                        
                        ensureSeasonsUpTo(media, res.number_of_seasons);

                        const totalWatched = watchedTotal(media.seasons);
                        if (res.number_of_episodes && totalWatched >= res.number_of_episodes) {
                            result.upToDate = true;
                        }
                    }
                }
            }
            
            if (result) {
                result.hasNewContent = !result.upToDate;
                newSyncResults[media.id] = result;
                media.hasNew = result.hasNewContent;
                
                // A completed show can still get new seasons later, so flag it rather
                // than quietly flipping it back to "watching".
                if (result.hasNewContent && media.status === 'completed') {
                    media.completedAt = media.completedAt || new Date().toISOString();
                    media.hasNew = true;
                }
                
                if (media.category.includes('series')) {
                    ensureSeasonsUpTo(media, result.latestSeason);
                }
            }
        } catch (e) {
            console.warn(`Sync failed for ${media.title}:`, e);
        }
        if (onProgress) onProgress();
    });

    return { updatedLibrary, syncResults: newSyncResults };
}

export function renderSyncScreen(library, syncResults) {
    const list = document.getElementById('sync-list');

    if (!library.length) {
        list.innerHTML = `<div class="empty-state"><div class="icon">⚡</div><h3>Nothing to sync</h3><p>Add titles to your vault first, then run a sync.</p></div>`;
        return;
    }

    if (!Object.keys(syncResults).length) {
        list.innerHTML = `<div class="empty-state"><div class="icon">🔄</div><h3>No sync data yet</h3><p>Click "Run Full Sync" to check the latest status of everything you're tracking.</p><button class="btn btn-primary" id="run-sync-btn-empty" style="margin-top:16px;">Run Full Sync</button></div>`;
        return;
    }

    list.innerHTML = '';
    
    // Add Last Synced Time
    const syncMeta = loadSyncMeta();
    if (syncMeta?.lastSync) {
        const lastSyncDate = new Date(syncMeta.lastSync).toLocaleString();
        const metaDiv = document.createElement('div');
        metaDiv.style.cssText = "margin-bottom: 20px; font-size: 13px; color: var(--text-muted); text-align: right;";
        metaDiv.textContent = `Last synced: ${lastSyncDate}`;
        list.appendChild(metaDiv);
    }

    library.forEach(media => {
        const result = syncResults[media.id];
        const card = document.createElement('div');
        card.className = 'sync-card';

        const hasNew = result?.hasNewContent && !result?.upToDate;

        const posterHTML = media.poster
            ? `<img class="sync-card-poster" src="${escapeHTML(media.poster)}" alt="${escapeHTML(media.title)}" data-fallback="hide">`
            : `<div class="sync-card-poster" style="display:flex;align-items:center;justify-content:center;font-size:24px;">${CAT_EMOJI[media.category]}</div>`;

        card.innerHTML = `
            <div class="sync-card-header">
                ${posterHTML}
                <div class="sync-card-info">
                    <div class="sync-card-title">${escapeHTML(media.title)}</div>
                    <div class="sync-card-meta">${escapeHTML(CAT_LABELS[media.category] || '')} · ${escapeHTML(STATUS_LABELS[media.status] || media.status)}</div>
                </div>
                ${hasNew
                    ? `<span class="sync-new-tag">🆕 NEW</span>`
                    : (result ? `<span class="sync-ok-tag">✓ Up to date</span>` : `<span style="color:var(--text-muted);font-size:12px;">Not synced</span>`)}
            </div>`;

        if (result) {
            const resultDiv = document.createElement('div');
            resultDiv.className = `sync-result ${hasNew ? 'has-new' : 'up-to-date'}`;
            let content = `<strong style="color:var(--text)">${escapeHTML(result.latestStatus)}</strong>`;
            if (hasNew && result.newContentSummary) {
                content += `<br><span style="color:var(--accent);">▶ ${escapeHTML(result.newContentSummary)}</span>`;
            }
            if (result.latestSeason) {
                content += `<br><span style="color:var(--text-muted);">Latest: Season ${escapeHTML(result.latestSeason)}${result.latestEpisodes ? ', ' + escapeHTML(result.latestEpisodes) + ' episodes' : ''}</span>`;
            }
            resultDiv.innerHTML = content;
            card.appendChild(resultDiv);
        }

        list.appendChild(card);
    });
}
