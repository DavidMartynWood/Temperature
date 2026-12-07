import { loadDeck } from "./deck.js";
import { createApp } from "./ui/screens.js";

const DECK_URL = "/data/icetrumps/deck-2026.json";

async function boot() {
	const root = document.getElementById("icetrumps-root");
	const live = document.getElementById("icetrumps-live");
	if (!root || !live) return;

	root.innerHTML = `<p class="it-loading">Loading IceTrumps…</p>`;
	try {
		const deck = await loadDeck(DECK_URL);
		const app = createApp({ root, live, deck });
		app.start();
	} catch (err) {
		console.error(err);
		root.innerHTML = `<p class="it-error">Could not load the IceTrumps deck. Please try again later.</p>`;
		live.textContent = "IceTrumps failed to load.";
	}
}

boot();
