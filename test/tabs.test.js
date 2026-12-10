import test from "node:test";
import assert from "node:assert/strict";
import {
  blankSession,
  closeTab,
  isBlank,
  loadTabs,
  tabLabel,
  tabWithFile,
} from "../public/tabs.js";

test("an old single-draft session becomes the first tab", () => {
  const state = loadTabs(null, {
    title: "Old",
    content: "x",
    file: "/d/2026-11-01-old.md",
  });
  assert.equal(state.tabs.length, 1);
  assert.equal(state.active, state.tabs[0].id);
  assert.deepEqual(state.tabs[0].files, { "/d": "/d/2026-11-01-old.md" });
  assert.equal(state.tabs[0].file, undefined);
  assert.equal(loadTabs(null, null).tabs[0].content, "");
});

test("stored tabs come back with the active one, or the first", () => {
  const a = { ...blankSession("a"), title: "A" };
  const b = { ...blankSession("b"), title: "B" };
  assert.equal(loadTabs({ tabs: [a, b], active: "b" }, null).active, "b");
  assert.equal(loadTabs({ tabs: [a, b], active: "gone" }, null).active, "a");
});

test("tabs are found by file and labelled by title, file, or untitled", () => {
  const a = {
    ...blankSession("a"),
    files: { "/d": "/d/2026-11-10-pigeons.md" },
  };
  const state = { tabs: [blankSession("x"), a], active: "x" };
  assert.equal(tabWithFile(state, "/d/2026-11-10-pigeons.md").id, "a");
  assert.equal(tabWithFile(state, "/d/other.md"), undefined);
  assert.equal(tabLabel(a), "2026-11-10-pigeons");
  assert.equal(tabLabel({ ...a, title: " Pigeons " }), "Pigeons");
  assert.equal(tabLabel(blankSession()), "untitled");
  assert.ok(isBlank(blankSession()));
  assert.ok(!isBlank(a));
});

test("closing a tab picks its neighbour and never leaves zero tabs", () => {
  const state = {
    tabs: [blankSession("a"), blankSession("b"), blankSession("c")],
    active: "c",
  };
  assert.equal(closeTab(state, "c").active, "b");
  assert.equal(closeTab(state, "a").active, "c");
  assert.deepEqual(
    closeTab({ tabs: [blankSession("b"), blankSession("c")], active: "b" }, "b")
      .active,
    "c",
  );
  const last = closeTab({ tabs: [blankSession("a")], active: "a" }, "a");
  assert.equal(last.tabs.length, 1);
  assert.notEqual(last.active, "a");
});
