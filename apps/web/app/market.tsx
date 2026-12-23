"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, Box, Boxes, ChevronRight } from "lucide-react";
import { price } from "../../../packages/shared/core";
import { speech, speechRate } from "../../../packages/shared/service";
type Offer = {
  id: string;
  label: string;
  model: string;
  bps: number;
  available: string;
  pool: string;
  live: boolean;
  bulk: boolean;
  blocked: string | null;
};
export default function Market() {
  const [offers, set] = useState<Offer[]>(),
    [error, fail] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const r = await fetch("/api/v1/market/offers", { cache: "no-store" });
        if (!r.ok) throw Error();
        const d = await r.json();
        if (active) {
          set(d.offers);
          fail(false);
        }
      } catch {
        if (active) fail(true);
      }
    }
    load();
    const t = setInterval(load, 20000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);
  const models = Array.from(new Set(offers?.map((o) => o.model)));
  return (
    <section className="market wrap" id="market">
      <div className="line">
        <h2>Market overview</h2>
        <Link className="textlink" href="/swap">
          View exchange <ArrowUpRight size={16} />
        </Link>
      </div>
      <div className="marketTable">
        <div className="marketRow columnHead">
          <span>Model</span>
          <span>Offers</span>
          <span>Available units</span>
          <span>Best rate</span>
          <span>Discount</span>
          <span />
        </div>
        {error ? (
          <p>Market unavailable. Retrying shortly.</p>
        ) : !offers ? (
          <p>Loading verified offers…</p>
        ) : !models.length ? (
          <p>
            No seller offers are active.{" "}
            <Link href="/sell">List capacity →</Link>
          </p>
        ) : (
          models.slice(0, 5).map((m, i) => {
            const rows = offers.filter(
              (o) =>
                o.model === m &&
                (o.available === null || BigInt(o.available) > 0) &&
                (!o.blocked || Date.parse(o.blocked) < Date.now()),
            );
            const best = rows.length
              ? Math.min(...rows.map((o) => o.bps))
              : null;
            const total = Array.from(
              new Map(
                rows
                  .filter((o) => o.available !== null)
                  .map((o) => [o.pool, BigInt(o.available)]),
              ).values(),
            ).reduce((a, b) => a + b, 0n);
            return (
              <Link
                key={m}
                href={"/swap?model=" + encodeURIComponent(m)}
                className="marketRow"
              >
                <span className="modelName">
                  <span className="modelIcon">
                    {i % 2 ? <Box /> : <Boxes />}
                  </span>
                  {m} {rows[0]?.available === null ? "· Service" : "· Sandbox"}
                </span>
                <span>{rows.length}</span>
                <span>
                  {total === 0n
                    ? "Unknown"
                    : (Number(total) / 1e7).toLocaleString("en-US", {
                        maximumFractionDigits: 7,
                      })}
                </span>
                <span>
                  {best
                    ? m === speech
                      ? (Number(price(speechRate * 1000n, best).amount) / 1e7)
                          .toLocaleString("en-US", {
                            maximumFractionDigits: 7,
                          }) + " USDC / 1k"
                      : best / 10000 + "×"
                    : "—"}
                </span>
                <span>
                  {best ? <small>{(10000 - best) / 100}% off</small> : "—"}
                </span>
                <ChevronRight size={16} />
              </Link>
            );
          })
        )}
      </div>
      <p className="caption">
        Offers published by sellers · Rates are relative to each model’s
        provider reference price. Models can share a supply pool.
      </p>
    </section>
  );
}
