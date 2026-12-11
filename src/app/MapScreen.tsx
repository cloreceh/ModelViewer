import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { LoaderCircle, WifiOff } from 'lucide-react'
import { LocationSearchSheet } from '../features/location-search/LocationSearchSheet'
import { SettingsScreen } from '../features/settings/SettingsScreen'
import { PointReadout } from '../map/PointReadout'
import type { Place } from '../state/store'
import {
  DEFAULT_PRODUCT,
  MODELS,
  isAvailable,
  product,
  type ModelId,
  type ProductId,
} from '../data/catalog'
import { useProductRuns } from '../data/useProductRuns'
import {
  hourLabel,
  hourRange,
  hoursBetween,
  indexAtHour,
  runName,
  shortValid,
  snapIndex,
  spokenValid,
} from '../lib/time'
import { ModelSwitchSheet } from '../features/model-switch/ModelSwitchSheet'
import { ProductPickerSheet } from '../features/product-picker/ProductPickerSheet'
import { CreditsSheet } from '../map/CreditsSheet'
import { LegendSheet } from '../map/LegendSheet'
import { useToast } from '../state/toast'
import { Toast } from '../ui/Toast'
import { Legend } from '../map/Legend'
import { CreditsButton, TopButtons, ZoomButtons } from '../map/MapButtons'
import { MapView } from '../map/MapView'
import { firstHourIndex } from '../map/productLayers'
import { OPENING_VIEW } from '../map/basemap'
import { useAppStore } from '../state/store'
import { useTheme } from '../state/theme'
import { BottomPanel } from '../time/BottomPanel'
import { APP_NAME } from './version'
import { useOnline } from '../lib/useOnline'

type SheetName = 'models' | 'products' | 'legend' | 'credits' | 'search'

// Two taps this close together are a double-tap zoom, not a pin.
const DOUBLE_TAP_MS = 300
// Zoom a search result opens at (or closer, if the map already is).
const SEARCH_ZOOM = 6
// The loading state (S4) only shows when an hour takes longer than this,
// so quick steps don't flash the map.
const LOADING_DELAY_MS = 400

// True once `on` has stayed true for `ms`; false as soon as it isn't.
function useDelayed(on: boolean, ms: number): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!on) return
    const timer = window.setTimeout(() => setShown(true), ms)
    return () => {
      window.clearTimeout(timer)
      setShown(false)
    }
  }, [on, ms])
  return on && shown
}

// The view before a model or product switch, for the way back and for working out
// whether the kept valid time had to move.
interface Switch {
  key: string // model/product being switched to
  before: { model: ModelId; productId: ProductId; validTime?: number }
  toasted: boolean
}

// The map screen (02): the map, the buttons on it, the floating legend and
// the bottom panel.
export function MapScreen() {
  const model = useAppStore((s) => s.model)
  const productId = useAppStore((s) => s.productId)
  const validTime = useAppStore((s) => s.validTime)
  const requestedHour = useAppStore((s) => s.requestedHour)
  const units = useAppStore((s) => s.units)
  const legendLabels = useAppStore((s) => s.legendLabels)
  const setModel = useAppStore((s) => s.setModel)
  const setProduct = useAppStore((s) => s.setProduct)
  const setValidTime = useAppStore((s) => s.setValidTime)
  const restore = useAppStore((s) => s.restore)
  const recentProducts = useAppStore((s) => s.recentProducts)
  const showToast = useToast((s) => s.show)
  const toggleLegendLabels = useAppStore((s) => s.toggleLegendLabels)
  const pinned = useAppStore((s) => s.pinned)
  const setPinned = useAppStore((s) => s.setPinned)
  const recentPlaces = useAppStore((s) => s.recentPlaces)
  const addRecentPlace = useAppStore((s) => s.addRecentPlace)
  const theme = useTheme()

  const {
    data,
    error: runError,
    retry: retryRuns,
  } = useProductRuns(model, productId)
  const online = useOnline()
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [mapError, setMapError] = useState<string>()
  const [mapLoading, setMapLoading] = useState(false)
  // Bumped by "Try again" so the map loads the weather afresh (S6).
  const [reloadKey, setReloadKey] = useState(0)
  const [preview, setPreview] = useState<number>()
  const [announcement, setAnnouncement] = useState('')
  const [sheet, setSheet] = useState<SheetName>()
  // Settings covers the map (07) but the map stays underneath, so units
  // and theme change it in place and Back returns to the same view.
  const [settings, setSettings] = useState<'top' | 'about'>()
  const [readoutFocus, setReadoutFocus] = useState(0)
  const switchRef = useRef<Switch | null>(null)

  const p = product(productId)
  // The way back after a switch moved the view, named for where it goes
  // ("Back to HRRR", or "Back to CAPE" when only the product changed).
  // Was "Undo", which read as unclear in the Week 12 walkthrough.
  const undo = (before: Switch['before']) => ({
    label: `Back to ${
      before.model !== useAppStore.getState().model
        ? MODELS[before.model].label
        : product(before.productId).shortLabel
    }`,
    run: () => restore(before),
  })

  // A run that lacks one of the product's fields falls back to SLP and
  // precipitation, with a way back (S3).
  useEffect(() => {
    if (!data || data.available || productId === DEFAULT_PRODUCT) return
    const pending = switchRef.current
    setProduct(DEFAULT_PRODUCT)
    if (pending) {
      showToast(
        `${MODELS[model].label} ${runName(data.main.referenceTime)} has no ${product(productId).shortLabel.toLowerCase()}. Showing SLP and precip.`,
        undo(pending.before),
      )
      switchRef.current = {
        ...pending,
        key: `${model}/${DEFAULT_PRODUCT}`,
        toasted: true,
      }
    }
    // undo() only reads its argument
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, productId, model, setProduct, showToast])

  // Reflectivity from an older HRRR run than the rest of the map (IEM can
  // be about an hour behind Open-Meteo): say so once per pair of runs, so
  // the run label isn't taken for the reflectivity's run (Week 11).
  const iemNoted = useRef('')
  useEffect(() => {
    const iem = data?.iemRun
    if (!data || !iem) return
    const behind = hoursBetween(iem.runTime, data.main.referenceTime)
    const key = `${iem.runTime.getTime()}/${data.main.referenceTime.getTime()}`
    if (behind <= 0 || iemNoted.current === key) return
    iemNoted.current = key
    showToast(
      `Reflectivity is from HRRR ${runName(iem.runTime)}, ${behind === 1 ? 'one run' : `${behind} runs`} behind.`,
    )
  }, [data, showToast])

  const range = useMemo(
    () =>
      data
        ? hourRange(
            data.main.validTimes,
            firstHourIndex(productId),
            p.maxForecastHour,
          )
        : undefined,
    [data, productId, p.maxForecastHour],
  )
  // The hour on screen: the one asked for in the address, else the kept
  // valid time snapped to an hour this model and product have, else F00.
  const index = range
    ? requestedHour !== undefined
      ? indexAtHour(range, requestedHour)
      : snapIndex(range, validTime)
    : undefined
  const frameTime =
    range && index !== undefined ? range.times[index] : undefined
  const run = data?.main

  // After a switch, the kept valid time may not exist in the new run:
  // keep the hour it snapped to, and say why (Message copy panel).
  useEffect(() => {
    const pending = switchRef.current
    if (!pending || !data || !range || index === undefined) return
    if (`${data.model}/${data.productId}` !== pending.key) return
    switchRef.current = null
    const wanted = pending.before.validTime
    const shown = range.times[index]
    if (wanted === undefined || shown.getTime() === wanted) return
    setValidTime(shown.getTime())
    if (pending.toasted) return
    const name = MODELS[data.model].label
    const runLabel = `${name} ${runName(data.main.referenceTime)}`
    const fh = hoursBetween(range.times[0], shown)
    const pp = product(data.productId)
    if (wanted > range.times[range.last].getTime()) {
      if (
        pp.maxForecastHour !== undefined &&
        range.last < range.times.length - 1
      ) {
        showToast(
          `${pp.shortLabel} ends at ${hourLabel(pp.maxForecastHour)}.`,
          {
            label: 'Change product',
            run: () => setSheet('products'),
          },
        )
      } else {
        showToast(
          `${name} ends at ${hourLabel(fh)}. Showing its last hour.`,
          undo(pending.before),
        )
      }
    } else if (wanted < range.times[range.first].getTime()) {
      showToast(
        `${runLabel} starts ${shortValid(shown)}. Showing its first hour.`,
        undo(pending.before),
      )
    } else {
      const step = Math.abs(
        hoursBetween(
          range.times[index],
          range.times[index === range.last ? index - 1 : index + 1],
        ),
      )
      const upper =
        data.main.dataset === MODELS[data.model].upperDataset &&
        MODELS[data.model].upperDataset !== MODELS[data.model].surfaceDataset
      showToast(
        upper
          ? `${name} upper air is every ${step} hours. Moved to ${hourLabel(fh)}.`
          : `${name} is every ${step} hours at this range. Moved to ${hourLabel(fh)}.`,
      )
    }
    // undo() only reads its argument
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, range, index, setValidTime, showToast])

  // Switching keeps the valid time on screen (Week 3).
  const pickModel = (next: ModelId) => {
    setSheet(undefined)
    if (next === model) return
    const before = { model, productId, validTime: frameTime?.getTime() }
    setValidTime(before.validTime)
    if (!isAvailable(productId, next)) {
      setModel(next, DEFAULT_PRODUCT)
      showToast(
        `${MODELS[next].label} has no ${p.shortLabel.toLowerCase()}. Showing SLP and precip.`,
        undo(before),
      )
      switchRef.current = {
        key: `${next}/${DEFAULT_PRODUCT}`,
        before,
        toasted: true,
      }
    } else {
      setModel(next)
      switchRef.current = {
        key: `${next}/${productId}`,
        before,
        toasted: false,
      }
    }
  }
  const pickProduct = (next: ProductId) => {
    setSheet(undefined)
    if (next === productId) return
    const before = { model, productId, validTime: frameTime?.getTime() }
    setValidTime(before.validTime)
    setProduct(next)
    switchRef.current = { key: `${model}/${next}`, before, toasted: false }
  }

  // Tap the map to pin the readout there (05). A second tap right after is
  // a double-tap zoom, so a pin waits for it. Enter on the focused map pins
  // its center, for keyboards and switch control.
  useEffect(() => {
    if (!map) return
    let timer: number | undefined
    const onClick = (e: { lngLat: { lat: number; lng: number } }) => {
      if (timer !== undefined) {
        window.clearTimeout(timer)
        timer = undefined
        return
      }
      const { lat, lng } = e.lngLat
      timer = window.setTimeout(() => {
        timer = undefined
        setPinned({ lat, lon: lng })
      }, DOUBLE_TAP_MS)
    }
    const canvas = map.getCanvas()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return
      const c = map.getCenter()
      setPinned({ lat: c.lat, lon: c.lng })
      setReadoutFocus((n) => n + 1)
    }
    map.on('click', onClick)
    canvas.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      map.off('click', onClick)
      canvas.removeEventListener('keydown', onKey)
    }
  }, [map, setPinned])

  // A search result: center the map there and pin the readout (06 → 05).
  // Jumps instead of flying with reduced motion (Week 7).
  const pickPlace = (place: Place) => {
    setSheet(undefined)
    addRecentPlace(place)
    setPinned({ lat: place.lat, lon: place.lon })
    setReadoutFocus((n) => n + 1)
    if (!map) return
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
    const view = {
      center: [place.lon, place.lat] as [number, number],
      zoom: Math.max(map.getZoom(), SEARCH_ZOOM),
    }
    if (reduceMotion) map.jumpTo(view)
    else map.flyTo({ ...view, duration: 1200 })
  }

  const closeReadout = () => {
    const hadFocus = document.activeElement?.closest('.readout') !== null
    setPinned(undefined)
    // Focus goes back to the map (Week 7 spec).
    if (hadFocus) map?.getCanvas().focus()
  }

  // Page title and the address follow the view (Week 8 piece 1, Week 9).
  useEffect(() => {
    if (!run || !frameTime) {
      document.title = APP_NAME
      return
    }
    const what = p.shortLabel.replace(' & ', ' and ')
    document.title = `${MODELS[model].label} ${runName(run.referenceTime)} ${what} · ${APP_NAME}`
    const q = new URLSearchParams(window.location.search)
    q.set('model', model)
    q.set('product', productId)
    q.set('hour', String(hoursBetween(run.referenceTime, frameTime)))
    const next = `${window.location.pathname}?${q.toString()}`
    if (next !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, '', next)
    }
  }, [model, productId, run, frameTime, p.shortLabel])

  // Leave room for the buttons at the top and the legend and bottom panel,
  // so the US sits between them (Week 8 opening view).
  const bottomRef = useRef<HTMLDivElement>(null)
  const [bottomHeight, setBottomHeight] = useState(OPENING_VIEW.padding.bottom)
  useLayoutEffect(() => {
    const el = bottomRef.current
    if (!el) return
    const update = () => setBottomHeight(Math.round(el.offsetHeight))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const padding = useMemo(
    () => ({ top: OPENING_VIEW.padding.top, bottom: bottomHeight }),
    [bottomHeight],
  )

  const changeHour = (i: number, how: 'step' | 'drag' | 'key') => {
    if (!range) return
    const time = range.times[i]
    setValidTime(time.getTime())
    setMapError(undefined)
    // Read out the new valid time after a step (Week 7): "Monday 4 PM,
    // forecast hour 40". The slider reads its own value while dragging.
    if (how !== 'drag') {
      const when = spokenValid(time).replace(/ [A-Z]{2,5}$/, '')
      setAnnouncement(
        `${when}, forecast hour ${hoursBetween(range.times[0], time)}`,
      )
    }
  }

  // Try again (S6): repeat a failed run lookup, or load the hour afresh.
  const tryAgain = () => {
    if (runError) retryRuns()
    setMapError(undefined)
    setReloadKey((n) => n + 1)
  }

  // Offline and back online (S5): say so, and when the connection comes
  // back, load whatever failed while it was gone.
  const latest = useRef({ runError, retryRuns })
  useEffect(() => {
    latest.current = { runError, retryRuns }
  })
  useEffect(() => {
    const goOffline = () => setAnnouncement("You're offline")
    const goOnline = () => {
      setAnnouncement('Back online')
      showToast('Back online.')
      if (latest.current.runError) latest.current.retryRuns()
      setMapError(undefined)
      setReloadKey((n) => n + 1)
    }
    window.addEventListener('offline', goOffline)
    window.addEventListener('online', goOnline)
    return () => {
      window.removeEventListener('offline', goOffline)
      window.removeEventListener('online', goOnline)
    }
  }, [showToast])

  // Loading (S4): the latest run, or the hour on screen. While offline the
  // banner says why nothing new loads instead.
  const runLoading = !data && !runError
  const showLoading = useDelayed(
    online && !runError && !mapError && (runLoading || mapLoading),
    LOADING_DELAY_MS,
  )
  const loadingText =
    !runLoading && run && frameTime
      ? `Loading ${hourLabel(hoursBetween(run.referenceTime, frameTime))}…`
      : 'Loading the latest run…'

  const mapLabel =
    run && frameTime
      ? `Map. ${MODELS[model].label} ${runName(run.referenceTime)}, ${p.label}, valid ${spokenValid(frameTime)}`
      : 'Map'
  // Offline, failed loads are expected; the banner covers them.
  const error = online ? (runError ?? mapError) : undefined

  return (
    <div className="map-screen">
      {/* While a sheet is open, the map and its controls are hidden from
          screen readers and can't take focus (Week 7). */}
      <div
        className="map-layer"
        inert={sheet !== undefined || settings !== undefined}
      >
        {/* Status messages are first in the reading order (Week 7). */}
        <div className="visually-hidden" role="status" aria-live="polite">
          {announcement}
        </div>
        <div className="visually-hidden" role="status" aria-live="polite">
          {showLoading ? loadingText.replace('…', '') : ''}
        </div>

        <TopButtons
          onSearch={() => setSheet('search')}
          onSettings={() => setSettings('top')}
        />

        <MapView
          theme={theme}
          units={units}
          runs={data}
          frameTime={frameTime}
          padding={padding}
          label={mapLabel}
          reloadKey={reloadKey}
          onMap={setMap}
          onError={setMapError}
          onLoading={setMapLoading}
        />

        {/* Loading (S4): the last frame stays, faded, with a small card in
            the middle of the map. Panning still works underneath. */}
        {showLoading && (
          <>
            <div className="map-veil" aria-hidden />
            <div
              className="loading-card"
              aria-hidden
              style={{
                top: `calc(${OPENING_VIEW.padding.top}px + (100% - ${OPENING_VIEW.padding.top + bottomHeight}px) / 2)`,
              }}
            >
              <LoaderCircle
                className="spinner"
                size={18}
                strokeWidth={2.25}
                aria-hidden
              />
              <span className="t-callout-strong">{loadingText}</span>
            </div>
          </>
        )}

        {/* Below the top buttons: the error card, then the readout, which
            comes right after the map in the focus order (Week 7). */}
        <div className="top-stack">
          {!online && (
            <div className="offline-banner">
              <WifiOff size={18} strokeWidth={2} aria-hidden />
              <span className="t-callout">
                You're offline. Hours you've already viewed still show. New runs
                and hours will load when you're back online.
              </span>
            </div>
          )}
          {error && (
            <div className="error-card" role="alert">
              <div className="error-text">
                <span className="t-body-strong">
                  {runError
                    ? "Couldn't load the latest run"
                    : "Couldn't load this hour"}
                </span>
                <span className="t-caption">{error}</span>
              </div>
              <button
                type="button"
                className="error-retry t-callout-strong"
                onClick={tryAgain}
              >
                Try again
              </button>
            </div>
          )}
          {pinned && (
            <PointReadout
              map={map}
              spot={pinned}
              runs={data}
              productId={productId}
              frameTime={frameTime}
              units={units}
              focusKey={readoutFocus}
              onClose={closeReadout}
            />
          )}
        </div>

        <div className="bottom-stack" ref={bottomRef}>
          <Toast />
          <div className="map-controls-row">
            <CreditsButton onOpen={() => setSheet('credits')} />
            <ZoomButtons map={map} />
          </div>
          <Legend
            productId={productId}
            units={units}
            labelsShown={legendLabels}
            onToggleLabels={toggleLegendLabels}
            onOpenSheet={() => setSheet('legend')}
          />
          <BottomPanel
            model={model}
            productId={productId}
            run={run}
            range={range}
            index={index}
            previewIndex={preview}
            onPreview={setPreview}
            onChangeHour={changeHour}
            onOpenModels={() => setSheet('models')}
            onOpenProducts={() => setSheet('products')}
          />
        </div>
      </div>

      {sheet === 'models' && (
        <ModelSwitchSheet
          model={model}
          productId={productId}
          validTime={frameTime}
          onPick={pickModel}
          onClose={() => setSheet(undefined)}
        />
      )}
      {sheet === 'products' && (
        <ProductPickerSheet
          model={model}
          productId={productId}
          run={run}
          recent={recentProducts}
          onPick={pickProduct}
          onClose={() => setSheet(undefined)}
        />
      )}
      {sheet === 'legend' && (
        <LegendSheet
          productId={productId}
          units={units}
          onClose={() => setSheet(undefined)}
        />
      )}
      {sheet === 'credits' && (
        <CreditsSheet
          productId={productId}
          onClose={() => setSheet(undefined)}
          onOpenSettings={() => {
            setSheet(undefined)
            setSettings('about')
          }}
        />
      )}
      {sheet === 'search' && (
        <LocationSearchSheet
          recent={recentPlaces}
          onPick={pickPlace}
          onClose={() => setSheet(undefined)}
        />
      )}
      {settings && (
        <SettingsScreen
          startAt={settings === 'about' ? 'about' : undefined}
          onClose={() => {
            const from = settings
            setSettings(undefined)
            // Opened from the credits sheet: back to the (i) button, which
            // couldn't take focus while Settings covered the map.
            if (from === 'about') {
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>('.credits-button')?.focus(),
              )
            }
          }}
        />
      )}
    </div>
  )
}
