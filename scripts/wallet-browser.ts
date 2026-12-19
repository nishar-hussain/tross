import { Keypair, Networks, WebAuth, Transaction } from "@stellar/stellar-sdk";
import type { Page } from "@playwright/test";
import assert from "node:assert/strict";

// Stand in for the extension only in Playwright. Sign genuine SEP-10 requests
// with an ephemeral, unfunded account and keep its secret outside the browser.
export async function connectTestWallet(page: Page) {
  const key = Keypair.random(),
    wallet = key.publicKey();
  const host = new URL(page.url()).hostname;
  assert(["127.0.0.1", "localhost"].includes(host));
  await page.exposeFunction("signTestLogin", (xdr: string) => {
    const transaction = new Transaction(xdr, Networks.TESTNET);
    WebAuth.readChallengeTx(
      xdr,
      transaction.source,
      Networks.TESTNET,
      host,
      host,
    );
    transaction.sign(key);
    return transaction.toXDR();
  });
  await page.evaluate(
    ({ wallet, pass }) => {
      window.addEventListener("message", async (e) => {
        if (
          e.origin !== location.origin ||
          e.source !== window ||
          e.data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST"
        )
          return;
        const { transactionXdr, messageId } = e.data;
        const signedTransaction = transactionXdr
          ? await (window as any).signTestLogin(transactionXdr)
          : undefined;
        window.postMessage(
          {
            source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
            messagedId: messageId,
            publicKey: wallet,
            signerAddress: wallet,
            signedTransaction,
            isConnected: true,
            networkDetails: { network: "TESTNET", networkPassphrase: pass },
          },
          location.origin,
        );
      });
    },
    { wallet, pass: Networks.TESTNET },
  );
  await page.getByRole("button", { name: "Connect wallet" }).first().click();
  await page.getByText(/xBull/i).first().waitFor();
  await page.getByText("Freighter (Varial)", { exact: true }).first().click();
  await page
    .locator("button.wallet")
    .filter({ hasText: wallet.slice(0, 7) })
    .waitFor({ timeout: 6500 });
  const me = await page.request.get(new URL("/api/v1/me", page.url()).href);
  assert.equal((await me.json()).wallet, wallet);
}
