import test from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  mkdtempSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { browserOpener, createApp } from "../src/server.js";
import { parseHookArgs } from "../src/hook.js";

process.env.KEYSTROKE_STATE_DIR = mkdtempSync(
  path.join(tmpdir(), "keystroke-state-"),
);
process.env.KEYSTROKE_IDEAS_DIR = mkdtempSync(
  path.join(tmpdir(), "keystroke-ideas-"),
);

function tempDir(prefix) {
  return mkdtempSync(path.join(tmpdir(), `keystroke-${prefix}-`));
}

function makeHook(script) {
  const dir = mkdtempSync(path.join(tmpdir(), "keystroke-test-"));
  const hookPath = path.join(dir, "hook");
  writeFileSync(hookPath, `#!/bin/sh\n${script}\n`);
  chmodSync(hookPath, 0o755);
  return hookPath;
}

function listen(app) {
  return new Promise((resolve) => {
    app.listen(0, () => resolve(`http://localhost:${app.address().port}`));
  });
}

test("status reports version and unconfigured hook", async (t) => {
  const app = createApp({ hookPaths: ["/nonexistent/hook"] });
  t.after(() => app.close());
  const base = await listen(app);
  const body = await (await fetch(`${base}/api/status`)).json();
  assert.match(body.version, /^\d+\.\d+\.\d+$/);
  assert.equal(body.hook.configured, false);
  assert.equal(body.hook.hooks[0].reason, "missing");
});

test("status reports a configured hook", async (t) => {
  const app = createApp({ hookPaths: [makeHook("exit 0")] });
  t.after(() => app.close());
  const base = await listen(app);
  const body = await (await fetch(`${base}/api/status`)).json();
  assert.equal(body.hook.configured, true);
});

test("submit is rejected when no hook is configured", async (t) => {
  const app = createApp({ hookPaths: ["/nonexistent/hook"] });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/submit`, {
    method: "POST",
    body: JSON.stringify({ content: "# hi" }),
  });
  assert.equal(res.status, 409);
});

test("submit rejects empty content", async (t) => {
  const app = createApp({ hookPaths: [makeHook("exit 0")] });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/submit`, {
    method: "POST",
    body: JSON.stringify({ content: "   " }),
  });
  assert.equal(res.status, 400);
});

test("submit rejects invalid json", async (t) => {
  const app = createApp({ hookPaths: [makeHook("exit 0")] });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/submit`, {
    method: "POST",
    body: "not json",
  });
  assert.equal(res.status, 400);
});

test("submit writes the draft and runs the hook", async (t) => {
  const hookPath = makeHook('cat "$1"\necho "published $KEYSTROKE_SLUG"');
  const app = createApp({ hookPaths: [hookPath] });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/submit`, {
    method: "POST",
    body: JSON.stringify({
      title: "Test Post",
      content: "# hello\n",
      durationMinutes: 10,
    }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.match(body.file, /test-post\.md$/);
  assert.equal(await readFile(body.file, "utf8"), "# hello\n");
  assert.equal(body.hooks[0].stdout, "# hello\npublished test-post\n");
});

test("submit runs hooks in order and stops at the first failure", async (t) => {
  const first = makeHook('echo "first ran"');
  const second = makeHook('echo "second broke" >&2\nexit 1');
  const third = makeHook('echo "never runs"');
  const app = createApp({ hookPaths: [first, second, third] });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/submit`, {
    method: "POST",
    body: JSON.stringify({ content: "# hi" }),
  });
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.hooks.length, 3);
  assert.equal(body.hooks[0].stdout, "first ran\n");
  assert.equal(body.hooks[1].code, 1);
  assert.deepEqual(body.hooks[2], { path: third, skipped: true });
});

test("submit is rejected when any hook in the chain is missing", async (t) => {
  const app = createApp({
    hookPaths: [makeHook("exit 0"), "/nonexistent/hook"],
  });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/submit`, {
    method: "POST",
    body: JSON.stringify({ content: "# hi" }),
  });
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.match(body.error, /\/nonexistent\/hook \(missing\)/);
});

test("submit surfaces hook failure", async (t) => {
  const app = createApp({
    hookPaths: [makeHook('echo "no remote" >&2\nexit 1')],
  });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/submit`, {
    method: "POST",
    body: JSON.stringify({ content: "# hi" }),
  });
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.hooks[0].code, 1);
  assert.equal(body.hooks[0].stderr.trim(), "no remote");
});

test("serves the index page", async (t) => {
  const app = createApp({ hookPaths: [makeHook("exit 0")] });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
});

test("serves the bundled markdown renderer", async (t) => {
  const app = createApp({ hookPaths: [makeHook("exit 0")] });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/vendor/marked.esm.js`);
  assert.equal(res.status, 200);
});

test("blocks path traversal", async (t) => {
  const app = createApp({ hookPaths: [makeHook("exit 0")] });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/%2e%2e/package.json`);
  assert.equal(res.status, 404);
});

test("cli hook args reach the hook environment", async (t) => {
  const hook = makeHook('echo "tags=$KEYSTROKE_BLOG_TAGS"');
  const env = { ...process.env, ...parseHookArgs(["--x-blog-tags=tech"]) };
  const app = createApp({ hookPaths: [hook], env });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/submit`, {
    method: "POST",
    body: JSON.stringify({ content: "# hi" }),
  });
  const body = await res.json();
  assert.equal(body.hooks[0].stdout.trim(), "tags=tech");
});

test("browserOpener picks the right command per platform", () => {
  const url = "http://localhost:7777";
  assert.deepEqual(browserOpener("darwin", url), {
    command: "open",
    args: [url],
  });
  assert.deepEqual(browserOpener("linux", url), {
    command: "xdg-open",
    args: [url],
  });
  assert.deepEqual(browserOpener("win32", url), {
    command: "cmd",
    args: ["/c", "start", "", url],
  });
});

test("save writes the post to the drafts dir and reuses the file", async (t) => {
  const draftsDir = mkdtempSync(path.join(tmpdir(), "keystroke-drafts-"));
  const app = createApp({ hookPaths: ["/nonexistent/hook"], draftsDir });
  t.after(() => app.close());
  const base = await listen(app);
  const save = async (body) =>
    (
      await fetch(`${base}/api/save`, {
        method: "POST",
        body: JSON.stringify(body),
      })
    ).json();
  const first = await save({ title: "Notes", content: "one" });
  assert.equal(path.dirname(first.file), draftsDir);
  assert.match(first.file, /notes\.md$/);
  const second = await save({
    title: "Notes",
    content: "two",
    file: first.file,
  });
  assert.equal(second.file, first.file);
  assert.equal(await readFile(first.file, "utf8"), "two");
  const third = await save({ title: "Notes", content: "three" });
  assert.match(third.file, /notes-2\.md$/);
});

test("save ignores a file outside the drafts dir", async (t) => {
  const draftsDir = mkdtempSync(path.join(tmpdir(), "keystroke-drafts-"));
  const app = createApp({ hookPaths: ["/nonexistent/hook"], draftsDir });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/save`, {
    method: "POST",
    body: JSON.stringify({ content: "x", file: "/etc/passwd.md" }),
  });
  const body = await res.json();
  assert.equal(path.dirname(body.file), draftsDir);
});

test("status reports the drafts dir", async (t) => {
  const draftsDir = mkdtempSync(path.join(tmpdir(), "keystroke-drafts-"));
  const app = createApp({ hookPaths: ["/nonexistent/hook"], draftsDir });
  t.after(() => app.close());
  const base = await listen(app);
  const body = await (await fetch(`${base}/api/status`)).json();
  assert.equal(body.draftsDir, draftsDir);
});

test("config defaults to the drafts dir and the default models", async (t) => {
  const draftsDir = tempDir("drafts");
  const app = createApp({ draftsDir, stateDir: tempDir("state") });
  t.after(() => app.close());
  const base = await listen(app);
  const body = await (await fetch(`${base}/api/config`)).json();
  assert.deepEqual(body.destinations, [{ path: draftsDir, enabled: true }]);
  assert.ok(body.models.length > 0);
});

test("config rejects relative folders", async (t) => {
  const app = createApp({ stateDir: tempDir("state") });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/config`, {
    method: "PUT",
    body: JSON.stringify({ destinations: [{ path: "drafts" }] }),
  });
  assert.equal(res.status, 400);
});

test("save writes to every enabled destination", async (t) => {
  const draftsDir = tempDir("drafts");
  const second = tempDir("second");
  const skipped = tempDir("skipped");
  const app = createApp({ draftsDir, stateDir: tempDir("state") });
  t.after(() => app.close());
  const base = await listen(app);
  const put = await fetch(`${base}/api/config`, {
    method: "PUT",
    body: JSON.stringify({
      destinations: [
        { path: draftsDir, enabled: true },
        { path: second, enabled: true },
        { path: skipped, enabled: false },
      ],
    }),
  });
  assert.equal(put.status, 200);
  const save = async (body) =>
    (
      await fetch(`${base}/api/save`, {
        method: "POST",
        body: JSON.stringify(body),
      })
    ).json();
  const first = await save({ title: "Both", content: "one" });
  assert.deepEqual(Object.keys(first.files).sort(), [draftsDir, second].sort());
  assert.equal(first.file, first.files[draftsDir]);
  const again = await save({
    title: "Both",
    content: "two",
    files: first.files,
  });
  assert.deepEqual(again.files, first.files);
  assert.equal(await readFile(again.files[second], "utf8"), "two");
});

test("save writes an opened file back in place and nowhere else", async (t) => {
  const draftsDir = tempDir("drafts");
  const off = tempDir("off");
  mkdirSync(path.join(draftsDir, "drafts"));
  const nested = path.join(draftsDir, "drafts", "01-intro.md");
  const elsewhere = path.join(off, "old.md");
  writeFileSync(nested, "before");
  writeFileSync(elsewhere, "before");
  const app = createApp({ draftsDir, stateDir: tempDir("state") });
  t.after(() => app.close());
  const base = await listen(app);
  await fetch(`${base}/api/config`, {
    method: "PUT",
    body: JSON.stringify({
      destinations: [
        { path: draftsDir, enabled: true },
        { path: off, enabled: false },
      ],
    }),
  });
  const save = async (body) =>
    (
      await fetch(`${base}/api/save`, {
        method: "POST",
        body: JSON.stringify(body),
      })
    ).json();
  const one = await save({
    title: "Intro",
    content: "after",
    files: { [path.dirname(nested)]: nested },
  });
  assert.deepEqual(one.files, { [draftsDir]: nested });
  assert.equal(await readFile(nested, "utf8"), "after");
  const two = await save({
    title: "Old",
    content: "after",
    files: { [off]: elsewhere },
  });
  assert.equal(await readFile(elsewhere, "utf8"), "after");
  assert.deepEqual(two.files, { [off]: elsewhere });
  assert.deepEqual(readdirSync(draftsDir).sort(), ["drafts"]);
  assert.deepEqual(readdirSync(path.join(draftsDir, "drafts")), [
    "01-intro.md",
  ]);
});

test("drafts lists saved posts as a tree, newest first, folders on top, archive hidden", async (t) => {
  const draftsDir = tempDir("drafts");
  mkdirSync(path.join(draftsDir, "series", "empty"), { recursive: true });
  writeFileSync(
    path.join(draftsDir, "series", "2026-11-01-part-one.md"),
    "a b",
  );
  const old = path.join(draftsDir, "2026-11-02-old-thing.md");
  writeFileSync(old, "old");
  utimesSync(old, new Date("2026-11-02"), new Date("2026-11-02"));
  writeFileSync(path.join(draftsDir, "notes.txt"), "skip");
  writeFileSync(path.join(draftsDir, ".hidden.md"), "skip");
  mkdirSync(path.join(draftsDir, "archive"));
  writeFileSync(path.join(draftsDir, "archive", "2026-10-01-out.md"), "skip");
  const app = createApp({ draftsDir, stateDir: tempDir("state") });
  t.after(() => app.close());
  const base = await listen(app);
  const save = await fetch(`${base}/api/save`, {
    method: "POST",
    body: JSON.stringify({
      title: "Fresh",
      content: "# Fresh Take\n\nthree words here",
    }),
  });
  const { file } = await save.json();
  const [root] = await (await fetch(`${base}/api/drafts`)).json();
  assert.equal(root.path, draftsDir);
  assert.equal(root.enabled, true);
  assert.deepEqual(
    root.children.map((n) => n.name),
    ["series", path.basename(file), "2026-11-02-old-thing.md"],
  );
  assert.equal(root.children[0].type, "dir");
  assert.deepEqual(
    root.children[0].children.map((n) => n.title),
    ["part one"],
  );
  const files = root.children.filter((n) => n.type === "file");
  assert.deepEqual(files.map((n) => n.title).sort(), [
    "Fresh Take",
    "old thing",
  ]);
  assert.equal(files.find((n) => n.path === file).words, 5);
});

test("drafts file reads a saved post but nothing outside your folders", async (t) => {
  const draftsDir = tempDir("drafts");
  const post = path.join(draftsDir, "2026-11-09-my-post.md");
  writeFileSync(post, "hello there");
  const app = createApp({ draftsDir, stateDir: tempDir("state") });
  t.after(() => app.close());
  const base = await listen(app);
  const read = (p) =>
    fetch(`${base}/api/drafts/file?path=${encodeURIComponent(p)}`);
  const ok = await (await read(post)).json();
  assert.deepEqual(ok, {
    path: post,
    title: "my post",
    content: "hello there",
  });
  assert.equal((await read(path.join(draftsDir, "..", "x.md"))).status, 404);
  assert.equal((await read(`${draftsDir}/../../etc/passwd`)).status, 404);
  assert.equal((await read(path.join(draftsDir, "missing.md"))).status, 404);
});

function postJson(base, url, body) {
  return fetch(`${base}${url}`, { method: "POST", body: JSON.stringify(body) });
}

test("drafts can be renamed in place, but not over another file or outside your folders", async (t) => {
  const draftsDir = tempDir("drafts");
  const post = path.join(draftsDir, "2026-11-09-my-post.md");
  const other = path.join(draftsDir, "taken.md");
  writeFileSync(post, "hello");
  writeFileSync(other, "other");
  const app = createApp({ draftsDir, stateDir: tempDir("state") });
  t.after(() => app.close());
  const base = await listen(app);
  const renamed = await postJson(base, "/api/drafts/rename", {
    path: post,
    name: "better-name",
  });
  assert.equal(renamed.status, 200);
  const moved = path.join(draftsDir, "better-name.md");
  assert.deepEqual(await renamed.json(), { path: moved });
  assert.equal(existsSync(post), false);
  assert.equal(await readFile(moved, "utf8"), "hello");
  const clash = await postJson(base, "/api/drafts/rename", {
    path: moved,
    name: "taken.md",
  });
  assert.equal(clash.status, 409);
  const sneaky = await postJson(base, "/api/drafts/rename", {
    path: moved,
    name: "../escape",
  });
  assert.equal(sneaky.status, 400);
  const outside = await postJson(base, "/api/drafts/rename", {
    path: "/etc/hosts.md",
    name: "x",
  });
  assert.equal(outside.status, 404);
});

test("new file creates an empty dated post in the save folder", async (t) => {
  const draftsDir = tempDir("drafts");
  const app = createApp({ draftsDir, stateDir: tempDir("state") });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await postJson(base, "/api/drafts/new", {
    title: " Let's not forget what code review is for ",
  });
  assert.equal(res.status, 200);
  const { title, files } = await res.json();
  assert.equal(title, "Let's not forget what code review is for");
  const file = files[draftsDir];
  assert.match(
    path.basename(file),
    /^\d{4}-\d{2}-\d{2}-let-s-not-forget-what-code-review-is-for\.md$/,
  );
  assert.equal(await readFile(file, "utf8"), "");
  const again = await postJson(base, "/api/drafts/new", {
    title: "Let's not forget what code review is for",
  });
  assert.match((await again.json()).files[draftsDir], /-2\.md$/);
  const blank = await postJson(base, "/api/drafts/new", { title: "  " });
  assert.equal(blank.status, 400);
});

test("trashing a draft moves it to the trash folder without overwriting", async (t) => {
  const draftsDir = tempDir("drafts");
  const trashDir = tempDir("trash");
  writeFileSync(path.join(trashDir, "post.md"), "older");
  const post = path.join(draftsDir, "post.md");
  writeFileSync(post, "bye");
  const app = createApp({ draftsDir, trashDir, stateDir: tempDir("state") });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await postJson(base, "/api/drafts/trash", { path: post });
  assert.equal(res.status, 200);
  const { trashed } = await res.json();
  assert.equal(trashed, path.join(trashDir, "post 2.md"));
  assert.equal(existsSync(post), false);
  assert.equal(await readFile(trashed, "utf8"), "bye");
  assert.equal(await readFile(path.join(trashDir, "post.md"), "utf8"), "older");
  const again = await postJson(base, "/api/drafts/trash", { path: post });
  assert.equal(again.status, 404);
});

test("reveal only opens drafts inside your folders", async (t) => {
  const draftsDir = tempDir("drafts");
  const post = path.join(draftsDir, "post.md");
  writeFileSync(post, "hi");
  const revealed = [];
  const app = createApp({
    draftsDir,
    stateDir: tempDir("state"),
    reveal: (file) => revealed.push(file),
  });
  t.after(() => app.close());
  const base = await listen(app);
  assert.equal(
    (await postJson(base, "/api/drafts/reveal", { path: post })).status,
    200,
  );
  assert.equal(
    (await postJson(base, "/api/drafts/reveal", { path: "/etc/hosts.md" }))
      .status,
    404,
  );
  assert.deepEqual(revealed, [post]);
});

test("an idea reads with its body and research docs, and can be edited like a draft", async (t) => {
  const ideasDir = tempDir("ideas");
  mkdirSync(path.join(ideasDir, "research"));
  const file = path.join(ideasDir, "vice-city.md");
  writeFileSync(
    file,
    "---\nstage: outline\ncreated: 2026-11-15\n---\n\n# Vice City\n\nthesis\n",
  );
  writeFileSync(
    path.join(ideasDir, "research", "vice-city.md"),
    "# Vice City: research\n\n## Executive summary\n\nyes\n",
  );
  writeFileSync(
    path.join(ideasDir, "research", "vice-city-extra.md"),
    "# Extra\n",
  );
  writeFileSync(path.join(ideasDir, "research", "vice.md"), "# Not mine\n");
  const app = createApp({ stateDir: tempDir("state"), ideasDir });
  t.after(() => app.close());
  const base = await listen(app);
  const [listed] = await (await fetch(`${base}/api/ideas`)).json();
  assert.equal(listed.research, true);
  const idea = await (await fetch(`${base}/api/ideas/vice-city`)).json();
  assert.equal(idea.title, "Vice City");
  assert.equal(idea.stage, "outline");
  assert.equal(idea.file, file);
  assert.equal(idea.body, "\n# Vice City\n\nthesis\n");
  assert.deepEqual(
    idea.research.map((r) => [r.id, r.title]),
    [
      ["vice-city", "Vice City"],
      ["vice-city-extra", "Extra"],
    ],
  );
  assert.equal((await fetch(`${base}/api/ideas/nope`)).status, 404);
  assert.equal((await fetch(`${base}/api/ideas/..%2Fx`)).status, 404);
  const opened = await (
    await fetch(`${base}/api/drafts/file?path=${encodeURIComponent(file)}`)
  ).json();
  assert.equal(opened.path, file);
  assert.equal(opened.title, "Vice City");
  const saved = await (
    await postJson(base, "/api/save", {
      title: "Vice City",
      content: "edited",
      files: { [ideasDir]: file },
    })
  ).json();
  assert.equal(saved.file, file);
  assert.equal(await readFile(file, "utf8"), "edited");
});

test("ideas are markdown files that can be added, listed, and archived", async (t) => {
  const ideasDir = tempDir("ideas");
  writeFileSync(
    path.join(ideasDir, "timing-luck.md"),
    "---\nstage: developed\ncreated: 2026-01-01\n---\n\n# Timing Luck\n\nnotes\n",
  );
  const app = createApp({ stateDir: tempDir("state"), ideasDir });
  t.after(() => app.close());
  const base = await listen(app);
  const add = (title) =>
    fetch(`${base}/api/ideas`, {
      method: "POST",
      body: JSON.stringify({ title }),
    });
  assert.equal((await add("   ")).status, 400);
  const added = await (await add(" On Gardening ")).json();
  assert.equal(added.id, "on-gardening");
  assert.match(
    await readFile(path.join(ideasDir, "on-gardening.md"), "utf8"),
    /# On Gardening\n$/,
  );
  const list = await (await fetch(`${base}/api/ideas`)).json();
  assert.deepEqual(
    list.map(({ title, stage }) => [title, stage]),
    [
      ["On Gardening", "new idea"],
      ["Timing Luck", "developed"],
    ],
  );
  const del = await fetch(`${base}/api/ideas/on-gardening`, {
    method: "DELETE",
  });
  assert.equal(del.status, 200);
  assert.ok(existsSync(path.join(ideasDir, "archive", "on-gardening.md")));
  const missing = await fetch(`${base}/api/ideas/on-gardening`, {
    method: "DELETE",
  });
  assert.equal(missing.status, 404);
  const escape = await fetch(`${base}/api/ideas/..%2Fsecret`, {
    method: "DELETE",
  });
  assert.equal(escape.status, 404);
});

function fakeFetch(handler) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  return { impl, calls };
}

test("chat without an api key explains how to configure it", async (t) => {
  const app = createApp({ env: {}, stateDir: tempDir("state") });
  t.after(() => app.close());
  const base = await listen(app);
  const status = await (await fetch(`${base}/api/status`)).json();
  assert.equal(status.ai.configured, false);
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    body: JSON.stringify({
      model: "a/b",
      messages: [{ role: "user", content: "hi" }],
    }),
  });
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /OPENROUTER_API_KEY/);
});

test("chat validates the request", async (t) => {
  const app = createApp({
    env: { OPENROUTER_API_KEY: "k" },
    stateDir: tempDir("state"),
  });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    body: JSON.stringify({ model: "a/b", messages: [{ role: "x" }] }),
  });
  assert.equal(res.status, 400);
});

test("chat streams the openrouter response through", async (t) => {
  const stream =
    'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n';
  const { impl, calls } = fakeFetch(
    () => new Response(stream, { status: 200 }),
  );
  const app = createApp({
    env: { OPENROUTER_API_KEY: "secret" },
    stateDir: tempDir("state"),
    fetchImpl: impl,
  });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    body: JSON.stringify({
      model: "a/b",
      messages: [{ role: "user", content: "hello" }],
    }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/event-stream");
  assert.equal(await res.text(), stream);
  assert.equal(calls[0].init.headers.authorization, "Bearer secret");
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.model, "a/b");
  assert.equal(sent.stream, true);
});

test("chat logs token usage and cost per task", async (t) => {
  const stream = [
    'data: {"choices":[{"delta":{"content":"hi"}}]}',
    'data: {"choices":[],"usage":{"prompt_tokens":1200,"completion_tokens":300,"cost":0.0123}}',
    "data: [DONE]",
    "",
  ].join("\n\n");
  const { impl, calls } = fakeFetch(
    () => new Response(stream, { status: 200 }),
  );
  const app = createApp({
    env: { OPENROUTER_API_KEY: "secret" },
    stateDir: tempDir("state"),
    fetchImpl: impl,
  });
  t.after(() => app.close());
  const base = await listen(app);
  for (const task of ["proofread", "made-up"]) {
    const res = await fetch(`${base}/api/chat`, {
      method: "POST",
      body: JSON.stringify({
        model: "a/b",
        task,
        messages: [{ role: "user", content: "hello" }],
      }),
    });
    await res.text();
  }
  assert.deepEqual(JSON.parse(calls[0].init.body).usage, { include: true });
  assert.equal(JSON.parse(calls[0].init.body).task, undefined);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const usage = await (await fetch(`${base}/api/usage`)).json();
  assert.equal(usage.today.calls, 2);
  assert.equal(usage.today.input, 2400);
  assert.ok(Math.abs(usage.month.cost - 0.0246) < 1e-9);
  assert.deepEqual(usage.tasks.map((r) => [r.task, r.model, r.calls]).sort(), [
    ["chat", "a/b", 1],
    ["proofread", "a/b", 1],
  ]);
  assert.equal(usage.recent[0].task, "chat");
  assert.match(usage.file, /usage\.jsonl$/);
});

test("chat surfaces openrouter errors", async (t) => {
  const { impl } = fakeFetch(
    () =>
      new Response(JSON.stringify({ error: { message: "no such model" } }), {
        status: 404,
      }),
  );
  const app = createApp({
    env: { OPENROUTER_API_KEY: "secret" },
    stateDir: tempDir("state"),
    fetchImpl: impl,
  });
  t.after(() => app.close());
  const base = await listen(app);
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    body: JSON.stringify({
      model: "nope/nope",
      messages: [{ role: "user", content: "hello" }],
    }),
  });
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, "no such model");
});

test("models are listed newest first without batch variants", async (t) => {
  const { impl, calls } = fakeFetch(() =>
    Response.json({
      data: [
        { id: "a/old", name: "Old", created: 1 },
        { id: "a/new", name: "New", created: 2 },
        { id: "a/new:batch", name: "New batch", created: 2 },
      ],
    }),
  );
  const app = createApp({ stateDir: tempDir("state"), fetchImpl: impl });
  t.after(() => app.close());
  const base = await listen(app);
  const first = await (await fetch(`${base}/api/models`)).json();
  assert.deepEqual(
    first.map((m) => m.id),
    ["a/new", "a/old"],
  );
  await fetch(`${base}/api/models`);
  assert.equal(calls.length, 1);
});

test("link previews are fetched once and cached", async (t) => {
  const { impl, calls } = fakeFetch(
    async () =>
      new Response('<meta property="og:title" content="Hello">', {
        headers: { "content-type": "text/html" },
      }),
  );
  const app = createApp({ stateDir: tempDir("state"), fetchImpl: impl });
  t.after(() => app.close());
  const base = await listen(app);
  const url = encodeURIComponent("https://example.com/post");
  const first = await (
    await fetch(`${base}/api/link-preview?url=${url}`)
  ).json();
  assert.equal(first.title, "Hello");
  await fetch(`${base}/api/link-preview?url=${url}`);
  assert.equal(calls.length, 1);
  const bad = await fetch(`${base}/api/link-preview?url=file%3A%2F%2F%2Fx`);
  assert.equal(bad.status, 400);
});

test("published posts sync from the substack feed into markdown files", async (t) => {
  const publishedDir = tempDir("published");
  const { impl, calls } = fakeFetch(
    async () =>
      new Response(
        "<rss><item><title>Hello</title><link>https://a.substack.com/p/hello</link><pubDate>Tue, 03 Nov 2026 12:00:00 GMT</pubDate><content:encoded><![CDATA[<p>Hi there.</p>]]></content:encoded></item></rss>",
      ),
  );
  const app = createApp({
    stateDir: tempDir("state"),
    publishedDir,
    fetchImpl: impl,
    env: { KEYSTROKE_SUBSTACK: "a.substack.com" },
  });
  t.after(() => app.close());
  const base = await listen(app);
  const status = await (await fetch(`${base}/api/status`)).json();
  assert.deepEqual(status.substack, {
    configured: true,
    publication: "a.substack.com",
  });
  const synced = await (
    await fetch(`${base}/api/published/sync`, { method: "POST", body: "{}" })
  ).json();
  assert.equal(calls[0].url, "https://a.substack.com/feed");
  assert.deepEqual(synced, {
    posts: [
      {
        id: "2026-11-03-hello",
        source: "substack",
        title: "Hello",
        subtitle: "",
        url: "https://a.substack.com/p/hello",
        date: "2026-11-03",
        content: "Hi there.",
        digest: "",
        sources: [],
      },
    ],
    profile: "",
    pending: 2,
    digesting: false,
    error: "",
    ai: false,
  });
  assert.match(
    await readFile(path.join(publishedDir, "2026-11-03-hello.md"), "utf8"),
    /^---\ntitle: Hello\n/,
  );
});

test("published posts are digested in the background when a key is set", async (t) => {
  const publishedDir = tempDir("published");
  const { impl, calls } = fakeFetch(async (url, init) => {
    if (url.endsWith("/feed")) {
      return new Response(
        "<rss><item><title>Hello</title><link>https://a.substack.com/p/hello</link><pubDate>Tue, 03 Nov 2026 12:00:00 GMT</pubDate><content:encoded><![CDATA[<p>Hi there.</p>]]></content:encoded></item></rss>",
      );
    }
    const { messages } = JSON.parse(init.body);
    return Response.json({
      choices: [{ message: { content: `card ${messages.length}` } }],
    });
  });
  const app = createApp({
    stateDir: tempDir("state"),
    publishedDir,
    fetchImpl: impl,
    env: {
      KEYSTROKE_SUBSTACK: "a.substack.com",
      OPENROUTER_API_KEY: "test-key",
      KEYSTROKE_DIGEST_MODEL: "cheap/model",
    },
  });
  t.after(() => app.close());
  const base = await listen(app);
  const synced = await (
    await fetch(`${base}/api/published/sync`, { method: "POST", body: "{}" })
  ).json();
  assert.equal(synced.digesting, true);
  let state = synced;
  for (let i = 0; i < 50 && state.pending; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    state = await (await fetch(`${base}/api/published`)).json();
  }
  assert.equal(state.pending, 0);
  assert.equal(state.posts[0].digest, "card 2");
  assert.equal(state.profile, "card 2");
  const models = calls
    .filter((c) => c.url.endsWith("/chat/completions"))
    .map((c) => JSON.parse(c.init.body).model);
  assert.deepEqual(models, ["cheap/model", "cheap/model"]);
});

test("seo description is written by the seo task model", async (t) => {
  const { impl, calls } = fakeFetch(async () =>
    Response.json({
      choices: [{ message: { content: '"Why I build my own agents."' } }],
    }),
  );
  const app = createApp({
    stateDir: tempDir("state"),
    fetchImpl: impl,
    env: { OPENROUTER_API_KEY: "test-key" },
  });
  t.after(() => app.close());
  const base = await listen(app);
  const empty = await postJson(base, "/api/seo", { body: " " });
  assert.equal(empty.status, 400);
  const response = await postJson(base, "/api/seo", {
    title: "Not yet",
    body: "A sidewalk panel was sinking.",
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.description, "Why I build my own agents.");
  const sent = JSON.parse(calls.at(-1).init.body);
  assert.equal(sent.model, "anthropic/claude-haiku-5.5");
  assert.match(sent.messages[1].content, /Title: Not yet/);
});

test("seo description needs an openrouter key", async (t) => {
  const app = createApp({ stateDir: tempDir("state"), env: {} });
  t.after(() => app.close());
  const base = await listen(app);
  const response = await postJson(base, "/api/seo", { body: "words" });
  assert.equal(response.status, 503);
});
