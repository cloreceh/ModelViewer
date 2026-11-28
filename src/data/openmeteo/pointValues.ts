import {
  getValueFromLatLong,
  variableIsAccumulated,
} from '@openmeteo/weather-map-layer'
import {
  dataScale,
  datasetFor,
  product,
  type ModelId,
  type ProductId,
} from '../catalog'
import { omFileUrl, type Dataset } from './mapSources'
import type { RunInfo } from './runs'
import {
  reflectivityAt,
  reflectivityTiles,
  type DbzBand,
  type IemRun,
} from '../iem/reflectivity'
import type { Level, Quantity } from '../../lib/units'

// Tap readout values (code plan piece 4, Week 7 plan, built Week 10).
// Values are read from the same map files the map draws, with the map
// layer's own getValueFromLatLong, so the readout matches the colors under
// the pin and needs no extra API calls. Reflectivity comes from IEM's tile
// at the spot (pixel color back to its dBZ band). No Forecast API fallback:
// a value the map hasn't loaded yet is read again when the map goes idle.

// What one readout row reads.
export type ReadoutSource =
  | {
      kind: 'om'
      url: string // om:// address of the file the map layer reads
      quantity: Quantity
      level: Level
      scale: number // dataset units per data unit (ECMWF Pa = 100)
      withDirection: boolean // add "from 250°" (wind rows)
    }
  | { kind: 'iem'; tiles: string }
  | { kind: 'note'; text: string } // nothing to read at this hour

export interface ReadoutItem {
  key: string
  label: string
  source: ReadoutSource
}

export interface ReadoutContext {
  model: ModelId
  productId: ProductId
  runs: Partial<Record<Dataset, RunInfo>>
  iemRun?: IemRun
}

const LABEL: Record<Quantity, string> = {
  temperature: 'Temperature',
  wind: 'Wind',
  precipitation: 'Precipitation',
  precipitableWater: 'Precipitable water',
  snow: 'Snowfall',
  pressure: 'Sea-level pressure',
  height: 'Height',
  cape: 'CAPE',
}

const sameTime = (a: Date, b: Date) => a.getTime() === b.getTime()

// "500mb height" from geopotential_height_500hPa.
function heightLabel(variable: string): string {
  const level = variable.match(/_(\d+)hPa$/)?.[1]
  return level ? `${level}mb height` : 'Height'
}

// The rows for the current model, product and hour: one per layer that has
// a value (shading, isobars or heights, barbs), in the product's order.
// The freezing line repeats the temperature row, so it's left out; barbs on
// the shaded wind add their direction to that row instead of a new one.
export function readoutPlan(
  ctx: ReadoutContext,
  validTime: Date,
): ReadoutItem[] {
  const p = product(ctx.productId)
  const shadedVariables = new Set(
    p.layers.flatMap((l) => (l.kind === 'shaded' ? [l.variable] : [])),
  )
  const barbVariables = new Set(
    p.layers.flatMap((l) => (l.kind === 'barbs' ? [l.variable] : [])),
  )
  const items: ReadoutItem[] = []

  p.layers.forEach((layer, i) => {
    const key = `${ctx.productId}-${i}`
    if (layer.kind === 'iem-reflectivity') {
      const tiles = ctx.iemRun ? reflectivityTiles(ctx.iemRun, validTime) : null
      items.push({
        key,
        label: 'Reflectivity',
        source: tiles
          ? { kind: 'iem', tiles }
          : {
              kind: 'note',
              text: `No reflectivity after F${p.maxForecastHour ?? 18}`,
            },
      })
      return
    }
    if (layer.kind === 'contour' && layer.style === 'freezing') return
    if (layer.kind === 'barbs' && shadedVariables.has(layer.variable)) return

    const quantity: Quantity = layer.kind === 'barbs' ? 'wind' : layer.quantity
    const label =
      layer.kind === 'contour' && layer.quantity === 'height'
        ? heightLabel(layer.variable)
        : LABEL[quantity]
    const run = ctx.runs[datasetFor(ctx.model, layer.variable)]
    if (!run) {
      items.push({ key, label, source: { kind: 'note', text: 'Loading' } })
      return
    }
    const atF00 = sameTime(validTime, run.referenceTime)
    if (variableIsAccumulated(layer.variable) && atF00) {
      // Totals start one hour in (Week 3): nothing to read at F00.
      items.push({
        key,
        label,
        source: { kind: 'note', text: 'Starts at F01' },
      })
      return
    }
    if (!run.validTimes.some((t) => sameTime(t, validTime))) {
      items.push({
        key,
        label,
        source: { kind: 'note', text: 'Not at this hour' },
      })
      return
    }
    items.push({
      key,
      label,
      source: {
        kind: 'om',
        url: omFileUrl(run, validTime, layer.variable),
        quantity,
        level: p.level,
        scale: dataScale(run.dataset, layer.variable),
        withDirection:
          quantity === 'wind' &&
          (layer.kind === 'barbs' || barbVariables.has(layer.variable)),
      },
    })
  })
  return items
}

// A value read at a spot: a number still in data units (°C, m/s, mm, hPa,
// m), or a reflectivity band in dBZ (null when there's no echo).
export type PointValue =
  | { kind: 'value'; value: number; direction?: number }
  | { kind: 'band'; band: DbzBand | null }

// Reads one row at a spot. Undefined when the map hasn't loaded that file
// yet (or the spot is outside the model's area): the readout tries again
// when the map goes idle.
export async function readItem(
  item: ReadoutItem,
  lat: number,
  lon: number,
  zoom: number,
): Promise<PointValue | undefined> {
  const source = item.source
  if (source.kind === 'note') return undefined
  if (source.kind === 'iem') {
    const band = await reflectivityAt(source.tiles, lat, lon, zoom)
    return band === undefined ? undefined : { kind: 'band', band }
  }
  try {
    const { value, direction } = await getValueFromLatLong(
      lat,
      lon,
      source.url,
      zoom,
    )
    if (!Number.isFinite(value)) return undefined
    return {
      kind: 'value',
      value: value / source.scale,
      direction: source.withDirection ? direction : undefined,
    }
  } catch {
    // "State not found": the map hasn't asked for this file yet.
    return undefined
  }
}

// "29.76° N, 95.37° W" (readout title, Week 7 decision).
export function coordinatesLabel(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S'
  const ew = lon >= 0 ? 'E' : 'W'
  return `${Math.abs(lat).toFixed(2)}° ${ns}, ${Math.abs(lon).toFixed(2)}° ${ew}`
}
