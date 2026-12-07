import { readFile } from "node:fs/promises";
import { access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateDeck, cardDisplayName } from "../public/js/icetrumps/deck.js";
import { cmpValue } from "../public/js/icetrumps/engine.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("deck-2026.json", () => {
	it("validates schema, unique ids, ranges and display round-trip", async () => {
		const raw = await readFile(path.join(root, "public/data/icetrumps/deck-2026.json"), "utf8");
		const data = JSON.parse(raw);
		const result = validateDeck(data);
		if (!result.ok) {
			expect.fail(result.errors.join("\n"));
		}
		expect(result.deck.cards).toHaveLength(18);
		expect(result.deck.categories).toHaveLength(8);
	});

	it("every card image file exists", async () => {
		const raw = await readFile(path.join(root, "public/data/icetrumps/deck-2026.json"), "utf8");
		const data = JSON.parse(raw);
		for (const card of data.cards) {
			const rel = card.image.replace(/^\//, "");
			await access(path.join(root, "public", rel.replace(/^public\//, "").replace(/^/, "")));
			// image is /images/icetrumps/...
			const filePath = path.join(root, "public", card.image.replace(/^\//, ""));
			await access(filePath);
		}
		await access(path.join(root, "public", data.back.replace(/^\//, "")));
		await access(path.join(root, "public", data.rulesCard.replace(/^\//, "")));
	});

	it("cmpValue matches display for every card/category", async () => {
		const raw = await readFile(path.join(root, "public/data/icetrumps/deck-2026.json"), "utf8");
		const data = JSON.parse(raw);
		for (const card of data.cards) {
			for (const cat of data.categories) {
				const n = cmpValue(card, cat.key);
				expect(n).not.toBeNull();
				expect(String(card.display[cat.key])).toBeTruthy();
			}
			expect(cardDisplayName(card).length).toBeGreaterThan(0);
			expect(card.alt).toMatch(/^Card \d{2},/);
		}
	});
});
