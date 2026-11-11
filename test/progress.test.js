import test from "node:test";
import assert from "node:assert/strict";
import {
  duration,
  phase,
  replyStatus,
  replySummary,
} from "../public/progress.js";

test("duration shows seconds then minutes", () => {
  assert.equal(duration(4200), "4s");
  assert.equal(duration(134000), "2m 14s");
  assert.equal(duration(61000), "1m 01s");
});

test("status follows the reply from waiting to thinking to writing", () => {
  const reply = { startedAt: 0, content: "", thinking: "" };
  assert.equal(phase(reply), "waiting");
  assert.equal(replyStatus(reply, 5000), "waiting for a reply · 5s");
  reply.thinking = "weighing the second section";
  assert.equal(replyStatus(reply, 38000), "thinking · 4 words · 38s");
  reply.content = "# Feedback";
  assert.equal(replyStatus(reply, 95000), "writing · 1m 35s");
});

test("summary lists time, thinking, tokens and cost", () => {
  assert.equal(
    replySummary({
      tookMs: 154000,
      thoughtMs: 110000,
      usage: { output: 11446, cost: 0.262788 },
    }),
    "2m 34s · thought 1m 50s · 11,446 tokens out · $0.26",
  );
  assert.equal(replySummary({}), "");
});
