import { test } from "node:test";
import assert from "node:assert/strict";
import {
  creditSummary,
  speechCatalog,
  validSpeechAudio,
} from "../packages/providers/elevenlabs.ts";
import { speechInput, speech, characters } from "../packages/shared/service.ts";
import { units, price } from "../packages/shared/core.ts";
const active = {
  status: "active",
  tier: "starter",
  character_limit: 25000,
  character_count: 5000,
};
const models = [
  { model_id: "eleven_multilingual_v2", can_do_text_to_speech: true },
];
test("ElevenLabs accepts free and paid tiers with valid, subscription quota and supported model", () => {
  for (const override of [
    { tier: "unknown" },
    { status: "canceled" },
    { character_count: -1 },
    { character_limit: null },
  ])
    assert.throws(() => speechCatalog({ ...active, ...override }, models));
  assert.throws(() => speechCatalog(active, []));
  assert.throws(() =>
    speechCatalog(active, [{ ...models[0], can_do_text_to_speech: false }]),
  );
  const info = speechCatalog(active, models);
  assert.equal(info.remainingCharacters, 20000);
  assert.equal(info.balance, null);
  assert.equal(info.remaining, "16000000");
  assert.equal(
    speechCatalog({ ...active, character_count: 30000 }, models).remaining,
    "0",
  );
});
test("Speech quotes use Unicode characters and reject oversized or custom voice inputs", () => {
  assert.equal(characters("A😀"), 2);
  assert.equal(units({ model: speech }, 11, 1), 8800n);
  assert.equal(price(8800n, 7000).amount, "6160");
  for (const input of [" ", "a".repeat(501), "\ud800", "\0"])
    assert.throws(() => speechInput.parse({ input }));
  assert.throws(() => speechInput.parse({ input: "Hi", voice: "custom" }));
});
test("Reject HTML, mismatched bitrates and incomplete MP3 frames", () => {
  const frame = Buffer.alloc(417);
  frame.set([255, 251, 144, 0]);
  const mp3 = Buffer.concat([frame, frame, frame]);
  assert(validSpeechAudio(mp3));
  assert(!validSpeechAudio(mp3.subarray(0, -1)));
  assert(!validSpeechAudio(Buffer.from("<html>")));
  mp3[2] = 0;
  assert(!validSpeechAudio(mp3));
});

test("Credit preview handles free, exhausted and over-limit plans without inventing a reset date", () => {
  const free = creditSummary({ ...active, tier: "free" });
  assert.equal(free.resetAt, null);
  assert.equal(free.remaining, 20000);
  assert.equal(free.restriction, null);
  assert.equal(
    speechCatalog({ ...active, tier: "free", status: "free" }, models).tier,
    "free",
  );
  for (const limit of [0, 4000, 5000]) {
    const usage = creditSummary({ ...active, character_limit: limit });
    assert.equal(usage.remaining, 0);
    assert.equal(usage.restriction, "QUOTA_EXHAUSTED");
  }
  assert.throws(() => creditSummary({ ...active, character_count: -1 }));
});
