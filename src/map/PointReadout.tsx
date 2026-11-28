import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import { X } from 'lucide-react'
import { MODELS, type ProductId } from '../data/catalog'
import {
  coordinatesLabel,
  readItem,
  readoutPlan,
  type PointValue,
  type ReadoutItem,
} from '../data/openmeteo/pointValues'
import type { ProductRuns } from '../data/useProductRuns'
import { formatReading, type UnitSettings } from '../lib/units'
import { runName, shortValid } from '../lib/time'
import type { Spot } from '../state/store'

interface Props {
  map: maplibregl.Map | null
  spot: Spot
  runs?: ProductRuns // undefined while a new model or product loads
  productId: ProductId
  frameTime?: Date
  units: UnitSettings
  // Bumped when the readout is opened from search, so focus moves to its
  // heading (Week 7 spec). A tap on the map leaves focus where it is.
  focusKey: number
  onClose: () => void
}

interface Row {
  key: string
  label: string
  text: string
  spoken: string
  pending: boolean // still waiting for the map to load this value
}

// What a row says, from its plan item and the value read (if any).
function rowFor(
  item: ReadoutItem,
  value: PointValue | undefined,
  settled: boolean,
  units: UnitSettings,
  previous?: Row,
): Row {
  const base = { key: item.key, label: item.label }
  const source = item.source
  if (source.kind === 'note') {
    const pending = source.text === 'Loading'
    return {
      ...base,
      text: pending ? '…' : source.text,
      spoken: pending ? 'Loading' : source.text,
      pending,
    }
  }
  if (value?.kind === 'band') {
    const band = value.band
    const text = !band
      ? 'Under 5 dBZ'
      : band.to === undefined
        ? `${band.from}+ dBZ`
        : `${band.from} to ${band.to} dBZ`
    return {
      ...base,
      text,
      spoken: text.replace('dBZ', 'D B Z'),
      pending: false,
    }
  }
  if (value?.kind === 'value' && source.kind === 'om') {
    const reading = formatReading(
      value.value,
      source.quantity,
      source.level,
      units,
      value.direction,
    )
    return { ...base, ...reading, pending: false }
  }
  if (settled) {
    // The map finished loading and still has nothing here (outside the
    // model's area, or the file didn't load).
    return {
      ...base,
      text: 'Value unavailable',
      spoken: 'Value unavailable',
      pending: false,
    }
  }
  // Keep the last value on screen (dimmed) until the new hour's loads.
  if (previous && previous.key === item.key && previous.label === item.label) {
    return { ...previous, pending: true }
  }
  return { ...base, text: '…', spoken: 'Loading', pending: true }
}

// The tap readout (screen 05): a card with the values at the pinned spot
// for each layer of the current product, on the selected model. It stays
// pinned and follows hour, product and model changes. Values come from
// the map files (pointValues.ts), so they match the map under the pin.
export function PointReadout({
  map,
  spot,
  runs,
  productId,
  frameTime,
  units,
  focusKey,
  onClose,
}: Props) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [rows, setRows] = useState<Row[]>([])
  const rowsRef = useRef<Row[]>([])
  const [announcement, setAnnouncement] = useState('')

  const plan = useMemo(
    () =>
      runs && frameTime && runs.productId === productId
        ? readoutPlan(runs, frameTime)
        : undefined,
    [runs, frameTime, productId],
  )

  // Read the values, and again whenever the map goes idle (it has then
  // loaded every file it needs, so anything still missing isn't coming).
  useEffect(() => {
    if (!map || !plan) return
    let cancelled = false
    let settled = false
    const read = async () => {
      const values = await Promise.all(
        plan.map((item) => readItem(item, spot.lat, spot.lon, map.getZoom())),
      )
      if (cancelled) return
      const previous = rowsRef.current
      const next = plan.map((item, i) =>
        rowFor(item, values[i], settled, units, previous[i]),
      )
      rowsRef.current = next
      setRows(next)
      // Read out the new values once they're all in (status message).
      if (next.every((r) => !r.pending)) {
        setAnnouncement(next.map((r) => `${r.label} ${r.spoken}`).join(', '))
      }
    }
    void read()
    const onIdle = () => {
      settled = true
      void read()
    }
    map.on('idle', onIdle)
    // The map may already be idle (nothing new to load): settle anyway.
    const timer = window.setTimeout(() => {
      if (map.loaded() && !map.isMoving()) onIdle()
    }, 1500)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      map.off('idle', onIdle)
    }
  }, [map, plan, spot, units])

  // Pin on the map at the spot (screen 05).
  useEffect(() => {
    if (!map) return
    const marker = new maplibregl.Marker({
      element: pinElement(),
      anchor: 'bottom',
    })
      .setLngLat([spot.lon, spot.lat])
      .addTo(map)
    return () => {
      marker.remove()
    }
  }, [map, spot])

  useEffect(() => {
    if (focusKey > 0) headingRef.current?.focus()
  }, [focusKey])

  const model = runs ? MODELS[runs.model].label : undefined
  const title = coordinatesLabel(spot.lat, spot.lon)

  return (
    <section className="readout" aria-labelledby="readout-title">
      <div className="readout-title-row">
        <h2
          id="readout-title"
          ref={headingRef}
          className="readout-title t-headline"
          tabIndex={-1}
        >
          {title}
        </h2>
        <button
          type="button"
          className="readout-close"
          aria-label="Close readout"
          onClick={onClose}
        >
          <X size={18} strokeWidth={2} aria-hidden />
        </button>
      </div>
      <dl className="readout-rows" aria-busy={rows.some((r) => r.pending)}>
        {rows.map((r) => (
          <div key={r.key} className="readout-row">
            <dt className="t-callout">{r.label}</dt>
            <dd
              className={`t-body-strong${r.pending ? ' readout-pending' : ''}`}
              aria-label={r.spoken}
            >
              {r.text}
            </dd>
          </div>
        ))}
      </dl>
      {runs && frameTime && (
        <p className="readout-run t-caption">
          {model} {runName(runs.main.referenceTime)} · Valid{' '}
          {shortValid(frameTime)}
        </p>
      )}
      <div className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </div>
    </section>
  )
}

// A filled map pin (Lucide map-pin's outline, filled in `text` with a
// `surface` dot), pointing at the spot. Not a stop for taps or screen
// readers; the readout card says where it is.
function pinElement(): HTMLElement {
  const el = document.createElement('div')
  el.className = 'readout-pin'
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML =
    '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" fill="currentColor" stroke="var(--ui-surface)" stroke-width="1.5"/>' +
    '<circle cx="12" cy="10" r="3" fill="var(--ui-surface)"/>' +
    '</svg>'
  return el
}
