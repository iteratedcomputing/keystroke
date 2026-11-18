export const SEO_LIMIT = 160;

export const SEO_PROMPT = [
  "Write the SEO description for this newsletter post: the line search engines and link previews show under the title.",
  `Plain text, one or two sentences, at most ${SEO_LIMIT} characters.`,
  "Lead with the post's concrete hook and its argument, in the writer's own plain voice.",
  "Use the words a reader would search for. No clickbait, no hashtags, no quotes around it, and don't start with 'In this post'.",
  "Reply with the description only.",
].join("\n");

export function seoMessages({ title = "", subtitle = "", body = "" }) {
  const head = [title && `Title: ${title}`, subtitle && `Subtitle: ${subtitle}`]
    .filter(Boolean)
    .join("\n");
  return [
    { role: "system", content: SEO_PROMPT },
    { role: "user", content: `${head}\n\n<post>\n${body}\n</post>`.trim() },
  ];
}

export function cleanSeo(text) {
  return text
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
