import { extractAIText, readAIStream } from "./ai-response.js";
const DEFAULTS={student:"@cf/google/gemma-4-26b-a4b-it",teacherA:"@cf/zai-org/glm-4.7-flash",teacherB:"@cf/qwen/qwen3.8-27b"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const send=(c,data)=>c.enqueue(new TextEncoder().encode("data: "+JSON.stringify(data)+"\n\n"));
function authorised(req,env){return !!env.ACADEMY_ACCESS_CODE&&req.headers.get("X-Academy-Access")===env.ACADEMY_ACCESS_CODE}
function model(env,key){return env[key]||DEFAULTS[key==="STUDENT_MODEL"?"student":key==="TEACHER_A_MODEL"?"teacherA":"teacherB"]}
let schemaPromise;
async function schema(env){if(!env.DB)return false;if(!schemaPromise)schemaPromise=(async()=>{await env.DB.prepare("CREATE TABLE IF NOT EXISTS examples(id INTEGER PRIMARY KEY AUTOINCREMENT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,topic TEXT,payload TEXT NOT NULL,quality_status TEXT NOT NULL DEFAULT 'human-approved')").run();await env.DB.prepare("CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)").run()})().catch(e=>{schemaPromise=null;throw e});await schemaPromise;return true}
async function callAI(env,modelId,messages,onToken,maxTokens=500){
 if(!env.AI||typeof env.AI.run!=="function")throw Error("Workers AI binding مش مفعّل.");
 const options={messages,stream:true,max_tokens:maxTokens,temperature:0.35};
 if(modelId.includes("gemma-4")){
  delete options.max_tokens;
  options.max_completion_tokens=maxTokens;
  options.chat_template_kwargs={enable_thinking:false};
 }
 if(modelId.includes("-lora")){
  if(!env.STUDENT_LORA_ID)throw Error("نموذج الطالب مضبوط على LoRA لكن STUDENT_LORA_ID غير مضاف في Cloudflare Variables.");
  options.lora=env.STUDENT_LORA_ID;
  options.raw=true;
 }
 let output=await env.AI.run(modelId,options);
 if(output instanceof Response&&!output.ok){
  const details=(await output.text()).slice(0,500);
  throw Error("Workers AI HTTP "+output.status+(details?": "+details:""));
 }
 let answer=await readAIStream(output,onToken);
 if(!answer.trim()){
  try{
   const retry=await env.AI.run(modelId,{...options,stream:false});
   answer=extractAIText(retry);
   if(answer.trim())onToken(answer);
  }catch(error){
   throw Error("النموذج "+modelId+" لم يُرجع نصاً في البث، وفشلت إعادة الطلب بدون بث: "+(error?.message||"خطأ غير معروف"));
  }
 }
 if(!answer.trim())throw Error("النموذج "+modelId+" أعاد استجابة فارغة حتى بعد إعادة المحاولة. أوقفنا الجولة بدل تقييم إجابة غير موجودة.");
 return answer.trim()
}
function parseJudge(text){const m=String(text).match(/\{[\s\S]*\}/);if(!m)return null;try{const x=JSON.parse(m[0]),score=Number(x.score),verdict=String(x.verdict||"").toUpperCase();if(!Number.isFinite(score)||score<0||score>100||!["ACCEPT","REVISE","REJECT"].includes(verdict))return null;return{score,verdict,reason:String(x.reason||"").slice(0,1000)}}catch{return null}}
async function saveExample(env,example,status){if(!env.DB)return false;await schema(env);await env.DB.prepare("INSERT INTO examples(topic,payload,quality_status) VALUES(?,?,?)").bind(String(example.topic||"").slice(0,300),JSON.stringify(example),status).run();return true}
function sse(request,env,stream){return new Response(stream,{headers:{"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-cache, no-transform","X-Content-Type-Options":"nosniff"}})}
async function arena(request,env){
 let body;try{body=await request.json()}catch{return json({error:"JSON غير صالح"},400)}
 const auto=body.autoGenerate===true,topic=String(body.topic||"general").slice(0,50);let prompt=String(body.prompt||"").trim();
 if(!auto&&(!prompt||prompt.length>8000))return json({error:"اكتب تحدياً مناسباً."},400);
 if(!env.AI)return json({error:"Workers AI binding غير مربوط."},503);
 const models={student:model(env,"STUDENT_MODEL"),teacherA:model(env,"TEACHER_A_MODEL"),teacherB:model(env,"TEACHER_B_MODEL")};
 const stream=new ReadableStream({async start(c){
  const emit=(type,data={})=>send(c,{type,...data});
  const ask=async(role,label,id,modelId,messages,limit)=>{emit("phase",{name:label});const text=await callAI(env,modelId,messages,t=>emit("token",{role,label,stream:id,text:t}),limit);if(!text||!text.trim())throw Error(label+": النموذج ما قدّم إجابة نصية، لذلك أوقفنا التقييم.");emit("message",{role,label,stream:id,text,summary:label+" اكتمل"});return text};
  try{
   if(auto){prompt=await ask("teacher","المعلّم يولّد تحدياً","challenge",models.teacherA,[{role:"system",content:"ولّد تحدياً تعليمياً واحداً واضحاً باللغة العربية، مناسباً لموضوع "+topic+". أعطِ نص التحدي فقط دون الحل."},{role:"user",content:"أنشئ تحدياً جديداً غير مكرر."}],180);emit("task",{text:prompt})}
   if(!prompt)throw Error("فشل توليد التحدي.");
   const first=await ask("student","الطالب · المحاولة الأولى","student1",models.student,[{role:"system",content:"أنت طالب في مختبر تعليمي. حاول حل المطلوب بنفسك واشرح خطوات الحل المفيدة بإيجاز."},{role:"user",content:prompt}],320);
   const reviewA=await ask("teacher","المعلّم A · مراجعة تفصيلية","teacherA",models.teacherA,[{role:"system",content:"أنت معلّم دقيق. افحص إجابة الطالب، اذكر الصحيح والأخطاء والنواقص، ثم أعطه إرشادات لتحسينها. لا تفترض أن الإجابة صحيحة."},{role:"user",content:"التحدي:\n"+prompt+"\n\nإجابة الطالب:\n"+first}],280);
   const reviewB=await ask("teacher","المعلّم B · مراجعة مستقلة وتقييم","teacherB",models.teacherB,[{role:"system",content:"أنت مقيّم مستقل. افحص السؤال وإجابة الطالب، واستفد من مراجعة A لكن لا توافق عليها تلقائياً. أعد في النهاية JSON صالحاً فقط بهذا الشكل: {\"score\":0-100,\"verdict\":\"ACCEPT|REVISE|REJECT\",\"reason\":\"سبب مختصر\"}. ACCEPT فقط للإجابة الصحيحة والمكتملة."},{role:"user",content:"التحدي:\n"+prompt+"\n\nإجابة الطالب الأولى:\n"+first+"\n\nمراجعة A:\n"+reviewA}],260);
   const judge=parseJudge(reviewB);
   if(!judge)throw Error("المعلّم B لم يُرجع تقييماً قابلاً للقراءة. أوقفنا الجلسة حتى لا نحفظ أو نعتمد نتيجة غير مؤكدة.");
   const revised=await ask("student","الطالب · المحاولة المحسّنة","student2",models.student,[{role:"system",content:"أنت طالب تتعلم من ملاحظات المعلّمين. حسّن إجابتك، لكن لا تقبل معلومة تشك أنها خاطئة دون توضيح."},{role:"user",content:"التحدي:\n"+prompt+"\n\nإجابتك الأولى:\n"+first+"\n\nمراجعة A:\n"+reviewA+"\n\nتقييم B:\n"+reviewB+"\n\nأعطِ الإجابة المحسّنة."}],520);
   const example={topic,prompt,messages:[{role:"user",content:prompt},{role:"student_initial",content:first},{role:"teacher_a_review",content:reviewA},{role:"teacher_b_review",content:reviewB},{role:"student_revised",content:revised}],evaluation:judge};
   let autoSaved=false;if(body.autoApprove===true&&judge?.verdict==="ACCEPT"&&judge.score>=85&&env.DB)autoSaved=await saveExample(env,example,"auto-approved-by-evaluation");
   emit("done",{example,judge,autoSaved,models});
  }catch(e){emit("error",{message:e?.message||"خطأ غير معروف"})}finally{c.close()}
 }});
 return sse(request,env,stream)
}
async function handle(request,env){
 const url=new URL(request.url);
 if(url.pathname==="/api/health")return json({ok:true,service:"Mini AI Academy",version:"1.0.0",ai:!!env.AI,database:!!env.DB});
 if(url.pathname.startsWith("/api/")&&!authorised(request,env))return json({error:env.ACADEMY_ACCESS_CODE?"رمز الدخول غير صحيح.":"لازم تضيف ACADEMY_ACCESS_CODE في Worker Secrets أولاً."},env.ACADEMY_ACCESS_CODE?401:503);
 if(url.pathname==="/api/config"){return json({models:{student:model(env,"STUDENT_MODEL"),teacherA:model(env,"TEACHER_A_MODEL"),teacherB:model(env,"TEACHER_B_MODEL")},database:!!env.DB,version:"1.0.0",freeQuotaNote:"Workers AI free allocation is limited; usage may pause when quota is exhausted."})}
 if(url.pathname==="/api/arena"&&request.method==="POST")return arena(request,env);
 if(url.pathname==="/api/examples"&&request.method==="POST"){if(!env.DB)return json({error:"قاعدة D1 مش مفعّلة على هذا النشر."},503);let ex;try{ex=await request.json()}catch{return json({error:"JSON غير صالح"},400)}if(!Array.isArray(ex.messages)||ex.messages.length<3)return json({error:"المثال ناقص."},400);await saveExample(env,ex,"human-approved");return json({ok:true},201)}
 if(url.pathname==="/api/examples/export"){if(!env.DB)return json({error:"قاعدة D1 مش مفعّلة."},503);await schema(env);const r=await env.DB.prepare("SELECT payload FROM examples ORDER BY id DESC LIMIT 3000").all();const body=(r.results||[]).map(x=>x.payload).join("\n");return new Response(body+(body?"\n":""),{headers:{"Content-Type":"application/x-ndjson; charset=utf-8","Content-Disposition":"attachment; filename=mini-ai-academy-dataset.jsonl"}})}
 if(url.pathname==="/api/stats"){if(!env.DB)return json({examples:null,database:false});await schema(env);const r=await env.DB.prepare("SELECT COUNT(*) AS n FROM examples").first();return json({examples:Number(r?.n||0),database:true})}
 if(request.method==="GET"&&env.ASSETS)return env.ASSETS.fetch(request);
 return json({error:"Not found"},404)
}
export default {fetch:handle};