import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  UNIT_PRESETS,
  type UnitPreset,
  type UnitSettings,
} from '../../lib/units'
import { CREDITS } from '../../map/credits'
import { APP_NAME, APP_VERSION, SOURCE_URL } from '../../app/version'
import { useAppStore, type ThemeSetting } from '../../state/store'
import { Sheet } from '../../ui/Sheet'

// ---------- Choices ----------

const THEMES: { id: ThemeSetting; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
]

const PRESETS: { id: UnitPreset; label: string }[] = [
  { id: 'default', label: 'Default' },
  { id: 'us', label: 'All US' },
  { id: 'metric', label: 'All metric' },
]

type UnitRow = keyof UnitSettings

// Each unit row and the plain list it opens (07, Week 6).
const UNIT_ROWS: {
  id: UnitRow
  label: string
  options: { value: string; label: string; short: string }[]
}[] = [
  {
    id: 'temperature',
    label: 'Temperature',
    options: [
      {
        value: 'mixed',
        label: '°F at the surface, °C aloft',
        short: '°F surface, °C aloft',
      },
      { value: '°F', label: '°F everywhere', short: '°F' },
      { value: '°C', label: '°C everywhere', short: '°C' },
    ],
  },
  {
    id: 'wind',
    label: 'Wind',
    options: [
      {
        value: 'mixed',
        label: 'mph at the surface, kt aloft',
        short: 'mph surface, kt aloft',
      },
      { value: 'mph', label: 'mph everywhere', short: 'mph' },
      { value: 'kt', label: 'kt everywhere', short: 'kt' },
      { value: 'm/s', label: 'm/s everywhere', short: 'm/s' },
    ],
  },
  {
    id: 'precipitation',
    label: 'Precipitation and snow',
    options: [
      { value: 'in', label: 'Inches', short: 'in' },
      { value: 'metric', label: 'Metric (mm, cm for snow)', short: 'mm, cm' },
    ],
  },
  {
    id: 'pressure',
    label: 'Pressure',
    options: [
      { value: 'mb', label: 'mb', short: 'mb' },
      { value: 'hPa', label: 'hPa', short: 'hPa' },
    ],
  },
]

const sameUnits = (a: UnitSettings, b: UnitSettings) =>
  a.temperature === b.temperature &&
  a.wind === b.wind &&
  a.precipitation === b.precipitation &&
  a.pressure === b.pressure

// ---------- Segmented control (a radio group) ----------

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { id: T; label: string }[]
  value: T | undefined // undefined: none selected (custom units)
  onChange: (id: T) => void
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  // Arrow keys move the choice, as in a native radio group.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0
    if (!step) return
    e.preventDefault()
    const i = Math.max(
      0,
      options.findIndex((o) => o.id === value),
    )
    const next = (i + step + options.length) % options.length
    onChange(options[next].id)
    refs.current[next]?.focus()
  }
  const focusable = value ?? options[0].id
  return (
    <div
      className="segmented"
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {options.map((o, i) => (
        <button
          key={o.id}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="radio"
          aria-checked={o.id === value}
          tabIndex={o.id === focusable ? 0 : -1}
          className={`segment t-caption-strong${o.id === value ? ' selected' : ''}`}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// ---------- The screen ----------

interface Props {
  startAt?: 'about' // the credits sheet's link opens at About and credits
  onClose: () => void
}

// Settings (07): one scrolling screen with Appearance, Units, and About
// and credits. Changes apply straight away and are kept on the phone:
// units update the map in place, a new theme rebuilds it at the same spot.
// The Start view section comes with Week 11.
export function SettingsScreen({ startAt, onClose }: Props) {
  const theme = useAppStore((s) => s.theme)
  const units = useAppStore((s) => s.units)
  const setTheme = useAppStore((s) => s.setTheme)
  const setUnits = useAppStore((s) => s.setUnits)
  const [choosing, setChoosing] = useState<UnitRow>()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const aboutRef = useRef<HTMLHeadingElement>(null)

  // Focus the title (or About when opened from the credits sheet), and
  // give it back to the settings button or credits link on the way out.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    if (startAt === 'about') {
      aboutRef.current?.scrollIntoView({ block: 'start' })
      aboutRef.current?.focus({ preventScroll: true })
    } else {
      titleRef.current?.focus()
    }
    return () => {
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [startAt])

  const preset = PRESETS.find((p) => sameUnits(units, UNIT_PRESETS[p.id]))?.id
  const row = UNIT_ROWS.find((r) => r.id === choosing)

  return (
    <div
      className="settings-layer"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !choosing) onClose()
      }}
    >
      <div className="settings" inert={choosing !== undefined}>
        <button
          type="button"
          className="back-link t-body"
          aria-label="Back to map"
          onClick={onClose}
        >
          <ChevronLeft size={20} strokeWidth={2} aria-hidden />
          Map
        </button>
        <h1 ref={titleRef} className="t-title settings-title" tabIndex={-1}>
          Settings
        </h1>

        <h2 className="settings-section t-caption-strong">APPEARANCE</h2>
        <div className="settings-card">
          <div className="settings-row">
            <span className="t-body">Theme</span>
            <Segmented
              label="Theme"
              options={THEMES}
              value={theme}
              onChange={setTheme}
            />
          </div>
        </div>

        <h2 className="settings-section t-caption-strong">UNITS</h2>
        <div className="settings-card">
          <div className="settings-row">
            <span className="t-body">Set all</span>
            <Segmented
              label="Set all units"
              options={PRESETS}
              value={preset}
              onChange={(id) => setUnits(UNIT_PRESETS[id])}
            />
          </div>
          {UNIT_ROWS.map((r) => {
            const current =
              r.options.find((o) => o.value === units[r.id]) ?? r.options[0]
            return (
              <button
                key={r.id}
                type="button"
                className="settings-row settings-row-button"
                aria-haspopup="dialog"
                aria-label={`${r.label}: ${current.label}`}
                onClick={() => setChoosing(r.id)}
              >
                <span className="t-body">{r.label}</span>
                <span className="settings-value t-callout">
                  {current.short}
                  <ChevronRight size={16} strokeWidth={2} aria-hidden />
                </span>
              </button>
            )
          })}
        </div>
        <p className="settings-note t-caption">
          Aloft means 925, 850, 500 and 250mb. Heights stay in dam and CAPE in
          J/kg. Wind barbs are always in knots.
        </p>

        <h2
          ref={aboutRef}
          className="settings-section t-caption-strong"
          tabIndex={-1}
        >
          ABOUT AND CREDITS
        </h2>
        <div className="settings-card about">
          <About title="Model data">
            <a href={CREDITS.openMeteo.href} target="_blank" rel="noreferrer">
              Open-Meteo
            </a>
            , licensed{' '}
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY 4.0
            </a>
          </About>
          <About title="HRRR simulated reflectivity">
            <a href={CREDITS.iem.href} target="_blank" rel="noreferrer">
              Iowa Environmental Mesonet
            </a>
          </About>
          <About title="Basemap">
            <a href={CREDITS.basemap.href} target="_blank" rel="noreferrer">
              OpenFreeMap
            </a>
            {' · '}
            <a href={CREDITS.osm.href} target="_blank" rel="noreferrer">
              © OpenMapTiles
            </a>
            {' · '}
            <a href={CREDITS.osm.extra!.href} target="_blank" rel="noreferrer">
              © OpenStreetMap contributors
            </a>
          </About>
          <About title="State borders">
            <a href={CREDITS.census.href} target="_blank" rel="noreferrer">
              U.S. Census Bureau
            </a>
          </About>
          <About title="Place search">
            <a
              href="https://open-meteo.com/en/docs/geocoding-api"
              target="_blank"
              rel="noreferrer"
            >
              Open-Meteo Geocoding
            </a>
            , place data from{' '}
            <a
              href="https://www.geonames.org/"
              target="_blank"
              rel="noreferrer"
            >
              GeoNames
            </a>{' '}
            (CC BY 4.0)
          </About>
          <About title="Icons">
            <a href="https://lucide.dev/" target="_blank" rel="noreferrer">
              Lucide
            </a>
            , ISC license
          </About>
          <About title="License">
            <a
              href="https://www.gnu.org/licenses/old-licenses/gpl-2.0.html"
              target="_blank"
              rel="noreferrer"
            >
              GNU GPL v2
            </a>
            {' · '}
            <a href={SOURCE_URL} target="_blank" rel="noreferrer">
              source code on GitHub
            </a>
          </About>
          <div className="settings-row about-version">
            <span className="t-body">Version</span>
            <span className="settings-value t-callout">
              {APP_NAME} {APP_VERSION}
            </span>
          </div>
        </div>
      </div>

      {row && (
        <Sheet title={row.label} onClose={() => setChoosing(undefined)}>
          <div className="choice-rows" role="radiogroup" aria-label={row.label}>
            {row.options.map((o) => {
              const selected = units[row.id] === o.value
              return (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`choice-row t-body${selected ? ' selected' : ''}`}
                  onClick={() => {
                    setUnits({ ...units, [row.id]: o.value } as UnitSettings)
                    setChoosing(undefined)
                  }}
                >
                  <span>{o.label}</span>
                  {selected && (
                    <Check
                      className="row-check"
                      size={18}
                      strokeWidth={2}
                      aria-hidden
                    />
                  )}
                </button>
              )
            })}
          </div>
        </Sheet>
      )}
    </div>
  )
}

function About({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="about-item">
      <h3 className="t-body-strong">{title}</h3>
      <p className="t-caption">{children}</p>
    </div>
  )
}
