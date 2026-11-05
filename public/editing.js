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

export function applyEdit(editor, edit) {
  editor.focus();
  editor.setSelectionRange(edit.start, edit.end);
  if (!document.execCommand("insertText", false, edit.text)) {
    editor.setRangeText(edit.text, edit.start, edit.end, "end");
    editor.dispatchEvent(new Event("input"));
  }
  editor.setSelectionRange(edit.selectionStart, edit.selectionEnd);
}
