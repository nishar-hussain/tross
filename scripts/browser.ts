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
  await login("Atlas");
  await page.getByRole("link", { name: "Sell", exact: true }).click();
  await page.getByLabel("Public listing name").fill("Browser QA");
  await page.getByRole("checkbox").check();
  await page.getByLabel("Dedicated provider key").fill(controlledKey());
  await btn("Validate and save encrypted key").click();
  await page.getByLabel("Model to verify").selectOption("demo-chat-v1");
  await btn("Verify model").click();
  await page.getByLabel(/Spending ceiling/).fill("8");
  await page.getByText(/x402 eligible/).waitFor();
  await btn("Publish at 0.7×").click();
  await page.getByText(/Offer published/).waitFor();
  await login("Buyer");
  await page.getByRole("link", { name: "Swap", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await btn("Get API credentials").click();
  await page.getByText(/Copy your key/).waitFor();
  await btn("Send request").click();
  await page.getByText(/units consumed/).waitFor();
  await btn("Buy capacity").click();
  await page
    .getByLabel(/Reference capacity/i)
    .first()
    .fill("1");
  await btn("Review purchase").click();
  await page.getByRole("button", { name: /Confirm purchase/ }).click();
  await page.getByText(/Allocation active/).waitFor();
  await btn("Send request").click();
  await page.getByText(/units consumed/).waitFor();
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
    "Desktop seller, mobile buyer and both local payment flows passed",
  );
} finally {
  await browser.close();
}
