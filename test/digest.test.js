import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  DIGEST_PROMPT,
  PROFILE_PROMPT,
  createDigests,
  extractSources,
} from "../src/digest.js";

const posts = [
  {
    id: "b",
    title: "B",
    date: "2026-10-27",
    content: "Second [AP](https://apnews.com/x?utm=1).",
  },
  { id: "a", title: "A", date: "2026-10-20", content: "First." },
];

function fakeModel() {
  const calls = [];
  return {
    calls,
    complete: async ({ model, messages }) => {
      calls.push({
        model,
        system: messages[0].content,
        user: messages[1].content,
      });
      return messages[0].content === PROFILE_PROMPT
        ? "- dry"
        : `digest of ${messages[1].content.match(/title="(\w+)"/)[1]}`;
    },
  };
}

test("sources are links without substack plumbing, deduplicated", () => {
  assert.deepEqual(
    extractSources(
      "[AP](https://apnews.com/x) and [again](https://apnews.com/x#a) " +
        "[Subscribe](https://krmannix.substack.com/subscribe?x=1) [me](mailto:a@b.c)",
    ),
    [{ title: "AP", url: "https://apnews.com/x" }],
  );
});

test("each post is digested once and a voice profile is built", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "digest-"));
  const model = fakeModel();
  const digests = createDigests({
    dir,
    complete: model.complete,
    model: async () => "test/model",
  });

  const before = await digests.attach(posts);
  assert.equal(before.pending, 3);
  assert.equal(before.posts[0].digest, "");
  assert.deepEqual(before.posts[0].sources, [
    { title: "AP", url: "https://apnews.com/x?utm=1" },
  ]);

  await digests.refresh(posts);
  assert.equal(model.calls.length, 3);
  assert.ok(model.calls.every((c) => c.model === "test/model"));
  assert.equal(model.calls.filter((c) => c.system === DIGEST_PROMPT).length, 2);

  const after = await digests.attach(posts);
  assert.equal(after.pending, 0);
  assert.equal(after.profile, "- dry");
  assert.deepEqual(
    after.posts.map((p) => p.digest),
    ["digest of B", "digest of A"],
  );

  await digests.refresh(posts);
  assert.equal(model.calls.length, 3);

  const edited = [{ ...posts[0], content: "Rewritten." }, posts[1]];
  assert.equal((await digests.attach(edited)).pending, 2);
  await digests.refresh(edited);
  assert.equal(model.calls.length, 5);
});

test("failures are reported and do not leave the job running", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "digest-"));
  const digests = createDigests({
    dir,
    complete: async () => {
      throw new Error("no credits");
    },
    model: async () => "m",
  });
  await digests.refresh(posts);
  assert.equal(digests.error, "no credits");
  assert.equal(digests.running, false);
});
