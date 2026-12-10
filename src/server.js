import http from "node:http";
import { execFile } from "node:child_process";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  hooksStatus,
  parseHookArgs,
  resolveHookPaths,
  runHooks,
  writeDraft,
} from "./hook.js";
import {
  createDraft,
  draftTitle,
  existingDraft,
  insideDir,
  listDrafts,
  readDraftFile,
  renameDraft,
  resolveDraftsDir,
  resolveTrashDir,
  saveDraft,
  trashDraft,
} from "./drafts.js";
import { createIdeas, resolveIdeasDir } from "./ideas.js";
import { createUsage } from "./usage.js";
import { createBlog, mergeCorpus, resolveBlogDirs } from "./blog.js";
import { createLinkPreviews, validPreviewUrl } from "./links.js";
import { createSubstack, resolvePublishedDir } from "./substack.js";
import { createDigests } from "./digest.js";
import { createOpenRouter, validateChat } from "./openrouter.js";
import { createStore, expandHome, resolveStateDir } from "./store.js";
import { cleanSeo, seoMessages } from "./seo.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const VERSION = JSON.parse(
  readFileSync(path.join(__dirname, "..", "package.json"), "utf8"),
).version;
const MAX_BODY_BYTES = 5 * 1024 * 1024;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function readJsonBody(req, res) {
  try {
    const body = JSON.parse(await readBody(req));
    if (body && typeof body === "object") return body;
  } catch {}
  sendJson(res, 400, { error: "invalid json body" });
  return null;
}

function openFiles(body, destinations) {
  const candidates = [
    ...(body.files && typeof body.files === "object"
      ? Object.values(body.files)
      : []),
    body.file,
  ];
  return [
    ...new Set(
      candidates
        .filter((file) => typeof file === "string" && file.endsWith(".md"))
        .map((file) => path.resolve(file))
        .filter((file) => destinations.some((d) => insideDir(file, d.path))),
    ),
  ];
}

function serveStatic(res, publicDir, urlPath) {
  const relative = urlPath === "/" ? "index.html" : urlPath.slice(1);
  const filePath = path.resolve(publicDir, relative);
  if (filePath !== publicDir && !filePath.startsWith(publicDir + path.sep)) {
    sendJson(res, 404, { error: "not found" });
    return;
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    sendJson(res, 404, { error: "not found" });
    return;
  }
  res.writeHead(200, {
    "content-type":
      MIME_TYPES[path.extname(filePath)] || "application/octet-stream",
  });
  createReadStream(filePath).pipe(res);
}

const TASKS = ["draft", "passage", "proofread"];

export function createApp({
  hookPaths,
  publicDir = PUBLIC_DIR,
  env = process.env,
  draftsDir = resolveDraftsDir(env),
  stateDir = resolveStateDir(env),
  ideasDir = resolveIdeasDir(env),
  publishedDir = resolvePublishedDir(env),
  trashDir = resolveTrashDir(env),
  reveal = revealInFinder,
  fetchImpl = fetch,
} = {}) {
  const resolvedPublicDir = path.resolve(publicDir);
  const store = createStore({ dir: stateDir, defaultDraftsDir: draftsDir });
  const ideas = createIdeas({ dir: ideasDir });
  const links = createLinkPreviews({ fetchImpl });
  const substack = createSubstack({
    dir: publishedDir,
    publication: env.KEYSTROKE_SUBSTACK,
    fetchImpl,
  });
  const blog = createBlog({
    dirs: resolveBlogDirs(env),
    baseUrl: env.KEYSTROKE_BLOG_URL,
  });
  const usage = createUsage({ file: path.join(stateDir, "usage.jsonl") });
  const openrouter = createOpenRouter({
    apiKey: env.OPENROUTER_API_KEY,
    fetchImpl,
    onUsage: usage.record,
  });
  const digests = createDigests({
    dir: publishedDir,
    complete: openrouter.complete,
    model: async () =>
      env.KEYSTROKE_DIGEST_MODEL || (await store.config()).taskModels.digest,
  });

  async function published({ retry = false } = {}) {
    const posts = mergeCorpus(await substack.list(), await blog.list());
    const summary = await digests.attach(posts);
    if (summary.pending && openrouter.configured && (retry || !digests.error)) {
      digests.refresh(posts);
    }
    return {
      ...summary,
      digesting: digests.running,
      error: digests.error,
      ai: openrouter.configured,
    };
  }

  const writable = (destinations) => [...destinations, { path: ideasDir }];

  const markedDir = path.join(__dirname, "..", "node_modules", "marked", "lib");

  return http.createServer(async (req, res) => {
    const urlPath = decodeURIComponent(
      new URL(req.url, "http://localhost").pathname,
    );
    const hooks = hookPaths || resolveHookPaths(env);

    if (req.method === "GET" && urlPath === "/api/status") {
      const config = await store.config();
      sendJson(res, 200, {
        version: VERSION,
        hook: hooksStatus(hooks),
        draftsDir: config.destinations.find((d) => d.enabled).path,
        home: homedir(),
        ai: { configured: openrouter.configured },
        substack: {
          configured: substack.configured,
          publication: substack.publication,
        },
        blog: { configured: blog.configured },
      });
      return;
    }

    if (req.method === "GET" && urlPath === "/api/config") {
      sendJson(res, 200, await store.config());
      return;
    }

    if (req.method === "PUT" && urlPath === "/api/config") {
      const body = await readJsonBody(req, res);
      if (!body) return;
      const patch = {};
      if (body.destinations !== undefined) {
        if (!Array.isArray(body.destinations)) {
          sendJson(res, 400, { error: "destinations must be a list" });
          return;
        }
        const relative = body.destinations.find(
          (d) =>
            typeof d?.path !== "string" ||
            !path.isAbsolute(expandHome(d.path.trim())),
        );
        if (relative) {
          sendJson(res, 400, {
            error: "folders must be absolute paths (or start with ~/)",
          });
          return;
        }
        patch.destinations = body.destinations;
      }
      if (body.models !== undefined) {
        if (!Array.isArray(body.models)) {
          sendJson(res, 400, { error: "models must be a list" });
          return;
        }
        patch.models = body.models;
      }
      if (body.taskModels !== undefined) {
        if (
          typeof body.taskModels !== "object" ||
          Array.isArray(body.taskModels)
        ) {
          sendJson(res, 400, { error: "taskModels must be an object" });
          return;
        }
        patch.taskModels = body.taskModels;
      }
      sendJson(res, 200, await store.updateConfig(patch));
      return;
    }

    if (req.method === "POST" && urlPath === "/api/chat") {
      const body = await readJsonBody(req, res);
      if (!body) return;
      const invalid = validateChat(body);
      if (invalid) {
        sendJson(res, 400, { error: invalid });
        return;
      }
      const controller = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) controller.abort();
      });
      const task = TASKS.includes(body.task) ? body.task : "chat";
      const failure = await openrouter.streamChat(
        { ...body, task },
        res,
        controller.signal,
      );
      if (failure) sendJson(res, failure.status, { error: failure.error });
      return;
    }

    if (req.method === "POST" && urlPath === "/api/seo") {
      const body = await readJsonBody(req, res);
      if (!body) return;
      if (typeof body.body !== "string" || !body.body.trim()) {
        sendJson(res, 400, { error: "write something first" });
        return;
      }
      if (!openrouter.configured) {
        sendJson(res, 503, {
          error: "set OPENROUTER_API_KEY in .env and restart keystroke",
        });
        return;
      }
      const model = (await store.config()).taskModels.seo;
      try {
        const text = await openrouter.complete({
          model,
          task: "seo",
          messages: seoMessages(body),
        });
        sendJson(res, 200, { description: cleanSeo(text), model });
      } catch (error) {
        sendJson(res, 502, { error: error.message });
      }
      return;
    }

    if (req.method === "GET" && urlPath === "/api/usage") {
      sendJson(res, 200, { ...(await usage.summary()), file: usage.file });
      return;
    }

    if (req.method === "GET" && urlPath === "/api/models") {
      try {
        sendJson(res, 200, await openrouter.models());
      } catch (error) {
        sendJson(res, 502, { error: error.message });
      }
      return;
    }

    if (req.method === "GET" && urlPath === "/api/link-preview") {
      const target = validPreviewUrl(
        new URL(req.url, "http://localhost").searchParams.get("url") || "",
      );
      if (!target) {
        sendJson(res, 400, { error: "an http(s) url is required" });
        return;
      }
      try {
        sendJson(res, 200, await links.preview(target));
      } catch (error) {
        sendJson(res, 502, { error: error.message });
      }
      return;
    }

    if (req.method === "GET" && urlPath === "/api/published") {
      sendJson(res, 200, await published());
      return;
    }

    if (req.method === "POST" && urlPath === "/api/published/sync") {
      try {
        if (substack.configured) await substack.sync();
        sendJson(res, 200, await published({ retry: true }));
      } catch (error) {
        sendJson(res, 502, { error: error.message });
      }
      return;
    }

    if (req.method === "GET" && urlPath === "/api/ideas") {
      sendJson(res, 200, await ideas.list());
      return;
    }

    if (req.method === "POST" && urlPath === "/api/ideas") {
      const body = await readJsonBody(req, res);
      if (!body) return;
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (!title) {
        sendJson(res, 400, { error: "title is required" });
        return;
      }
      sendJson(res, 201, await ideas.add(title));
      return;
    }

    if (req.method === "GET" && urlPath.startsWith("/api/ideas/")) {
      const idea = await ideas.read(urlPath.slice("/api/ideas/".length));
      sendJson(res, idea ? 200 : 404, idea ?? { error: "not found" });
      return;
    }

    if (req.method === "DELETE" && urlPath.startsWith("/api/ideas/")) {
      const removed = await ideas.archive(urlPath.slice("/api/ideas/".length));
      sendJson(res, removed ? 200 : 404, removed ? {} : { error: "not found" });
      return;
    }

    if (req.method === "GET" && urlPath === "/api/drafts") {
      sendJson(res, 200, await listDrafts((await store.config()).destinations));
      return;
    }

    if (req.method === "GET" && urlPath === "/api/drafts/file") {
      const file =
        new URL(req.url, "http://localhost").searchParams.get("path") || "";
      const content = await readDraftFile(
        file,
        writable((await store.config()).destinations),
      );
      if (content === null) {
        sendJson(res, 404, { error: "not a draft in your folders" });
        return;
      }
      sendJson(res, 200, {
        path: path.resolve(file),
        title: draftTitle(path.basename(file), content),
        content,
      });
      return;
    }

    if (req.method === "POST" && urlPath === "/api/drafts/new") {
      const body = await readJsonBody(req, res);
      if (!body) return;
      const result = await createDraft({
        title: body.title,
        dirs: (await store.config()).destinations
          .filter((d) => d.enabled)
          .map((d) => d.path),
      });
      sendJson(res, result.status || 200, result);
      return;
    }

    if (req.method === "POST" && urlPath === "/api/drafts/rename") {
      const body = await readJsonBody(req, res);
      if (!body) return;
      const result = await renameDraft({
        file: body.path,
        name: body.name,
        dirs: (await store.config()).destinations.map((d) => d.path),
      });
      sendJson(res, result.status || 200, result);
      return;
    }

    if (req.method === "POST" && urlPath === "/api/drafts/trash") {
      const body = await readJsonBody(req, res);
      if (!body) return;
      const result = await trashDraft({
        file: body.path,
        dirs: (await store.config()).destinations.map((d) => d.path),
        trashDir,
      });
      sendJson(res, result.status || 200, result);
      return;
    }

    if (req.method === "POST" && urlPath === "/api/drafts/reveal") {
      const body = await readJsonBody(req, res);
      if (!body) return;
      const dirs = (await store.config()).destinations.map((d) => d.path);
      const resolved =
        typeof body.path === "string" ? path.resolve(body.path) : "";
      const folder =
        resolved &&
        existsSync(resolved) &&
        statSync(resolved).isDirectory() &&
        dirs.some(
          (dir) => resolved === path.resolve(dir) || insideDir(resolved, dir),
        );
      const file = folder ? resolved : existingDraft(body.path, dirs);
      if (!file) {
        sendJson(res, 404, { error: "not a draft in your folders" });
        return;
      }
      reveal(file);
      sendJson(res, 200, { path: file });
      return;
    }

    if (req.method === "POST" && urlPath === "/api/save") {
      const body = await readJsonBody(req, res);
      if (!body) return;
      if (typeof body.content !== "string") {
        sendJson(res, 400, { error: "content is required" });
        return;
      }
      const config = await store.config();
      const targets = config.destinations.filter((d) => d.enabled);
      const editable = writable(config.destinations);
      const open = openFiles(body, editable);
      const writes = open.length
        ? open.map((file) => ({
            dir: editable.find((d) => insideDir(file, d.path)).path,
            file,
          }))
        : targets.map(({ path: dir }) => ({ dir }));
      const files = {};
      try {
        for (const { dir, file } of writes) {
          files[dir] = await saveDraft({
            dir,
            title: body.title,
            content: body.content,
            file,
          });
        }
      } catch (error) {
        sendJson(res, 500, { error: error.message, files });
        return;
      }
      sendJson(res, 200, { file: Object.values(files)[0], files });
      return;
    }

    if (req.method === "POST" && urlPath === "/api/submit") {
      const status = hooksStatus(hooks);
      if (!status.configured) {
        const broken = status.hooks.filter((h) => !h.configured);
        sendJson(res, 409, {
          error: `hook not configured: ${broken.map((h) => `${h.path} (${h.reason})`).join(", ")}`,
        });
        return;
      }
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        sendJson(res, 400, { error: "invalid json body" });
        return;
      }
      const { title, content, durationMinutes } = body;
      if (typeof content !== "string" || content.trim() === "") {
        sendJson(res, 400, { error: "content is required" });
        return;
      }
      const filePath = await writeDraft({ title, content });
      const result = await runHooks(hooks, filePath, {
        title,
        durationMinutes,
        env,
      });
      sendJson(res, 200, { file: filePath, ...result });
      return;
    }

    if (req.method === "GET" && urlPath === "/vendor/marked.esm.js") {
      serveStatic(res, markedDir, "/marked.esm.js");
      return;
    }

    if (req.method === "GET") {
      serveStatic(res, resolvedPublicDir, urlPath);
      return;
    }

    sendJson(res, 405, { error: "method not allowed" });
  });
}

function revealInFinder(file) {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", ["-R", file]]
      : ["xdg-open", [path.dirname(file)]];
  const child = execFile(command, args, () => {});
  child.on("error", () => {});
  child.unref();
}

export function browserOpener(platform, url) {
  if (platform === "darwin") return { command: "open", args: [url] };
  if (platform === "win32")
    return { command: "cmd", args: ["/c", "start", "", url] };
  return { command: "xdg-open", args: [url] };
}

function openBrowser(url) {
  const { command, args } = browserOpener(process.platform, url);
  const child = execFile(command, args, () => {});
  child.on("error", () => {});
  child.unref();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const envFile = path.join(__dirname, "..", ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const hookArgs = parseHookArgs(process.argv.slice(2));
  const env = { ...process.env, ...hookArgs };
  const port = Number(process.env.PORT) || 7777;
  const status = hooksStatus(resolveHookPaths(env));
  const url = `http://localhost:${port}`;
  createApp({ env }).listen(port, () => {
    console.log(`keystroke v${VERSION} on ${url}`);
    for (const hook of status.hooks) {
      console.log(
        hook.configured
          ? `hook: ${hook.path}`
          : `hook not configured (${hook.reason}): ${hook.path}`,
      );
    }
    for (const [name, value] of Object.entries(hookArgs)) {
      console.log(`hook arg: ${name}=${value}`);
    }
    if (!status.configured) {
      console.log(
        "create the executable, set KEYSTROKE_HOOK (colon-separated for multiple), or run `make demo` to try the bundled word-count hook",
      );
    }
    if (process.env.KEYSTROKE_OPEN !== "0") {
      openBrowser(url);
    }
  });
}
