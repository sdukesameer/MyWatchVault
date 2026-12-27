import { useCallback, useState } from 'react'
import { hueOf, isTmdbImage, sized } from '@/lib/format'
import { cn } from '@/lib/cn'

/**
 * A poster that is never a broken box.
 *
 * Underneath is always a designed cover (a quiet colour seeded by the title,
 * with the name set in type), so missing artwork still looks deliberate. The real
 * image fades in over it once it has loaded, and if it fails the cover simply
 * stays. TMDB images are requested at the displayed size with a 2x variant.
 */
export function Poster({
  src,
  title,
  className,
  size = 'w342',
  eager = false,
  rounded = 'rounded-xl',
}: {
  src: string | null | undefined
  title: string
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
  const double = size === 'w185' ? 'w342' : size === 'w342' ? 'w500' : 'w780'
  const isTmdb = isTmdbImage(src)

  return (
    <div className={cn('relative aspect-[2/3] overflow-hidden bg-surface-2', rounded, className)}>
      <div
        className="absolute inset-0 flex items-center justify-center p-3 text-center font-display font-medium text-white/90"
        style={{ background: `hsl(${hue} 16% 24%)` }}
        aria-hidden={size === 'w185' || state === 'loaded'}
      >
        {/* A thumbnail always has the name beside it, so an initial is enough. */}
        {size === 'w185' ? (title.match(/[\p{L}\p{N}]/u)?.[0] ?? [...title][0]) : <span className="line-clamp-4 wrap-anywhere text-[clamp(0.75rem,1.1vw,1rem)] leading-tight">{title}</span>}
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
        style={{ background: `linear-gradient(180deg, hsl(${hue} 16% 50% / .35), transparent), var(--color-bg)` }}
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
