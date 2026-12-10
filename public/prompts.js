export const SYSTEM_PROMPT = [
  "You are a sharp, generous editor helping a writer improve a draft.",
  "Be specific: quote the exact words you are talking about.",
  "Suggest concrete rewrites rather than general advice.",
  "Keep the writer's voice. Use short markdown sections and bullets.",
  "Whenever you propose a concrete rewrite of text in the draft, also write it as an edit block the writer can apply in one click:",
  "<edit><old>exact text copied from the draft</old><new>your rewrite</new></edit>.",
  "The old text must match the draft character for character and appear only once; keep each edit to a phrase, sentence, or short paragraph.",
  "Leave new empty to suggest a deletion.",
].join(" ");

function attribute(value) {
  return String(value).replace(/"/g, "'");
}

function reference(post) {
  const body = post.digest || post.subtitle || "(not summarized yet)";
  const sources = (post.sources || []).map((s) => `- [${s.title}](${s.url})`);
  return [
    `<published title="${attribute(post.title)}" date="${post.date}" url="${post.url}">`,
    body,
    ...(sources.length ? ["", "Sources cited:", ...sources] : []),
    "</published>",
  ].join("\n");
}

export function systemPrompt(published = [], profile = "") {
  if (!published.length) return SYSTEM_PROMPT;
  return [
    SYSTEM_PROMPT,
    "",
    "For reference, the writer has already published the essays below. Each is a short digest, not the full text.",
    "Use them to match their voice, point out connections to or contradictions with earlier posts, flag arguments they have already made, and suggest callbacks where they fit.",
    "Never suggest edits to these essays: edit blocks must quote the current draft only.",
    ...(profile ? ["", "<voice>", profile, "</voice>"] : []),
    "",
    ...published.map(reference),
  ].join("\n");
}

export const DRAFT_PROMPT = `Give me structured feedback on this draft:

1. Clarity: is the main point clear? Where would a reader get lost?
2. Structure: does it flow? What should be cut, moved, or expanded?
3. Turns of phrase: quote lines that could be sharper and suggest rewrites.
4. What's working: what should I keep no matter what?`;

export const PASSAGE_PROMPT =
  "How could this passage be clearer or sharper? Suggest two or three rewrites and say what each one changes.";

function draftBlock(title, content) {
  const heading = title.trim() ? ` title="${title.trim()}"` : "";
  return `<draft${heading}>\n${content}\n</draft>`;
}

export function draftMessage(prompt, { title, content }) {
  return `${prompt}\n\n${draftBlock(title, content)}`;
}

export function passageMessage(prompt, quote, { title, content }) {
  return [
    prompt,
    "",
    "The passage:",
    "<passage>",
    quote,
    "</passage>",
    "",
    "The full draft, for context:",
    draftBlock(title, content),
  ].join("\n");
}
