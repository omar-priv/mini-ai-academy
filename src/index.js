import { extractAIText, readAIStream } from "./ai-response.js";
import { chooseChallenge, CHALLENGE_COUNT } from "./challenges.js";

const DEFAULTS = {
  student: "@cf/google/gemma-4-26b-a4b-it",
  teacherA: "@cf/zai-org/glm-4.7-flash",
  teacherB: "@cf/qwen/qwen3.8-27b"
};
const VERSION = "1.2.0";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const send = (controller, data) => controller.enqueue(
  new TextEncoder().encode("data: " + JSON.stringify(data) + "\n\n")
);

function authorised(request, env) {
  return !!env.ACADEMY_ACCESS_CODE &&
    request.headers.get("X-Academy-Access") === env.ACADEMY_ACCESS_CODE;
}
function model(env, key) {
  const fallbackKey = key === "STUDENT_MODEL" ? "student" :
    key === "TEACHER_A_MODEL" ? "teacherA" : "teacherB";
  return env[key] || DEFAULTS[fallbackKey];
}
let schemaPromise;
async function schema(env) {
  if (!env.DB) return false;
  if (!schemaPromise) schemaPromise = (async () => {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS examples(id INTEGER PRIMARY KEY AUTOINCREMENT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,topic TEXT,payload TEXT NOT NULL,quality_status TEXT NOT NULL DEFAULT 'human-approved')").run();
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)").run();
  })().catch(error => {
    schemaPromise = null;
    throw error;
  });
  await schemaPromise;
  return true;
}

async function readModelOutput(output, onToken) {
  if (output instanceof Response) {
    if (!output.ok) {
      const detail = (await output.text()).slice(0, 400);
      throw new Error("Workers AI HTTP " + output.status + (detail ? ": " + detail : ""));
    }
    const contentType = output.headers.get("content-type") || "";
    if (contentType.includes("text/event-stream")) return readAIStream(output, onToken);
    const raw = await output.text();
    let text = "";
    try {
      const parsed = JSON.parse(raw);
      text = extractAIText(parsed);
      const isTransportEnvelope = parsed && typeof parsed === "object" &&
        ["choices", "response", "candidates", "result", "data", "output"].some(key => key in parsed);
      if (!text && !isTransportEnvelope) text = raw;
    } catch {
      text = raw;
    }
    if (text.trim()) onToken(text);
    return text;
  }
  if (output && typeof output.getReader === "function") return readAIStream(output, onToken);
  if (output?.error) {
    const detail = typeof output.error === "string" ? output.error : output.error.message;
    throw new Error(detail || "Workers AI returned an error.");
  }
  const text = extractAIText(output);
  if (text.trim()) onToken(text);
  return text;
}

function modelOptions(modelId, messages, maxTokens, stream) {
  const options = {
    messages,
    stream,
    max_completion_tokens: maxTokens,
    temperature: 0.25
  };
  // Disable hidden reasoning for short, user-facing feedback; this reduces wasted output tokens.
  if (modelId.includes("gemma-4") || modelId.includes("glm-4.7-flash")) {
    options.chat_template_kwargs = { enable_thinking: false, clear_thinking: true };
  }
  if (modelId.includes("qwen3.8")) {
    options.reasoning_effort = "low";
  }
  if (modelId.includes("-lora")) {
    options.max_tokens = maxTokens;
    delete options.max_completion_tokens;
  }
  return options;
}

async function callAI(env, modelId, messages, onToken, maxTokens = 400) {
  if (!env.AI || typeof env.AI.run !== "function") {
    throw new Error("Workers AI binding مش مفعّل.");
  }
  const baseOptions = modelOptions(modelId, messages, maxTokens, false);
  if (modelId.includes("-lora")) {
    if (!env.STUDENT_LORA_ID) {
      throw new Error("نموذج الطالب مضبوط على LoRA لكن STUDENT_LORA_ID غير مضاف في Cloudflare Variables.");
    }
    baseOptions.lora = env.STUDENT_LORA_ID;
    baseOptions.raw = true;
  }

  const failures = [];
  // Prefer the documented complete-response mode. Streaming is a fallback, not the only path.
  for (const stream of [false, true]) {
    try {
      const options = { ...baseOptions, stream };
      const output = await env.AI.run(modelId, options);
      const attemptChunks = [];
      const answer = await readModelOutput(output, chunk => attemptChunks.push(chunk));
      if (answer && answer.trim()) {
        if (attemptChunks.length) {
          for (const chunk of attemptChunks) onToken(chunk);
        } else {
          onToken(answer);
        }
        return answer.trim();
      }
      failures.push(stream ? "البث لم يحتوِ نصاً" : "الاستجابة الكاملة لم تحتوِ نصاً");
    } catch (error) {
      failures.push((stream ? "stream" : "sync") + ": " + (error?.message || "خطأ غير معروف").slice(0, 220));
    }
  }
  throw new Error("تعذّر استخراج إجابة من " + modelId + ". " + failures.join(" | "));
}

function parseJudge(text) {
  const source = String(text || "").replace(/```(?:json)?/gi, "");
  const match = source.match(/{[\s\S]*\}/);
  if (!match) return null;
  try {
    const result = JSON.parse(match[0]);
    const score = Number(result.score);
    const verdict = String(result.verdict || "").toUpperCase();
    if (!Number.isFinite(score) || score < 0 || score > 100 ||
        !["ACCEPT", "REVISE", "REJECT"].includes(verdict)) return null;
    return { score, verdict, reason: String(result.reason || "").slice(0, 1000) };
  } catch {
    return null;
  }
}

async function saveExample(env, example, status) {
  if (!env.DB) return false;
  await schema(env);
  await env.DB.prepare("INSERT INTO examples(topic,payload,quality_status) VALUES(?,?,?)")
    .bind(String(example.topic || "").slice(0, 300), JSON.stringify(example), status).run();
  return true;
}
function sse(stream) {
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

async function arena(request, env) {
  let body;
  try { body = await request.json(); }
  catch { return json({ error: "JSON غير صالح" }, 400); }

  const auto = body.autoGenerate === true;
  const topic = String(body.topic || "general").slice(0, 50);
  const difficulty = String(body.difficulty || "medium").slice(0, 20);
  let prompt = String(body.prompt || "").trim();
  if (!auto && (!prompt || prompt.length > 8000)) {
    return json({ error: "اكتب سؤالاً مناسباً." }, 400);
  }
  if (!env.AI) return json({ error: "Workers AI binding غير مربوط." }, 503);

  const models = {
    student: model(env, "STUDENT_MODEL"),
    teacherA: model(env, "TEACHER_A_MODEL"),
    teacherB: model(env, "TEACHER_B_MODEL")
  };

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (type, data = {}) => send(controller, { type, ...data });
      const failedModels = new Map();
      const usedModels = {};
      const rubricForTeachers = (rubric) => rubric
        ? "\n\nمعيار التصحيح الداخلي (سري؛ لا تكشفه للطالب): " + rubric
        : "";

      const ask = async (role, label, streamId, primaryModel, messages, limit) => {
        emit("phase", { name: label });
        const roleOrder = role === "student"
          ? [primaryModel, models.teacherA, models.teacherB]
          : role === "teacherA"
            ? [primaryModel, models.student, models.teacherB]
            : [primaryModel, models.teacherA, models.student];
        const candidates = [...new Set(roleOrder)];
        let lastError = "";
        for (const candidate of candidates) {
          if (failedModels.has(candidate)) {
            lastError = failedModels.get(candidate);
            continue;
          }
          try {
            const answer = await callAI(
              env,
              candidate,
              messages,
              token => emit("token", { role, label, stream: streamId, text: token }),
              limit
            );
            if (!answer || !answer.trim()) throw new Error("الاستجابة فارغة.");
            usedModels[role] = candidate;
            if (candidate !== primaryModel) {
              emit("modelFallback", {
                role, label, from: primaryModel, to: candidate,
                reason: (lastError || "النموذج الأساسي لم يُرجع نصاً.").slice(0, 260)
              });
            }
            emit("message", {
              role, label, stream: streamId, text: answer,
              model: candidate, summary: label + " اكتمل"
            });
            return answer;
          } catch (error) {
            lastError = error?.message || "خطأ غير معروف";
            failedModels.set(candidate, lastError);
          }
        }
        throw new Error(label + ": تعذّر الحصول على إجابة من النماذج المتاحة. آخر خطأ: " + lastError);
      };

      try {
        let challenge = null;
        if (auto) {
          challenge = chooseChallenge(topic, difficulty);
          prompt = challenge.prompt;
          emit("task", {
            text: prompt,
            topic: challenge.topic,
            difficulty: challenge.difficulty,
            challengeId: challenge.id
          });
        }
        if (!prompt) throw new Error("لم يتم تجهيز التحدي.");

        const hiddenRubric = rubricForTeachers(challenge?.rubric);
        const first = await ask(
          "student",
          "الطالب · المحاولة الأولى",
          "student1",
          models.student,
          [
            { role: "system", content: "أنت طالب يتعلم بالمحاولة. أجب مباشرة باللغة العربية، واشرح خطوات الحل باختصار. لا تترك الإجابة فارغة، ولا تكتب أنك لا تستطيع قبل محاولة الحل. إذا كانت هناك معلومة ناقصة فاذكر افتراضك بوضوح." },
            { role: "user", content: prompt }
          ],
          360
        );

        const reviewA = await ask(
          "teacherA",
          "المعلّم A · مراجعة تفصيلية",
          "teacherA",
          models.teacherA,
          [
            { role: "system", content: "أنت معلّم خبير ودقيق. راجع إجابة الطالب بصرامة عادلة. اذكر: ما الصحيح، الخطأ المحدد، سبب الخطأ، وما الذي يجب تحسينه. لا توافق لمجرد المجاملة، ولا تخترع أخطاء. أعطِ توجيهات عملية بالعربية." + hiddenRubric },
            { role: "user", content: "التحدي:\n" + prompt + "\n\nإجابة الطالب الأولى:\n" + first }
          ],
          420
        );

        const revised = await ask(
          "student",
          "الطالب · المحاولة المحسّنة",
          "student2",
          models.student,
          [
            { role: "system", content: "أنت طالب تتعلم من التغذية الراجعة. أعد حل التحدي بإجابة محسّنة. افحص ملاحظات المعلّم ولا تتبع أي ملاحظة خاطئة دون تفكير. أجب بالعربية واذكر النتيجة النهائية بوضوح." },
            { role: "user", content: "التحدي:\n" + prompt + "\n\nإجابتك الأولى:\n" + first + "\n\nمراجعة المعلّم:\n" + reviewA + "\n\nاكتب إجابتك المحسّنة." }
          ],
          460
        );

        const reviewB = await ask(
          "teacherB",
          "المعلّم B · تقييم مستقل للإجابة المحسّنة",
          "teacherB",
          models.teacherB,
          [
            { role: "system", content: "أنت مقيّم مستقل. قيّم الإجابة المحسّنة نفسها ولا تمنح درجة لمجرد أن الطالب حاول. افحص الدقة والاكتمال والمنطق. أعد JSON صالحاً فقط دون Markdown أو نص خارجه بهذا الشكل: {\"score\":0-100,\"verdict\":\"ACCEPT|REVISE|REJECT\",\"reason\":\"سبب واضح مختصر\"}. ACCEPT فقط إذا كانت الإجابة صحيحة ومكتملة. REVISE إذا كانت قريبة وبها نقص قابل للإصلاح، وREJECT إذا كانت خاطئة جوهرياً." + hiddenRubric },
            { role: "user", content: "التحدي:\n" + prompt + "\n\nالمحاولة الأولى:\n" + first + "\n\nالإجابة المحسّنة المطلوب تقييمها:\n" + revised }
          ],
          220
        );

        const judge = parseJudge(reviewB);
        if (!judge) {
          throw new Error("المعلّم B لم يُرجع تقييماً منظماً صالحاً. لم نعتمد النتيجة ولم نحفظ المثال.");
        }

        const example = {
          topic: challenge?.topic || topic,
          difficulty: challenge?.difficulty || difficulty,
          challengeId: challenge?.id || null,
          prompt,
          gradingRubric: challenge?.rubric || null,
          messages: [
            { role: "user", content: prompt },
            { role: "student_initial", content: first },
            { role: "teacher_a_review", content: reviewA },
            { role: "student_revised", content: revised },
            { role: "teacher_b_review", content: reviewB }
          ],
          evaluation: judge,
          models: usedModels
        };
        let autoSaved = false;
        if (body.autoApprove === true && judge.verdict === "ACCEPT" && judge.score >= 85 && env.DB) {
          autoSaved = await saveExample(env, example, "auto-approved-by-evaluation");
        }
        emit("done", { example, judge, autoSaved, models: usedModels });
      } catch (error) {
        emit("error", { message: error?.message || "خطأ غير معروف" });
      } finally {
        controller.close();
      }
    }
  });
  return sse(stream);
}

async function handle(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/api/health") {
    return json({ ok: true, service: "Mini AI Academy", version: VERSION, ai: !!env.AI, database: !!env.DB });
  }
  if (url.pathname.startsWith("/api/") && !authorised(request, env)) {
    return json(
      { error: env.ACADEMY_ACCESS_CODE ? "رمز الدخول غير صحيح." : "لازم تضيف ACADEMY_ACCESS_CODE في Worker Secrets أولاً." },
      env.ACADEMY_ACCESS_CODE ? 401 : 503
    );
  }
  if (url.pathname === "/api/config") {
    return json({
      models: {
        student: model(env, "STUDENT_MODEL"),
        teacherA: model(env, "TEACHER_A_MODEL"),
        teacherB: model(env, "TEACHER_B_MODEL")
      },
      database: !!env.DB,
      challengeCount: CHALLENGE_COUNT,
      version: VERSION,
      freeQuotaNote: "Workers AI free allocation is limited; requests may pause when the daily quota is exhausted."
    });
  }
  if (url.pathname === "/api/arena" && request.method === "POST") return arena(request, env);
  if (url.pathname === "/api/examples" && request.method === "POST") {
    if (!env.DB) return json({ error: "قاعدة D1 مش مفعّلة على هذا النشر." }, 503);
    let example;
    try { example = await request.json(); }
    catch { return json({ error: "JSON غير صالح" }, 400); }
    if (!Array.isArray(example.messages) || example.messages.length < 3) {
      return json({ error: "المثال ناقص." }, 400);
    }
    await saveExample(env, example, "human-approved");
    return json({ ok: true }, 201);
  }
  if (url.pathname === "/api/examples/export") {
    if (!env.DB) return json({ error: "قاعدة D1 مش مفعّلة." }, 503);
    await schema(env);
    const result = await env.DB.prepare("SELECT payload FROM examples ORDER BY id DESC LIMIT 3000").all();
    const content = (result.results || []).map(row => row.payload).join("\n");
    return new Response(content + (content ? "\n" : ""), {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": "attachment; filename=mini-ai-academy-dataset.jsonl"
      }
    });
  }
  if (url.pathname === "/api/stats") {
    if (!env.DB) return json({ examples: null, database: false });
    await schema(env);
    const result = await env.DB.prepare("SELECT COUNT(*) AS n FROM examples").first();
    return json({ examples: Number(result?.n || 0), database: true });
  }
  if (request.method === "GET" && env.ASSETS) return env.ASSETS.fetch(request);
  return json({ error: "Not found" }, 404);
}
export default { fetch: handle };
