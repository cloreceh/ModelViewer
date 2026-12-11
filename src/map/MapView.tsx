import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre draws map data in a background worker. Point it at the worker
// file explicitly so Vite includes it in both dev and production builds.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { BASEMAP_STYLES, OPENING_VIEW, tuneBasemap } from './basemap'
import { nationOutline, stateLines } from './boundaries'
import {
  applyUnits,
  prefetchFrame,
  registerOmProtocol,
  trackVisibleArea,
} from './omProtocol'
import { prefetchTiles } from './prefetchTiles'
import {
  addProductLayers,
  omUrls,
  tileTemplates,
  removeProductLayers,
  updateProductLayers,
  type ProductContext,
  type Theme,
} from './productLayers'
import type { ProductRuns } from '../data/useProductRuns'
import type { UnitSettings } from '../lib/units'

maplibregl.setWorkerUrl(workerUrl)
registerOmProtocol()

interface Props {
  theme: Theme
  units: UnitSettings
  runs?: ProductRuns // undefined while a new model or product loads
  frameTime?: Date // the valid time to draw
  padding: { top: number; bottom: number }
  label: string // what screen readers hear for the map region
  reloadKey: number // bumped by "Try again" to load the weather afresh
  onMap: (map: maplibregl.Map | null) => void
  onError: (message: string) => void
  onLoading: (loading: boolean) => void // the weather is still coming in
}

const debug = new URLSearchParams(window.location.search).has('debug')

// The map itself. It's made once per theme (the basemap style changes with
// it); model, product, units and hour changes swap or repoint the weather
// layers on the same map, so the view stays where it is.
export function MapView({
  theme,
  units,
  runs,
  frameTime,
  padding,
  label,
  reloadKey,
  onMap,
  onError,
  onLoading,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  // The weather now on the map, and the hour it shows.
  const shownRef = useRef<{
    ctx: ProductContext
    time: number
    reload: number
  } | null>(null)
  // The map view, kept when the theme changes and the map is rebuilt.
  const viewRef = useRef({
    center: OPENING_VIEW.center as maplibregl.LngLatLike,
    zoom: OPENING_VIEW.zoom,
  })
  const [styleReady, setStyleReady] = useState<maplibregl.Map | null>(null)
  // The hours being fetched ahead (Week 12), so a step can use them.
  const prefetchRef = useRef<{
    product: string // model/product they belong to
    hours: number[] // the hours being fetched (ms)
    controller: AbortController
  }>(null)
  const onMapRef = useRef(onMap)
  const onErrorRef = useRef(onError)
  const onLoadingRef = useRef(onLoading)
  useEffect(() => {
    onMapRef.current = onMap
    onErrorRef.current = onError
    onLoadingRef.current = onLoading
  })

  // Create the map (again when the theme changes).
  useEffect(() => {
    if (!containerRef.current) return
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: BASEMAP_STYLES[theme],
      center: viewRef.current.center,
      zoom: viewRef.current.zoom,
      // Keep the map flat and north-up, like other model viewers.
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      // Credits are in the map credits sheet instead (Week 6).
      attributionControl: false,
    })
    map.touchZoomRotate.disableRotation()
    // Weather files are read only for the area on screen (Week 12).
    trackVisibleArea(map)
    mapRef.current = map
    shownRef.current = null
    // ?debug exposes the map in the browser console (window.__map) for checks.
    if (debug) (window as unknown as { __map: maplibregl.Map }).__map = map

    // "style.load" fires as soon as the basemap style is read, before its
    // tiles arrive, so the weather download starts in parallel with them.
    map.once('style.load', () => {
      // Lighter roads and fewer labels, so the weather colors lead.
      tuneBasemap(map, theme)
      // Everything the app adds goes under the first label layer, so city
      // names stay on top of the weather colors.
      const firstLabelId = map
        .getStyle()
        .layers.find((l) => l.type === 'symbol')?.id
      const border =
        theme === 'dark' ? ['#9aa5b1', '#b5bec8'] : ['#5f6b78', '#4a5561']
      map.addSource('state-lines', { type: 'geojson', data: stateLines })
      map.addSource('nation-outline', { type: 'geojson', data: nationOutline })
      map.addLayer(
        {
          id: 'state-lines',
          type: 'line',
          source: 'state-lines',
          paint: { 'line-color': border[0], 'line-width': 0.8 },
        },
        firstLabelId,
      )
      map.addLayer(
        {
          id: 'nation-outline',
          type: 'line',
          source: 'nation-outline',
          paint: { 'line-color': border[1], 'line-width': 1.2 },
        },
        firstLabelId,
      )
      setStyleReady(map)
    })
    map.on('moveend', () => {
      viewRef.current = { center: map.getCenter(), zoom: map.getZoom() }
    })
    map.on('error', (event) =>
      onErrorRef.current(event.error?.message ?? 'Unknown map error'),
    )
    onMapRef.current(map)

    return () => {
      prefetchRef.current?.controller.abort()
      prefetchRef.current = null
      onMapRef.current(null)
      mapRef.current = null
      map.remove()
    }
  }, [theme])

  // Keep the US between the top buttons and the bottom panel. The padding
  // stays on the map, so later moves (search, zoom buttons) keep it too.
  useEffect(() => {
    mapRef.current?.setPadding({ ...padding, left: 0, right: 0 })
  }, [padding, theme])

  // Draw the weather: re-add the layers when the model, product or units
  // change; just point them at a new file when only the hour changes.
  useEffect(() => {
    const map = styleReady
    if (!map || map !== mapRef.current || !runs || !frameTime) return
    const shown = shownRef.current
    const time = frameTime.getTime()
    const ctx: ProductContext = {
      model: runs.model,
      product: runs.productId,
      runs: runs.runs,
      iemRun: runs.iemRun,
      units,
      theme,
    }
    const same =
      shown &&
      shown.reload === reloadKey &&
      shown.ctx.model === ctx.model &&
      shown.ctx.product === ctx.product &&
      shown.ctx.runs === ctx.runs &&
      shown.ctx.units === ctx.units
    if (same && shown.time === time) return
    // Fetches ahead for another product, or for hours nowhere near this
    // one (a jump with the slider), are no longer needed. A fetch for the
    // hour being stepped to keeps going: the map's reads join it.
    const productKey = `${ctx.model}/${ctx.product}`
    const ahead = prefetchRef.current
    if (
      ahead &&
      (ahead.product !== productKey || !ahead.hours.includes(time))
    ) {
      ahead.controller.abort()
      prefetchRef.current = null
    }
    try {
      if (same) {
        updateProductLayers(map, ctx, frameTime)
      } else {
        if (shown) removeProductLayers(map, shown.ctx)
        if (shown?.ctx.units !== units) applyUnits(units)
        addProductLayers(map, ctx, frameTime, 'state-lines')
      }
      shownRef.current = { ctx, time, reload: reloadKey }
      // Loading until every tile for this hour is in (Week 11, S4). "idle"
      // also fires when a file fails, so the loading state never sticks.
      onLoadingRef.current(true)
      const times = runs.main.validTimes
      const at = times.findIndex((t) => t.getTime() === time)
      // The hours either side: the next one for stepping forward, the one
      // before for stepping back (usually already on the phone, so it costs
      // little).
      const neighbors = [times[at + 1], at > 0 ? times[at - 1] : undefined]
      map.once('idle', () => {
        if (mapRef.current !== map) return
        onLoadingRef.current(false)
        // Once this hour is drawn, fetch the hours either side ahead for
        // the area on screen (Week 12), so a step reads from the phone:
        // Open-Meteo files into the block cache, IEM tiles into the service
        // worker's cache. Only if this is still the hour on screen and
        // there's a connection.
        const now = shownRef.current
        if (
          at < 0 ||
          !navigator.onLine ||
          now?.ctx !== ctx ||
          now.time !== time
        )
          return
        // The previous fetches (around the last hour) are left to finish:
        // they share hours with these, and they're small.
        const hours = neighbors.filter((h): h is Date => h !== undefined)
        const controller = new AbortController()
        prefetchRef.current = {
          product: productKey,
          hours: hours.map((h) => h.getTime()),
          controller,
        }
        for (const hour of hours) {
          prefetchFrame(omUrls(ctx, hour), controller.signal)
          prefetchTiles(map, tileTemplates(ctx, hour), controller.signal)
        }
      })
    } catch (error) {
      onLoadingRef.current(false)
      onErrorRef.current((error as Error).message)
    }
  }, [styleReady, runs, frameTime, units, theme, reloadKey])

  return (
    <div ref={containerRef} className="map" role="region" aria-label={label} />
  )
}
