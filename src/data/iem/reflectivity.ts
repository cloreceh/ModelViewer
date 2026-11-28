// HRRR simulated reflectivity tiles from the Iowa Environmental Mesonet (IEM).
// Open-Meteo doesn't have reflectivity, so this is the v1 source (HRRR only).
const IEM = 'https://mesonet.agron.iastate.edu'

// IEM makes tiles every 15 minutes out to forecast hour 18 (minute 1080),
// even on HRRR runs that go to 48 hours.
export const IEM_LAST_MINUTE = 1080

export interface IemRun {
  runTime: Date // the HRRR run IEM's newest tiles come from
}

let runRequest: Promise<IemRun> | undefined

// IEM's run info file says which HRRR run its tiles are from.
export function fetchIemRun(): Promise<IemRun> {
  if (runRequest) return runRequest
  runRequest = fetch(`${IEM}/data/gis/images/4326/hrrr/refd_1080.json`)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`IEM run lookup failed (${response.status})`)
      }
      return response.json() as Promise<{ model_init_utc: string }>
    })
    .then((json) => ({ runTime: new Date(json.model_init_utc) }))
  // Forget a failed lookup so the next try starts fresh.
  runRequest.catch(() => (runRequest = undefined))
  return runRequest
}

// Minutes from the IEM run to a valid time, rounded to IEM's 15-minute steps.
export function iemMinute(run: IemRun, validTime: Date): number {
  const minutes = (validTime.getTime() - run.runTime.getTime()) / 60_000
  return Math.round(minutes / 15) * 15
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

// Tile address template for one valid time, or null when IEM has no tile
// for it (before the run started or past F18).
export function reflectivityTiles(run: IemRun, validTime: Date): string | null {
  const minute = iemMinute(run, validTime)
  if (minute < 0 || minute > IEM_LAST_MINUTE) return null
  const r = run.runTime
  const stamp = `${r.getUTCFullYear()}${pad(r.getUTCMonth() + 1)}${pad(r.getUTCDate())}${pad(r.getUTCHours())}${pad(r.getUTCMinutes())}`
  return `${IEM}/cache/tile.py/1.0.0/hrrr::REFD-F${pad(minute, 4)}-${stamp}/{z}/{x}/{y}.png`
}

// ---------- Reflectivity in the tap readout (Week 10) ----------

// IEM's tiles are already colored, so the readout reads the tile's pixel
// at the spot and matches it to the nearest N0Q band color (the legend's
// colors, at the middle of each 5 dBZ band). Good to a 5 dBZ band, which is
// what the legend shows too.
export interface DbzBand {
  from: number
  to?: number // undefined for the top band (75+)
}

// The legend's reflectivity colors (map/legendData.ts), as RGB.
const N0Q_BANDS: [number, [number, number, number]][] = [
  [5, [0x4b, 0x64, 0xa1]],
  [10, [0x51, 0x8b, 0xbb]],
  [15, [0x6f, 0xd6, 0xe8]],
  [20, [0x10, 0xcd, 0x17]],
  [25, [0x0d, 0x9e, 0x11]],
  [30, [0x09, 0x6f, 0x0c]],
  [35, [0x98, 0xa8, 0x06]],
  [40, [0xff, 0xc4, 0x00]],
  [45, [0xff, 0x8f, 0x00]],
  [50, [0xcd, 0x00, 0x00]],
  [55, [0x7f, 0x00, 0x00]],
  [60, [0xff, 0xb3, 0xff]],
  [65, [0xea, 0x2b, 0xec]],
  [70, [0x79, 0x00, 0xe2]],
  [75, [0x05, 0xcc, 0xd0]],
]

// The band whose color is nearest a pixel; null for a see-through pixel
// (no echo, under 5 dBZ).
export function bandForPixel(
  r: number,
  g: number,
  b: number,
  a: number,
): DbzBand | null {
  if (a < 64) return null
  let best = 0
  let bestDistance = Infinity
  N0Q_BANDS.forEach(([, [br, bg, bb]], i) => {
    const d = (r - br) ** 2 + (g - bg) ** 2 + (b - bb) ** 2
    if (d < bestDistance) {
      bestDistance = d
      best = i
    }
  })
  const from = N0Q_BANDS[best][0]
  return { from, to: N0Q_BANDS[best + 1]?.[0] }
}

// Web Mercator tile and pixel (256 px tiles) for a spot at a zoom.
export function tilePixel(lat: number, lon: number, zoom: number) {
  const n = 2 ** zoom
  const x = ((lon + 180) / 360) * n
  const rad = (lat * Math.PI) / 180
  const y =
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n
  return {
    x: Math.floor(x),
    y: Math.floor(y),
    px: Math.min(255, Math.floor((x % 1) * 256)),
    py: Math.min(255, Math.floor((y % 1) * 256)),
  }
}

// A few recent tiles, so idle re-reads and hour steps back don't refetch.
const tileCache = new Map<string, Promise<ImageData | undefined>>()
const TILE_CACHE_SIZE = 8

function loadTile(url: string): Promise<ImageData | undefined> {
  const cached = tileCache.get(url)
  if (cached) return cached
  const request = fetch(url, { mode: 'cors' })
    .then((response) => (response.ok ? response.blob() : undefined))
    .then(async (blob) => {
      if (!blob) return undefined
      const image = await createImageBitmap(blob)
      const canvas =
        typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(image.width, image.height)
          : Object.assign(document.createElement('canvas'), {
              width: image.width,
              height: image.height,
            })
      const context = canvas.getContext('2d') as
        CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
      if (!context) return undefined
      context.drawImage(image, 0, 0)
      return context.getImageData(0, 0, image.width, image.height)
    })
    .catch(() => undefined)
  request.then((data) => {
    if (!data) tileCache.delete(url)
  })
  tileCache.set(url, request)
  while (tileCache.size > TILE_CACHE_SIZE) {
    tileCache.delete(tileCache.keys().next().value!)
  }
  return request
}

// The dBZ band at a spot, from the tile the map would show at this zoom
// (IEM serves zooms up to 10). Undefined if the tile couldn't be read.
export async function reflectivityAt(
  tiles: string,
  lat: number,
  lon: number,
  mapZoom: number,
): Promise<DbzBand | null | undefined> {
  const zoom = Math.max(0, Math.min(10, Math.round(mapZoom) + 1))
  const { x, y, px, py } = tilePixel(lat, lon, zoom)
  const url = tiles
    .replace('{z}', String(zoom))
    .replace('{x}', String(x))
    .replace('{y}', String(y))
  const data = await loadTile(url)
  if (!data) return undefined
  const i = (py * data.width + px) * 4
  return bandForPixel(
    data.data[i],
    data.data[i + 1],
    data.data[i + 2],
    data.data[i + 3],
  )
}
