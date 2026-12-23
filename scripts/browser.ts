import { connectTestWallet } from "./wallet-browser.ts";
import { controlledKey, signedSession } from "./fixtures.ts";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
const fallback =
  process.env.HOME +
  "/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell";
const browser = await chromium.launch({
  executablePath: existsSync(fallback) ? fallback : undefined,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 860 },
  });
  page.setDefaultTimeout(12000);
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => console.error(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400 && ![401, 402].includes(r.status()))
      console.error(r.status(), r.url());
  });
  await page.goto("http://localhost:3000/");
  await page.getByText("Explore Platform").first().click();
  await page.getByText(/Simulated payments/).waitFor();
  assert.equal(await page.locator("nav a").count(), 3);
  await connectTestWallet(page);
  assert.equal(await page.getByText("Local demo accounts").count(), 0);
  async function login(name: string) {
    const cookie = await signedSession(name);
    await page.context().addCookies([
      {
        name: "orbit",
        value: cookie.slice("orbit=".length),
        url: "http://localhost:3000",
        httpOnly: true,
      },
    ]);
    await page.reload();
  }
  await login("BrowserSeller");
  await page.getByRole("link", { name: "Sell", exact: true }).click();
  assert.equal(await page.getByLabel("Public listing name").count(), 0);
  await page.locator(".listingForm select").first().selectOption("controlled-demo");
  const keyField = page.getByLabel("Dedicated provider key");
  await keyField.fill("bad");
  await page.getByText(/Paste the complete API key/).waitFor();
  await keyField.fill("invalid-test-credential");
  await page.getByText(/Confirm permission using/).waitFor();
  await page.getByRole("checkbox").check();
  await btn("Validate and save encrypted key").click();
  await page
    .locator("#key-feedback [role=alert]")
    .filter({ hasText: /provider rejected/i })
    .waitFor();
  await keyField.fill("  " + controlledKey() + "  ");
  await btn("Validate and save encrypted key").click();
  await page.getByLabel("Model to verify").selectOption("demo-chat-v1");
  await btn("Verify model").click();
  await page.getByLabel(/Spending ceiling/).fill("8");
  await page.getByText(/API verified/).waitFor();
  await page.getByLabel("Public listing name").fill("Browser QA");
  assert.equal(
    await page.getByLabel(/monitoring budget|maximum per check/i).count(),
    0,
  );
  await btn("Publish listing").click();
  await page.getByText(/Offer published/).waitFor();
  await login("Buyer");
  await page.getByRole("link", { name: "Swap", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await btn("Get API credentials").click();
  await page.getByText(/Copy your key/).waitFor();
  assert.equal(await btn("Send request").count(), 0);
  await btn("Buy capacity").click();
  await page
    .getByLabel(/Reference capacity/i)
    .first()
    .fill("1");
  await btn("Review purchase").click();
  await page.getByRole("button", { name: /Confirm purchase/ }).click();
  await page.getByText(/Allocation active/).waitFor();

  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByRole("link", { name: "Portfolio" }).click();
  await page
    .getByText(/in flight/)
    .first()
    .waitFor();
  console.log(
    "Seller verification, mobile credentials and capacity purchase passed",
  );
} finally {
  await browser.close();
}
