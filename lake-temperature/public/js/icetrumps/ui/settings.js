const PREFS_KEY = "icetrumps.prefs";
const RECORD_KEY = "icetrumps.record";
const SESSION_KEY = "icetrumps.session";

const DEFAULT_PREFS = {
	sound: false,
	reduceMotion: false,
	quickMode: false,
	level: "swimmer",
	mode: "one-and-done",
	autoAdvance: false,
};

function readJson(key, fallback) {
	try {
		const raw = localStorage.getItem(key);
		if (!raw) return fallback;
		return { ...fallback, ...JSON.parse(raw) };
	} catch {
		return fallback;
	}
}

function writeJson(key, value) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		/* ignore quota */
	}
}

export function loadPrefs() {
	const prefs = readJson(PREFS_KEY, DEFAULT_PREFS);
	if (typeof window !== "undefined" && window.matchMedia) {
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches && localStorage.getItem(PREFS_KEY) == null) {
			prefs.reduceMotion = true;
		}
	}
	return prefs;
}

export function savePrefs(prefs) {
	writeJson(PREFS_KEY, { ...DEFAULT_PREFS, ...prefs });
}

export function loadRecord() {
	return readJson(RECORD_KEY, { wins: 0, losses: 0, draws: 0, byLevel: {} });
}

export function recordOutcome(level, outcome) {
	const rec = loadRecord();
	if (outcome === "player") rec.wins += 1;
	else if (outcome === "computer") rec.losses += 1;
	else rec.draws += 1;
	const slot = rec.byLevel[level] || { wins: 0, losses: 0, draws: 0 };
	if (outcome === "player") slot.wins += 1;
	else if (outcome === "computer") slot.losses += 1;
	else slot.draws += 1;
	rec.byLevel[level] = slot;
	writeJson(RECORD_KEY, rec);
	return rec;
}

export function clearAllData() {
	try {
		localStorage.removeItem(PREFS_KEY);
		localStorage.removeItem(RECORD_KEY);
		sessionStorage.removeItem(SESSION_KEY);
	} catch {
		/* ignore */
	}
}

export function saveSession(payload) {
	try {
		sessionStorage.setItem(SESSION_KEY, JSON.stringify(payload));
	} catch {
		/* ignore */
	}
}

export function loadSession() {
	try {
		const raw = sessionStorage.getItem(SESSION_KEY);
		return raw ? JSON.parse(raw) : null;
	} catch {
		return null;
	}
}

export function clearSession() {
	try {
		sessionStorage.removeItem(SESSION_KEY);
	} catch {
		/* ignore */
	}
}

export { PREFS_KEY, RECORD_KEY, SESSION_KEY, DEFAULT_PREFS };
