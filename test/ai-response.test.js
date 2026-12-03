import test from "node:test";
import assert from "node:assert/strict";
import { extractAIText, readAIStream } from "../src/ai-response.js";

test("extracts synchronous Gemma/OpenAI chat completion content", () => {
  const result = extractAIText({
    choices: [{ message: { role: "assistant", content: "إجابة الطالب" } }],
  });
  assert.equal(result, "إجابة الطالب");
});

test("extracts Workers AI response field", () => {
  assert.equal(extractAIText({ response: "نص الإجابة" }), "نص الإجابة");
});

test("does not mistake reasoning-only chunks for a user-facing answer", () => {
  assert.equal(extractAIText({
    choices: [{ delta: { reasoning: "internal reasoning only" } }],
  }), "");
});

test("reads streamed OpenAI-compatible SSE deltas, including split network chunks", async () => {
  const chunks = [
    'data: {"choices":[{"delta":{"content":"مرحباً "}}]}\n',
    '\ndata: {"choices":[{"delta":{"content":"بالعالم"}}]}\n\ndata: [DONE]\n\n',
  ];
  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  const received = [];
  const answer = await readAIStream(stream, chunk => received.push(chunk));
  assert.equal(answer, "مرحباً بالعالم");
  assert.deepEqual(received, ["مرحباً ", "بالعالم"]);
});

test("reads Workers AI response-style SSE events", async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"response":"اختبار"}\n\n'));
      controller.close();
    },
  });
  assert.equal(await readAIStream(stream), "اختبار");
});

test("returns empty text for metadata-only objects instead of JSON-stringifying them", () => {
  assert.equal(extractAIText({ id: "abc", model: "test", usage: { total_tokens: 3 } }), "");
});
