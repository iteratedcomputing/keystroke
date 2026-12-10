export function slugify(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\p{M}\- _]/gu, "")
    .replace(/ /g, "-");
}

export function splitSections(body) {
  const intro = [];
  const sections = [];
  let title = "";
  let current = null;
  let fenced = false;
  for (const line of (body || "").split("\n")) {
    if (/^```/.test(line)) fenced = !fenced;
    const h1 = !fenced && !title && line.match(/^#\s+(.+)$/);
    const h2 = !fenced && line.match(/^##\s+(.+?)\s*#*$/);
    if (h1) title = h1[1].trim();
    else if (h2) {
      current = { heading: h2[1].trim(), lines: [] };
      sections.push(current);
    } else (current ? current.lines : intro).push(line);
  }
  return {
    title,
    intro: intro.join("\n").trim(),
    sections: sections.map((s) => ({
      heading: s.heading,
      body: s.lines.join("\n").trim(),
    })),
  };
}
