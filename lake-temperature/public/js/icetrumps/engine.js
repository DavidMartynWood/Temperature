/**
 * IceTrumps pure game engine. No DOM, no clocks, no own RNG.
 */

export const MODE_ONE_AND_DONE = "one-and-done";
export const MODE_CLASSIC = "classic";
export const CLASSIC_ROUND_CAP = 40;

/** Parse printed display text to a comparable number. */
export function cmpValue(card, categoryKey) {
	const raw = card?.display?.[categoryKey];
	if (raw == null || raw === "" || raw === "–" || raw === "-") return null;
	const n = Number(String(raw).replace(/,/g, "").trim());
	return Number.isFinite(n) ? n : null;
}

/**
 * @returns {"a"|"b"|"tie"}
 */
export function compareCategory(cardA, cardB, category) {
	const a = cmpValue(cardA, category.key);
	const b = cmpValue(cardB, category.key);
	if (a == null && b == null) return "tie";
	if (a == null) return "tie";
	if (b == null) return "tie";
	if (a === b) return "tie";
	if (category.direction === "lower") return a < b ? "a" : "b";
	return a > b ? "a" : "b";
}

export function beats(own, other, category) {
	return compareCategory(own, other, category) === "a";
}

function cardIds(cards) {
	return cards.map((c) => c.id);
}

function cloneState(state) {
	return {
		...state,
		playerHand: state.playerHand.slice(),
		computerHand: state.computerHand.slice(),
		playerScore: state.playerScore.slice(),
		computerScore: state.computerScore.slice(),
		middle: state.middle.slice(),
		revealed: state.revealed.slice(),
		history: state.history.slice(),
		lastResult: state.lastResult ? { ...state.lastResult } : null,
	};
}

/**
 * Deal a game. rng must expose shuffle and pick (createRng).
 * @param {{ cards: object[], categories: object[] }} deck
 * @param {{ shuffle: Function, pick: Function, seed?: number }} rng
 * @param {{ mode?: string, level?: string }} options
 */
export function deal(deck, rng, options = {}) {
	const mode = options.mode === MODE_CLASSIC ? MODE_CLASSIC : MODE_ONE_AND_DONE;
	const level = options.level || "swimmer";
	const categories = deck.categories;
	let cards = deck.cards.slice();
	let sittingOut = null;

	if (cards.length % 2 === 1) {
		sittingOut = rng.pick(cards);
		cards = cards.filter((c) => c.id !== sittingOut.id);
	}

	const shuffled = rng.shuffle(cards);
	const playerHand = [];
	const computerHand = [];
	for (let i = 0; i < shuffled.length; i++) {
		if (i % 2 === 0) playerHand.push(shuffled[i]);
		else computerHand.push(shuffled[i]);
	}

	const firstChooser = rng.pick(["player", "computer"]);

	return {
		mode,
		level,
		categories,
		deckCards: deck.cards.slice(),
		playerHand,
		computerHand,
		playerScore: [],
		computerScore: [],
		middle: [],
		sittingOut,
		chooser: firstChooser,
		firstChooser,
		round: 1,
		phase: "choosing",
		over: false,
		outcome: null,
		lastResult: null,
		revealed: [],
		history: [],
		seed: rng.seed ?? null,
		pendingCollect: null,
	};
}

export function chooser(state) {
	return state.chooser;
}

export function playerTop(state) {
	return state.playerHand[0] || null;
}

export function computerTop(state) {
	return state.computerHand[0] || null;
}

export function pileCounts(state) {
	return {
		playerHand: state.playerHand.length,
		computerHand: state.computerHand.length,
		playerScore: state.playerScore.length,
		computerScore: state.computerScore.length,
		middle: state.middle.length,
		sittingOut: state.sittingOut ? 1 : 0,
	};
}

/**
 * View the computer is allowed to see. Never includes the player's current card or hand order.
 */
export function aiView(state) {
	const ownCard = computerTop(state);
	return {
		ownCard,
		ownHand: state.computerHand.slice(),
		ownDealtHand: state.computerHand.slice(),
		deck: state.deckCards.slice(),
		revealedCards: state.revealed.slice(),
		categories: state.categories,
		score: pileCounts(state),
		mode: state.mode,
		round: state.round,
	};
}

/**
 * Apply a category choice for the current round. Moves to a result; call advance() to collect and continue.
 */
export function applyChoice(state, categoryKey) {
	if (state.over) return state;
	if (state.phase !== "choosing") return state;

	const category = state.categories.find((c) => c.key === categoryKey);
	if (!category) throw new Error(`Unknown category: ${categoryKey}`);

	const pCard = playerTop(state);
	const cCard = computerTop(state);
	if (!pCard || !cCard) {
		return finishIfNeeded(cloneState(state));
	}

	const next = cloneState(state);
	const cmp = compareCategory(pCard, cCard, category);
	let winner = "tie";
	if (cmp === "a") winner = "player";
	else if (cmp === "b") winner = "computer";

	next.lastResult = {
		categoryKey,
		category,
		winner,
		playerCard: pCard,
		computerCard: cCard,
		playerValue: cmpValue(pCard, categoryKey),
		computerValue: cmpValue(cCard, categoryKey),
	};
	next.history = next.history.concat([categoryKey]);
	next.phase = "compare";
	return next;
}

/**
 * After compare: move cards to piles / hands and set up the next round or end.
 */
export function advance(state) {
	if (state.over) return state;
	if (state.phase !== "compare" || !state.lastResult) return state;

	const next = cloneState(state);
	const { winner, playerCard, computerCard } = next.lastResult;

	// Remove tops from hands
	next.playerHand = next.playerHand.slice(1);
	next.computerHand = next.computerHand.slice(1);

	const taken = [playerCard, computerCard, ...next.middle];
	next.revealed = next.revealed.concat([playerCard, computerCard]);

	if (winner === "tie") {
		next.middle = next.middle.concat([playerCard, computerCard]);
		// same chooser
	} else if (next.mode === MODE_ONE_AND_DONE) {
		const pile = winner === "player" ? "playerScore" : "computerScore";
		next[pile] = next[pile].concat(taken);
		next.middle = [];
		next.chooser = winner;
	} else {
		// Classic: winner's card first, then opponent's, then middle
		const ordered =
			winner === "player"
				? [playerCard, computerCard, ...next.middle]
				: [computerCard, playerCard, ...next.middle];
		if (winner === "player") {
			next.playerHand = next.playerHand.concat(ordered);
		} else {
			next.computerHand = next.computerHand.concat(ordered);
		}
		next.middle = [];
		next.chooser = winner;
	}

	next.lastResult = null;
	next.phase = "choosing";
	next.round = next.round + 1;

	return finishIfNeeded(next);
}

function finishIfNeeded(state) {
	const next = state;

	if (next.mode === MODE_ONE_AND_DONE) {
		const handsEmpty = next.playerHand.length === 0 || next.computerHand.length === 0;
		if (handsEmpty) {
			// Last-round tie: middle stays unclaimed
			next.over = true;
			next.phase = "over";
			const ps = next.playerScore.length;
			const cs = next.computerScore.length;
			if (ps > cs) next.outcome = "player";
			else if (cs > ps) next.outcome = "computer";
			else next.outcome = "draw";
			return next;
		}
		return next;
	}

	// Classic
	if (next.playerHand.length === 0 && next.computerHand.length === 0) {
		next.over = true;
		next.phase = "over";
		next.outcome = "draw";
		return next;
	}
	if (next.playerHand.length === 0) {
		// Computer wins remaining middle too for display; middle not added to count for cap tiebreak,
		// but when a player runs out they are out and the other wins including middle.
		next.computerHand = next.computerHand.concat(next.middle);
		next.middle = [];
		next.over = true;
		next.phase = "over";
		next.outcome = "computer";
		return next;
	}
	if (next.computerHand.length === 0) {
		next.playerHand = next.playerHand.concat(next.middle);
		next.middle = [];
		next.over = true;
		next.phase = "over";
		next.outcome = "player";
		return next;
	}

	// Cap: rounds already played reach CLASSIC_ROUND_CAP
	// round is incremented after each collect; if we just finished round N and N > cap...
	// Spec: until 40 rounds have been played. After advance from round 40, round becomes 41.
	if (next.round > CLASSIC_ROUND_CAP) {
		next.over = true;
		next.phase = "over";
		const ph = next.playerHand.length;
		const ch = next.computerHand.length;
		// middle not counted
		if (ph > ch) next.outcome = "player";
		else if (ch > ph) next.outcome = "computer";
		else next.outcome = "draw";
		return next;
	}

	return next;
}

/** Convenience: play one full choice+advance for tests. */
export function playRound(state, categoryKey) {
	return advance(applyChoice(state, categoryKey));
}

export function assertNoPlayerCardInView(view) {
	const keys = Object.keys(view);
	if (keys.includes("playerCard") || keys.includes("opponentCard") || keys.includes("playerHand")) {
		throw new Error("aiView must not expose player cards");
	}
	return true;
}

export { cardIds };
