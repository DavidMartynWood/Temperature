/**
 * Computer player. Chooses categories from aiView only — never sees the player's card.
 */

import { beats, cmpValue } from "./engine.js";

export const LEVELS = {
	paddler: { id: "paddler", label: "Paddler", usesMemory: false },
	swimmer: { id: "swimmer", label: "Swimmer", usesMemory: false },
	"ice-warrior": { id: "ice-warrior", label: "Ice Warrior", usesMemory: true },
};

function categoryStrength(own, pool, category) {
	if (!pool.length) return 0;
	let wins = 0;
	let ties = 0;
	for (const c of pool) {
		const a = cmpValue(own, category.key);
		const b = cmpValue(c, category.key);
		if (a == null || b == null) {
			ties += 1;
			continue;
		}
		if (a === b) ties += 1;
		else if (beats(own, c, category)) wins += 1;
	}
	return (wins + 0.3 * ties) / pool.length;
}

function buildPool(view, usesMemory) {
	const deck = view.deck;
	const ownId = view.ownCard?.id;
	if (!usesMemory) {
		return deck.filter((c) => c.id !== ownId);
	}
	const ownIds = new Set((view.ownDealtHand || view.ownHand || []).map((c) => c.id));
	const revealedIds = new Set((view.revealedCards || []).map((c) => c.id));
	return deck.filter((c) => !ownIds.has(c.id) && !revealedIds.has(c.id));
}

/**
 * Rank categories by strength (highest first). Equal strengths shuffled with rng.
 */
export function rankCategories(view, usesMemory, rng) {
	const pool = buildPool(view, usesMemory);
	const scored = view.categories.map((cat) => ({
		key: cat.key,
		category: cat,
		strength: categoryStrength(view.ownCard, pool, cat),
	}));
	scored.sort((a, b) => b.strength - a.strength);

	// Shuffle ties in strength
	let i = 0;
	while (i < scored.length) {
		let j = i + 1;
		while (j < scored.length && scored[j].strength === scored[i].strength) j++;
		if (j - i > 1) {
			const slice = scored.slice(i, j);
			const shuffled = rng.shuffle(slice);
			for (let k = 0; k < shuffled.length; k++) scored[i + k] = shuffled[k];
		}
		i = j;
	}
	return scored;
}

/**
 * @param {object} view from aiView(state)
 * @param {string} levelId
 * @param {{ pick: Function, pickWeighted: Function, shuffle: Function }} rng
 */
export function aiChooseCategory(view, levelId, rng) {
	if (!view.ownCard) throw new Error("aiChooseCategory: no own card");
	const level = LEVELS[levelId] || LEVELS.swimmer;
	const ranked = rankCategories(view, level.usesMemory, rng);
	const keys = ranked.map((r) => r.key);

	switch (level.id) {
		case "paddler": {
			const topFour = keys.slice(0, Math.min(4, keys.length));
			return rng.pick(topFour);
		}
		case "swimmer": {
			const topThree = keys.slice(0, Math.min(3, keys.length));
			const weights = [55, 30, 15].slice(0, topThree.length);
			return rng.pickWeighted(topThree, weights);
		}
		case "ice-warrior":
		default:
			return keys[0];
	}
}

export function aiThinkTime(rng) {
	return rng.between(900, 1600);
}
