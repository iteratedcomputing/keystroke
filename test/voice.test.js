import test from "node:test";
import assert from "node:assert/strict";
import { DRAFT_PROMPT } from "../public/prompts.js";
import {
  joinTranscript,
  spaceStartsVoice,
  startingText,
} from "../public/voice.js";

function box(value, start = value.length, end = start) {
  return {
    value,
    selectionStart: start,
    selectionEnd: end,
    tagName: "TEXTAREA",
    matches: (selector) => selector === ".composer textarea",
  };
}

test("dictation is appended to what was already typed", () => {
  assert.equal(joinTranscript("", " tighten the intro "), "tighten the intro");
  assert.equal(joinTranscript("Also,  \n", "cut it"), "Also, cut it");
  assert.equal(joinTranscript("keep", "  "), "keep");
});

test("default prompts and fully selected text are replaced by dictation", () => {
  assert.equal(startingText(box(DRAFT_PROMPT)), "");
  assert.equal(startingText(box("my note", 0, 7)), "");
  assert.equal(startingText(box("my note")), "my note");
});

test("space dictates outside text fields and in empty prompt boxes", () => {
  assert.equal(spaceStartsVoice(document()), true);
  assert.equal(
    spaceStartsVoice({ tagName: "BUTTON", matches: () => false }),
    true,
  );
  assert.equal(
    spaceStartsVoice({ isContentEditable: true, matches: () => false }),
    false,
  );
  assert.equal(
    spaceStartsVoice({ tagName: "INPUT", type: "text", matches: () => false }),
    false,
  );
  assert.equal(spaceStartsVoice(box("")), true);
  assert.equal(
    spaceStartsVoice(box(DRAFT_PROMPT, 0, DRAFT_PROMPT.length)),
    true,
  );
  assert.equal(spaceStartsVoice(box("half a thought")), false);
});

function document() {
  return { tagName: "BODY", matches: () => false };
}
