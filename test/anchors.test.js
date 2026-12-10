import test from "node:test";
import assert from "node:assert/strict";
import { diffEdit, noteAt, segments, shiftNotes } from "../public/anchors.js";

const note = (start, end, id = "n") => ({ id, start, end });
const shift = (before, after, start, end) =>
  shiftNotes([note(start, end)], before, after)[0];

test("diff finds the changed span", () => {
  assert.deepEqual(diffEdit("abcdef", "abXYef"), {
    start: 2,
    oldEnd: 4,
    newEnd: 4,
  });
  assert.deepEqual(diffEdit("abc", "abxc"), { start: 2, oldEnd: 2, newEnd: 3 });
});

test("edits before a note shift it", () => {
  const n = shift("hello world", "oh hello world", 6, 11);
  assert.deepEqual([n.start, n.end], [9, 14]);
});

test("edits after a note leave it alone", () => {
  const n = shift("hello world", "hello world!!", 0, 5);
  assert.deepEqual([n.start, n.end], [0, 5]);
});

test("typing at either edge stays outside the note", () => {
  const atStart = shift("ab cd ef", "ab Xcd ef", 3, 5);
  assert.deepEqual([atStart.start, atStart.end], [4, 6]);
  const atEnd = shift("ab cd ef", "ab cdX ef", 3, 5);
  assert.deepEqual([atEnd.start, atEnd.end], [3, 5]);
});

test("typing inside a note grows it", () => {
  const n = shift("ab cd ef", "ab cXd ef", 3, 5);
  assert.deepEqual([n.start, n.end], [3, 6]);
});

test("replacing the whole note keeps it on the new text", () => {
  const n = shift("say foo now", "say barbaz now", 4, 7);
  assert.deepEqual([n.start, n.end], [4, 10]);
  assert.equal(n.detached, undefined);
});

test("deleting the whole note detaches it", () => {
  const n = shift("say foo now", "say  now", 4, 7);
  assert.equal(n.detached, true);
});

test("segments split text at overlapping notes", () => {
  const result = segments(10, [note(2, 6, "a"), note(4, 8, "b")]);
  assert.deepEqual(result, [
    { start: 0, end: 2, ids: [] },
    { start: 2, end: 4, ids: ["a"] },
    { start: 4, end: 6, ids: ["a", "b"] },
    { start: 6, end: 8, ids: ["b"] },
    { start: 8, end: 10, ids: [] },
  ]);
});

test("noteAt picks the tightest note at an offset", () => {
  const notes = [note(0, 10, "wide"), note(3, 5, "tight")];
  assert.equal(noteAt(notes, 4).id, "tight");
  assert.equal(noteAt(notes, 8).id, "wide");
  assert.equal(noteAt(notes, 11), null);
});
