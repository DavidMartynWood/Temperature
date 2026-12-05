import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index.ts";
import { getHistory, getLatest, health } from "../src/handlers.ts";
import { EARLIEST_HISTORY_DATE } from "../src/config.ts";
import { clearChart, drawChart } from "../public/js/chart.js";
import {
  isValidTemperature,
  isValidTimestamp,
  parseDate,
  parseHours,
} from "../src/validation.ts";
import { EARLIEST_HISTORY_DATE as clientEarliestHistoryDate } from "../public/js/config.js";

function createDatabase(startingReading = null) {
  const query = { sql: "", bindings: [], results: [], startingReading, calls: [] };
  return {
    query,
    database: {
      prepare(sql) {
        query.sql = sql;
        const call = { sql, bindings: [] };
        query.calls.push(call);
        return {
          bind(...bindings) {
            query.bindings = bindings;
            call.bindings = bindings;
            return {
              all: async () => ({ results: query.results }),
              first: async () => query.startingReading,
            };
          },
        };
      },
    },
  };
}

function responseJson(response) {
  return response.json();
}

describe("API input validation", () => {
  it("accepts real UTC dates and rejects invalid calendar dates", () => {
    expect(parseDate("2024-02-29")?.toISOString()).toBe("2024-02-29T00:00:00.000Z");
    expect(parseDate("2026-02-29")).toBeNull();
    expect(parseDate("2026-1-01")).toBeNull();
  });

  it("validates UTC timestamps and bounded temperatures", () => {
    expect(isValidTimestamp("2026-10-19T12:30:00.123Z")).toBe(true);
    expect(isValidTimestamp("2026-02-29T12:30:00Z")).toBe(false);
    expect(isValidTimestamp("2026-10-19T12:30:00+00:00")).toBe(false);
    expect(isValidTemperature(-50)).toBe(true);
    expect(isValidTemperature(80)).toBe(true);
    expect(isValidTemperature(80.1)).toBe(false);
    expect(isValidTemperature(Number.NaN)).toBe(false);
  });

  it("accepts only positive integer history lengths within the supported range", () => {
    expect(parseHours("1")).toBe(1);
    expect(parseHours("0")).toBeNull();
    expect(parseHours("1.5")).toBeNull();
    expect(parseHours("87601")).toBeNull();
  });
});

describe("temperature page", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not reuse a static asset response for a conditional navigation request", async () => {
    const requests = [];
    const reading = {
      timestamp: "2026-12-05T10:00:00.000Z",
      temperature_c: 6.9,
    };
    const database = {
      prepare(sql) {
        return {
          bind() {
            return {
              all: async () => ({ results: [] }),
              first: async () => (sql.includes("received_at <") ? null : reading),
            };
          },
          first: async () => reading,
        };
      },
    };
    const assets = {
      async fetch(request) {
        requests.push(request);
        if (request.headers.has("if-none-match")) {
          return new Response(null, {
            status: 304,
            headers: { ETag: '"static-page"' },
          });
        }
        return new Response("<!doctype html><body></body>", {
          headers: { "content-type": "text/html; charset=utf-8", ETag: '"static-page"' },
        });
      },
    };
    vi.stubGlobal("HTMLRewriter", class {
      on() {
        return this;
      }
      transform(response) {
        return response;
      }
    });

    const response = await worker.fetch(new Request("https://example.test/temperature", {
      headers: { "If-None-Match": '"static-page"' },
    }), { ASSETS: assets, lake_temperature_db: database });

    expect(response.status).toBe(200);
    expect(requests[0].headers.has("if-none-match")).toBe(false);
    expect(response.headers.get("etag")).toBeNull();
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
});

describe("live API cache policy", () => {
  it("marks health, latest, and history responses as non-cacheable", async () => {
    const database = {
      prepare(sql) {
        return {
          bind() {
            return {
              all: async () => ({ results: [] }),
              first: async () => (sql.includes("received_at <") ? null : null),
            };
          },
          first: async () => null,
        };
      },
    };
    const env = { lake_temperature_db: database };
    const responses = [
      health(env),
      await getLatest(env),
      await getHistory(new URL("https://example.test/api/history?hours=24"), env),
    ];

    for (const response of responses) {
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
  });
});

describe("history API", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("rejects invalid date ranges without querying the database", async () => {
    const prepare = vi.fn();
    const response = await getHistory(
      new URL("https://example.test/api/history?from=2026-02-30&to=2026-03-01"),
      { lake_temperature_db: { prepare } },
    );

    expect(response.status).toBe(400);
    expect(prepare).not.toHaveBeenCalled();
  });

  it("uses inclusive UTC dates and an exclusive database end bound", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-19T12:00:00.000Z"));
    const { database, query } = createDatabase();

    const response = await getHistory(
      new URL("https://example.test/api/history?from=2026-10-18&to=2026-10-19"),
      { lake_temperature_db: database },
    );

    expect(response.status).toBe(200);
    expect(await responseJson(response)).toMatchObject({
      from: "2026-10-18",
      to: "2026-10-19",
      aggregation: "readings",
    });
    expect(query.bindings).toEqual([
      "2026-10-18T00:00:00.000Z",
      "2026-10-20T00:00:00.000Z",
    ]);
  });

  it("returns the latest reading before the requested start as a chart anchor", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-19T12:00:00.000Z"));
    const startingReading = {
      timestamp: "2026-10-17T23:55:00.000Z",
      temperature_c: 14.2,
    };
    const { database, query } = createDatabase(startingReading);

    const response = await getHistory(
      new URL("https://example.test/api/history?from=2026-10-18&to=2026-10-19"),
      { lake_temperature_db: database },
    );

    expect((await responseJson(response)).startingReading).toEqual(startingReading);
    expect(query.calls[0]).toMatchObject({
      sql: expect.stringContaining("WHERE received_at < ?"),
      bindings: ["2026-10-18T00:00:00.000Z"],
    });
  });

  it("switches year-long ranges to daily extremes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-10-17T12:00:00.000Z"));
    const { database, query } = createDatabase();

    const response = await getHistory(
      new URL("https://example.test/api/history?from=2026-10-18&to=2027-10-17"),
      { lake_temperature_db: database },
    );

    expect((await responseJson(response)).aggregation).toBe("daily-extremes");
    expect(query.sql).toContain("MIN(temperature_c)");
  });
});

describe("history date configuration", () => {
  it("keeps the Worker, browser, and page availability date aligned", async () => {
    expect(clientEarliestHistoryDate).toBe(EARLIEST_HISTORY_DATE);

    const html = await readFile(new URL("../public/temperature.html", import.meta.url), "utf8");
    const date = new Date(`${EARLIEST_HISTORY_DATE}T00:00:00.000Z`)
      .toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        timeZone: "UTC",
        year: "numeric",
      });
    expect(html).toContain(`History available from ${date}.`);
  });
});

describe("history chart", () => {
  afterEach(() => {
    clearChart({ setAttribute() {} });
    vi.unstubAllGlobals();
  });

  it.each(["readings", "daily-extremes"])(
    "uses the previous reading as the starting point for %s",
    (aggregation) => {
      let chartConfig;
      vi.stubGlobal("Chart", class {
        constructor(_canvas, config) {
          chartConfig = config;
        }
        destroy() {}
      });
      const range = {
        start: new Date("2026-10-18T00:00:00.000Z"),
        end: new Date("2026-10-20T00:00:00.000Z"),
      };
      const readings = aggregation === "daily-extremes"
        ? [{ date: "2026-10-18", min_temperature_c: 12, max_temperature_c: 18 }]
        : [{ timestamp: "2026-10-18T07:00:00.000Z", temperature_c: 15 }];
      const startingReading = {
        timestamp: "2026-10-17T23:55:00.000Z",
        temperature_c: 14,
      };

      drawChart(
        { setAttribute() {} },
        readings,
        range,
        aggregation,
        startingReading,
      );

      expect(chartConfig.data.datasets[0].data[0]).toEqual({
        x: Date.parse(startingReading.timestamp),
        y: startingReading.temperature_c,
      });
      if (aggregation === "daily-extremes") {
        expect(chartConfig.data.datasets[1].data[0]).toEqual({
          x: Date.parse(startingReading.timestamp),
          y: startingReading.temperature_c,
        });
      }
    },
  );
});
