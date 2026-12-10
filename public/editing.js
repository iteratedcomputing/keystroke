const PAIRS = [
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
  ["<", ">"],
  ['"', '"'],
  ["'", "'"],
  ["`", "`"],
  ["“", "”"],
  ["‘", "’"],
];

export function wrapPair(key) {
  return PAIRS.find(([open, close]) => key === open || key === close) ?? null;
}

export function wrapSelection(value, start, end, key) {
  const pair = wrapPair(key);
  if (!pair || start === end) return null;
  const [open, close] = pair;
  return {
    start,
    end,
    text: `${open}${value.slice(start, end)}${close}`,
    selectionStart: start + open.length,
    selectionEnd: end + open.length,
  };
}

export function linkEdit(value, start, end) {
  const selected = value.slice(start, end);
  if (/^https?:\/\/\S+$/.test(selected)) {
    return {
      start,
      end,
      text: `[](${selected})`,
      selectionStart: start + 1,
      selectionEnd: start + 1,
    };
  }
  const label = selected || "text";
  const urlStart = start + label.length + 3;
  return {
    start,
    end,
    text: `[${label}](url)`,
    selectionStart: selected ? urlStart : start + 1,
    selectionEnd: selected ? urlStart + 3 : start + 1 + label.length,
  };
}

export function findMatches(text, query) {
  if (!query) return [];
  const haystack = text.toLowerCase();
  const needle = query.toLowerCase();
  const matches = [];
  for (
    let at = haystack.indexOf(needle);
    at !== -1;
    at = haystack.indexOf(needle, at + needle.length)
  ) {
    matches.push({ start: at, end: at + needle.length });
  }
  return matches;
}

export function applyEdit(editor, edit) {
  editor.focus();
  editor.setSelectionRange(edit.start, edit.end);
  if (!document.execCommand("insertText", false, edit.text)) {
    editor.setRangeText(edit.text, edit.start, edit.end, "end");
    editor.dispatchEvent(new Event("input"));
  }
  editor.setSelectionRange(edit.selectionStart, edit.selectionEnd);
}
