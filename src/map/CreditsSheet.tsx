import { product, type ProductId } from '../data/catalog'
import { Sheet } from '../ui/Sheet'
import { CREDITS, type Credit } from './credits'

// The map credits sheet (09), opened from the (i) button: the sources in
// the current view, each linking to its site. Replaces MapLibre's
// attribution strip; Open-Meteo's CC BY 4.0 license asks for credit where
// the data is shown.
export function CreditsSheet({
  productId,
  onClose,
  onOpenSettings,
}: {
  productId: ProductId
  onClose: () => void
  onOpenSettings: () => void // opens Settings at About and credits
}) {
  const layers = product(productId).layers
  const usesIem = layers.some((l) => l.kind === 'iem-reflectivity')
  const usesOpenMeteo = layers.some((l) => l.kind !== 'iem-reflectivity')
  const rows = [
    usesOpenMeteo && CREDITS.openMeteo,
    usesIem && CREDITS.iem,
    CREDITS.basemap,
    CREDITS.osm,
    CREDITS.census,
  ].filter(Boolean) as Credit[]

  return (
    <Sheet
      title="Map credits"
      subtitle="Data and maps in this view"
      onClose={onClose}
    >
      <ul className="credit-rows">
        {rows.map((c) => (
          <li key={c.name} className="credit-row">
            <span className="credit-links">
              <a
                className="t-callout-strong"
                href={c.href}
                target="_blank"
                rel="noreferrer"
              >
                {c.name}
              </a>
              {c.extra && (
                <a
                  className="t-callout-strong"
                  href={c.extra.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  {c.extra.name}
                </a>
              )}
            </span>
            <span className="credit-what t-caption">{c.what}</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="sheet-link t-callout-strong"
        onClick={onOpenSettings}
      >
        Licenses and app info in Settings
      </button>
    </Sheet>
  )
}
