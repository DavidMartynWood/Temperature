/**
 * Load and validate an IceTrumps deck JSON file.
 */

import { cmpValue } from "./engine.js";

const ALLOWED = {
	coldest_swim: { min: -5, max: 40 },
	longest_swim: { min: 0, max: 200 },
	swims_season: { min: 0, max: 500 },
	events: { min: 0, max: 200 },
	volunteer: { min: 0, max: 500 },
	never_too_cold: { min: 0, max: 100 },
	shiver: { min: 1, max: 10 },
	faff: { min: 1, max: 10 },
};

/**
 * @param {object} data parsed deck JSON
 * @returns {{ ok: true, deck: object } | { ok: false, errors: string[] }}
 */
export function validateDeck(data) {
	const errors = [];
	if (!data || typeof data !== "object") return { ok: false, errors: ["Deck is not an object"] };
	if (data.schemaVersion !== 1) errors.push("schemaVersion must be 1");
	if (!Array.isArray(data.categories) || data.categories.length < 1) {
		errors.push("categories missing");
	}
	if (!Array.isArray(data.cards) || data.cards.length < 8) {
		errors.push("Need at least 8 cards");
	}

	const ids = new Set();
	for (const card of data.cards || []) {
		if (!card.id) errors.push("Card missing id");
		else if (ids.has(card.id)) errors.push(`Duplicate id ${card.id}`);
		else ids.add(card.id);

		if (!card.image) errors.push(`Card ${card.id} missing image`);
		if (!card.display || !card.stats) errors.push(`Card ${card.id} missing stats/display`);

		for (const cat of data.categories || []) {
			const d = card.display?.[cat.key];
			if (d == null) {
				errors.push(`Card ${card.id} missing display.${cat.key}`);
				continue;
			}
			if (d === "–" || d === "-") continue;
			const n = cmpValue(card, cat.key);
			if (n == null) errors.push(`Card ${card.id} display.${cat.key} not numeric: ${d}`);
			else {
				const range = ALLOWED[cat.key];
				if (range && (n < range.min || n > range.max)) {
					errors.push(`Card ${card.id} ${cat.key}=${n} out of range`);
				}
				// Round-trip: display string converts back
				const again = Number(String(d).replace(/,/g, "").trim());
				if (again !== n) errors.push(`Card ${card.id} display round-trip failed for ${cat.key}`);
			}
		}
	}

	for (const cat of data.categories || []) {
		if (!["higher", "lower"].includes(cat.direction)) {
			errors.push(`Category ${cat.key} bad direction`);
		}
	}

	if (errors.length) return { ok: false, errors };
	return { ok: true, deck: data };
}

/**
 * Fetch deck from a URL (browser or relative path).
 * @param {string} url
 */
export async function loadDeck(url) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Failed to load deck: ${res.status}`);
	const data = await res.json();
	const result = validateDeck(data);
	if (!result.ok) throw new Error(`Invalid deck: ${result.errors.join("; ")}`);
	return result.deck;
}

export function cardDisplayName(card) {
	const parts = [card.firstName, card.lastName].filter(Boolean);
	return parts.join(" ") || card.id;
}
