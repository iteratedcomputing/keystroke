import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import {
  createBlog,
  mergeCorpus,
  parseBlogPost,
  resolveBlogDirs,
} from "../src/blog.js";

test("blog dirs are colon separated and expand ~", () => {
  assert.deepEqual(resolveBlogDirs({}), []);
  assert.deepEqual(
    resolveBlogDirs({ KEYSTROKE_BLOG_DIRS: "~/blog/_posts: /x" }),
    [path.join(homedir(), "blog/_posts"), "/x"],
  );
});

test("a jekyll post becomes a corpus entry with a pretty url", () => {
  const post = parseBlogPost(
    "2026-10-13-ten-pigeons.md",
    '---\nlayout: post\ntitle: "Ten Pigeons: A List"\ntags: [birds]\n---\n\nIntro.\n\n<!--more-->\n\n{% include note.html %}\nRest.\n',
    "https://pigeons.example/",
  );
  assert.deepEqual(post, {
    id: "blog-2026-10-13-ten-pigeons",
    source: "blog",
    title: "Ten Pigeons: A List",
    subtitle: "",
    date: "2026-10-13",
    url: "https://pigeons.example/2026/10/13/ten-pigeons/",
    content: "Intro.\n\n\n\n\nRest.",
  });
  assert.equal(
    parseBlogPost(
      "2026-01-02-x.md",
      "---\npermalink: /about-x/\n---\nhi",
      "https://a.b",
    ).url,
    "https://a.b/about-x/",
  );
  assert.equal(parseBlogPost("2026-01-02-x.md", "hi").url, "");
  assert.equal(parseBlogPost("notes.md", "hi"), null);
  assert.equal(
    parseBlogPost("2026-01-02-x.md", "---\npublished: false\n---\nhi"),
    null,
  );
});

test("blog posts join substack posts newest first, without cross-post repeats", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "blog-"));
  writeFileSync(
    path.join(dir, "2026-09-01-old-one.md"),
    "---\ntitle: Old one\n---\nold",
  );
  writeFileSync(
    path.join(dir, "2026-10-20-welcome.markdown"),
    "---\ntitle: Welcome!\n---\nhi",
  );
  writeFileSync(path.join(dir, "README.md"), "not a post");
  const blog = createBlog({ dirs: [dir, path.join(dir, "missing")] });
  assert.equal(blog.configured, true);
  const merged = mergeCorpus(
    [{ id: "s1", title: "welcome", date: "2026-10-21", content: "hi" }],
    await blog.list(),
  );
  assert.deepEqual(
    merged.map((p) => [p.id, p.source]),
    [
      ["s1", "substack"],
      ["blog-2026-09-01-old-one", "blog"],
    ],
  );
});
