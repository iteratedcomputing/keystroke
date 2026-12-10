import test from "node:test";
import assert from "node:assert/strict";
import { cleanSeo, seoMessages } from "../src/seo.js";

test("seo messages carry the title, subtitle and body", () => {
  const [system, user] = seoMessages({
    title: "Why I'm Not Using a Personal Agent (Yet)",
    subtitle: "Muse found my contractor.",
    body: "A sidewalk panel was sinking.",
  });
  assert.match(system.content, /160 characters/);
  assert.match(user.content, /^Title: Why I'm Not Using/);
  assert.match(user.content, /Subtitle: Muse found my contractor\./);
  assert.match(
    user.content,
    /<post>\nA sidewalk panel was sinking\.\n<\/post>/,
  );
});

test("seo descriptions lose wrapping quotes and extra whitespace", () => {
  assert.equal(
    cleanSeo('  "Muse found my\n contractor."  '),
    "Muse found my contractor.",
  );
  assert.equal(cleanSeo("“Owning the data.”"), "Owning the data.");
});
