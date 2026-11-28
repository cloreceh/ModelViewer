import { useEffect, useRef, useState } from 'react'
import { Clock, MapPin, Search, X } from 'lucide-react'
import {
  SEARCH_DELAY,
  placeLabel,
  searchPlaces,
} from '../../data/openmeteo/geocoding'
import type { Place } from '../../state/store'
import { Sheet } from '../../ui/Sheet'

interface Props {
  recent: Place[]
  onPick: (place: Place) => void
  onClose: () => void
}

type Results =
  | { state: 'idle' }
  | { state: 'searching'; text: string }
  | { state: 'done'; text: string; places: Place[] }
  | { state: 'error'; text: string }

// Location search (screen 06): a text field over Recent places. Results
// come in as you type (after a short pause), US only, each with its state
// so places with the same name can be told apart. Picking one centers the
// map there and pins the readout. The sheet rides up above the keyboard.
export function LocationSearchSheet({ recent, onPick, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [results, setResults] = useState<Results>({ state: 'idle' })
  const trimmed = text.trim()

  // Wait for a pause in typing, then search (request budget guard).
  useEffect(() => {
    if (trimmed.length < 2) return
    let current = true
    const timer = window.setTimeout(() => {
      setResults({ state: 'searching', text: trimmed })
      searchPlaces(trimmed).then(
        (places) =>
          current && setResults({ state: 'done', text: trimmed, places }),
        () => current && setResults({ state: 'error', text: trimmed }),
      )
    }, SEARCH_DELAY)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [trimmed])

  const showRecent = trimmed.length < 2
  const places =
    results.state === 'done' && results.text === trimmed ? results.places : []
  const status = showRecent
    ? ''
    : results.state === 'error' && results.text === trimmed
      ? "Couldn't search. Check your connection and try again."
      : results.state === 'done' && results.text === trimmed
        ? places.length === 0
          ? `No places in the US match "${trimmed}".`
          : `${places.length} ${places.length === 1 ? 'place' : 'places'} found`
        : 'Searching…'

  return (
    <Sheet
      title="Search places"
      titleHidden
      initialFocus={inputRef}
      aboveKeyboard
      onClose={onClose}
    >
      <form
        className="search-field"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          // The keyboard's Search key picks the first result.
          if (places[0]) onPick(places[0])
        }}
      >
        <Search size={18} strokeWidth={2} aria-hidden />
        <input
          ref={inputRef}
          className="t-body"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Search a city or ZIP code"
          aria-label="Search a city or ZIP code"
          aria-describedby="search-status"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {text && (
          <button
            type="button"
            className="search-clear"
            aria-label="Clear search"
            onClick={() => {
              setText('')
              inputRef.current?.focus()
            }}
          >
            <X size={18} strokeWidth={2} aria-hidden />
          </button>
        )}
      </form>

      <p id="search-status" className="search-status t-callout" role="status">
        {status}
      </p>

      {showRecent ? (
        recent.length > 0 && (
          <>
            <h3 className="sheet-section t-caption-strong">RECENT</h3>
            <ul className="place-rows">
              {recent.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className="place-row t-body"
                    onClick={() => onPick(p)}
                  >
                    <Clock size={18} strokeWidth={2} aria-hidden />
                    <span>{placeLabel(p)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )
      ) : (
        <ul className="place-rows" aria-label="Results">
          {places.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="place-row t-body"
                onClick={() => onPick(p)}
              >
                <MapPin size={18} strokeWidth={2} aria-hidden />
                <span>{placeLabel(p)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}
