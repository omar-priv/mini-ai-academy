const asText = (value) => {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(asText).join("");
  if (value && typeof value === "object") {
    if (typeof value.text === "string") return value.text;
    if (typeof value.content === "string") return value.content;
  }
  return "";
};

export function extractAIText(payload) {
  if (payload == null) return "";
  if (typeof payload === "string") {
    const trimmed = payload.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        const extracted = extractAIText(parsed);
        if (extracted) return extracted;
      } catch {
        // It is plain text, not JSON.
      }
    }
    return payload;
  }
  if (Array.isArray(payload)) return payload.map(extractAIText).join("");
  if (typeof payload !== "object") return "";

  for (const value of [payload.response, payload.token, payload.output_text, payload.text, payload.content, payload.message?.content, payload.output?.[0]?.content]) {
    const text = typeof value === "string" ? value : extractAIText(value) || asText(value);
    if (text.trim()) return text;
  }

  if (Array.isArray(payload.choices)) {
    for (const choice of payload.choices) {
      for (const value of [choice?.delta?.content, choice?.message?.content, choice?.text]) {
        const text = typeof value === "string" ? value : extractAIText(value) || asText(value);
        if (text.trim()) return text;
      }
    }
  }

  if (Array.isArray(payload.candidates)) {
    for (const candidate of payload.candidates) {
      const parts = candidate?.content?.parts;
      if (Array.isArray(parts)) {
        const text = parts.map(part => typeof part?.text === "string" ? part.text : "").join("");
        if (text.trim()) return text;
      }
    }
  }

  for (const nested of [payload.result, payload.data, payload.output, payload.message]) {
    const text = extractAIText(nested);
    if (text.trim()) return text;
  }
  return "";
}

function parseEventData(data) {
  const value = String(data ?? "").trim();
  if (!value || value === "[DONE]") return "";
  let payload;
  try {
    payload = JSON.parse(value);
  } catch {
    return value.startsWith("{") || value.startsWith("[") ? "" : value;
  }
  if (payload?.error) {
    const message = typeof payload.error === "string" ? payload.error : payload.error.message;
    throw new Error(message || "Workers AI returned an error event.");
  }
  return extractAIText(payload);
}

export async function readAIStream(input, onChunk = () => {}) {
  const stream = typeof Response !== "undefined" && input instanceof Response ? input.body : input;
  if (!stream || typeof stream.getReader !== "function") return extractAIText(input);

  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

  const consumeFrame = (frame) => {
    if (!frame.trim()) return;
    const dataLines = frame
      .split(/\r?\n/)
      .filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).replace(/^ /, ""));
    const data = dataLines.length ? dataLines.join("\n") : frame.trim();
    const text = parseEventData(data);
    if (text) {
      fullText += text;
      onChunk(text);
    }
  };

  while (true) {
    const part = await reader.read();
    if (part.done) break;
    buffer += decoder.decode(part.value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() || "";
    for (const frame of frames) consumeFrame(frame);
  }

  buffer += decoder.decode();
  if (buffer.trim()) consumeFrame(buffer);
  return fullText.trim();
}
