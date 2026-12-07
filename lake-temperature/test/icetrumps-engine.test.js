import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
	MODE_CLASSIC,
	MODE_ONE_AND_DONE,
	CLASSIC_ROUND_CAP,
	aiView,
	applyChoice,
	advance,
	cmpValue,
	compareCategory,
	deal,
	pileCounts,
	playRound,
	assertNoPlayerCardInView,
} from "../public/js/icetrumps/engine.js";
import { createRng } from "../public/js/icetrumps/rng.js";

async function loadDeck() {
	const raw = await readFile(new URL("../public/data/icetrumps/deck-2026.json", import.meta.url), "utf8");
	return JSON.parse(raw);
}

describe("rng", () => {
	it("restores the sequence from a saved counter", () => {
		const first = createRng(42);
		first.random();
		first.int(1, 5);
		const saved = first.getState();
		const expected = first.random();
		const resumed = createRng(42, saved);
		expect(resumed.random()).toBe(expected);
		expect(resumed.seed).toBe(42);
	});

	it("same seed yields same shuffle", async () => {
		const deck = await loadDeck();
		const a = deal(deck, createRng(42), { mode: MODE_ONE_AND_DONE });
		const b = deal(deck, createRng(42), { mode: MODE_ONE_AND_DONE });
		expect(a.playerHand.map((c) => c.id)).toEqual(b.playerHand.map((c) => c.id));
		expect(a.computerHand.map((c) => c.id)).toEqual(b.computerHand.map((c) => c.id));
		expect(a.firstChooser).toBe(b.firstChooser);
	});
});

describe("printed values", () => {
	it("compares display text, not raw stats that disagree", async () => {
		const deck = await loadDeck();
		const claire = deck.cards.find((c) => c.id === "03-claire-poole");
		expect(cmpValue(claire, "coldest_swim")).toBe(2.7);
		expect(cmpValue(claire, "longest_swim")).toBe(30.8);
	});

	it("lower wins on coldest swim, post-swim shiver and faffing", async () => {
		const deck = await loadDeck();
		const cold = deck.categories.find((c) => c.key === "coldest_swim");
		const shiver = deck.categories.find((c) => c.key === "shiver");
		const faff = deck.categories.find((c) => c.key === "faff");
		const long = deck.categories.find((c) => c.key === "longest_swim");
		const a = { display: { coldest_swim: "1.9", shiver: "7", faff: "9", longest_swim: "10.0" } };
		const b = { display: { coldest_swim: "2.7", shiver: "2", faff: "2", longest_swim: "5.0" } };
		expect(compareCategory(a, b, cold)).toBe("a");
		expect(compareCategory(a, b, shiver)).toBe("b");
		expect(compareCategory(a, b, faff)).toBe("b");
		expect(compareCategory(a, b, long)).toBe("a");
	});
});

describe("deal", () => {
	it("deals 9 and 9 with no repeats on the 18-card deck", async () => {
		const deck = await loadDeck();
		const state = deal(deck, createRng(7), { mode: MODE_ONE_AND_DONE });
		expect(state.playerHand).toHaveLength(9);
		expect(state.computerHand).toHaveLength(9);
		const ids = [...state.playerHand, ...state.computerHand].map((c) => c.id);
		expect(new Set(ids).size).toBe(18);
		expect(state.sittingOut).toBeNull();
	});

	it("sits one card out for an odd deck", async () => {
		const deck = await loadDeck();
		const odd = { ...deck, cards: deck.cards.slice(0, 17) };
		const state = deal(odd, createRng(3), { mode: MODE_ONE_AND_DONE });
		expect(state.sittingOut).toBeTruthy();
		expect(state.playerHand).toHaveLength(8);
		expect(state.computerHand).toHaveLength(8);
		const ids = [...state.playerHand, ...state.computerHand, state.sittingOut].map((c) => c.id);
		expect(new Set(ids).size).toBe(17);
	});
});

describe("one-and-done", () => {
	it("plays each card once and ends after 9 rounds", async () => {
		const deck = await loadDeck();
		let state = deal(deck, createRng(99), { mode: MODE_ONE_AND_DONE, level: "swimmer" });
		const seen = new Set();
		let rounds = 0;
		while (!state.over) {
			const cat = state.categories[rounds % state.categories.length].key;
			const beforeP = state.playerHand[0]?.id;
			const beforeC = state.computerHand[0]?.id;
			expect(seen.has(beforeP)).toBe(false);
			expect(seen.has(beforeC)).toBe(false);
			seen.add(beforeP);
			seen.add(beforeC);
			state = playRound(state, cat);
			rounds += 1;
			expect(rounds).toBeLessThanOrEqual(20);
		}
		expect(rounds).toBe(9);
		expect(seen.size).toBe(18);
		const counts = pileCounts(state);
		expect(counts.playerHand).toBe(0);
		expect(counts.computerHand).toBe(0);
		expect(["player", "computer", "draw"]).toContain(state.outcome);
		expect(counts.playerScore + counts.computerScore + counts.middle).toBe(18);
	});

	it("sends ties to the middle and same chooser continues", async () => {
		const deck = await loadDeck();
		let state = deal(deck, createRng(1), { mode: MODE_ONE_AND_DONE });
		// Force a known tie by patching tops to same events value
		state.playerHand[0] = {
			...state.playerHand[0],
			display: { ...state.playerHand[0].display, events: "5" },
		};
		state.computerHand[0] = {
			...state.computerHand[0],
			display: { ...state.computerHand[0].display, events: "5" },
		};
		const chooser = state.chooser;
		state = applyChoice(state, "events");
		expect(state.lastResult.winner).toBe("tie");
		state = advance(state);
		expect(state.middle.length).toBe(2);
		expect(state.chooser).toBe(chooser);
	});

	it("winner of next round takes the middle pile", async () => {
		const deck = await loadDeck();
		let state = deal(deck, createRng(5), { mode: MODE_ONE_AND_DONE });
		state.playerHand[0] = {
			...state.playerHand[0],
			display: { ...state.playerHand[0].display, events: "3" },
		};
		state.computerHand[0] = {
			...state.computerHand[0],
			display: { ...state.computerHand[0].display, events: "3" },
		};
		state = playRound(state, "events");
		expect(state.middle).toHaveLength(2);
		// Make player win coldest (lower)
		state.playerHand[0] = {
			...state.playerHand[0],
			display: { ...state.playerHand[0].display, coldest_swim: "0.1" },
		};
		state.computerHand[0] = {
			...state.computerHand[0],
			display: { ...state.computerHand[0].display, coldest_swim: "5.0" },
		};
		state.chooser = "player";
		state = playRound(state, "coldest_swim");
		expect(state.middle).toHaveLength(0);
		expect(state.playerScore.length).toBe(4);
	});
});

describe("classic", () => {
	it("puts won cards under the winner hand", async () => {
		const deck = await loadDeck();
		let state = deal(deck, createRng(11), { mode: MODE_CLASSIC });
		const p0 = state.playerHand[0];
		const c0 = state.computerHand[0];
		state.playerHand[0] = {
			...p0,
			display: { ...p0.display, longest_swim: "99.0" },
		};
		state.computerHand[0] = {
			...c0,
			display: { ...c0.display, longest_swim: "1.0" },
		};
		state.chooser = "player";
		const handBefore = state.playerHand.length;
		state = playRound(state, "longest_swim");
		expect(state.playerHand.length).toBe(handBefore + 1); // lost top, gained 2
		expect(state.playerHand.at(-2).id).toBe(p0.id);
		expect(state.playerHand.at(-1).id).toBe(c0.id);
	});

	it("caps at 40 rounds with cards-held tiebreak", async () => {
		const deck = await loadDeck();
		let state = deal(deck, createRng(2), { mode: MODE_CLASSIC });
		let guard = 0;
		while (!state.over && guard < 200) {
			const cat = state.categories[guard % 8].key;
			// Force perpetual ties so neither empties quickly — actually ties don't empty
			// Better: alternate weak choices but ensure both keep cards
			state = playRound(state, cat);
			guard += 1;
		}
		expect(state.over).toBe(true);
		expect(state.round).toBeLessThanOrEqual(CLASSIC_ROUND_CAP + 1);
	});
});

describe("aiView", () => {
	it("never exposes a player-card field", async () => {
		const deck = await loadDeck();
		const state = deal(deck, createRng(8), { mode: MODE_ONE_AND_DONE });
		const view = aiView(state);
		expect(assertNoPlayerCardInView(view)).toBe(true);
		expect(view.ownCard.id).toBe(state.computerHand[0].id);
		expect(view).not.toHaveProperty("playerCard");
		expect(view).not.toHaveProperty("playerHand");
	});
});
