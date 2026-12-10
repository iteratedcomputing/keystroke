import test from "node:test";
import assert from "node:assert/strict";
import { substackHtml, substackParts } from "../public/copy.js";

test("a leading heading and italic line become title and subtitle", () => {
  assert.deepEqual(
    substackParts({
      title: "",
      content: "\n# More Is Less\n\n*Growth without headcount*\n\nFirst line.",
    }),
    {
      title: "More Is Less",
      subtitle: "Growth without headcount",
      body: "First line.",
    },
  );
});

test("the draft title wins and a second level heading can be the subtitle", () => {
  assert.deepEqual(
    substackParts({ title: "Real", content: "# Old\n## Sub\nBody" }),
    { title: "Real", subtitle: "Sub", body: "Body" },
  );
});

test("plain drafts pass through untouched", () => {
  assert.deepEqual(
    substackParts({ title: "T", content: "Body with **bold**.\n\n## Later" }),
    { title: "T", subtitle: "", body: "Body with **bold**.\n\n## Later" },
  );
});

test("html is cleaned for substack's editor", () => {
  assert.equal(
    substackHtml(
      '<h1 id="x">Top</h1>\n<p><a href="https://a.b" target="_blank" rel="noopener">a</a></p>',
    ),
    '<h2>Top</h2>\n<p><a href="https://a.b">a</a></p>',
  );
});
