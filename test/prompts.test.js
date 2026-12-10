import test from "node:test";
import assert from "node:assert/strict";
import {
  PROOF_PROMPT,
  SYSTEM_PROMPT,
  proofMessage,
  systemPrompt,
} from "../public/prompts.js";

test("the system prompt is unchanged without published posts", () => {
  assert.equal(systemPrompt(), SYSTEM_PROMPT);
});

test("published posts are attached as digests with sources and a voice", () => {
  const prompt = systemPrompt(
    [
      {
        title: 'Fewer "Better" Meetings',
        date: "2026-10-27",
        url: "https://example.substack.com/p/fewer-meetings",
        content: "The whole essay, which should not be sent.",
        digest: "**Thesis:** less talk, more work.",
        sources: [{ title: "AP", url: "https://apnews.com/x" }],
      },
      {
        title: "Pending",
        date: "2026-11-03",
        url: "https://example.substack.com/p/pending",
        content: "Also not sent.",
        subtitle: "A subtitle",
        digest: "",
        sources: [],
      },
    ],
    "- dry, direct",
  );
  assert.ok(prompt.startsWith(SYSTEM_PROMPT));
  assert.match(prompt, /edit blocks must quote the current draft only/);
  assert.match(prompt, /<voice>\n- dry, direct\n<\/voice>/);
  assert.match(
    prompt,
    /<published title="Fewer 'Better' Meetings" date="2026-10-27" url="https:\/\/example\.substack\.com\/p\/fewer-meetings">\n\*\*Thesis:\*\* less talk, more work\.\n\nSources cited:\n- \[AP\]\(https:\/\/apnews\.com\/x\)\n<\/published>/,
  );
  assert.match(prompt, /p\/pending">\nA subtitle\n<\/published>/);
  assert.doesNotMatch(prompt, /not be sent|not sent/);
});

test("proofreading sends the draft with a punch-list format", () => {
  const message = proofMessage({ title: "Pigeons", content: "teh pigeon" });
  assert.ok(message.startsWith(PROOF_PROMPT));
  assert.match(message, /<draft title="Pigeons">\nteh pigeon\n<\/draft>$/);
  assert.match(PROOF_PROMPT, /\*\*kind\*\*: <edit>/);
  assert.match(PROOF_PROMPT, /blockquotes/);
});
