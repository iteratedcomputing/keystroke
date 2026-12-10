import { streamChat } from "./api.js";
import { editsAsDiff } from "./edits.js";
import { renderMarkdown } from "./markdown.js";
import { systemPrompt } from "./prompts.js";
import { publishedPosts, publishedProfile } from "./published.js";

const running = new Map();

const listeners = new Set();

export function onThreadsChanged(fn) {
  listeners.add(fn);
}

function notify() {
  for (const fn of listeners) fn();
}

const doneListeners = new Set();

export function onThreadDone(fn) {
  doneListeners.add(fn);
}

export function newId() {
  return crypto.randomUUID();
}

export function shortModel(model) {
  return (model || "").split("/").pop();
}

export function isRunning(id) {
  return running.has(id);
}

export function anyRunning() {
  return running.size > 0;
}

export function stopThread(id) {
  running.get(id)?.abort();
}

export function stopAll() {
  for (const controller of running.values()) controller.abort();
}

export function recoverThread(thread) {
  if (running.has(thread.id)) return;
  for (const message of thread.messages) {
    if (!message.pending) continue;
    message.pending = false;
    if (!message.content) message.error = "interrupted";
  }
}

function history(thread) {
  const result = [];
  const { messages } = thread;
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    const next = messages[i + 1];
    if (message.role === "assistant" && (message.error || !message.content)) {
      continue;
    }
    if (message.role === "user" && next?.role === "assistant" && next.error) {
      continue;
    }
    result.push({
      role: message.role,
      content: message.sent ?? message.content,
    });
  }
  return result;
}

export async function runThread(thread, prompt, options) {
  if (running.has(thread.id)) return;
  const { persist } = options;
  const onUpdate = () => {
    options.onUpdate();
    notify();
  };
  thread.messages.push({ role: "user", ...prompt });
  const messages = [
    {
      role: "system",
      content:
        options.system ?? systemPrompt(publishedPosts(), publishedProfile()),
    },
    ...history(thread),
  ];
  const reply = {
    role: "assistant",
    content: "",
    pending: true,
    model: thread.model,
  };
  thread.messages.push(reply);
  const controller = new AbortController();
  running.set(thread.id, controller);
  persist();
  onUpdate();
  let frame = 0;
  try {
    await streamChat({
      model: thread.model,
      messages,
      task: options.task,
      signal: controller.signal,
      onText: (text) => {
        reply.content += text;
        if (!frame) {
          frame = requestAnimationFrame(() => {
            frame = 0;
            onUpdate();
          });
        }
      },
    });
  } catch (error) {
    if (error.name === "AbortError") reply.stopped = true;
    else reply.error = error.message;
  } finally {
    cancelAnimationFrame(frame);
    reply.pending = false;
    running.delete(thread.id);
    persist();
    onUpdate();
    for (const fn of doneListeners) fn();
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function copyButton(text) {
  const button = el("button", "subtle copy", "copy");
  button.addEventListener("click", async () => {
    await navigator.clipboard.writeText(text);
    button.textContent = "copied";
    setTimeout(() => (button.textContent = "copy"), 1200);
  });
  return button;
}

function renderMessage(message) {
  const node = el("div", `msg ${message.role}`);
  if (message.role === "user") {
    node.append(el("div", "bubble", message.content));
    if (message.attached) node.append(el("div", "chip", message.attached));
    return node;
  }
  const meta = el("div", "meta");
  meta.append(el("span", "model", shortModel(message.model)));
  if (message.content && !message.pending) {
    meta.append(copyButton(message.content));
  }
  node.append(meta);
  const body = el("div", "md");
  body.innerHTML = renderMarkdown(editsAsDiff(message.content));
  for (const code of body.querySelectorAll("code.language-diff")) {
    const lines = code.textContent.replace(/\n$/, "").split("\n");
    code.replaceChildren(
      ...lines.map((line) =>
        el(
          "span",
          line.startsWith("+")
            ? "diff-add"
            : line.startsWith("-")
              ? "diff-del"
              : "",
          `${line}\n`,
        ),
      ),
    );
  }
  if (message.pending) body.append(el("span", "cursor"));
  node.append(body);
  if (message.stopped) node.append(el("div", "note", "stopped"));
  if (message.error) node.append(el("div", "error", message.error));
  return node;
}

export function renderThread(container, thread, emptyText) {
  const nearBottom =
    container.scrollHeight - container.scrollTop - container.clientHeight < 60;
  container.replaceChildren();
  if (!thread.messages.length) {
    container.append(el("p", "empty", emptyText));
    return;
  }
  for (const message of thread.messages) {
    container.append(renderMessage(message));
  }
  if (nearBottom) {
    container.scrollTop = container.scrollHeight;
  }
}

export function lastReply(thread) {
  return [...thread.messages]
    .reverse()
    .find((m) => m.role === "assistant" && m.content);
}
