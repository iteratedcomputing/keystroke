const API = "https://openrouter.ai/api/v1";
const MODELS_TTL_MS = 60 * 60 * 1000;
const HEADERS = {
  "HTTP-Referer": "https://github.com/iteratedcomputing/keystroke",
  "X-Title": "keystroke",
};

export function validateChat(body) {
  if (typeof body?.model !== "string" || !body.model.trim()) {
    return "model is required";
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return "messages are required";
  }
  const ok = body.messages.every(
    (m) =>
      ["system", "user", "assistant"].includes(m?.role) &&
      typeof m.content === "string",
  );
  return ok ? null : "each message needs a role and string content";
}

async function upstreamError(response) {
  const text = await response.text();
  try {
    return JSON.parse(text).error?.message || text;
  } catch {
    return text || `openrouter returned ${response.status}`;
  }
}

export function createOpenRouter({ apiKey, fetchImpl = fetch }) {
  let modelsCache = null;

  return {
    configured: Boolean(apiKey),

    async streamChat({ model, messages }, res, signal) {
      if (!apiKey) {
        return {
          status: 503,
          error: "set OPENROUTER_API_KEY in .env and restart keystroke",
        };
      }
      let response;
      try {
        response = await fetchImpl(`${API}/chat/completions`, {
          method: "POST",
          headers: {
            ...HEADERS,
            authorization: `Bearer ${apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ model: model.trim(), messages, stream: true }),
          signal,
        });
      } catch (error) {
        return {
          status: 502,
          error: `openrouter unreachable: ${error.message}`,
        };
      }
      if (!response.ok) {
        return {
          status: response.status,
          error: await upstreamError(response),
        };
      }
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
      });
      try {
        for await (const chunk of response.body) res.write(chunk);
      } catch {}
      res.end();
      return null;
    },

    async complete({ model, messages, signal }) {
      if (!apiKey) throw new Error("set OPENROUTER_API_KEY in .env");
      const response = await fetchImpl(`${API}/chat/completions`, {
        method: "POST",
        headers: {
          ...HEADERS,
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ model, messages }),
        signal,
      });
      if (!response.ok) throw new Error(await upstreamError(response));
      const { choices } = await response.json();
      const content = choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        throw new Error(`${model} returned an empty reply`);
      }
      return content.trim();
    },

    async models() {
      if (modelsCache && Date.now() - modelsCache.at < MODELS_TTL_MS) {
        return modelsCache.list;
      }
      const response = await fetchImpl(`${API}/models`, { headers: HEADERS });
      if (!response.ok) throw new Error(await upstreamError(response));
      const { data } = await response.json();
      const list = data
        .filter((m) => !m.id.endsWith(":batch"))
        .map((m) => ({ id: m.id, name: m.name, created: m.created }))
        .sort((a, b) => b.created - a.created);
      modelsCache = { at: Date.now(), list };
      return list;
    },
  };
}
