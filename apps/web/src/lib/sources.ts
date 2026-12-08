/**
 * Every data source with its licence and credit: shown on /sources, and named in each Pro + API
 * response's "sources" field (v3 Phase 17 part 2), so the wording is the same in both places.
 */
import { COVERAGE } from "@/lib/coverage";

/** One compact card per source (v2-polish): what we use it for, the credit, one link. Live
 * status is on /status; schedules and decoding details are not repeated here. */
export interface Source {
  name: string;
  use: string;
  credit: string;
  url: string;
}

export const SOURCES: Source[] = [
  {
    name: "NOAA Aviation Weather Center",
    use: "Hourly METAR and SPECI reports.",
    credit: "U.S. government data, public domain.",
    url: "https://aviationweather.gov/data/api/",
  },
  {
    name: "National Weather Service",
    use: "Daily Climate Reports (CLI), some ASOS Daily Summaries (DSM), forecasts and Point Forecast Matrices.",
    credit: "U.S. government data, public domain.",
    url: "https://www.weather.gov/documentation/services-web-api",
  },
  {
    name: "NOAA RCC-ACIS",
    use: "Climate history, records and normals.",
    credit: "NOAA Regional Climate Centers (RCC-ACIS); NCEI 1991–2020 normals.",
    url: "https://www.rcc-acis.org/",
  },
  {
    name: "Iowa Environmental Mesonet",
    use: "ASOS Daily Summaries (DSM) that api.weather.gov doesn't carry.",
    credit: "DSM via Iowa Environmental Mesonet, Iowa State University.",
    url: "https://mesonet.agron.iastate.edu/",
  },
  {
    name: "NOAA MADIS · Premium",
    use: `5-minute ASOS readings for ${COVERAGE.inFeed} of ${COVERAGE.total} stations.`,
    credit:
      "5-minute ASOS observations from the NOAA Meteorological Assimilation Data Ingest System (MADIS), provided by the FAA. Not official METAR reports; no METAR quality control.",
    url: "https://madis.ncep.noaa.gov/madis_OMO.shtml",
  },
  {
    name: "OpenFreeMap · Premium map",
    // v3 Phase 16: the NOAA map layers are credited here too (/sources must fit one screen);
    // NOAA's own buoys and stations only (lib/buoys.ts).
    use: "The street map and the NOAA layers on it.",
    credit:
      "Map data © OpenStreetMap contributors (ODbL). Tiles © OpenMapTiles (CC BY 4.0) via OpenFreeMap. NOAA nowCOAST radar and clouds, NWS WPC fronts, NOAA NDBC buoys, Census outline: public domain.",
    url: "https://openfreemap.org/",
  },
  {
    name: "GFS (NOAA / NCEP)",
    use: "GFS model guidance.",
    credit: "U.S. government data, public domain.",
    url: "https://registry.opendata.aws/noaa-gfs-bdp-pds/",
  },
  {
    name: "ECMWF",
    use: "IFS and AIFS model guidance.",
    credit:
      "Contains ECMWF open data © ECMWF, licensed under Creative Commons Attribution 4.0 (CC BY 4.0). Values taken at each station's grid point; units converted.",
    url: "https://www.ecmwf.int/en/forecasts/datasets/open-data",
  },
  {
    name: "NWS station guidance",
    use: "NBM, GFS-MOS and LAMP model guidance.",
    credit: "U.S. government data, public domain.",
    url: "https://nomads.ncep.noaa.gov/",
  },
];
