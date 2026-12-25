import {
  DAILY_EXTREMES_THRESHOLD_MS,
  DAY_MS,
  DEFAULT_HISTORY_HOURS,
  EARLIEST_HISTORY_DATE,
  FORECAST_DAYS,
  FORECAST_FIT_DAYS,
  HOUR_MS,
  LAKE_LATITUDE,
  LAKE_LONGITUDE,
} from "./config";
import { airByHour, fitRate, predict } from "./forecast";
import {
  isValidTemperature,
  isValidTimestamp,
  parseDate,
  parseHours,
  safeEqual,
} from "./validation";

function liveJson(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: { "cache-control": "no-store, max-age=0" },
  });
}

function jsonError(message: string, status: number): Response {
  return liveJson({ error: message }, status);
}

function earliestHistoryDate(env: Env): string {
  const override = env.EARLIEST_HISTORY_DATE;
  return override && parseDate(override) !== null ? override : EARLIEST_HISTORY_DATE;
}

export function health(env: Env): Response {
  return liveJson({ status: "ok", earliestHistoryDate: earliestHistoryDate(env) });
}

/** POST /api/readings - authenticated ingestion of a single reading. */
export async function postReading(request: Request, env: Env): Promise<Response> {
  if (env.READ_ONLY === "true") {
    return jsonError("This deployment is read-only", 403);
  }

  if (!env.INGEST_TOKEN) {
    return jsonError("Ingestion is not configured", 503);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  const expected = "Bearer " + env.INGEST_TOKEN;
  if (!(await safeEqual(authorization, expected))) {
    return jsonError("Unauthorized", 401);
  }

  let body: Partial<ReadingRequest> | null;
  try {
    body = await request.json() as Partial<ReadingRequest> | null;
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  if (body === null || typeof body !== "object") {
    return jsonError("Invalid JSON", 400);
  }

  const { timestamp, temperature_c } = body;
  if (!isValidTimestamp(timestamp)) {
    return jsonError(
      "Invalid timestamp; use an ISO 8601 UTC timestamp ending in Z",
      400,
    );
  }

  if (!isValidTemperature(temperature_c)) {
    return jsonError("Invalid temperature_c", 400);
  }

  const result = await env.lake_temperature_db
    .prepare("INSERT INTO readings (received_at, temperature_c) VALUES (?, ?)")
    .bind(timestamp, temperature_c)
    .run();

  return Response.json({
    success: true,
    id: result.meta.last_row_id,
    timestamp,
    temperature_c,
  }, { status: 201 });
}

/** GET /api/latest - the most recent reading, or null. */
export async function getLatest(env: Env): Promise<Response> {
  const reading = await env.lake_temperature_db
    .prepare(`
      SELECT received_at AS timestamp, temperature_c
      FROM readings
      ORDER BY received_at DESC, id DESC
      LIMIT 1
    `)
    .first();

  return liveJson({ reading: reading ?? null });
}

interface HistoryWindow {
  start: Date;
  end: Date;
  echo: { from: string; to: string } | { hours: number };
}

/** Resolves ?from=&to= (inclusive UTC dates) or ?hours= into a time window. */
function resolveHistoryWindow(url: URL, env: Env): HistoryWindow | Response {
  const earliestDate = earliestHistoryDate(env);
  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");

  if (fromParam !== null || toParam !== null) {
    const from = fromParam === null ? null : parseDate(fromParam);
    const to = toParam === null ? null : parseDate(toParam);
    const today = new Date().toISOString().slice(0, 10);

    if (
      fromParam === null || toParam === null ||
      from === null || to === null ||
      fromParam < earliestDate ||
      toParam < fromParam ||
      toParam > today
    ) {
      return jsonError(
        `from and to must be dates from ${earliestDate} through today, with from on or before to`,
        400,
      );
    }

    return {
      start: from,
      end: new Date(to.getTime() + DAY_MS),
      echo: { from: fromParam, to: toParam },
    };
  }

  const hours = parseHours(
    url.searchParams.get("hours") ?? String(DEFAULT_HISTORY_HOURS),
  );
  if (hours === null) {
    return jsonError("hours must be a positive integer within the supported range", 400);
  }

  const now = Date.now();
  return {
    start: new Date(Math.max(
      now - hours * HOUR_MS,
      Date.parse(`${earliestDate}T00:00:00.000Z`),
    )),
    end: new Date(now),
    echo: { hours },
  };
}

/** GET /api/history - raw readings, or daily min/max for long ranges. */
export async function getHistory(url: URL, env: Env): Promise<Response> {
  const window = resolveHistoryWindow(url, env);
  if (window instanceof Response) {
    return window;
  }

  const { start, end, echo } = window;
  const dailyExtremes = end.getTime() - start.getTime() >= DAILY_EXTREMES_THRESHOLD_MS;
  const startingReading = await env.lake_temperature_db
    .prepare(`
      SELECT received_at AS timestamp, temperature_c
      FROM readings
      WHERE received_at < ?
      ORDER BY received_at DESC, id DESC
      LIMIT 1
    `)
    .bind(start.toISOString())
    .first();
  const query = dailyExtremes
    ? `
      SELECT date(received_at) AS date,
             MIN(temperature_c) AS min_temperature_c,
             MAX(temperature_c) AS max_temperature_c
      FROM readings
      WHERE received_at >= ? AND received_at < ?
      GROUP BY date(received_at)
      ORDER BY date ASC
    `
    : `
      SELECT received_at AS timestamp, temperature_c
      FROM readings
      WHERE received_at >= ? AND received_at < ?
      ORDER BY received_at ASC, id ASC
    `;

  const result = await env.lake_temperature_db
    .prepare(query)
    .bind(start.toISOString(), end.toISOString())
    .all();

  return liveJson({
    ...echo,
    aggregation: dailyExtremes ? "daily-extremes" : "readings",
    startingReading: startingReading ?? null,
    readings: result.results,
  });
}

/** GET /api/forecast - water temperature predicted from the air temperature forecast. */
export async function getForecast(env: Env): Promise<Response> {
  const latest = await env.lake_temperature_db
    .prepare(`
      SELECT received_at AS timestamp, temperature_c
      FROM readings
      ORDER BY received_at DESC, id DESC
      LIMIT 1
    `)
    .first<{ timestamp: string; temperature_c: number }>();
  if (!latest) {
    return liveJson({ forecast: [] });
  }

  const weatherUrl = new URL("https://api.open-meteo.com/v1/forecast");
  weatherUrl.search = new URLSearchParams({
    latitude: String(LAKE_LATITUDE),
    longitude: String(LAKE_LONGITUDE),
    hourly: "temperature_2m",
    past_days: String(FORECAST_FIT_DAYS),
    forecast_days: String(FORECAST_DAYS),
    timezone: "UTC",
    timeformat: "iso8601",
  }).toString();

  let weather: { hourly?: { time: string[]; temperature_2m: Array<number | null> } };
  try {
    const response = await fetch(weatherUrl, { cf: { cacheTtl: 3600, cacheEverything: true } });
    if (!response.ok) {
      throw new Error(String(response.status));
    }
    weather = await response.json();
  } catch {
    return jsonError("Weather forecast unavailable", 502);
  }
  if (!weather.hourly) {
    return jsonError("Weather forecast unavailable", 502);
  }

  const air = airByHour(weather.hourly.time, weather.hourly.temperature_2m);
  const since = new Date(Date.now() - FORECAST_FIT_DAYS * DAY_MS).toISOString();
  const recent = await env.lake_temperature_db
    .prepare(`
      SELECT received_at AS timestamp, temperature_c
      FROM readings
      WHERE received_at >= ?
      ORDER BY received_at ASC
    `)
    .bind(since)
    .all<{ timestamp: string; temperature_c: number }>();

  const rate = fitRate(recent.results, air);
  return liveJson({ latest, rate, forecast: predict(latest, air, rate) });
}
