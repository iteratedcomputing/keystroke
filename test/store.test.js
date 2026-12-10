import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import {
  DEFAULT_MODELS,
  DEFAULT_TASK_MODELS,
  createStore,
  normalizeConfig,
  resolveStateDir,
} from "../src/store.js";

test("state dir honors the env override and the platform default", () => {
  assert.equal(resolveStateDir({ KEYSTROKE_STATE_DIR: "/x/y" }), "/x/y");
  assert.equal(
    resolveStateDir({}, "darwin"),
    path.join(homedir(), "Library", "Application Support", "keystroke"),
  );
  assert.equal(
    resolveStateDir({ XDG_CONFIG_HOME: "/cfg" }, "linux"),
    "/cfg/keystroke",
  );
});

test("normalize expands home, drops relative and duplicate folders", () => {
  const config = normalizeConfig(
    {
      destinations: [
        { path: "~/notes", enabled: false },
        { path: "relative" },
        { path: path.join(homedir(), "notes") },
        { path: "/tmp/a" },
      ],
      models: [" a/b ", "a/b", ""],
    },
    "/default",
  );
  assert.deepEqual(config.destinations, [
    { path: path.join(homedir(), "notes"), enabled: false },
    { path: "/tmp/a", enabled: true },
  ]);
  assert.deepEqual(config.models, ["a/b"]);
});

test("normalize falls back to the default folder and models", () => {
  const config = normalizeConfig({}, "/default");
  assert.deepEqual(config.destinations, [{ path: "/default", enabled: true }]);
  assert.deepEqual(config.models, DEFAULT_MODELS);
});

test("normalize keeps at least one folder enabled", () => {
  const config = normalizeConfig(
    { destinations: [{ path: "/a", enabled: false }] },
    "/default",
  );
  assert.equal(config.destinations[0].enabled, true);
});

test("store persists config updates", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "keystroke-store-"));
  const store = createStore({ dir, defaultDraftsDir: "/default" });
  await store.updateConfig({ models: ["x/y"] });
  const reread = createStore({ dir, defaultDraftsDir: "/default" });
  assert.deepEqual((await reread.config()).models, ["x/y"]);
});

test("cheap tasks get their own models, set one at a time", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "keystroke-store-"));
  const store = createStore({ dir, defaultDraftsDir: "/default" });
  assert.deepEqual((await store.config()).taskModels, DEFAULT_TASK_MODELS);
  await store.updateConfig({ taskModels: { proofread: " x/fast " } });
  await store.updateConfig({ taskModels: { digest: "", bogus: "y/z" } });
  assert.deepEqual((await store.config()).taskModels, {
    ...DEFAULT_TASK_MODELS,
    proofread: "x/fast",
  });
});
