import { DRAFT_PROMPT, PASSAGE_PROMPT } from "./prompts.js";

const $ = (id) => document.getElementById(id);
const PROMPTS = new Set([DRAFT_PROMPT, PASSAGE_PROMPT]);

let options = null;
let session = null;

export function joinTranscript(base, text) {
  const spoken = text.trim();
  if (!spoken) return base;
  if (!base.trim()) return spoken;
  return `${base.replace(/\s+$/, "")} ${spoken}`;
}

export function startingText(box) {
  const { value, selectionStart, selectionEnd } = box;
  const allSelected =
    value.length > 0 && selectionStart === 0 && selectionEnd === value.length;
  return allSelected || PROMPTS.has(value.trim()) ? "" : value;
}

function native() {
  return (
    window.keystrokeNative?.voice && window.webkit?.messageHandlers?.keystroke
  );
}

function Recognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition;
}

export function voiceSupported() {
  return Boolean(native() || Recognition());
}

export function listening() {
  return Boolean(session);
}

function targetBox() {
  const passage =
    !$("sidebar-right").hidden &&
    !$("mode-passages").hidden &&
    !$("passage-view").hidden;
  return $(passage ? "passage-prompt" : "draft-prompt");
}

function show(box, text) {
  box.value = joinTranscript(session.base, text);
  box.scrollTop = box.scrollHeight;
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

function setStatus(message) {
  for (const node of document.querySelectorAll(".voice-status")) {
    node.textContent = message;
    node.hidden = !message;
  }
}

function render() {
  const box = session?.box;
  for (const node of document.querySelectorAll("textarea.listening")) {
    if (node !== box) node.classList.remove("listening");
  }
  box?.classList.add("listening");
  for (const button of document.querySelectorAll("[data-voice]")) {
    button.classList.toggle("active", Boolean(session));
    button.title = session ? "stop dictating (space)" : "dictate (space)";
  }
  if (session) setStatus("listening… space or esc to stop");
}

function finish(error = "") {
  if (!session) return;
  const { box, recognizer } = session;
  session = null;
  recognizer?.abort?.();
  box.classList.remove("listening");
  render();
  setStatus(error);
  if (error) setTimeout(() => setStatus(""), 5000);
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}

function startWeb(box) {
  const recognizer = new (Recognition())();
  recognizer.continuous = true;
  recognizer.interimResults = true;
  recognizer.lang = navigator.language || "en-US";
  recognizer.onresult = (event) => {
    if (session?.recognizer !== recognizer) return;
    const text = [...event.results].map((r) => r[0].transcript).join(" ");
    show(box, text);
  };
  recognizer.onerror = (event) => {
    if (session?.recognizer !== recognizer) return;
    finish(
      event.error === "not-allowed"
        ? "microphone access is blocked for this page"
        : event.error === "no-speech"
          ? ""
          : `dictation failed: ${event.error}`,
    );
  };
  recognizer.onend = () => {
    if (session?.recognizer === recognizer) finish();
  };
  session.recognizer = recognizer;
  recognizer.start();
}

export function startVoice() {
  if (session) return;
  if (!voiceSupported()) {
    setStatus("this browser has no speech recognition");
    setTimeout(() => setStatus(""), 5000);
    return;
  }
  options.openRight();
  const box = targetBox();
  session = { box, base: startingText(box) };
  box.value = session.base;
  box.focus();
  render();
  if (native()) {
    native().postMessage({ type: "voiceStart" });
  } else {
    startWeb(box);
  }
}

export function stopVoice() {
  if (!session) return;
  if (native()) {
    native().postMessage({ type: "voiceStop" });
    session.stopping = true;
    setStatus("finishing…");
    return;
  }
  session.recognizer.stop();
}

export function toggleVoice() {
  if (session) stopVoice();
  else startVoice();
}

function nativeEvent({ text, ended, error }) {
  if (!session) return;
  if (typeof text === "string") show(session.box, text);
  if (ended || error) finish(session.stopping ? "" : error || "");
}

function editable(node) {
  return (
    node?.isContentEditable ||
    (node?.tagName === "INPUT" &&
      !["checkbox", "button"].includes(node.type)) ||
    node?.tagName === "TEXTAREA" ||
    node?.tagName === "SELECT"
  );
}

export function spaceStartsVoice(node) {
  if (node?.matches?.(".composer textarea")) return !startingText(node).trim();
  return !editable(node);
}

export function initVoice(opts) {
  options = opts;
  window.keystroke.voice = nativeEvent;
  for (const button of document.querySelectorAll("[data-voice]")) {
    button.hidden = !voiceSupported();
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", toggleVoice);
  }
  document.addEventListener(
    "keydown",
    (event) => {
      if (!session) return;
      if (event.key === "Escape" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        stopVoice();
      } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        const { stopping } = session;
        finish();
        if (!stopping && native()) native().postMessage({ type: "voiceStop" });
      }
    },
    true,
  );
  document.addEventListener(
    "submit",
    () => {
      if (!session) return;
      if (native()) native().postMessage({ type: "voiceStop" });
      finish();
    },
    true,
  );
}
