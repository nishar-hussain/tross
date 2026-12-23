import { ExchangeSession } from "./exchange-session";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./style.css";
export const metadata = {
  title: "Tross — API Capacity Exchange",
  description:
    "Compare API offers, pay per request or reserve capacity through a single gateway on Stellar Testnet.",
};
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.variable + " " + GeistMono.variable}>
      <body>
        <ExchangeSession>{children}</ExchangeSession>
      </body>
    </html>
  );
}
