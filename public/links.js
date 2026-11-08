const LINK = /\[[^\]\n]*\]\((https?:\/\/[^)\s]+)\)|https?:\/\/[^\s)<>\]"']+/g;

export function linkAt(text, offset) {
  for (const match of text.matchAll(LINK)) {
    const from = match.index;
    let url = match[1] ?? match[0];
    let to = from + match[0].length;
    if (!match[1]) {
      const trimmed = url.replace(/[.,;:!?]+$/, "");
      to -= url.length - trimmed.length;
      url = trimmed;
    }
    if (offset >= from && offset <= to) return { from, to, url };
  }
  return null;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function fill(card, preview) {
  card.replaceChildren();
  if (preview.image) {
    const image = el("img", "link-card-image");
    image.src = preview.image;
    image.alt = "";
    image.addEventListener("error", () => image.remove());
    card.append(image);
  }
  const body = el("div", "link-card-body");
  body.append(el("div", "link-card-site", preview.site));
  if (preview.title) body.append(el("div", "link-card-title", preview.title));
  if (preview.description) {
    body.append(el("div", "link-card-description", preview.description));
  }
  card.append(body);
}

export function linkCard(url) {
  const card = el("a", "link-card");
  card.href = url;
  card.target = "_blank";
  card.rel = "noopener";
  card.append(el("div", "link-card-body loading", "loading preview…"));
  fetch(`/api/link-preview?url=${encodeURIComponent(url)}`)
    .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
    .then((preview) => fill(card, preview))
    .catch(() => {
      card.replaceChildren(
        el(
          "div",
          "link-card-body",
          new URL(url).hostname.replace(/^www\./, ""),
        ),
      );
    });
  return card;
}

export function linkTooltip(view, pos) {
  const line = view.state.doc.lineAt(pos);
  const link = linkAt(line.text, pos - line.from);
  if (!link) return null;
  return {
    pos: line.from + link.from,
    end: line.from + link.to,
    above: true,
    create: () => ({ dom: linkCard(link.url) }),
  };
}
