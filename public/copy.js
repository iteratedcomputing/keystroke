const HEADING = /^#\s+(.+?)\s*#*$/;
const SUBHEADING = /^##\s+(.+?)\s*#*$/;
const ITALIC_LINE = /^(\*|_)(?!\1)(.+)\1$/;

export function substackParts({ title = "", content = "" }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  let index = lines.findIndex((line) => line.trim());
  let heading = "";
  let subtitle = "";
  const take = (pattern) => {
    const match = index !== -1 && lines[index].trim().match(pattern);
    if (!match) return "";
    lines.splice(index, 1);
    while (index < lines.length && !lines[index].trim()) lines.splice(index, 1);
    return match[match.length - 1].trim();
  };
  heading = take(HEADING);
  subtitle = take(SUBHEADING) || take(ITALIC_LINE);
  return {
    title: title.trim() || heading,
    subtitle,
    body: lines.join("\n").trim(),
  };
}

export function substackHtml(html) {
  return html
    .replace(/<h1(\s[^>]*)?>/gi, "<h2>")
    .replace(/<\/h1>/gi, "</h2>")
    .replace(/\s(target|rel|id|class)="[^"]*"/gi, "")
    .replace(/<input[^>]*>/gi, "")
    .trim();
}
