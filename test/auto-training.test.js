import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

test("a completed question is auto-saved and teacher-verified answers enter the training dataset", async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() { writes.push({ sql, values }); return { success: true }; },
            async first() { return { n: 0 }; },
            async all() { return { results: [] }; }
          };
        },
        async run() { writes.push({ sql, values: [] }); return { success: true }; },
        async first() { return { n: 0 }; },
        async all() { return { results: [] }; }
      };
    }
  };
  let studentCalls = 0;
  const ai = {
    async run(model, options) {
      const system = options.messages?.[0]?.content || "";
      let response = "";
      if (model.includes("glm-4.7-flash") && system.includes("حل السؤال من الصفر")) {
        response = JSON.stringify({ answer: "الحل المرجعي الصحيح", explanation: "شرح المرجع", why_this: "سبب الاختيار", why_not: "سبب استبعاد البدائل" });
      } else if (model.includes("glm-4.7-flash")) {
        response = "حدد المعلم موضع الخطأ وشرح سببه."; 
      } else if (model.includes("qwen3.8")) {
        response = JSON.stringify({ score: 88, verdict: "ACCEPT", reason: "الإجابة مكتملة", reference_answer: "الحل المرجعي النهائي المتحقق", explanation: "تفسير مبسط", why_this: "هذا الحل يحقق الشروط", why_not: "البدائل تخالف الشروط", reference_verified: true, confidence: 0.94 });
      } else {
        studentCalls += 1;
        response = studentCalls === 1 ? "محاولة الطالب الأولى" : "محاولة الطالب المحسنة";
      }
      return { response };
    }
  };
  const request = new Request("https://academy.test/api/arena", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "حلل هذه المسألة البرمجية المعقدة واشرح الحل مع اختبار قابل للتحقق." })
  });
  const response = await worker.fetch(request, { AI: ai, DB: db }, {});
  assert.equal(response.status, 200);
  const text = await response.text();
  const doneFrame = text.split("\n\n").find(frame => frame.includes('"type":"done"'));
  assert.ok(doneFrame, "the completed event should be emitted");
  const payload = JSON.parse(doneFrame.split("\n").find(line => line.startsWith("data:")).slice(5).trim());
  assert.equal(payload.example.autoTeacherVerified, true);
  assert.equal(payload.example.teacherCorrection.answer, "الحل المرجعي النهائي المتحقق");
  assert.ok(writes.some(item => item.sql.includes("INSERT INTO examples")), "every completed attempt is saved");
  assert.ok(writes.some(item => item.sql.includes("INSERT OR REPLACE INTO training_examples")), "a teacher-verified answer becomes training data");
});

test("the challenge API exposes all 500 built-in questions", async () => {
  const response = await worker.fetch(new Request("https://academy.test/api/challenges"), { AI: { run: async () => ({ response: "" }) } }, {});
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.questions.length, 500);
  assert.equal(data.counts.programming, 250);
  assert.equal(data.counts.psychology, 250);
});
test("a failed teacher verification still saves the partial attempt but excludes it from fine-tuning", async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) { return { async run() { writes.push({ sql, values }); return { success: true }; } }; },
        async run() { writes.push({ sql, values: [] }); return { success: true }; }
      };
    }
  };
  let studentCalls = 0;
  const ai = {
    async run(model, options) {
      const system = options.messages?.[0]?.content || "";
      if (model.includes("glm-4.7-flash") && system.includes("حل السؤال من الصفر")) {
        return { response: JSON.stringify({ answer: "مرجع أولي صحيح", explanation: "شرح أولي", why_this: "سبب الاختيار", why_not: "سبب البدائل" }) };
      }
      if (model.includes("glm-4.7-flash")) return { response: "مراجعة المعلم الأولى" };
      if (model.includes("qwen3.8")) return { response: "هذا ليس JSON صالحاً" };
      studentCalls += 1;
      return { response: studentCalls === 1 ? "محاولة أولى محفوظة جزئياً" : "محاولة محسنة محفوظة جزئياً" };
    }
  };
  const request = new Request("https://academy.test/api/arena", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "اشرح كيف تصمم اختباراً برمجياً يغطي الحالات الحدية ويكشف أخطاء التزامن." })
  });
  const response = await worker.fetch(request, { AI: ai, DB: db }, {});
  const body = await response.text();
  assert.ok(body.includes('"type":"partial"'), "a partial-save event should be emitted");
  assert.ok(writes.some(item => item.sql.includes("INSERT INTO examples")), "partial attempt is saved");
  assert.equal(writes.some(item => item.sql.includes("INSERT OR REPLACE INTO training_examples")), false, "unverified answers are not fine-tuning targets");
});