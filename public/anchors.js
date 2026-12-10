export function diffEdit(before, after) {
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before[start] === after[start]) start++;
  let tail = 0;
  while (
    tail < max - start &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++;
  }
  return { start, oldEnd: before.length - tail, newEnd: after.length - tail };
}

export function shiftRange({ start, end }, edit) {
  const delta = edit.newEnd - edit.oldEnd;
  const from =
    start < edit.start
      ? start
      : start < edit.oldEnd
        ? edit.start
        : start + delta;
  const to =
    end <= edit.start ? end : end < edit.oldEnd ? edit.newEnd : end + delta;
  return { start: from, end: Math.max(from, to) };
}

export function shiftNotes(notes, before, after) {
  if (before === after) return notes;
  const edit = diffEdit(before, after);
  return notes.map((note) => {
    if (note.detached) return note;
    const range = shiftRange(note, edit);
    return range.end > range.start
      ? { ...note, ...range }
      : { ...note, ...range, detached: true };
  });
}

export function segments(length, notes) {
  const live = notes.filter((n) => !n.detached && n.end > n.start);
  const points = new Set([0, length]);
  for (const note of live) {
    points.add(Math.min(note.start, length));
    points.add(Math.min(note.end, length));
  }
  const sorted = [...points].sort((a, b) => a - b);
  const result = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (end === start) continue;
    const ids = live
      .filter((n) => n.start <= start && n.end >= end)
      .map((n) => n.id);
    result.push({ start, end, ids });
  }
  return result;
}

export function noteAt(notes, offset) {
  const hits = notes.filter(
    (n) => !n.detached && n.start <= offset && offset <= n.end,
  );
  hits.sort((a, b) => a.end - a.start - (b.end - b.start));
  return hits[0] ?? null;
}
