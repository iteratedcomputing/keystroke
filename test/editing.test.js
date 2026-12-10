import test from "node:test";
import assert from "node:assert/strict";
import {
  findMatches,
  linkEdit,
  wrapPair,
  wrapSelection,
} from "../public/editing.js";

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

const applied = (value, edit) =>
  value.slice(0, edit.start) + edit.text + value.slice(edit.end);
const selected = (value, edit) =>
  applied(value, edit).slice(edit.selectionStart, edit.selectionEnd);

test("a link around selected text selects the url placeholder", () => {
  const value = "read my post today";
  const edit = linkEdit(value, 8, 12);
  assert.equal(applied(value, edit), "read my [post](url) today");
  assert.equal(selected(value, edit), "url");
});

test("a link with nothing selected selects the text placeholder", () => {
  const edit = linkEdit("see ", 4, 4);
  assert.equal(applied("see ", edit), "see [text](url)");
  assert.equal(selected("see ", edit), "text");
});

test("a selected url becomes the link target", () => {
  const value = "go https://example.blog now";
  const edit = linkEdit(value, 3, 23);
  assert.equal(applied(value, edit), "go [](https://example.blog) now");
  assert.equal(edit.selectionStart, 4);
  assert.equal(edit.selectionEnd, 4);
});

test("find matches ignore case and do not overlap", () => {
  assert.deepEqual(findMatches("The cat sat. THE end.", "the"), [
    { start: 0, end: 3 },
    { start: 13, end: 16 },
  ]);
  assert.deepEqual(findMatches("aaaa", "aa"), [
    { start: 0, end: 2 },
    { start: 2, end: 4 },
  ]);
  assert.deepEqual(findMatches("anything", ""), []);
});
