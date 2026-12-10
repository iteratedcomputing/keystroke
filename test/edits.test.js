import test from "node:test";
import assert from "node:assert/strict";
import {
  editKey,
  editsAsDiff,
  locateEdits,
  parseEdits,
  parsePunchList,
} from "../public/edits.js";

const reply = `Tighten this line.

<edit>
<old>adoption is quite widespread</old>
<new>adoption is everywhere</new>
</edit>

And cut this:
<edit><old>really very</old><new></new></edit>
<edit><old>same</old><new>same</new></edit>`;

test("edit blocks parse into before and after pairs", () => {
  assert.deepEqual(parseEdits(reply), [
    { before: "adoption is quite widespread", after: "adoption is everywhere" },
    { before: "really very", after: "" },
  ]);
  assert.deepEqual(parseEdits(""), []);
});

test("edit blocks render as diffs and unfinished blocks are hidden", () => {
  const shown = editsAsDiff(
    "<edit><old>a\nb</old><new>c</new></edit> then <edit><old>half",
  );
  assert.equal(shown, "\n```diff\n- a\n- b\n+ c\n```\n then ");
});

test("edits are placed at their first match without overlaps", () => {
  const doc = "the cat sat on the mat";
  const edits = [
    { before: "cat sat", after: "dog lay" },
    { before: "sat on", after: "stood on" },
    { before: "mat", after: "rug" },
    { before: "missing", after: "x" },
  ];
  const placed = locateEdits(doc, edits);
  assert.deepEqual(
    placed.map(({ before, from, to }) => [before, from, to]),
    [
      ["cat sat", 4, 11],
      ["mat", 19, 22],
    ],
  );
});

test("resolved edits are skipped", () => {
  const edit = { before: "cat", after: "dog" };
  assert.deepEqual(
    locateEdits("a cat", [edit], { [editKey(edit)]: "rejected" }),
    [],
  );
});

test("a punch list keeps each fix's kind and skips no-ops", () => {
  const items =
    parsePunchList(`- **Spelling**: <edit><old>definately</old><new>definitely</new></edit>
- **word choice:** <edit><old>very big</old><new>huge</new></edit>
- **repeat**: <edit><old>the the</old><new>the</new></edit>
- **grammar**: <edit><old>same</old><new>same</new></edit>
<edit><old>teh</old><new>the</new></edit>`);
  assert.deepEqual(items, [
    { kind: "spelling", before: "definately", after: "definitely" },
    { kind: "word choice", before: "very big", after: "huge" },
    { kind: "repeat", before: "the the", after: "the" },
    { kind: "fix", before: "teh", after: "the" },
  ]);
  assert.deepEqual(parsePunchList("nothing to fix"), []);
});
