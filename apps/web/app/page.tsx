import { ArrowUpRight, ArrowRight, Layers, Route, Zap } from "lucide-react";
import Brand from "./brand";
const cta = (
  <a className="primary" href="/swap">
    Explore Platform <ArrowUpRight size={19} />
  </a>
);
function Orbit() {
  return (
    <svg
      className="diagram"
      viewBox="0 0 560 530"
      role="img"
      aria-label="Seller capacity converges through the Orbit gateway into a single buyer endpoint"
    >
      <defs>
        <radialGradient id="planet" cx=".28" cy=".24" r=".78">
          <stop stopColor="#ceebff" />
          <stop offset=".3" stopColor="#7f9dff" />
          <stop offset=".64" stopColor="#385aef" />
          <stop offset="1" stopColor="#101b59" />
        </radialGradient>
        <radialGradient id="halo">
          <stop stopColor="#94b8ff" stopOpacity=".55" />
          <stop offset="1" stopColor="#c5dbff" stopOpacity="0" />
        </radialGradient>
        <clipPath id="clip">
          <circle cx="282" cy="265" r="121" />
        </clipPath>
      </defs>
      <circle cx="282" cy="265" r="264" fill="url(#halo)" />
      <g fill="none" stroke="#92a9da" strokeDasharray="3 6">
        {[164, 205, 247].map((r) => (
          <circle key={r} cx="282" cy="265" r={r} />
        ))}
      </g>
      <g transform="rotate(-29 282 265)">
        <ellipse
          cx="282"
          cy="265"
          rx="292"
          ry="94"
          fill="none"
          stroke="#506ee9"
          strokeWidth="2"
        />
        <circle cx="282" cy="265" r="121" fill="url(#planet)" />
        <g clipPath="url(#clip)" stroke="white" strokeOpacity=".26" fill="none">
          {Array.from({ length: 41 }, (_, i) => (
            <ellipse key={i} cx="282" cy={126 + i * 6.6} rx="130" ry={41} />
          ))}
        </g>
        <path
          d="M-10 265a292 94 0 0 0 584 0"
          stroke="#fff"
          strokeWidth="5"
          fill="none"
        />
        <path
          d="M-10 265a292 94 0 0 0 584 0"
          stroke="#365bf5"
          strokeWidth="2"
          fill="none"
        />
      </g>
      {[
        [66, 284],
        [430, 102],
        [475, 331],
        [138, 409],
      ].map(([x, y], i) => (
        <g key={x}>
          <circle cx={x} cy={y} r={i === 1 ? 19 : 10} fill="url(#planet)" />
          <circle
            cx={x}
            cy={y}
            r={i === 1 ? 26 : 16}
            fill="none"
            stroke="#91acff"
          />
        </g>
      ))}
      {["API supply", "Gateway", "Your app"].map((v, i) => (
        <g
          key={v}
          transform={
            ["translate(59 96)", "translate(349 226)", "translate(281 435)"][i]
          }
        >
          <rect width="131" height="40" rx="20" fill="#fff" stroke="#d5ddf2" />
          <circle cx="19" cy="20" r="4" fill="#3559f6" />
          <text x="33" y="25" fontSize="14" fontWeight="600" fill="#1a2843">
            {v}
          </text>
        </g>
      ))}
    </svg>
  );
}
export default function Landing() {
  return (
    <main className="landing">
      <header>
        <Brand />
        <a href="#how">How it works</a>
        {cta}
      </header>
      <section className="hero">
        <div>
          <small>
            <i /> Stellar Testnet · API Exchange
          </small>
          <h1>
            Unlock unused
            <br />
            <em>API capacity.</em>
          </h1>
          <p>
            Access discounted API calls through one gateway, or earn from
            approved capacity you’re not using.
          </p>
          {cta}{" "}
          <a href="#how" className="plain">
            How it works <ArrowRight size={17} />
          </a>
        </div>
        <Orbit />
      </section>
      <section id="how">
        <small>How it works</small>
        <h2>One gateway, two ways to buy.</h2>
        <div className="steps">
          {[
            [
              Layers,
              "List capacity",
              "Sellers set prices, limits and availability for authorized services. Provider keys stay private.",
            ],
            [
              Route,
              "Choose your route",
              "Compare offers by price, latency and reliability. Save a model and route with one marketplace key.",
            ],
            [
              Zap,
              "Pay as you go or reserve",
              "Authorize a fixed price per request with x402, or fund a Soroban escrow and draw down reserved capacity.",
            ],
          ].map(([Icon, title, copy]: any) => (
            <article key={title}>
              <Icon />
              <h3>{title}</h3>
              <p>{copy}</p>
            </article>
          ))}
        </div>
        {cta}
      </section>
      <footer>
        <Brand /> Sandbox demonstration · Testnet USDC has no monetary value.{" "}
        <a href="/swap">Developer setup ↗</a>
      </footer>
    </main>
  );
}
