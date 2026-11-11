export function createSseParser(onEvent) {
  let buffer = "";
  return (chunk) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const raw of lines) {
      const line = raw.trimEnd();
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let parsed;
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }
      if (parsed.error) {
        onEvent({ error: parsed.error.message || String(parsed.error) });
      }
      const delta = parsed.choices?.[0]?.delta;
      if (delta?.reasoning) onEvent({ reasoning: delta.reasoning });
      if (delta?.content) onEvent({ text: delta.content });
      if (parsed.usage) onEvent({ usage: parsed.usage });
    }
  };
}
