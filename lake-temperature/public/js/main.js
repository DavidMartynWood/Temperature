import "./nav.js";
import "./theme.js";
import { fetchEarliestHistoryDate, fetchHistory, fetchLatestReading } from "./api.js";
import { clearChart, drawChart } from "./chart.js";
import { EARLIEST_HISTORY_DATE, STALE_READING_MS } from "./config.js";
import {
	describeTemperature,
	formatRelativeTime,
	formatTemperature,
	getTrend,
	summarise,
	UNITS,
} from "./insights.js";
import { getRange, getYesterdayRange } from "./range.js";
import { setWaterBarReading } from "./water-bar.js";

const LATEST_REFRESH_MS = 60 * 1000;
const HISTORY_REFRESH_MS = 5 * 60 * 1000;
const RELATIVE_TIME_REFRESH_MS = 30 * 1000;

let earliestDatePromise;

function getEarliestDate() {
	earliestDatePromise ??= fetchEarliestHistoryDate().catch(() => EARLIEST_HISTORY_DATE);
	return earliestDatePromise;
}

const $ = (selector) => document.querySelector(selector);
const hero = $("#current");
const temperature = $("#temperature");
const condition = $("#condition");
const conditionHint = $("#condition-hint");
const readingTime = $("#reading-time");
const timestamp = $("#timestamp");
const staleMessage = $("#stale-warning-message");
const errorMessage = $("#error-message");
const errorText = $("#error-text");
const refreshNowButton = $("#refresh-now");
const canvas = $("#chart");
const overlay = $("#chart-overlay");
const overlayText = $("#chart-overlay-text");
const retryButton = $("#retry-history");
const historyStatus = $("#history-status");
const rangeButtons = document.querySelectorAll("[data-range]");
const unitButtons = document.querySelectorAll("[data-unit]");
const root = document.documentElement;

function readStorage(key) {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStorage(key, value) {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Preference just won't be remembered.
	}
}

const state = {
	unit: readStorage("unit") === "F" ? "F" : "C",
	rangeName: "day",
	latest: null,
	last24h: null,
	history: null,
	historyRequest: 0,
};

/* Latest reading */
function isStale(reading) {
	return Date.now() - Date.parse(reading.timestamp) > STALE_READING_MS;
}

function renderRelativeTime() {
	if (!state.latest) {
		return;
	}
	const date = new Date(state.latest.timestamp);
	timestamp.dateTime = date.toISOString();
	timestamp.textContent = formatRelativeTime(date.getTime());
	timestamp.title = date.toLocaleString();
	const stale = isStale(state.latest);
	hero.dataset.stale = String(stale);
	staleMessage.hidden = !stale;
}

function renderTemperatureUnits() {
	for (const button of unitButtons) {
		button.setAttribute("aria-pressed", String(button.dataset.unit === state.unit));
	}
	const unit = UNITS[state.unit];
	const show = (selector, celsius) => {
		$(selector).textContent = celsius === undefined
			? "–"
			: `${formatTemperature(celsius, state.unit)} ${unit}`;
	};

	if (state.latest) {
		temperature.className = "hero-temperature";
		temperature.replaceChildren(
			formatTemperature(state.latest.temperature_c, state.unit),
			Object.assign(document.createElement("span"), { className: "unit", textContent: unit }),
		);
	}

	const summary = state.last24h && summarise(state.last24h.readings);
	show("#stat-min", summary?.min);
	show("#stat-max", summary?.max);
	show("#stat-average", summary?.average);
}

function renderTrend() {
	const trendElement = $("#trend");
	const trend = state.latest && state.last24h
		? getTrend(state.latest, state.last24h.readings, state.last24h.startingReading)
		: null;
	const text = {
		rising: "▲ Rising",
		falling: "▼ Falling",
		steady: "▬ Steady",
	}[trend];
	trendElement.textContent = text ?? "–";
}

function showLatest(reading) {
	state.latest = reading;
	errorMessage.hidden = true;
	const label = describeTemperature(reading.temperature_c);
	condition.hidden = false;
	condition.dataset.condition = label.key;
	$("#condition-symbol").textContent = label.symbol;
	$("#condition-text").textContent = label.text;
	conditionHint.hidden = false;
	conditionHint.textContent = label.hint;
	readingTime.hidden = false;
	renderTemperatureUnits();
	renderRelativeTime();
	renderTrend();
	setWaterBarReading(reading);
}

function showMessage(message) {
	temperature.className = "hero-temperature message";
	temperature.textContent = message;
	condition.hidden = true;
	conditionHint.hidden = true;
	readingTime.hidden = true;
	staleMessage.hidden = true;
}

/* TEMPORARY diagnostics: find out why the latest reading can be days old. */
const debug = {
	loaded: new Date().toISOString(),
	embedded: "none",
	renderedAt: "n/a",
	latest: "not attempted",
	last24h: "not attempted",
	shown: "none",
};

const timeline = [];
function note(message) {
	const at = new Date().toISOString().slice(11, 23);
	timeline.push(`${at} (+${Math.round(performance.now())}ms) ${message}`);
	if (timeline.length > 400) timeline.splice(15, 1);
	renderDebug();
}

function networkState() {
	const c = navigator.connection;
	return `onLine=${navigator.onLine} vis=${document.visibilityState} conn=${c?.effectiveType}/${c?.downlink}Mbps/saveData=${c?.saveData}`;
}

// Same-origin static file: tells us whether all requests fail or only the API ones.
function probe() {
	const probes = {
		static: [`/favicon.svg?probe=${Date.now()}`, { cache: "no-store" }],
		// Third-party connectivity check: separates "device has no internet" from "only our site fails".
		external: ["https://www.gstatic.com/generate_204", { cache: "no-store", mode: "no-cors" }],
	};
	for (const [name, [url, options]] of Object.entries(probes)) {
		const started = Date.now();
		fetch(url, options)
			.then((response) => note(`probe ${name}: ${response.type === "opaque" ? "reachable" : response.status} in ${Date.now() - started}ms`))
			.catch((error) => note(`probe ${name}: FAILED ${error} after ${Date.now() - started}ms`));
	}
}

function renderDebug() {
	const [nav] = performance.getEntriesByType("navigation");
	const lines = {
		...debug,
		navType: nav?.type,
		htmlTransferSize: nav?.transferSize,
		htmlStatus: nav?.responseStatus,
		now: new Date().toISOString(),
		shownReading: state.latest?.timestamp ?? "none",
		hidden: document.hidden,
	};
	$("#debug-info").textContent = Object.entries(lines).map(([k, v]) => `${k}: ${v}`).join("\n") +
		"\n--- timeline ---\n" + timeline.join("\n");
}

async function refreshLatest() {
	debug.latest = `started ${new Date().toISOString()}`;
	note(`latest: fetch start (shown=${state.latest?.timestamp ?? "none"})`);
	const started = Date.now();
	try {
		const reading = await fetchLatestReading();
		debug.latest = `ok ${new Date().toISOString()} reading=${reading?.timestamp}`;
		debug.shown = "live";
		note(`latest: ok reading=${reading?.timestamp} in ${Date.now() - started}ms`);
		if (
			!reading ||
			!Number.isFinite(reading.temperature_c) ||
			!Number.isFinite(Date.parse(reading.timestamp))
		) {
			state.latest = null;
			showMessage("No reading yet");
			return;
		}
		showLatest(reading);
	} catch (error) {
		debug.latest = `FAILED ${new Date().toISOString()} ${error}`;
		note(`latest: FAILED after ${Date.now() - started}ms ${error} ${networkState()}`);
		probe();
		if (state.latest) {
			errorText.textContent = "Couldn't refresh the temperature. Showing the last reading we have; we'll try again shortly.";
			errorMessage.hidden = false;
		} else {
			showMessage("Temperature unavailable");
			errorText.textContent = "We couldn't load the latest temperature. Check your connection; we'll keep trying.";
			errorMessage.hidden = false;
		}
	}
}

async function refreshLast24h() {
	debug.last24h = `started ${new Date().toISOString()}`;
	note("24h: fetch start");
	try {
		const range = getRange("day", await getEarliestDate());
		state.last24h = await fetchHistory(range.from, range.to, range.hours);
		debug.last24h = `ok ${new Date().toISOString()} readings=${state.last24h.readings.length}`;
		note(`24h: ok readings=${state.last24h.readings.length}`);
		renderTemperatureUnits();
		renderTrend();
	} catch (error) {
		debug.last24h = `FAILED ${new Date().toISOString()} ${error}`;
		note(`24h: FAILED ${error}`);
		// The hero still works without the at-a-glance statistics.
	}
}

/* History chart */
function setOverlay(kind, message, retry = false) {
	overlay.hidden = kind === null;
	overlay.dataset.state = kind ?? "";
	overlayText.textContent = message ?? "";
	retryButton.hidden = !retry;
}

function chartTheme() {
	const style = getComputedStyle(root);
	return { text: style.getPropertyValue("--muted").trim(), grid: style.getPropertyValue("--border").trim() };
}

function formatRange(from, to) {
	const format = (iso) => {
		const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
		if (!match) {
			return String(iso);
		}
		const [, year, month, day] = match;
		return new Intl.DateTimeFormat("en-GB", {
			day: "numeric",
			month: "short",
			year: "numeric",
			timeZone: "UTC",
		}).format(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))));
	};
	const start = format(from);
	const end = format(to);
	if (start === end) {
		return start;
	}
	const startYear = String(from).slice(0, 4);
	if (startYear === String(to).slice(0, 4) && start.endsWith(startYear)) {
		return `${start.slice(0, -5)} to ${end}`;
	}
	return `${start} to ${end}`;
}

function redrawChart() {
	if (!state.history) {
		return;
	}
	const { data, range } = state.history;
	const count = drawChart(canvas, data.readings, range, data.aggregation, data.startingReading, {
		unit: state.unit,
		theme: chartTheme(),
	});
	if (count === 0) {
		setOverlay("empty", "No readings in this period.");
		historyStatus.textContent = "";
		return;
	}
	setOverlay(null);
	historyStatus.textContent = `${count} plotted point${count === 1 ? "" : "s"} · ${formatRange(range.from, range.to)}`;
}

async function showHistory(rangeName, { quiet = false } = {}) {
	const requestId = ++state.historyRequest;
	state.rangeName = rangeName;
	for (const button of rangeButtons) {
		button.setAttribute("aria-pressed", String(button.dataset.range === rangeName));
	}
	if (!quiet) {
		state.history = null;
		clearChart(canvas);
		historyStatus.textContent = "";
		setOverlay("loading", "Loading history…");
	}
	const earliestDate = await getEarliestDate();
	const range = rangeName === "yesterday"
		? getYesterdayRange(earliestDate)
		: getRange(rangeName, earliestDate);
	if (requestId !== state.historyRequest) {
		return;
	}
	if (!range) {
		state.history = null;
		clearChart(canvas);
		canvas.setAttribute("aria-label", "No temperature history available for yesterday");
		historyStatus.textContent = "";
		setOverlay("empty", "No readings in this period.");
		return;
	}

	try {
		const data = await fetchHistory(range.from, range.to, range.hours);
		if (requestId !== state.historyRequest) {
			return;
		}
		state.history = { data, range };
		note(`chart ${rangeName}${quiet ? " (quiet)" : ""}: ok`);
		redrawChart();
	} catch (error) {
		note(`chart ${rangeName}${quiet ? " (quiet)" : ""}: FAILED ${error}`);
		if (requestId !== state.historyRequest || quiet) {
			return;
		}
		clearChart(canvas);
		canvas.setAttribute("aria-label", "Temperature history unavailable");
		historyStatus.textContent = "";
		setOverlay("error", "We couldn't load the temperature history. Please check your connection and try again.", true);
	}
}

/* Wiring */
for (const button of unitButtons) {
	button.addEventListener("click", () => {
		state.unit = button.dataset.unit;
		writeStorage("unit", state.unit);
		renderTemperatureUnits();
		redrawChart();
		if (state.latest) setWaterBarReading(state.latest);
	});
}
for (const button of rangeButtons) {
	button.addEventListener("click", () => showHistory(button.dataset.range));
}
retryButton.addEventListener("click", () => showHistory(state.rangeName));
refreshNowButton.addEventListener("click", async () => {
	note("button: refresh now tapped");
	refreshNowButton.disabled = true;
	refreshNowButton.textContent = "Refreshing…";
	await Promise.all([refreshLatest(), refreshLast24h()]);
	refreshNowButton.disabled = false;
	refreshNowButton.textContent = "Refresh now";
});

document.addEventListener("themechange", redrawChart);
function loadInitialData() {
	try {
		const data = JSON.parse($("#initial-data")?.textContent ?? "null");
		debug.embedded = data?.reading?.timestamp ?? "no reading";
		debug.renderedAt = data?.renderedAt ?? "missing";
		debug.shown = "embedded";
		note(`embedded reading=${debug.embedded} renderedAt=${debug.renderedAt}`);
		if (data?.reading) {
			showLatest(data.reading);
		}
		if (data?.last24h) {
			state.last24h = data.last24h;
		}
	} catch {
		// Fall back to fetching below.
	}
}

loadInitialData();
renderTemperatureUnits();
renderTrend();
delete root.dataset.unitPending;
refreshLatest();
refreshLast24h();
showHistory(state.rangeName);

window.addEventListener("pageshow", (event) => {
	if (event.persisted) {
		refreshLatest();
		renderRelativeTime();
	}
});
setInterval(renderRelativeTime, RELATIVE_TIME_REFRESH_MS);
setInterval(renderDebug, 5000);
for (const name of ["pageshow", "pagehide", "focus", "online", "offline", "freeze", "resume"]) {
	window.addEventListener(name, () => note(`event ${name}`));
}
document.addEventListener("visibilitychange", () => note(`visibility ${document.visibilityState}`));
renderDebug();
setInterval(() => {
	if (!document.hidden) {
		refreshLatest();
	}
}, LATEST_REFRESH_MS);
setInterval(() => {
	if (!document.hidden) {
		refreshLast24h();
		showHistory(state.rangeName, { quiet: true });
	}
}, HISTORY_REFRESH_MS);
document.addEventListener("visibilitychange", () => {
	if (!document.hidden) {
		refreshLatest();
		renderRelativeTime();
	}
});
