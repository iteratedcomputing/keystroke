import { existsSync } from "node:fs";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { slugify } from "./hook.js";

const REPO_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export function resolveIdeasDir(env = process.env) {
  return path.resolve(env.KEYSTROKE_IDEAS_DIR || path.join(REPO_DIR, "ideas"));
}

export function parseIdea(id, source) {
  const meta = {};
  let body = source;
  const front = source.match(/^---\n([\s\S]*?)\n---\n?/);
  if (front) {
    body = source.slice(front[0].length);
    for (const line of front[1].split("\n")) {
      const pair = line.match(/^(\w+):\s*(.*)$/);
      if (pair) meta[pair[1]] = pair[2].trim();
    }
  }
  const heading = body.match(/^#\s+(.+)$/m);
  return {
    id,
    title: heading ? heading[1].trim() : id.replace(/-/g, " "),
    stage: meta.stage || "",
    created: meta.created || "",
  };
}

export function createIdeas({ dir }) {
  function fileFor(id) {
    return ID_PATTERN.test(id) ? path.join(dir, `${id}.md`) : null;
  }

  function researchFile(id) {
    return path.join(dir, "research", `${id}.md`);
  }

  async function research(id) {
    let names;
    try {
      names = await readdir(path.join(dir, "research"));
    } catch {
      return [];
    }
    const mine = names
      .filter(
        (name) =>
          name === `${id}.md` ||
          (name.startsWith(`${id}-`) && name.endsWith(".md")),
      )
      .sort((a, b) =>
        a === `${id}.md` ? -1 : b === `${id}.md` ? 1 : a.localeCompare(b),
      );
    return Promise.all(
      mine.map(async (name) => {
        const file = path.join(dir, "research", name);
        const content = await readFile(file, "utf8");
        const heading = content.match(/^#\s+(.+)$/m);
        return {
          id: name.slice(0, -3),
          file,
          title: heading
            ? heading[1].replace(/:\s*research$/i, "").trim()
            : name.slice(0, -3),
          content,
        };
      }),
    );
  }

  async function list() {
    let names;
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const ideas = await Promise.all(
      names
        .filter((name) => name.endsWith(".md"))
        .map(async (name) => {
          const file = path.join(dir, name);
          const idea = parseIdea(
            name.slice(0, -3),
            await readFile(file, "utf8"),
          );
          idea.created ||= (await stat(file)).mtime.toISOString();
          idea.research = existsSync(researchFile(idea.id));
          return idea;
        }),
    );
    return ideas.sort(
      (a, b) => b.created.localeCompare(a.created) || a.id.localeCompare(b.id),
    );
  }

  return {
    dir,
    list,
    async read(id) {
      const file = fileFor(id);
      if (!file || !existsSync(file)) return null;
      const source = await readFile(file, "utf8");
      return {
        ...parseIdea(id, source),
        file,
        body: source.replace(/^---\n[\s\S]*?\n---\n?/, ""),
        research: await research(id),
      };
    },
    async add(title) {
      await mkdir(dir, { recursive: true });
      const base = slugify(title);
      let id = base;
      for (let n = 2; existsSync(path.join(dir, `${id}.md`)); n++) {
        id = `${base}-${n}`;
      }
      const created = new Date().toISOString().slice(0, 10);
      await writeFile(
        path.join(dir, `${id}.md`),
        `---\nstage: new idea\ncreated: ${created}\n---\n\n# ${title}\n`,
      );
      return { id, title, stage: "new idea", created };
    },
    async archive(id) {
      const file = fileFor(id);
      if (!file || !existsSync(file)) return false;
      const archiveDir = path.join(dir, "archive");
      await mkdir(archiveDir, { recursive: true });
      let target = path.join(archiveDir, `${id}.md`);
      for (let n = 2; existsSync(target); n++) {
        target = path.join(archiveDir, `${id}-${n}.md`);
      }
      await rename(file, target);
      return true;
    },
  };
}
