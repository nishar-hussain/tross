import Link from "next/link";
import {
  ArrowUpRight,
  ArrowRight,
  Layers,
  Route,
  Zap,
  Terminal,
  Check,
} from "lucide-react";
import Brand from "./brand";
import Market from "./market";
import Stack from "./stack";
export default function Landing() {
  return (
    <main className="landing">
      <header>
        <div className="bar wrap">
          <Brand />
          <nav>
            <a href="#market">Market</a>
            <a href="#how">How it works</a>
            <a href="#developers">Developers</a>
          </nav>
          <Link className="primary" href="/swap">
            Open exchange <ArrowUpRight />
          </Link>
        </div>
      </header>
      <section className="hero wrap">
        <div className="intro">
          <div className="eyebrow">
            <span className="signal" /> Stellar Testnet
          </div>
          <h1>
            API capacity,
            <br />
            on demand<span>.</span>
          </h1>
          <p>
            Compare verified API offers, pay per request in Testnet USDC, or
            reserve dedicated capacity.
          </p>
          <div className="actions">
            <Link className="primary" href="/swap">
              Explore Platform <ArrowRight />
            </Link>
            <Link className="secondary" href="/sell">
              Sell capacity <ArrowUpRight />
            </Link>
          </div>
        </div>
        <Stack />
      </section>
      <Market />
      <section id="how" className="wrap">
        <div className="eyebrow">How it works</div>
        <h2>From listing to execution</h2>
        <div className="steps">
          {[
            {
              Icon: Layers,
              title: "List approved capacity",
              copy: "Set a price, usage limits and expiry. Your upstream credentials stay private.",
            },
            {
              Icon: Route,
              title: "Choose a route",
              copy: "Compare offers by price, latency or reliability. Pin a seller or let Tross pick an eligible offer.",
            },
            {
              Icon: Zap,
              title: "Pay per call or reserve",
              copy: "Approve a fixed price per request with x402 or reserve capacity upfront through Soroban escrow.",
            },
          ].map(({ Icon, title, copy }, i) => (
            <article key={title}>
              <div className="line">
                <Icon />
                <code>0{i + 1}</code>
              </div>
              <h3>{title}</h3>
              <p>{copy}</p>
            </article>
          ))}
        </div>
      </section>
      <section id="developers" className="wrap">
        <div>
          <div className="eyebrow">For developers</div>
          <h2>One key for both modes</h2>
          <p>
            Save your route in Swap and use the same chat endpoint for
            individual requests and prepaid allocations.
          </p>
          <Link className="textlink" href="/swap">
            Get API credentials <ArrowRight size={16} />
          </Link>
        </div>
        <div className="terminal">
          <div className="line">
            <span>
              <Terminal size={17} /> TypeScript
            </span>
            <span>
              <Check size={14} /> Prepaid example
            </span>
          </div>
          <pre>
            <em>await</em> client.chat({"{"}
            {"\n  "}model: <b>"your-listed-model"</b>,{"\n  "}messages: [{"{"}{" "}
            role: <b>"user"</b>,{"\n    "}content: <b>"Hello Tross"</b> {"}"}],
            {"\n  "}max_tokens: <em>128</em>
            {"\n"}
            {"}"}, allocationId)
          </pre>
        </div>
      </section>
      <footer className="wrap">
        <Brand />
        <p>
          Seller-listed capacity · Stellar Testnet assets have no monetary
          value.
        </p>
        <Link href="/swap">Open exchange ↗</Link>
      </footer>
    </main>
  );
}
