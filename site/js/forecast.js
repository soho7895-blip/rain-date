// Weather for the event's place: the live Open-Meteo forecast, or a saved example.
import { addDays, demoEventDate } from "./dates.js";

/**
 * The example forecast, by days after the street party's own day. It is made up, so the
 * story is the same on any day you open the page, and it is labelled as an example.
 * Two weeks out there is no forecast, as in real life.
 */
const EXAMPLE = {
  "-3": [15, 0, 13], "-2": [24, 0.3, 17], "-1": [55, 3.1, 24],
  0: [92, 14.2, 31], 1: [74, 6.4, 28], 2: [48, 2.1, 22], 3: [35, 1.0, 18],
  4: [20, 0, 15], 5: [18, 0, 12], 6: [22, 0.2, 14], 7: [12, 0, 29], 8: [14, 0, 11],
  9: [30, 0.6, 13], 10: [41, 1.8, 19], 11: [38, 1.2, 17], 12: [33, 0.8, 16], 13: [36, 1.1, 18],
};

export function exampleForecast(today) {
  const start = demoEventDate(today);
  const days = {};
  for (const [step, [chance, mm, gustMph]] of Object.entries(EXAMPLE)) days[addDays(start, Number(step))] = { chance, mm, gustMph };
  return { source: "example", place: "Tannery Row", days };
}

/** Ask the weather service, and once more if it stays silent, so nobody waits for good. */
async function ask(url, fetcher) {
  const once = ms => fetcher(url, { signal: AbortSignal.timeout(ms) });
  try {
    return await once(6000);
  } catch {
    return once(12000).catch(() => { throw new Error("The weather service did not answer."); });
  }
}

/** Read the 16-day forecast for a place. The request holds only its rounded coordinates. */
export async function liveForecast(place, fetcher = fetch) {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: place.lat.toFixed(2),
    longitude: place.lon.toFixed(2),
    daily: "precipitation_probability_max,precipitation_sum,wind_gusts_10m_max",
    wind_speed_unit: "mph",
    timezone: "auto",
    forecast_days: "16",
  });
  const response = await ask(url, fetcher);
  if (!response.ok) throw new Error(`The forecast service answered ${response.status}.`);
  const { daily } = await response.json();
  const days = {};
  daily.time.forEach((date, i) => {
    const chance = daily.precipitation_probability_max[i];
    if (chance === null) return;
    days[date] = { chance, mm: daily.precipitation_sum[i] ?? 0, gustMph: Math.round(daily.wind_gusts_10m_max[i] ?? 0) };
  });
  return { source: "live", place: place.name, days };
}

/** Find places by name, so the visitor can pick the right one. */
export async function findPlaces(text, fetcher = fetch) {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.search = new URLSearchParams({ name: text, count: "5", language: "en", format: "json" });
  const response = await ask(url, fetcher);
  if (!response.ok) throw new Error(`The place search answered ${response.status}.`);
  const { results = [] } = await response.json();
  return results.map(place => ({
    name: [place.name, place.admin1, place.country].filter(Boolean).join(", "),
    lat: place.latitude,
    lon: place.longitude,
  }));
}
