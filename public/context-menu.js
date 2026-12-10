const native = window.webkit?.messageHandlers?.keystroke;

let menu = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function closeMenu() {
  menu?.remove();
  menu = null;
}

function place(node, x, y) {
  document.body.append(node);
  const { width, height } = node.getBoundingClientRect();
  node.style.left = `${Math.max(4, Math.min(x, innerWidth - width - 4))}px`;
  node.style.top = `${Math.max(4, Math.min(y, innerHeight - height - 4))}px`;
}

function render(items) {
  menu.replaceChildren();
  for (const item of items) {
    if (item === "-") {
      menu.append(el("div", "menu-sep"));
    } else if (item.note) {
      const note = el(
        "p",
        `menu-note${item.path ? " path" : ""}`,
        item.path ? `\u200e${item.note}\u200e` : item.note,
      );
      note.title = item.note;
      menu.append(note);
    } else {
      const button = el(
        "button",
        `menu-item${item.danger ? " danger" : ""}`,
        item.label,
      );
      if (item.hint) button.append(el("span", "menu-hint", item.hint));
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        const next = item.action?.();
        if (Array.isArray(next)) render(next);
        else closeMenu();
      });
      menu.append(button);
    }
  }
  menu.querySelector(".menu-item")?.focus();
}

export function openMenu(event, items) {
  event.preventDefault();
  closeMenu();
  menu = el("div", "context-menu");
  menu.setAttribute("role", "menu");
  render(items);
  place(menu, event.clientX, event.clientY);
}

export async function copyText(text) {
  if (native) {
    native.postMessage({ type: "copy", html: "", text });
    return;
  }
  await navigator.clipboard.writeText(text);
}

document.addEventListener("mousedown", (event) => {
  if (menu && !menu.contains(event.target)) closeMenu();
});
document.addEventListener("keydown", (event) => {
  if (!menu) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeMenu();
    return;
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const items = [...menu.querySelectorAll(".menu-item")];
    const at = items.indexOf(document.activeElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    items[(at + step + items.length) % items.length]?.focus();
  }
});
window.addEventListener("blur", closeMenu);
window.addEventListener("resize", closeMenu);
