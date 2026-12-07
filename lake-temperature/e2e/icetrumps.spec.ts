import { test, expect } from "@playwright/test";

test.describe("IceTrumps", () => {
	test("landing loads and opens setup", async ({ page }) => {
		await page.goto("/icetrumps?seed=42");
		await expect(page.getByRole("heading", { name: "IceTrumps" })).toBeVisible();
		await expect(page.getByText("Top Trumps")).toHaveCount(0);
		await page.getByRole("button", { name: "Play", exact: true }).click();
		await expect(page.getByRole("heading", { name: "Choose mode and opponent" })).toBeVisible();
		await expect(page.getByLabel(/One-and-done/i)).toBeChecked();
	});

	test("how to play explains both modes and lowest-wins", async ({ page }) => {
		await page.goto("/icetrumps");
		await page.getByRole("button", { name: "How to play", exact: true }).click();
		await expect(page.getByText(/One-and-done/i).first()).toBeVisible();
		await expect(page.getByText(/Classic/i).first()).toBeVisible();
		await expect(page.getByText(/lowest wins/i).first()).toBeVisible();
		await expect(page.getByText(/self-scored/i)).toBeVisible();
	});

	test("meet the cards gallery shows the deck", async ({ page }) => {
		await page.goto("/icetrumps");
		await page.getByRole("button", { name: "Meet the cards" }).click();
		await expect(page.getByRole("heading", { name: "Meet the cards" })).toBeVisible();
		await expect(page.locator(".it-gallery-item")).toHaveCount(18);
	});

	test("seeded one-and-done game can be played with keyboard category choice", async ({ page }) => {
		test.setTimeout(90_000);
		await page.addInitScript(() => {
			try {
				localStorage.setItem(
					"icetrumps.prefs",
					JSON.stringify({
						sound: false,
						reduceMotion: true,
						quickMode: true,
						level: "paddler",
						mode: "one-and-done",
						autoAdvance: false,
					}),
				);
			} catch {
				/* ignore */
			}
		});

		await page.goto("/icetrumps?seed=42");
		await page.getByRole("button", { name: "Play", exact: true }).click();
		await page.getByRole("button", { name: "Deal" }).click();

		// With reduced motion the computer may already have played into reveal.
		await expect(
			page
				.getByText(/Your turn|Ice Warrior's turn|Ice Warrior picks|Ice Warrior chose|You chose|You win|Ice Warrior wins|Draw/i)
				.first(),
		).toBeVisible({ timeout: 15_000 });

		for (let i = 0; i < 80; i++) {
			if (await page.getByRole("button", { name: "Play again" }).isVisible().catch(() => false)) break;

			const next = page.getByRole("button", { name: "Next round" });
			if (await next.isVisible().catch(() => false)) {
				await next.click();
				continue;
			}

			const catBtn = page.locator("button.it-stat").first();
			if (await catBtn.isVisible().catch(() => false)) {
				await catBtn.focus();
				await page.keyboard.press("Enter");
				await expect(page.getByRole("button", { name: "Next round" })).toBeVisible({ timeout: 10_000 });
				await page.getByRole("button", { name: "Next round" }).click();
				continue;
			}

			await page.waitForTimeout(150);
		}

		await expect(page.getByRole("button", { name: "Play again" })).toBeVisible({ timeout: 15_000 });
		await expect(page.getByText("Game over")).toBeVisible();
	});

	test("refresh during a round offers to carry on with the same result", async ({ page }) => {
		await page.addInitScript(() => {
			try {
				localStorage.setItem(
					"icetrumps.prefs",
					JSON.stringify({
						sound: false,
						reduceMotion: true,
						quickMode: true,
						level: "paddler",
						mode: "one-and-done",
						autoAdvance: false,
					}),
				);
			} catch {
				/* ignore */
			}
		});

		await page.goto("/icetrumps?seed=42");
		await page.getByRole("button", { name: "Play", exact: true }).click();
		await page.getByRole("button", { name: "Deal" }).click();

		const next = page.getByRole("button", { name: "Next round" });
		const category = page.locator("button.it-stat").first();
		if (await category.isVisible().catch(() => false)) {
			await category.click();
		}
		await expect(next).toBeVisible({ timeout: 15_000 });
		const verdict = await page.locator(".it-banner strong").innerText();

		await page.reload();
		await page.getByRole("button", { name: "Carry on with your game?" }).click();
		await expect(page.locator(".it-banner strong")).toHaveText(verdict);
		await expect(page.getByText("Round 1 of 9")).toBeVisible();
	});

	test("sound stays off on first visit", async ({ page }) => {
		await page.goto("/icetrumps");
		await page.getByRole("button", { name: "Play", exact: true }).click();
		const sound = page.locator('input[name="sound"]');
		await expect(sound).not.toBeChecked();
	});
});
