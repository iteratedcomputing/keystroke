import { Marked } from "/vendor/marked.esm.js";
import { api } from "./api.js";
import { escapeHtml } from "./markdown.js";
import { slugify, splitSections } from "./sections.js";

const $ = (id) => document.getElementById(id);
const OUTLINE = /^(outline|possible structure|possible shape|structure)\b/i;
const RESEARCH_LINK = /^research( doc)?$/i;
const SUMMARY = /^executive summary$/i;

let idea = null;
let tab = "overview";
let doc = 0;
let handlers = {};
let seen = new Map();
let docked = false;
const DOCK_KEY = "keystroke.dockedIdea";

function remember(id) {
  try {
    if (id) localStorage.setItem(DOCK_KEY, JSON.stringify({ id, tab, doc }));
    else localStorage.removeItem(DOCK_KEY);
  } catch {}
}

function recall() {
  let saved = null;
  try {
    saved = localStorage.getItem(DOCK_KEY);
  } catch {}
  if (!saved) return null;
  try {
    const parsed = JSON.parse(saved);
    if (parsed && typeof parsed.id === "string") return parsed;
  } catch {}
  return { id: saved };
}

function anchorFor(text) {
  const base = slugify(text);
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n ? `${base}-${n}` : base;
}

const marked = new Marked({
  renderer: {
    html(token) {
      return escapeHtml(token.text);
    },
    image(token) {
      return escapeHtml(token.text || "");
    },
    heading({ tokens, depth, text }) {
      const id = anchorFor(text.replace(/[*_`]/g, ""));
      return `<h${depth} id="${escapeHtml(id)}">${this.parser.parseInline(tokens)}</h${depth}>`;
    },
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      if (/^https?:/i.test(href)) {
        return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${text}</a>`;
      }
      if (href.startsWith("#")) {
        return `<a href="${escapeHtml(href)}" data-anchor="${escapeHtml(href.slice(1))}">${text}</a>`;
      }
      if (/\.md(#.*)?$/.test(href)) {
        return `<a href="#" data-doc="${escapeHtml(href)}">${text}</a>`;
      }
      return text;
    },
  },
});

function render(markdown) {
  seen = new Map();
  return marked.parse(markdown || "");
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function card(title, html, extra, wide = false) {
  const box = el("section", `idea-card${wide ? " wide" : ""}`);
  const head = el("h3", "", title);
  if (extra) head.append(extra);
  const body = el("div", "idea-prose");
  body.innerHTML = html;
  box.append(head, body);
  return box;
}

function noteSections() {
  return splitSections(idea.body).sections.filter(
    (s) => !RESEARCH_LINK.test(s.heading),
  );
}

function notesMarkdown() {
  const { intro, sections } = splitSections(idea.body);
  return [
    intro,
    ...sections
      .filter((s) => !RESEARCH_LINK.test(s.heading))
      .map((s) => `## ${s.heading}\n\n${s.body}`),
  ].join("\n\n");
}

function researchSummary() {
  const primary = idea.research[0];
  if (!primary) return null;
  const found = splitSections(primary.content).sections.find((s) =>
    SUMMARY.test(s.heading),
  );
  return found?.body || null;
}

function linkButton(label, onClick) {
  const button = el("button", "subtle idea-link", label);
  button.addEventListener("click", onClick);
  return button;
}

function overview() {
  const pane = el("div", "idea-overview");
  const { intro } = splitSections(idea.body);
  pane.append(
    card(
      "summary",
      intro
        ? render(intro)
        : '<p class="dim">no summary yet. add a paragraph under the title.</p>',
      null,
      true,
    ),
  );
  const left = el("div", "idea-column");
  const right = el("div", "idea-column");
  pane.append(left, right);
  const summary = researchSummary();
  if (summary) {
    right.append(
      card(
        "from the research",
        render(summary),
        linkButton("read it all →", () => show("research")),
      ),
    );
  }
  const sections = noteSections();
  const outline = sections.find((s) => OUTLINE.test(s.heading));
  if (outline) left.append(card(outline.heading, render(outline.body)));
  if (sections.length) {
    const list = el("ol", "idea-sections");
    seen = new Map();
    for (const section of sections) {
      const id = anchorFor(section.heading.replace(/[*_`]/g, ""));
      const item = el("li");
      item.append(
        linkButton(section.heading, () => show("notes", id)),
        el("span", "dim", wordCount(section.body)),
      );
      list.append(item);
    }
    const box = el("section", "idea-card");
    box.append(el("h3", "", outline ? "sections" : "outline"), list);
    left.append(box);
  }
  if (!summary) {
    right.append(
      card(
        "research",
        `<p class="dim">no research yet. put it in research/${escapeHtml(idea.id)}.md next to the idea.</p>`,
      ),
    );
  }
  return pane;
}

function wordCount(text) {
  const n = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return n ? `${n} words` : "empty";
}

function notes() {
  const pane = el("article", "idea-prose idea-doc");
  pane.innerHTML = render(notesMarkdown());
  return pane;
}

function research() {
  const pane = el("div", "idea-research");
  if (!idea.research.length) {
    pane.append(
      el(
        "p",
        "dim",
        `no research yet. put it in research/${idea.id}.md next to the idea.`,
      ),
    );
    return pane;
  }
  if (idea.research.length > 1) {
    const pills = el("div", "idea-pills");
    idea.research.forEach((r, i) => {
      const pill = el("button", `pill${i === doc ? " active" : ""}`, r.title);
      pill.addEventListener("click", () => {
        doc = i;
        show("research");
      });
      pills.append(pill);
    });
    pane.append(pills);
  }
  const article = el("article", "idea-prose idea-doc");
  article.innerHTML = render(
    idea.research[doc].content
      .replace(/^#\s+.+\n/, "")
      .replace(/^Back to the idea:.*\n/m, ""),
  );
  pane.append(article);
  return pane;
}

function header() {
  const head = el("div", "idea-head");
  const titles = el("div", "idea-titles");
  titles.append(el("h1", "", idea.title));
  const meta = el("p", "idea-meta");
  if (idea.stage) meta.append(el("span", "idea-stage", idea.stage));
  if (idea.created) {
    meta.append(
      el(
        "span",
        "",
        new Date(idea.created).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        }),
      ),
    );
  }
  meta.append(
    el(
      "span",
      "",
      idea.research.length
        ? `${idea.research.length} research doc${idea.research.length > 1 ? "s" : ""}`
        : "no research yet",
    ),
  );
  titles.append(meta);
  const actions = el("div", "idea-actions-bar");
  const edit = el("button", "ghost", "edit idea");
  edit.title = "open the idea file in the editor";
  edit.addEventListener("click", () => handlers.onEdit?.(idea.file));
  const write = el("button", "ghost", "write it →");
  write.title = "start a new draft from this idea";
  write.addEventListener("click", () => {
    const current = idea;
    if (current.research.length) tab = "research";
    dock();
    handlers.onWrite?.(current);
  });
  const side = el("button", "ghost", docked ? "expand" : "beside draft");
  side.title = docked
    ? "open the idea full width"
    : "keep the idea open next to the editor";
  side.addEventListener("click", () => (docked ? expand() : dock()));
  const close = el("button", "icon idea-close", "×");
  close.title = docked ? "close the idea panel" : "back to the editor (esc)";
  close.addEventListener("click", () => (docked ? undock() : closeIdea()));
  actions.append(...(docked ? [side, close] : [edit, write, side, close]));
  head.append(titles, actions);
  return head;
}

function tabs() {
  const bar = el("nav", "idea-tabs");
  for (const [name, label] of [
    ["overview", "overview"],
    ["notes", "notes"],
    [
      "research",
      `research${idea.research.length ? ` · ${idea.research.length}` : ""}`,
    ],
  ]) {
    const button = el(
      "button",
      `idea-tab${tab === name ? " active" : ""}`,
      label,
    );
    button.addEventListener("click", () => show(name));
    bar.append(button);
  }
  return bar;
}

function show(name, anchor) {
  tab = name;
  if (docked && idea) remember(idea.id);
  const view = $("idea-view");
  const body = el("div", "idea-body");
  body.append(
    name === "overview" ? overview() : name === "notes" ? notes() : research(),
  );
  view.replaceChildren(header(), tabs(), body);
  if (anchor)
    body.querySelector(`[id="${CSS.escape(anchor)}"]`)?.scrollIntoView();
  else body.scrollTop = 0;
}

function follow(href) {
  const [file, fragment] = href.split("#");
  const name = file.split("/").pop().replace(/\.md$/, "");
  const inResearch = idea.research.findIndex((r) => r.id === name);
  if (file.includes("research/") && inResearch !== -1) {
    doc = inResearch;
    show("research", fragment);
  } else if (name === idea.id) {
    show("notes", fragment);
  } else {
    openIdea(name);
  }
}

async function load(id) {
  try {
    return await api.get(`/api/ideas/${encodeURIComponent(id)}`);
  } catch (error) {
    handlers.onError?.(`couldn't open idea: ${error.message}`);
    return null;
  }
}

export async function openIdea(id, { view = "overview", page = 0 } = {}) {
  const found = await load(id);
  if (!found) return;
  idea = found;
  doc = Math.min(page, Math.max(idea.research.length - 1, 0));
  if (!docked) document.querySelector("main").classList.add("viewing-idea");
  $("idea-view").hidden = false;
  show(view);
}

export async function researchBeside(id) {
  const found = await load(id);
  if (!found) return;
  idea = found;
  doc = 0;
  tab = idea.research.length ? "research" : "overview";
  dock();
}

function dock() {
  if (!idea) return;
  docked = true;
  remember(idea.id);
  const main = document.querySelector("main");
  main.classList.remove("viewing-idea");
  main.classList.add("idea-docked");
  $("idea-view").hidden = false;
  show(tab);
}

function expand() {
  docked = false;
  remember(null);
  const main = document.querySelector("main");
  main.classList.remove("idea-docked");
  main.classList.add("viewing-idea");
  show(tab);
}

function undock() {
  docked = false;
  remember(null);
  document.querySelector("main").classList.remove("idea-docked");
  $("idea-view").hidden = true;
  idea = null;
}

async function refresh() {
  if (!docked || !idea) return;
  const found = await load(idea.id);
  if (!found || !docked) return;
  const scroll = $("idea-view").querySelector(".idea-body")?.scrollTop ?? 0;
  idea = found;
  doc = Math.min(doc, Math.max(idea.research.length - 1, 0));
  show(tab);
  const body = $("idea-view").querySelector(".idea-body");
  if (body) body.scrollTop = scroll;
}

export function ideaOpen() {
  return !docked && !$("idea-view").hidden;
}

export function closeIdea() {
  if (!ideaOpen()) return;
  $("idea-view").hidden = true;
  document.querySelector("main").classList.remove("viewing-idea");
  idea = null;
}

export function initIdea(options) {
  handlers = options;
  $("idea-view").addEventListener("click", (event) => {
    const link = event.target.closest("a[data-anchor], a[data-doc]");
    if (!link) return;
    event.preventDefault();
    if (link.dataset.anchor) {
      link
        .closest(".idea-body")
        ?.querySelector(`[id="${CSS.escape(link.dataset.anchor)}"]`)
        ?.scrollIntoView({ behavior: "smooth" });
    } else follow(link.dataset.doc);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !ideaOpen() || event.defaultPrevented) return;
    if (document.querySelector(".context-menu")) return;
    event.preventDefault();
    closeIdea();
  });
  window.addEventListener("focus", refresh);
  const saved = recall();
  if (saved) {
    docked = true;
    openIdea(saved.id, {
      view: saved.tab || "overview",
      page: saved.doc || 0,
    }).then(() => {
      if (!idea) undock();
      else dock();
    });
  }
}
