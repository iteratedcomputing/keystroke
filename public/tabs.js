export function blankSession(id = crypto.randomUUID()) {
  return {
    id,
    deadline: null,
    durationMinutes: null,
    title: "",
    content: "",
    files: {},
    dirty: false,
  };
}

function migrate(raw) {
  const tab = { ...blankSession(raw?.id), ...raw };
  if (tab.file && !Object.keys(tab.files).length) {
    tab.files = { [tab.file.slice(0, tab.file.lastIndexOf("/"))]: tab.file };
  }
  delete tab.file;
  return tab;
}

export function loadTabs(stored, legacy) {
  const tabs = Array.isArray(stored?.tabs) ? stored.tabs.map(migrate) : [];
  if (!tabs.length) tabs.push(migrate(legacy ?? {}));
  const active = tabs.some((t) => t.id === stored?.active)
    ? stored.active
    : tabs[0].id;
  return { tabs, active };
}

export function isBlank(tab) {
  return (
    !tab.content.trim() &&
    !tab.title.trim() &&
    !Object.keys(tab.files).length &&
    !tab.deadline
  );
}

export function tabWithFile(state, file) {
  return state.tabs.find((t) => Object.values(t.files).includes(file));
}

export function tabLabel(tab) {
  if (tab.title.trim()) return tab.title.trim();
  const file = Object.values(tab.files)[0];
  if (file) return file.slice(file.lastIndexOf("/") + 1).replace(/\.md$/, "");
  return "untitled";
}

export function closeTab(state, id) {
  const index = state.tabs.findIndex((t) => t.id === id);
  if (index === -1) return state;
  const tabs = state.tabs.filter((t) => t.id !== id);
  if (!tabs.length) tabs.push(blankSession());
  const active =
    state.active === id
      ? tabs[Math.min(index, tabs.length - 1)].id
      : state.active;
  return { tabs, active };
}
