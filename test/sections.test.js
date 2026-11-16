import test from "node:test";
import assert from "node:assert/strict";
import { slugify, splitSections } from "../public/sections.js";

test("slugify matches github heading anchors", () => {
  assert.equal(slugify("Gaps and cautions"), "gaps-and-cautions");
  assert.equal(
    slugify("1. Open: Muse found the contractor"),
    "1-open-muse-found-the-contractor",
  );
  assert.equal(
    slugify("AI, layoffs & the profession"),
    "ai-layoffs--the-profession",
  );
});

test("splitSections pulls the title, the intro and each h2 section", () => {
  const parts = splitSections(
    "\n# Idea\n\nthe summary\n\n## Outline\n\n1. one\n\n```\n## not a heading\n```\n\n## Notes\n\n### sub\n\nbody\n",
  );
  assert.equal(parts.title, "Idea");
  assert.equal(parts.intro, "the summary");
  assert.deepEqual(
    parts.sections.map((s) => s.heading),
    ["Outline", "Notes"],
  );
  assert.match(parts.sections[0].body, /## not a heading/);
  assert.equal(parts.sections[1].body, "### sub\n\nbody");
});
