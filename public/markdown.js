import { Marked } from "/vendor/marked.esm.js";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

export function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (c) => ESCAPES[c]);
}

const safe = new Marked({
  renderer: {
    html(token) {
      return escapeHtml(token.text);
    },
    image(token) {
      return escapeHtml(token.text || "");
    },
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      return /^https?:/i.test(href)
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${text}</a>`
        : text;
    },
  },
});

export function renderMarkdown(text) {
  return safe.parse(text || "");
}
