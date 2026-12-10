import test from "node:test";
import assert from "node:assert/strict";
import { linkAt } from "../public/links.js";
import { parsePreview, validPreviewUrl } from "../src/links.js";

test("links are found under the cursor in markdown and bare form", () => {
  const line = "see [my post](https://example.blog/a) or https://example.com.";
  assert.deepEqual(linkAt(line, 6), {
    from: 4,
    to: 37,
    url: "https://example.blog/a",
  });
  assert.deepEqual(linkAt(line, 45), {
    from: 41,
    to: 60,
    url: "https://example.com",
  });
  assert.equal(linkAt(line, 1), null);
});

test("previews read open graph tags and fall back to the title", () => {
  const html = `<html><head><title>Fallback &amp; Co</title>
    <meta property="og:title" content="Less &amp; More">
    <meta content="A post about org charts." name="description">
    <meta property="og:image" content="/cover.png"></head></html>`;
  assert.deepEqual(parsePreview(html, "https://www.example.blog/p/x"), {
    url: "https://www.example.blog/p/x",
    site: "example.blog",
    title: "Less & More",
    description: "A post about org charts.",
    image: "https://www.example.blog/cover.png",
  });
  assert.equal(
    parsePreview("<title>Just a title</title>", "https://a.com").title,
    "Just a title",
  );
});

test("only http and https urls are previewed", () => {
  assert.equal(validPreviewUrl("https://a.com/x"), "https://a.com/x");
  assert.equal(validPreviewUrl("file:///etc/passwd"), null);
  assert.equal(validPreviewUrl("not a url"), null);
});
