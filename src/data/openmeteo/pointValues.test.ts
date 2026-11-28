import { describe, expect, it } from 'vitest'
import { coordinatesLabel, readoutPlan } from './pointValues'
import type { RunInfo } from './runs'
import type { Dataset } from './mapSources'
import { bandForPixel, tilePixel } from '../iem/reflectivity'

const HOUR = 3_600_000
const start = new Date('2026-11-08T06:00:00Z')
const at = (h: number) => new Date(start.getTime() + h * HOUR)

function run(dataset: Dataset, hours = 48): RunInfo {
  return {
    dataset,
    referenceTime: start,
    validTimes: Array.from({ length: hours + 1 }, (_, h) => at(h)),
    variables: [],
    completed: true,
  }
}

const gfsRuns = {
  ncep_gfs013: run('ncep_gfs013'),
  ncep_gfs025: run('ncep_gfs025'),
}

describe('readoutPlan', () => {
  it('reads precipitation and SLP for SLP and precip, from the files the map draws', () => {
    const plan = readoutPlan(
      { model: 'gfs', productId: 'slpPrecip', runs: gfsRuns },
      at(39),
    )
    expect(plan.map((p) => p.label)).toEqual([
      'Precipitation',
      'Sea-level pressure',
    ])
    const [precip, slp] = plan.map((p) => p.source)
    expect(precip.kind === 'om' && precip.url).toContain(
      'ncep_gfs013/2026/11/08/0600Z/2026-11-09T2100.om?variable=precipitation',
    )
    // Precipitation needs the step length, like the map's address.
    expect(precip.kind === 'om' && precip.url).toContain('delta_time_hours=1')
    expect(slp.kind === 'om' && slp.url).toContain(
      'ncep_gfs025/2026/11/08/0600Z/2026-11-09T2100.om?variable=pressure_msl',
    )
  })

  it('says precipitation starts at F01 at F00', () => {
    const plan = readoutPlan(
      { model: 'gfs', productId: 'slpPrecip', runs: gfsRuns },
      at(0),
    )
    expect(plan[0].source).toEqual({ kind: 'note', text: 'Starts at F01' })
    expect(plan[1].source.kind).toBe('om')
  })

  it('undoes ECMWF 9 km pressure in Pa', () => {
    const plan = readoutPlan(
      {
        model: 'ecmwf',
        productId: 'slpPrecip',
        runs: { ecmwf_ifs: run('ecmwf_ifs') },
      },
      at(12),
    )
    const slp = plan[1].source
    expect(slp.kind === 'om' && slp.scale).toBe(100)
  })

  it('puts the barbs direction on the shaded wind row and labels heights', () => {
    const plan = readoutPlan(
      { model: 'gfs', productId: 'heights500', runs: gfsRuns },
      at(12),
    )
    expect(plan.map((p) => p.label)).toEqual(['Wind', '500mb height'])
    const wind = plan[0].source
    expect(wind.kind === 'om' && wind.withDirection).toBe(true)
  })

  it('leaves out the freezing line and keeps 850mb barbs as their own row', () => {
    const plan = readoutPlan(
      { model: 'gfs', productId: 'temp850', runs: gfsRuns },
      at(12),
    )
    expect(plan.map((p) => p.label)).toEqual(['Temperature', 'Wind'])
    const wind = plan[1].source
    expect(wind.kind === 'om' && wind.level).toBe('aloft')
  })

  it('reads reflectivity from IEM tiles, and says when it ends', () => {
    const iemRun = { runTime: start }
    const ctx = {
      model: 'hrrr' as const,
      productId: 'reflectivity' as const,
      runs: { ncep_hrrr_conus: run('ncep_hrrr_conus') },
      iemRun,
    }
    expect(readoutPlan(ctx, at(6))[0].source.kind).toBe('iem')
    expect(readoutPlan(ctx, at(20))[0].source).toEqual({
      kind: 'note',
      text: 'No reflectivity after F18',
    })
  })
})

describe('coordinatesLabel', () => {
  it('writes two decimals with N/S and E/W', () => {
    expect(coordinatesLabel(29.7604, -95.3698)).toBe('29.76° N, 95.37° W')
    expect(coordinatesLabel(-1.005, 2)).toBe('1.00° S, 2.00° E')
  })
})

describe('reflectivity pixels', () => {
  it('matches a pixel to the nearest N0Q band, and see-through to no echo', () => {
    expect(bandForPixel(0xff, 0xc4, 0x00, 255)).toEqual({ from: 40, to: 45 })
    expect(bandForPixel(0x0a, 0x70, 0x0d, 255)).toEqual({ from: 30, to: 35 })
    expect(bandForPixel(0x05, 0xcc, 0xd0, 255)).toEqual({
      from: 75,
      to: undefined,
    })
    expect(bandForPixel(0, 0, 0, 0)).toBeNull()
  })

  it('finds the tile and pixel for a spot', () => {
    // Houston at zoom 4 is in tile 3/6 of 16.
    const t = tilePixel(29.76, -95.37, 4)
    expect([t.x, t.y]).toEqual([3, 6])
    expect(t.px).toBeGreaterThanOrEqual(0)
    expect(t.px).toBeLessThan(256)
  })
})
