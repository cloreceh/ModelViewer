import * as maplibregl from 'maplibre-gl'
import {
  BrowserBlockCache,
  currentBounds,
  defaultOmProtocolSettings,
  getProtocolInstance,
  getRanges,
  omProtocol,
  updateCurrentBounds,
  type OmProtocolSettings,
} from '@openmeteo/weather-map-layer'
import { buildColorScales } from '../data/colorScales'
import { DEFAULT_UNITS, type UnitSettings } from '../lib/units'

// Pieces of weather files kept on the phone (Week 12). The map layer reads
// files in blocks; with this cache each block is stored in the browser's
// Cache API, so stepping back, switching back to a product and opening
// the app again read from the phone instead of the network. It also lets
// hours already viewed draw with no connection. Oldest blocks go first
// once the cap is reached.
const BLOCK_CACHE_BYTES = 250 * 1024 * 1024

// The Cache API only exists on secure pages (https or localhost) and not in
// the tests; without it the map layer keeps a small cache in memory.
const blockCache =
  typeof caches === 'undefined'
    ? undefined
    : new BrowserBlockCache({
        cacheName: 'weather-blocks',
        maxBytes: BLOCK_CACHE_BYTES,
      })

// The map layer's settings, with our color scales on top of its own.
// Kept as one object so changing units updates it in place.
const settings: OmProtocolSettings = {
  ...defaultOmProtocolSettings,
  fileReaderConfig: {
    ...defaultOmProtocolSettings.fileReaderConfig,
    ...(blockCache ? { cache: blockCache } : {}),
  },
  colorScales: { ...defaultOmProtocolSettings.colorScales },
  // Decoded fields kept in memory, one per variable and hour (the map
  // layer's default is 2). Going back to an hour seen recently then skips
  // reading and decoding its file and only redraws the tiles (Week 12,
  // for scrubbing back and forth). 16 is about 8 hours of SLP and precip;
  // at most around 120 MB for HRRR over the whole country.
  maxStatesWithData: 16,
}

// Swaps in the color scales for a units setting. Layers pick them up on
// their next tile request (their addresses carry a units key to force it).
export function applyUnits(units: UnitSettings) {
  Object.assign(settings.colorScales, buildColorScales(units))
}

let registered = false

// Teach MapLibre to read om:// addresses (Open-Meteo weather files).
// Call once, before any map is created.
export function registerOmProtocol(units: UnitSettings = DEFAULT_UNITS) {
  applyUnits(units)
  if (registered) return
  maplibregl.addProtocol('om', (params, abortController) =>
    omProtocol(params, abortController, settings),
  )
  registered = true
}

// Read only the part of each file the map shows (Week 12). The map layer
// pads the area out to whole tiles, so small pans stay inside it; a pan
// past it reads the new area (from the block cache where it can).
// Called whenever the map starts loading tiles, as in the map layer's own
// partial-requests example, so new tiles always ask for the right area.
export function trackVisibleArea(map: maplibregl.Map) {
  const update = () => {
    const [[west, south], [east, north]] = map.getBounds().toArray()
    updateCurrentBounds([west, south, east, north])
  }
  update()
  map.on('dataloading', update)
}

// Downloads the blocks one om:// address needs for the area on screen into
// the block cache, without drawing anything (Week 12: the next hour, so a
// step reads from the phone). Only the requested variable is fetched, not
// the whole file.
export async function prefetchOmUrl(url: string, signal: AbortSignal) {
  if (!blockCache) return
  const address = url.replace(/^om:\/\//, '')
  const [fileUrl, query = ''] = address.split('?')
  const variable = new URLSearchParams(query).get('variable')
  // The dataset is the path segment after data_spatial/
  const dataset = fileUrl.match(/\/data_spatial\/([^/]+)\//)?.[1]
  const domain = settings.domainOptions.find((d) => d.value === dataset)
  if (!variable || !domain) return
  const ranges = getRanges(domain.grid, currentBounds)
  await getProtocolInstance(settings).omFileReader.prefetchVariable(
    fileUrl,
    variable,
    ranges,
    signal,
  )
}

// Prefetches every address for one hour, one read per file and variable
// (a product's shading and contours can share a variable). Failures are
// ignored: the hour still loads normally when it's picked.
export function prefetchFrame(urls: string[], signal: AbortSignal) {
  const seen = new Set<string>()
  for (const url of urls) {
    const [file, query = ''] = url.split('?')
    const key = `${file}?${new URLSearchParams(query).get('variable')}`
    if (seen.has(key)) continue
    seen.add(key)
    prefetchOmUrl(url, signal).catch(() => {})
  }
}
