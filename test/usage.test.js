import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createUsage, summarize, usageFromSse } from "../src/usage.js";

test("usage is read from the last sse chunk that carries it", () => {
  const text = [
    'data: {"choices":[{"delta":{"content":"a \\"usage\\" word"}}]}',
    'data: {"usage":{"prompt_tokens":10,"completion_tokens":2,"cost":0.5}}',
    "data: [DONE]",
  ].join("\n\n");
  assert.deepEqual(usageFromSse(text), {
    prompt_tokens: 10,
    completion_tokens: 2,
    cost: 0.5,
  });
  assert.equal(usageFromSse('data: {"choices":[]}\n\ndata: [DONE]'), null);
});

test("summary splits today, this month, and each task and model", () => {
  const row = (at, task, model, cost) => ({
    at,
    task,
    model,
    input: 100,
    output: 10,
    cost,
  });
  const summary = summarize(
    [
      row("2026-10-30T12:00:00", "draft", "a/opus", 1),
      row("2026-11-02T12:00:00", "digest", "a/haiku", 0.01),
      row("2026-11-10T09:00:00", "draft", "a/opus", 0.5),
      row("2026-11-10T10:00:00", "proofread", "a/haiku", null),
    ],
    new Date("2026-11-10T18:00:00"),
  );
  assert.equal(summary.all.calls, 4);
  assert.equal(summary.month.calls, 3);
  assert.equal(summary.today.calls, 2);
  assert.equal(summary.today.cost, 0.5);
  assert.deepEqual(
    summary.tasks.map((t) => [t.task, t.calls, t.cost]),
    [
      ["draft", 2, 1.5],
      ["digest", 1, 0.01],
      ["proofread", 1, 0],
    ],
  );
  assert.equal(summary.recent[0].task, "proofread");
});

test("calls are appended to a jsonl log", async () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "usage-")), "u.jsonl");
  const usage = createUsage({
    file,
    now: () => new Date("2026-11-10T12:00:00Z"),
  });
  await usage.record({
    task: "voice",
    model: "a/b",
    usage: { prompt_tokens: 5, completion_tokens: 1, cost: 0.002 },
  });
  await usage.record({ model: "a/b", usage: {} });
  assert.deepEqual(await usage.rows(), [
    {
      at: "2026-11-10T12:00:00.000Z",
      task: "voice",
      model: "a/b",
      input: 5,
      output: 1,
      cost: 0.002,
    },
    {
      at: "2026-11-10T12:00:00.000Z",
      task: "chat",
      model: "a/b",
      input: 0,
      output: 0,
      cost: null,
    },
  ]);
});
