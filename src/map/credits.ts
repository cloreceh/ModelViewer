// The data and map sources the app credits: the map credits sheet (09)
// lists the ones in view, and Settings (07) lists them all.

export interface Credit {
  name: string
  href: string
  what: string
  extra?: { name: string; href: string } // a second link on the same row
}

export const CREDITS: Record<
  'openMeteo' | 'iem' | 'basemap' | 'osm' | 'census',
  Credit
> = {
  openMeteo: {
    name: 'Open-Meteo',
    href: 'https://open-meteo.com/',
    what: 'Model data (HRRR, GFS, ECMWF IFS) · CC BY 4.0',
  },
  iem: {
    name: 'Iowa Environmental Mesonet',
    href: 'https://mesonet.agron.iastate.edu/',
    what: 'HRRR simulated reflectivity',
  },
  basemap: {
    name: 'OpenFreeMap',
    href: 'https://openfreemap.org/',
    what: 'Basemap',
  },
  osm: {
    name: '© OpenMapTiles',
    href: 'https://www.openmaptiles.org/',
    what: 'Map data',
    extra: {
      name: '© OpenStreetMap contributors',
      href: 'https://www.openstreetmap.org/copyright',
    },
  },
  census: {
    name: 'U.S. Census Bureau',
    href: 'https://www.census.gov/geographies/mapping-files.html',
    what: 'State borders',
  },
}
