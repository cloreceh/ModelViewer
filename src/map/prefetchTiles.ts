import type { Map as MapLibreMap } from 'maplibre-gl'
import { tilePixel } from '../data/iem/reflectivity'

// Fetches IEM reflectivity tiles for the area on screen ahead of time
// (Week 12), so stepping to that hour draws from the phone. The service
// worker keeps IEM tiles (vite.config.ts), so these fetches land where the
// map's own requests will look. Same zoom rule as the map and the tap
// readout: the map zoom rounded, plus one for 256 px tiles, up to IEM's 10.
const MAX_TILES = 40 // a phone screen needs about 6 to 20

export function prefetchTiles(
  map: MapLibreMap,
  templates: string[],
  signal: AbortSignal,
) {
  if (templates.length === 0) return
  const zoom = Math.max(0, Math.min(10, Math.round(map.getZoom()) + 1))
  const bounds = map.getBounds()
  const clampLat = (lat: number) => Math.max(-85, Math.min(85, lat))
  const nw = tilePixel(clampLat(bounds.getNorth()), bounds.getWest(), zoom)
  const se = tilePixel(clampLat(bounds.getSouth()), bounds.getEast(), zoom)
  const n = 2 ** zoom
  const urls: string[] = []
  for (let x = nw.x; x <= se.x; x++) {
    for (let y = Math.max(0, nw.y); y <= Math.min(n - 1, se.y); y++) {
      const tx = ((x % n) + n) % n
      for (const template of templates) {
        urls.push(
          template
            .replace('{z}', String(zoom))
            .replace('{x}', String(tx))
            .replace('{y}', String(y)),
        )
      }
    }
  }
  for (const url of urls.slice(0, MAX_TILES)) {
    fetch(url, { mode: 'cors', signal }).catch(() => {})
  }
}
