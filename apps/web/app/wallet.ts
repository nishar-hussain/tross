import { StellarWalletsKit as kit } from "@creit.tech/stellar-wallets-kit/sdk";
import { Networks } from "@creit.tech/stellar-wallets-kit/types";
import {
  VarialModule,
  VARIAL_ID,
} from "@creit.tech/stellar-wallets-kit/modules/varial";
import { xBullModule } from "@creit.tech/stellar-wallets-kit/modules/xbull";

// Loaded only in the browser. Account access alone never creates a server session.
const freighter = new VarialModule();
freighter.productName = "Freighter (Varial)";
kit.init({
  modules: [freighter, new xBullModule()],
  network: Networks.TESTNET,
  authModal: { hideUnsupportedWallets: false, showInstallLabel: true },
});

async function checkNetwork() {
  // xBull accepts the passphrase on signTransaction but exposes no getNetwork.
  if (
    kit.selectedModule.productId === VARIAL_ID &&
    (await kit.getNetwork()).networkPassphrase !== Networks.TESTNET
  )
    throw Error("Switch Freighter to Stellar Testnet and reconnect.");
}

let selectedAddress = "";
export async function chooseWallet() {
  const { address } = await kit.authModal();
  if (!address) throw Error("No Stellar account selected.");
  await checkNetwork();
  selectedAddress = address;
  return address;
}

export async function signTransaction(xdr: string, address: string) {
  if (selectedAddress !== address && (await chooseWallet()) !== address)
    throw Error("Select the wallet that signed in to Tross.");
  await checkNetwork();
  const signed = await kit.signTransaction(xdr, {
    address,
    networkPassphrase: Networks.TESTNET,
  });
  if (
    !signed.signedTxXdr ||
    (signed.signerAddress && signed.signerAddress !== address)
  )
    throw Error("Sign with the selected Stellar account and try again.");
  return signed.signedTxXdr;
}

export async function signAuthEntry(xdr: string, address: string) {
  if (kit.selectedModule.productId !== VARIAL_ID)
    throw Error("Use Freighter for x402 payment authorization.");
  await checkNetwork();
  return kit.signAuthEntry(xdr, {
    address,
    networkPassphrase: Networks.TESTNET,
  });
}

export async function disconnect() {
  selectedAddress = "";
  await kit.disconnect();
}
