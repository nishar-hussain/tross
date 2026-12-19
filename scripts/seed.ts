import { actor, list } from "./fixtures.ts";
for (const [i, name] of ["Atlas", "Nova"].entries()) {
  const seller = await actor(name);
  if (
    !(await seller("/market/offers")).offers.some(
      (o: any) => o.label === name && +new Date(o.expires) > Date.now(),
    )
  ) {
    const { args } = await list(name, i ? 8000 : 7000);
    if (i)
      await seller("/seller/offers", {
        ...args,
        providerModelId: "demo-mini-v1",
      });
  }
}
