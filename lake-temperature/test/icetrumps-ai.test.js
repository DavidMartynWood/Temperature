import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { aiChooseCategory, rankCategories, LEVELS } from "../public/js/icetrumps/ai.js";
import { aiView, deal, assertNoPlayerCardInView } from "../public/js/icetrumps/engine.js";
import { createRng } from "../public/js/icetrumps/rng.js";

async function loadDeck() {
	const raw = await readFile(new URL("../public/data/icetrumps/deck-2026.json", import.meta.url), "utf8");
	return JSON.parse(raw);
}

describe("aiChooseCategory", () => {
	it("Ice Warrior always picks the top-ranked category", async () => {
		const deck = await loadDeck();
		const state = deal(deck, createRng(21), { mode: "one-and-done", level: "ice-warrior" });
		const view = aiView(state);
		const ranked = rankCategories(view, true, createRng(21));
		const choice = aiChooseCategory(view, "ice-warrior", createRng(99));
		expect(choice).toBe(ranked[0].key);
	});

	it("Paddler never picks from the bottom four when eight categories exist", async () => {
		const deck = await loadDeck();
		const state = deal(deck, createRng(33), { mode: "one-and-done" });
		const view = aiView(state);
		const ranked = rankCategories(view, false, createRng(1));
		const bottomFour = new Set(ranked.slice(4).map((r) => r.key));
		const counts = {};
		for (let i = 0; i < 200; i++) {
			const pick = aiChooseCategory(view, "paddler", createRng(1000 + i));
			counts[pick] = (counts[pick] || 0) + 1;
			expect(bottomFour.has(pick)).toBe(false);
		}
		expect(Object.keys(counts).length).toBeGreaterThan(0);
	});

	it("metamorphic: changing the player's hidden card never changes the computer's choice", async () => {
		const deck = await loadDeck();
		let state = deal(deck, createRng(44), { mode: "one-and-done", level: "ice-warrior" });
		const viewA = aiView(state);
		assertNoPlayerCardInView(viewA);
		const choiceA = aiChooseCategory(viewA, "ice-warrior", createRng(7));

		// Swap player's top card with another from their hand (if possible) or mutate display wildly
		const other = state.playerHand[1] || state.playerHand[0];
		state = {
			...state,
			playerHand: [
				{
					...other,
					id: "fake-hidden",
					display: {
						coldest_swim: "99.0",
						longest_swim: "0.1",
						swims_season: "0",
						events: "0",
						volunteer: "0",
						never_too_cold: "1",
						shiver: "1",
						faff: "10",
					},
				},
				...state.playerHand.slice(1),
			],
		};
		const viewB = aiView(state);
		const choiceB = aiChooseCategory(viewB, "ice-warrior", createRng(7));
		expect(choiceB).toBe(choiceA);

		// Also paddler / swimmer with same seed
		expect(aiChooseCategory(viewB, "paddler", createRng(8))).toBe(
			aiChooseCategory(viewA, "paddler", createRng(8)),
		);
		expect(aiChooseCategory(viewB, "swimmer", createRng(9))).toBe(
			aiChooseCategory(viewA, "swimmer", createRng(9)),
		);
	});

	it("LEVELS mark memory only for Ice Warrior", () => {
		expect(LEVELS.paddler.usesMemory).toBe(false);
		expect(LEVELS.swimmer.usesMemory).toBe(false);
		expect(LEVELS["ice-warrior"].usesMemory).toBe(true);
	});
});
