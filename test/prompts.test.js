import test from "node:test";
import assert from "node:assert/strict";
import { SYSTEM_PROMPT, systemPrompt } from "../public/prompts.js";

test("the system prompt is unchanged without published posts", () => {
  assert.equal(systemPrompt(), SYSTEM_PROMPT);
});

test("published posts are attached as reference essays", () => {
  const prompt = systemPrompt([
    {
      title: 'More "Is" Less',
      date: "2026-10-27",
      url: "https://krmannix.substack.com/p/more-is-less",
      content: "Growth without headcount.",
    },
  ]);
  assert.ok(prompt.startsWith(SYSTEM_PROMPT));
  assert.match(prompt, /edit blocks must quote the current draft only/);
  assert.match(
    prompt,
    /<published title="More 'Is' Less" date="2026-10-27" url="https:\/\/krmannix\.substack\.com\/p\/more-is-less">\nGrowth without headcount\.\n<\/published>/,
  );
});
