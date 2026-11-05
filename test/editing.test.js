import test from "node:test";
import assert from "node:assert/strict";
import { wrapPair, wrapSelection } from "../public/editing.js";

test("wrap pairs match opening and closing keys", () => {
  assert.deepEqual(wrapPair("("), ["(", ")"]);
  assert.deepEqual(wrapPair("]"), ["[", "]"]);
  assert.deepEqual(wrapPair('"'), ['"', '"']);
  assert.equal(wrapPair("a"), null);
});

test("wrapping surrounds the selection and keeps it selected", () => {
  const edit = wrapSelection("say hello now", 4, 9, ")");
  assert.deepEqual(edit, {
    start: 4,
    end: 9,
    text: "(hello)",
    selectionStart: 5,
    selectionEnd: 10,
  });
});

test("wrapping needs a selection and a pair key", () => {
  assert.equal(wrapSelection("hello", 2, 2, "("), null);
  assert.equal(wrapSelection("hello", 0, 5, "x"), null);
});
