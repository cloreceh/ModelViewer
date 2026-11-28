import type { Place } from '../../state/store'

// Location search (code plan piece 4, Week 10): Open-Meteo's Geocoding API,
// names (or ZIP codes) to places. US only, since the app is CONUS only.
// Place data is from GeoNames (credited in Settings).
//
// Request budget guard: the sheet waits for a pause in typing (SEARCH_DELAY)
// before asking; the same text is only ever asked once per visit (cached,
// and a search already on its way is shared); fewer than 2 letters asks
// nothing. Calls are counted, and logged with ?debug.

export const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search'
export const SEARCH_DELAY = 300 // ms after the last key press
const MAX_RESULTS = 10
const CACHE_SIZE = 50

interface GeocodingResult {
  id: number
  name: string
  latitude: number
  longitude: number
  country_code?: string
  country?: string
  admin1?: string
  feature_code?: string
}

// State names to postal abbreviations, so results read "Houston, TX".
const STATES: Record<string, string> = {
  Alabama: 'AL',
  Alaska: 'AK',
  Arizona: 'AZ',
  Arkansas: 'AR',
  California: 'CA',
  Colorado: 'CO',
  Connecticut: 'CT',
  Delaware: 'DE',
  'District of Columbia': 'DC',
  'Washington, D.C.': 'DC',
  Florida: 'FL',
  Georgia: 'GA',
  Hawaii: 'HI',
  Idaho: 'ID',
  Illinois: 'IL',
  Indiana: 'IN',
  Iowa: 'IA',
  Kansas: 'KS',
  Kentucky: 'KY',
  Louisiana: 'LA',
  Maine: 'ME',
  Maryland: 'MD',
  Massachusetts: 'MA',
  Michigan: 'MI',
  Minnesota: 'MN',
  Mississippi: 'MS',
  Missouri: 'MO',
  Montana: 'MT',
  Nebraska: 'NE',
  Nevada: 'NV',
  'New Hampshire': 'NH',
  'New Jersey': 'NJ',
  'New Mexico': 'NM',
  'New York': 'NY',
  'North Carolina': 'NC',
  'North Dakota': 'ND',
  Ohio: 'OH',
  Oklahoma: 'OK',
  Oregon: 'OR',
  Pennsylvania: 'PA',
  'Rhode Island': 'RI',
  'South Carolina': 'SC',
  'South Dakota': 'SD',
  Tennessee: 'TN',
  Texas: 'TX',
  Utah: 'UT',
  Vermont: 'VT',
  Virginia: 'VA',
  Washington: 'WA',
  'West Virginia': 'WV',
  Wisconsin: 'WI',
  Wyoming: 'WY',
}

// "Houston, TX".
export function placeLabel(place: Pick<Place, 'name' | 'region'>): string {
  return place.region ? `${place.name}, ${place.region}` : place.name
}

export function toPlace(r: GeocodingResult): Place {
  const region = r.admin1 ? (STATES[r.admin1] ?? r.admin1) : ''
  return {
    id: r.id,
    name: r.name,
    region,
    lat: r.latitude,
    lon: r.longitude,
  }
}

// What a search is cached under: case, extra spaces and a trailing comma
// don't make a new request.
export function searchKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').replace(/,$/, '').toLowerCase()
}

const cache = new Map<string, Promise<Place[]>>()
let calls = 0
const debug =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).has('debug')

// How many requests have gone out this visit (for the budget check).
export const geocodingCalls = () => calls

export function searchPlaces(
  text: string,
  fetcher: typeof fetch = fetch,
): Promise<Place[]> {
  const key = searchKey(text)
  if (key.length < 2) return Promise.resolve([])
  const cached = cache.get(key)
  if (cached) return cached

  const q = new URLSearchParams({
    name: key,
    count: String(MAX_RESULTS),
    language: 'en',
    format: 'json',
    countryCode: 'US',
  })
  calls += 1
  if (debug) console.debug(`[geocoding] call ${calls}: "${key}"`)
  const request = fetcher(`${GEOCODING_URL}?${q.toString()}`)
    .then((response) => {
      if (!response.ok) throw new Error(`Search failed (${response.status})`)
      return response.json() as Promise<{ results?: GeocodingResult[] }>
    })
    .then((json) => (json.results ?? []).map(toPlace))
  // Forget a failed search so it can be tried again.
  request.catch(() => cache.delete(key))
  cache.set(key, request)
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  return request
}

// For tests.
export function clearGeocodingCache() {
  cache.clear()
  calls = 0
}
