import { useCallback, useState } from 'react'
import { Clapperboard, Film, Sparkles, Tv } from 'lucide-react'
import type { Kind } from '@shared/types'
import { hueOf, sized } from '@/lib/format'
import { cn } from '@/lib/cn'

const KIND_ICON: Record<Kind, typeof Tv> = {
  series: Tv,
  movie: Film,
  'anime-series': Sparkles,
  'anime-movie': Clapperboard,
}

/**
 * A poster that is never a broken box.
 *
 * Underneath is always a designed cover (a gradient seeded by the title, with
 * the name set in type), so missing artwork still looks deliberate. The real
 * image fades in over it once it has loaded, and if it fails the cover simply
 * stays. TMDB images are requested at the displayed size with a 2x variant.
 */
export function Poster({
  src,
  title,
  kind,
  className,
  size = 'w342',
  eager = false,
  rounded = 'rounded-xl',
}: {
  src: string | null | undefined
  title: string
  kind: Kind
  className?: string
  size?: 'w185' | 'w342' | 'w500'
  eager?: boolean
  rounded?: string
}) {
  const url = sized(src, size)
  // State is keyed by URL rather than reset in an effect: a cached image fires
  // onLoad before effects run, and a reset afterwards left it invisible forever.
  const [loaded, setLoaded] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const state = !url || failed === url ? 'failed' : loaded === url ? 'loaded' : 'loading'
  // Catches an image that finished before React attached its listener.
  const imgRef = useCallback(
    (img: HTMLImageElement | null) => {
      if (img?.complete && img.naturalWidth > 0 && url) setLoaded(url)
    },
    [url],
  )

  const hue = hueOf(title)
  const Icon = KIND_ICON[kind] ?? Film
  const double = size === 'w185' ? 'w342' : size === 'w342' ? 'w500' : 'w780'
  const isTmdb = Boolean(src?.includes('image.tmdb.org'))

  return (
    <div className={cn('relative aspect-[2/3] overflow-hidden bg-surface-2', rounded, className)}>
      <div
        className="absolute inset-0 flex flex-col justify-between p-3"
        style={{
          background: `radial-gradient(120% 80% at 20% 10%, hsl(${hue} 70% 45% / .55), transparent 60%),
                       radial-gradient(100% 70% at 90% 100%, hsl(${(hue + 60) % 360} 70% 40% / .5), transparent 60%),
                       linear-gradient(160deg, hsl(${hue} 30% 16%), hsl(${(hue + 40) % 360} 35% 9%))`,
        }}
        aria-hidden={state === 'loaded'}
      >
        <Icon className="size-5 text-white/50" />
        <span className="line-clamp-4 font-display text-[clamp(0.75rem,1.1vw,1rem)] leading-tight font-semibold text-white/90">
          {title}
        </span>
      </div>
      {url && state !== 'failed' && (
        <img
          ref={imgRef}
          src={url}
          srcSet={isTmdb ? `${url} 1x, ${sized(src, double)} 2x` : undefined}
          alt={title}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          // Some hosts refuse hotlinks that carry a referrer.
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(url)}
          onError={() => setFailed(url)}
          className={cn(
            'absolute inset-0 size-full object-cover transition-opacity duration-500',
            state === 'loaded' ? 'opacity-100' : 'opacity-0',
          )}
        />
      )}
    </div>
  )
}

/** Wide artwork for heroes and headers, with the same fallback idea. */
export function Backdrop({ src, fallback, title, className }: { src: string | null; fallback?: string | null; title: string; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const hue = hueOf(title)
  const wanted = src ? sized(src, 'w1280') : fallback ? sized(fallback, 'w780') : null
  const url = wanted && failed !== wanted ? wanted : null
  return (
    <div className={cn('absolute inset-0 overflow-hidden', className)} aria-hidden>
      <div
        className="absolute inset-0"
        style={{ background: `radial-gradient(80% 90% at 70% 20%, hsl(${hue} 70% 35% / .6), transparent 70%), linear-gradient(180deg, hsl(${hue} 30% 12%), var(--color-bg))` }}
      />
      {url && (
        <img
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(url)}
          className={cn('absolute inset-0 size-full animate-fade-in object-cover', !src && 'scale-110 blur-2xl')}
        />
      )}
    </div>
  )
}
