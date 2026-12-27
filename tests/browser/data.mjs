const DAY = 86_400_000
const now = Date.now()
const soon = Math.floor(now / 1000)
const ago = (days) => new Date(now - days * DAY).toISOString()

const title = (id, name, over = {}) => ({
  id, title: name, kind: 'series', status: 'watching', year: 2024, genres: ['Drama'], overview: 'A sample title.',
  poster: null, backdrop: null, tmdbId: null, tmdbType: null, tvmazeId: null, anilistId: null, malId: null,
  rating: 0, score: null, runtime: 45, seasons: [], tags: [], notes: '', nextEpisode: null, airStatus: null,
  hasNew: false, rewatchCount: 0, addedAt: ago(0), updatedAt: ago(0), completedAt: null,
  // Just synced, so opening the app starts no sync.
  syncedAt: ago(0),
  ...over,
})

/** For the click-through. */
export const few = [
  title('x-part', 'Part Aired Season', {
    hasNew: true,
    seasons: [{ number: 1, watched: 8, total: 8 }, { number: 2, watched: 2, total: 10, aired: 5 }],
    nextEpisode: { airingAt: soon + 86_400, number: 6, season: 2, name: null },
  }),
  title('x-long', 'Long Runner', { kind: 'anime-series', seasons: [{ number: 1, watched: 80, total: 120 }] }),
  title('x-unknown', 'Unknown Count', { seasons: [{ number: 1, watched: 3, total: 0 }] }),
  title('x-sev', 'Severance', { status: 'completed', rating: 4, completedAt: ago(1), seasons: [{ number: 1, watched: 9, total: 9 }] }),
]

const GENRES = ['Action & Adventure', 'Sci-Fi & Fantasy', 'Psychological', 'Slice of Life', 'Supernatural', 'Mystery', 'Documentary', 'Mahou Shoujo']

/** Real-world extremes: long and tiny names, other scripts, huge counts, missing and broken data, 1,000 more titles. */
export const worst = [
  title('w-long', 'That Time I Got Reincarnated as a Slime the Movie: Scarlet Bond, or How I Learned to Run a Nation of Monsters Without Really Trying', {
    kind: 'anime-series', genres: GENRES, rating: 5, score: 10, airStatus: 'Returning Series', hasNew: true, rewatchCount: 1,
    overview: 'Long synopsis. '.repeat(120),
    seasons: Array.from({ length: 24 }, (_, i) => ({ number: i + 1, watched: i < 20 ? 24 : 3, total: 24 })),
    tags: ['customer-feedback-from-friend', 'a', 'rewatch', 'summer', 'comfort', '2024', 'friday', 'family', 'night', 'weekend', 'sub-only', 'best'],
    notes: `${'n'.repeat(400)} ${'Notes '.repeat(200)}`,
    nextEpisode: { airingAt: soon + 7200, number: 1284, season: 24, name: 'The One Where Everyone Finally Talks About the Extremely Long Episode Name Nobody Can Read' },
  }),
  title('w-word', 'Kraftfahrzeughaftpflichtversicherungsgesellschaft', {
    genres: [], overview: '', year: null, seasons: [{ number: 1, watched: 1, total: 12 }],
    nextEpisode: { airingAt: soon + 600, number: 2, season: null, name: null },
  }),
  title('w-e', 'E', { kind: 'movie', status: 'plan-to-watch', runtime: null, overview: '', genres: [], year: null }),
  title('w-ja', '新世紀エヴァンゲリオン劇場版 シト新生 まごころを、君に', { kind: 'anime-series', hasNew: true, seasons: [{ number: 1, watched: 25, total: 26 }] }),
  title('w-ar', 'المؤسس عثمان: الحلقة الأخيرة من الموسم السادس', { seasons: [{ number: 1, watched: 1, total: 3 }] }),
  title('w-vi', 'Đặng Thị Ngọc Hân — Những Ngày Đẹp', { status: 'on-hold', seasons: [{ number: 1, watched: 0, total: 0 }] }),
  title('w-emoji', '🦊 Fox & <b>Friends</b> &amp; Co', { status: 'dropped', rating: 1, seasons: [{ number: 1, watched: 1, total: 100 }] }),
  title('w-op', 'One Piece', {
    kind: 'anime-series', rating: 5, score: 8.7, seasons: [{ number: 1, watched: 1050, total: 1284, aired: 1150 }],
    nextEpisode: { airingAt: soon + 3 * 86_400, number: 1151, season: 1, name: null },
  }),
  title('w-year', 'Bleach', { kind: 'anime-series', seasons: [{ number: 2004, watched: 20, total: 20 }, { number: 2005, watched: 3, total: 51 }] }),
  title('w-badimg', 'Broken Artwork', {
    kind: 'movie', status: 'completed', completedAt: ago(3), rating: 4, rewatchCount: 3, runtime: 201,
    poster: 'https://image.tmdb.org/t/p/w500/does-not-exist.jpg', backdrop: 'https://image.tmdb.org/t/p/w1280/does-not-exist.jpg',
  }),
  title('w-old', 'Le Voyage dans la Lune', { kind: 'movie', year: 1902, status: 'completed', completedAt: '2009-01-01T00:00:00Z', runtime: 14 }),
  title('w-release', 'Untitled Film', {
    kind: 'movie', status: 'plan-to-watch', nextEpisode: { airingAt: soon + 20 * 86_400, number: 1, season: null, name: 'Release', dateOnly: true },
  }),
  ...Array.from({ length: 5 }, (_, i) =>
    title(`w-same${i}`, `A Very Popular Show Airing the Same Day ${i + 1}`, {
      seasons: [{ number: 1, watched: i, total: 10 }], nextEpisode: { airingAt: soon + 2 * 86_400, number: i + 2, season: 1, name: 'Pilot' },
    }),
  ),
  ...Array.from({ length: 1000 }, (_, i) => {
    const done = (i % 5) % 2 === 0 && i % 5 !== 4
    return title(`b${i}`, `Filler Title ${i + 1}`, {
      kind: ['series', 'movie', 'anime-series', 'anime-movie'][i % 4],
      status: ['completed', 'plan-to-watch', 'completed', 'on-hold', 'dropped'][i % 5],
      completedAt: done ? ago(i % 360) : null, rating: i % 6, year: 1950 + (i % 75), genres: [GENRES[i % 8]],
      addedAt: ago(i), updatedAt: ago(i + 1), seasons: i % 2 ? [] : [{ number: 1, watched: done ? 12 : 0, total: 12 }],
    })
  }),
]

export const one = [title('o1', 'Solo', { rating: 5, status: 'completed', completedAt: ago(0), rewatchCount: 1, seasons: [{ number: 1, watched: 1, total: 1 }] })]
