import { HOUR_MS } from "./config";

export interface HourlyPoint {
  timestamp: string;
  temperature_c: number;
}

export const DEFAULT_RATE = 0.01;
const MIN_RATE = 0.002;
const MAX_RATE = 0.05;

const hourStart = (ms: number) => Math.floor(ms / HOUR_MS) * HOUR_MS;

/** Averages readings into hourly buckets keyed by the hour start in ms. */
function hourlyMeans(readings: HourlyPoint[]): Map<number, number> {
  const sums = new Map<number, { total: number; count: number }>();
  for (const { timestamp, temperature_c } of readings) {
    const key = hourStart(Date.parse(timestamp));
    const entry = sums.get(key) ?? { total: 0, count: 0 };
    entry.total += temperature_c;
    entry.count += 1;
    sums.set(key, entry);
  }
  return new Map([...sums].map(([key, { total, count }]) => [key, total / count]));
}

/**
 * Fits k in `water[t+1] - water[t] = k * (air[t] - water[t])` by least squares.
 * Falls back to DEFAULT_RATE when there is too little data.
 */
export function fitRate(readings: HourlyPoint[], air: Map<number, number>): number {
  const water = hourlyMeans(readings);
  let numerator = 0;
  let denominator = 0;
  for (const [hour, current] of water) {
    const next = water.get(hour + HOUR_MS);
    const airTemperature = air.get(hour);
    if (next === undefined || airTemperature === undefined) {
      continue;
    }
    const gap = airTemperature - current;
    numerator += (next - current) * gap;
    denominator += gap * gap;
  }
  if (denominator === 0) {
    return DEFAULT_RATE;
  }
  return Math.min(MAX_RATE, Math.max(MIN_RATE, numerator / denominator));
}

/** Air temperatures keyed by hour start in ms, from Open-Meteo's hourly arrays. */
export function airByHour(times: string[], temperatures: Array<number | null>): Map<number, number> {
  const air = new Map<number, number>();
  times.forEach((time, index) => {
    const value = temperatures[index];
    // Open-Meteo returns UTC times without a zone suffix.
    const ms = Date.parse(`${time}:00Z`);
    if (typeof value === "number" && Number.isFinite(ms)) {
      air.set(ms, value);
    }
  });
  return air;
}

/** Steps the water temperature towards the forecast air temperature hour by hour. */
export function predict(
  latest: HourlyPoint,
  air: Map<number, number>,
  rate: number,
): HourlyPoint[] {
  const points: HourlyPoint[] = [];
  let water = latest.temperature_c;
  let hour = hourStart(Date.parse(latest.timestamp)) + HOUR_MS;
  for (; air.has(hour) && air.has(hour - HOUR_MS); hour += HOUR_MS) {
    water += rate * (air.get(hour - HOUR_MS)! - water);
    points.push({ timestamp: new Date(hour).toISOString(), temperature_c: Math.round(water * 100) / 100 });
  }
  return points;
}
