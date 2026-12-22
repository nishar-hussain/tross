export function trustScore(
  capacity: boolean,
  authorized: boolean,
  samples: number,
  successes: number,
) {
  const components = {
    provider: 15,
    credential: 15,
    service: 20,
    purchasedBalance: 0,
    // Seller attestation alone earns no independent authorization points.
    authorization: capacity && authorized ? 10 : 0,
    reliability:
      samples < 10 ? 0 : Math.floor((20 * (successes + 9)) / (samples + 10)),
  };
  // Sandbox quota establishes isolation, never purchased funds.
  return {
    grade: !authorized
      ? "PENDING"
      : capacity
        ? "CAPACITY_VERIFIED"
        : "SERVICE_VERIFIED",
    score: Object.values(components).reduce((a, b) => a + b, 0),
    components,
    samples,
    successes,
    newSeller: samples < 10,
  };
}
