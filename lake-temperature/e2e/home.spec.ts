import { expect, test } from "@playwright/test";

function reading(timestamp: string, temperature_c: number) {
  return { reading: { timestamp, temperature_c } };
}

test("home page shows the current temperature dashboard", async ({ page }) => {
  await page.goto("/temperature");

  await expect(page.getByRole("heading", { name: "Current water temperature" })).toBeVisible();
  await expect(page.locator("#stats")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Temperature history" })).toBeVisible();
  await expect(page.getByRole("group", { name: "History range" })).toBeVisible();
});

test("replaces stale pre-rendered data with the latest API reading", async ({ page }) => {
  const staleReading = {
    timestamp: new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString(),
    temperature_c: 5.9,
  };
  const latestReading = {
    timestamp: new Date(Date.now() - 30 * 1000).toISOString(),
    temperature_c: 6.9,
  };

  await page.route("**/temperature", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/<script type="application\/json" id="initial-data">.*?<\/script>/s, "")
      .replace(
        "</body>",
        `<script type="application/json" id="initial-data">${JSON.stringify({
          reading: staleReading,
          last24h: null,
        })}</script></body>`,
      );
    await route.fulfill({ response, body });
  });
  await page.route("**/api/latest", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify(reading(latestReading.timestamp, latestReading.temperature_c)),
  }));

  await page.goto("/temperature");

  await expect(page.locator("#temperature")).toContainText("6.9");
  await expect(page.locator("#timestamp")).toHaveAttribute("datetime", latestReading.timestamp);
  await expect(page.locator("#stale-warning-message")).toBeHidden();
  await expect(page.locator("#water-bar")).toHaveAttribute("data-state", "ok");
});

test("refreshes the latest reading when a page is restored", async ({ page }) => {
  let latestReading = {
    timestamp: new Date(Date.now() - 30 * 1000).toISOString(),
    temperature_c: 5.9,
  };
  let latestRequests = 0;

  await page.route("**/api/latest", (route) => {
    latestRequests += 1;
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(reading(latestReading.timestamp, latestReading.temperature_c)),
    });
  });

  await page.goto("/temperature");
  await expect(page.locator("#temperature")).toContainText("5.9");

  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }));
  });
  expect(latestRequests).toBe(1);

  latestReading = {
    timestamp: new Date(Date.now() - 5 * 1000).toISOString(),
    temperature_c: 6.9,
  };
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });

  await expect.poll(() => latestRequests).toBeGreaterThanOrEqual(2);
  await expect(page.locator("#temperature")).toContainText("6.9");
});

test("refresh now button recovers after a failed refresh", async ({ page }) => {
  let failing = true;
  await page.route("**/api/latest", (route) => {
    if (failing) return route.abort("failed");
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(reading(new Date(Date.now() - 30 * 1000).toISOString(), 6.9)),
    });
  });

  await page.goto("/temperature");
  await expect(page.locator("#error-message")).toBeVisible();
  await expect(page.locator("#temperature")).not.toContainText("6.9");

  failing = false;
  await page.getByRole("button", { name: "Refresh now" }).click();

  await expect(page.locator("#temperature")).toContainText("6.9");
  await expect(page.locator("#error-message")).toBeHidden();
});
