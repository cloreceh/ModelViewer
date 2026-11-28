import { create } from 'zustand'
import {
  DEFAULT_PRODUCT,
  isAvailable,
  isModelId,
  isProductId,
  type ModelId,
  type ProductId,
} from '../data/catalog'
import {
  DEFAULT_UNITS,
  UNIT_PRESETS,
  type UnitPreset,
  type UnitSettings,
} from '../lib/units'

// The app's shared state (code plan piece 9): what's on the map and how
// it's shown. Screens read from here and change it through the actions.

export type ThemeSetting = 'light' | 'dark' | 'system'
export type Screen = 'menu' | 'map'

// The spot the tap readout is pinned to (Week 10). Not in the address for
// now; revisit if sharing a link to a spot turns out to be useful.
export interface Spot {
  lat: number
  lon: number
}

// A place picked from location search, kept in Recent (Week 10).
export interface Place {
  id: number
  name: string // "Houston"
  region: string // "TX" (state), or the country for places outside the US
  lat: number
  lon: number
}

export interface AppState {
  screen: Screen
  model: ModelId
  productId: ProductId
  // The valid time on screen (ms). Undefined until a run is picked: the map
  // then opens on the run's first hour (F00, Week 6).
  validTime?: number
  // ?hour= from the address, used once the run is known.
  requestedHour?: number
  units: UnitSettings // saved on the phone (Settings, Week 10)
  theme: ThemeSetting // saved on the phone (Settings, Week 10)
  legendLabels: boolean // tap the legend to hide or show band labels
  recentProducts: ProductId[] // newest first, up to 4 (product picker)
  pinned?: Spot // the tap readout's spot
  recentPlaces: Place[] // newest first, up to 5 (location search)

  openModel: (model: ModelId) => void // from the model menu
  setModel: (model: ModelId, productId?: ProductId) => void
  setProduct: (productId: ProductId) => void
  setValidTime: (time: number | undefined) => void
  restore: (view: {
    model: ModelId
    productId: ProductId
    validTime?: number
  }) => void
  toggleLegendLabels: () => void
  setPinned: (spot: Spot | undefined) => void
  addRecentPlace: (place: Place) => void
  setTheme: (theme: ThemeSetting) => void
  setUnits: (units: UnitSettings) => void
}

const LEGEND_KEY = 'modelviewer.legendLabels'
const RECENT_KEY = 'modelviewer.recentProducts'
const RECENT_MAX = 4
const PLACES_KEY = 'modelviewer.recentPlaces'
const PLACES_MAX = 5
const THEME_KEY = 'modelviewer.theme'
const UNITS_KEY = 'modelviewer.units'

// Browser storage can be missing or blocked (private mode); the app works
// without it, it just doesn't remember.
function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // not saved; fine
  }
}

function readRecent(): ProductId[] {
  try {
    const list = JSON.parse(readStored(RECENT_KEY) ?? '[]') as unknown
    return Array.isArray(list)
      ? list.filter(isProductId).slice(0, RECENT_MAX)
      : []
  } catch {
    return []
  }
}

function withRecent(list: ProductId[], id: ProductId): ProductId[] {
  const next = [id, ...list.filter((p) => p !== id)].slice(0, RECENT_MAX)
  writeStored(RECENT_KEY, JSON.stringify(next))
  return next
}

function isPlace(value: unknown): value is Place {
  const p = value as Place
  return (
    typeof p === 'object' &&
    p !== null &&
    typeof p.id === 'number' &&
    typeof p.name === 'string' &&
    typeof p.region === 'string' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lon)
  )
}

function readPlaces(): Place[] {
  try {
    const list = JSON.parse(readStored(PLACES_KEY) ?? '[]') as unknown
    return Array.isArray(list) ? list.filter(isPlace).slice(0, PLACES_MAX) : []
  } catch {
    return []
  }
}

function isTheme(value: string | null): value is ThemeSetting {
  return value === 'light' || value === 'dark' || value === 'system'
}

// Saved units, checked choice by choice; anything missing or unknown
// falls back to the default for that quantity.
const UNIT_CHOICES: { [K in keyof UnitSettings]: readonly UnitSettings[K][] } =
  {
    temperature: ['mixed', '°F', '°C'],
    wind: ['mixed', 'mph', 'kt', 'm/s'],
    precipitation: ['in', 'metric'],
    pressure: ['mb', 'hPa'],
  }

export function readUnits(raw: string | null): UnitSettings {
  let saved: Partial<Record<keyof UnitSettings, unknown>> = {}
  try {
    saved = (JSON.parse(raw ?? '{}') as typeof saved) ?? {}
  } catch {
    // not readable: defaults
  }
  const pick = <K extends keyof UnitSettings>(key: K): UnitSettings[K] => {
    const value = saved[key] as UnitSettings[K]
    return UNIT_CHOICES[key].includes(value) ? value : DEFAULT_UNITS[key]
  }
  return {
    temperature: pick('temperature'),
    wind: pick('wind'),
    precipitation: pick('precipitation'),
    pressure: pick('pressure'),
  }
}

// The address picks the starting view: ?model=gfs&product=cape&hour=39
// opens that view straight away (a shared link); with no model the app
// opens on the model menu (Week 3). units= and theme= stay as hidden test
// switches (Week 10): they override the saved settings for that visit
// only, and changing a setting in Settings drops them from the address.
function fromAddress() {
  const q = new URLSearchParams(window.location.search)
  const asked = q.get('model')
  const model: ModelId = isModelId(asked) ? asked : 'hrrr'
  const askedProduct = q.get('product')
  const wanted: ProductId = isProductId(askedProduct)
    ? askedProduct
    : DEFAULT_PRODUCT
  const productId = isAvailable(wanted, model) ? wanted : DEFAULT_PRODUCT
  const preset = q.get('units') as UnitPreset | null
  const hour = q.get('hour')
  const theme = q.get('theme')
  return {
    screen: (isModelId(asked) ? 'map' : 'menu') as Screen,
    model,
    productId,
    requestedHour: hour !== null && hour !== '' ? Number(hour) : undefined,
    units:
      preset && preset in UNIT_PRESETS
        ? UNIT_PRESETS[preset]
        : readUnits(readStored(UNITS_KEY)),
    theme: isTheme(theme)
      ? theme
      : ((s) => (isTheme(s) ? s : 'system'))(readStored(THEME_KEY)),
  }
}

const start = fromAddress()

export const useAppStore = create<AppState>()((set) => ({
  ...start,
  legendLabels: readStored(LEGEND_KEY) !== 'hidden',
  recentProducts: withRecent(readRecent(), start.productId),
  recentPlaces: readPlaces(),

  // Picking a model from the menu opens SLP and precip at F00 (Weeks 3, 6).
  openModel: (model) =>
    set((s) => ({
      screen: 'map',
      model,
      productId: DEFAULT_PRODUCT,
      validTime: undefined,
      requestedHour: undefined,
      recentProducts: withRecent(s.recentProducts, DEFAULT_PRODUCT),
    })),
  // The valid time is kept across model and product changes (Week 3);
  // the time controls snap it to an hour the new choice has.
  setModel: (model, productId) =>
    set((s) => ({
      model,
      productId: productId ?? s.productId,
      requestedHour: undefined,
      recentProducts: productId
        ? withRecent(s.recentProducts, productId)
        : s.recentProducts,
    })),
  setProduct: (productId) =>
    set((s) => ({
      productId,
      requestedHour: undefined,
      recentProducts: withRecent(s.recentProducts, productId),
    })),
  setValidTime: (validTime) => set({ validTime, requestedHour: undefined }),
  // Undo: back to the view before a switch.
  restore: (view) =>
    set((s) => ({
      ...view,
      requestedHour: undefined,
      recentProducts: withRecent(s.recentProducts, view.productId),
    })),
  toggleLegendLabels: () =>
    set((s) => {
      writeStored(LEGEND_KEY, s.legendLabels ? 'hidden' : 'shown')
      return { legendLabels: !s.legendLabels }
    }),
  setPinned: (pinned) => set({ pinned }),
  addRecentPlace: (place) =>
    set((s) => {
      const recentPlaces = [
        place,
        ...s.recentPlaces.filter((p) => p.id !== place.id),
      ].slice(0, PLACES_MAX)
      writeStored(PLACES_KEY, JSON.stringify(recentPlaces))
      return { recentPlaces }
    }),
  setTheme: (theme) => {
    writeStored(THEME_KEY, theme)
    dropTestSwitch('theme')
    set({ theme })
  },
  setUnits: (units) => {
    writeStored(UNITS_KEY, JSON.stringify(units))
    dropTestSwitch('units')
    set({ units })
  },
}))

// A setting changed in Settings wins over its test switch from then on.
function dropTestSwitch(name: 'theme' | 'units') {
  const q = new URLSearchParams(window.location.search)
  if (!q.has(name)) return
  q.delete(name)
  const search = q.toString()
  window.history.replaceState(
    null,
    '',
    `${window.location.pathname}${search ? `?${search}` : ''}`,
  )
}
