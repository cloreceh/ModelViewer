import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearGeocodingCache,
  geocodingCalls,
  placeLabel,
  searchKey,
  searchPlaces,
} from './geocoding'

const houston = {
  id: 4699066,
  name: 'Houston',
  latitude: 29.76328,
  longitude: -95.36327,
  country_code: 'US',
  admin1: 'Texas',
}

function fakeFetch(results: unknown[] = [houston], ok = true) {
  return vi.fn<(url: string) => Promise<Response>>(() =>
    Promise.resolve({
      ok,
      status: ok ? 200 : 500,
      json: () => Promise.resolve({ results }),
    } as Response),
  )
}

// searchPlaces takes the browser's fetch; the fake only needs the URL.
const asFetch = (f: ReturnType<typeof fakeFetch>) =>
  f as unknown as typeof fetch

beforeEach(() => clearGeocodingCache())

describe('searchPlaces', () => {
  it('asks Open-Meteo for US places and labels them with the state', async () => {
    const fetcher = fakeFetch()
    const places = await searchPlaces('Houston', asFetch(fetcher))
    expect(places).toEqual([
      {
        id: 4699066,
        name: 'Houston',
        region: 'TX',
        lat: 29.76328,
        lon: -95.36327,
      },
    ])
    expect(placeLabel(places[0])).toBe('Houston, TX')
    const url = fetcher.mock.calls[0][0]
    expect(url).toContain('geocoding-api.open-meteo.com/v1/search')
    expect(url).toContain('name=houston')
    expect(url).toContain('countryCode=US')
  })

  it('asks once for the same text, even while the first is on its way', async () => {
    const fetcher = fakeFetch()
    await Promise.all([
      searchPlaces('Houston', asFetch(fetcher)),
      searchPlaces('houston ', asFetch(fetcher)),
    ])
    await searchPlaces('  HOUSTON', asFetch(fetcher))
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(geocodingCalls()).toBe(1)
  })

  it("doesn't ask for fewer than 2 letters", async () => {
    const fetcher = fakeFetch()
    expect(await searchPlaces(' h ', asFetch(fetcher))).toEqual([])
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('forgets a failed search so it can be tried again', async () => {
    const failing = fakeFetch([], false)
    await expect(searchPlaces('Ames', asFetch(failing))).rejects.toThrow()
    const working = fakeFetch()
    await searchPlaces('Ames', asFetch(working))
    expect(working).toHaveBeenCalledTimes(1)
  })
})

describe('searchKey', () => {
  it('ignores case, extra spaces and a trailing comma', () => {
    expect(searchKey('  Des   Moines, ')).toBe('des moines')
    expect(searchKey('Des Moines')).toBe('des moines')
  })
})
