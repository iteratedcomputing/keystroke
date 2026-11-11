import test from "node:test";
import assert from "node:assert/strict";
import { createSseParser } from "../public/sse.js";

test("parser joins deltas split across chunks", () => {
  const events = [];
  const feed = createSseParser((event) => events.push(event));
  feed(': OPENROUTER PROCESSING\n\ndata: {"choices":[{"delta":{"con');
  feed('tent":"Hel"}}]}\n\ndata: {"choices":[{"delta":{"content":"lo"}}]}\r\n');
  feed("data: [DONE]\n");
  assert.deepEqual(events, [{ text: "Hel" }, { text: "lo" }]);
});

test("parser reports mid-stream errors", () => {
  const events = [];
  const feed = createSseParser((event) => events.push(event));
  feed('data: {"error":{"message":"rate limited"}}\n');
  assert.deepEqual(events, [{ error: "rate limited" }]);
});

test("parser reports reasoning and usage separately from text", () => {
  const events = [];
  const feed = createSseParser((event) => events.push(event));
  feed(
    'data: {"choices":[{"delta":{"content":"","reasoning":"hmm"}}]}\n' +
      'data: {"choices":[{"delta":{"content":"Hi"}}]}\n' +
      'data: {"choices":[{"delta":{"content":""}}],"usage":{"completion_tokens":9}}\n',
  );
  assert.deepEqual(events, [
    { reasoning: "hmm" },
    { text: "Hi" },
    { usage: { completion_tokens: 9 } },
  ]);
});
