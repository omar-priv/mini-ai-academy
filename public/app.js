(()=>{
const $=id=>document.getElementById(id),api=(window.ACADEMY_CONFIG?.API_BASE||location.origin).replace(/\/$/,"");
let controller=null,lastExample=null,streamNodes={},count=0,startAt=0,timer=null,batchState=null;
const DB_NAME="MiniAIAcademy",STORE="examples";
const clean=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function openDb(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,2);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:"id",autoIncrement:true});if(!db.objectStoreNames.contains("questions"))db.createObjectStore("questions",{keyPath:"id",autoIncrement:true})};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
async function localSave(example){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite"),req=tx.objectStore(STORE).put({...example,savedAt:new Date().toISOString()});req.onsuccess=()=>{if(example.id==null)example.id=req.result};tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=()=>{db.close();reject(tx.error)}})}
async function localAll(){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readonly"),req=tx.objectStore(STORE).getAll();req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);tx.oncomplete=()=>db.close()})}
async function localQuestionSave(question){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction("questions","readwrite");tx.objectStore("questions").put({...question,savedAt:new Date().toISOString()});tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=()=>{db.close();reject(tx.error)}})}
async function localQuestions(){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction("questions","readonly"),req=tx.objectStore("questions").getAll();req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);tx.oncomplete=()=>db.close()})}
function makeTrainingRecord(example){const ref=example.teacherCorrection||example.teacherReference||{},answer=String(ref.answer||ref.referenceAnswer||"").trim(),prompt=String(example.prompt||"").trim(),approved=example.trainingApproved===true||(example.autoTeacherVerified===true&&ref.answerVerified!==false);if(!approved||!answer||!prompt)return null;const completion=[answer,ref.explanation?"\n\nالتفسير:\n"+ref.explanation:"",ref.whyThis?"\n\nلماذا هذا الحل؟\n"+ref.whyThis:"",ref.whyNot?"\n\nلماذا لا نختار البدائل الأخرى؟\n"+ref.whyNot:""].join("");return {messages:[{role:"system",content:"أنت مساعد عربي متخصص في هندسة البرمجيات وعلم النفس المبني على الأدلة. ميّز بين الحقيقة والافتراض، وقدّم حلولاً قابلة للتحقق، واشرح سبب اختيار الإجابة بإيجاز. لا تشخّص الأشخاص من وصف مختصر."},{role:"user",content:prompt},{role:"assistant",content:completion}]}}
function refreshCorrectionButtons(){const feedback=$("teacherFeedback")?.value.trim()||"",answer=$("teacherAnswer")?.value.trim()||"";if($("extraTraining"))$("extraTraining").disabled=!lastExample||(!feedback&&!answer);if($("approveTraining"))$("approveTraining").disabled=!lastExample||answer.length<10}
function status(s,ok){$("status").textContent=s;$("status").style.color=ok?"#57d6a0":"#91a0b8"}
function log(type,msg){count++;$("events").textContent=count;const box=$("log");if(box.querySelector(".empty"))box.innerHTML="";const el=document.createElement("div");el.className="entry";el.innerHTML="<time>"+new Date().toLocaleTimeString()+"</time><span><b>"+clean(type)+"</b> · "+clean(msg)+"</span>";box.append(el);box.scrollTop=box.scrollHeight}
function bubble(role,label,id){const target=role==="student"?"studentFeed":"teacherFeed",box=$(target);if(box.querySelector(".empty"))box.innerHTML="";const el=document.createElement("div");el.className="bubble "+(role==="student"?"s":"t");el.innerHTML="<small>"+clean(label)+"</small><div></div>";box.append(el);box.scrollTop=box.scrollHeight;streamNodes[id]=el.querySelector("div");return streamNodes[id]}
async function refreshStats(){try{const rows=await localAll(),questions=await localQuestions();$("saved").textContent=rows.length;$("trainingCount").textContent=rows.filter(x=>makeTrainingRecord(x)).length;$("customQuestionCount").textContent=questions.length;if($("bankTotal"))$("bankTotal").textContent="500";const picker=$("savedQuestionPicker");if(picker){picker.innerHTML='<option value="">اختر سؤالاً محفوظاً...</option>'+questions.map(q=>'<option value="'+q.id+'">'+clean(q.topic==="psychology"?"علم النفس":"برمجة")+" · "+clean(String(q.prompt||"").slice(0,65))+'</option>').join("")}const reviewPicker=$("savedExamplePicker");if(reviewPicker){const candidates=rows.filter(row=>!makeTrainingRecord(row));reviewPicker.innerHTML='<option value="">اختر محاولة سابقة...</option>'+candidates.map(row=>'<option value="'+clean(row.id)+'">'+clean(row.topic||"عام")+" · "+clean(row.difficulty||"")+" · "+clean(String(row.prompt||"سؤال محفوظ").slice(0,55))+'</option>').join("")}}catch{$("saved").textContent="—"}}
async function eventData(e){
 if(e.type==="phase"){
  log("مرحلة",e.name);$("state").textContent=e.name;
  document.querySelectorAll(".agent").forEach(el=>el.classList.remove("active"));
  const active=e.name.includes("الطالب")?$("studentAgent"):$("teacherAgent");
  if(active)active.classList.add("active");
  return
 }
 if(e.type==="task"){
  bubble("teacher","التحدي الجديد","task").textContent=e.text;
  const meta=$("challengeMeta");
  if(meta)meta.textContent=(e.difficulty||"").toUpperCase()+" · "+(e.topic||"")+(e.challengeId?" · "+e.challengeId:"");
  log("التحدي",e.text);return
 }
 if(e.type==="research"){log("بحث خارجي","تم العثور على "+e.count+" مقتطفات بحث. المعلم يراجعها كمعلومات غير موثوقة.");return}
 if(e.type==="modelFallback"){
  log("تحويل تلقائي",e.label+" · تعذّر "+e.from+"، انتقلنا إلى "+e.to);
  $("saveStatus").textContent="تم تجاوز تعثّر نموذج تلقائياً. النموذج البديل: "+e.to;
  return
 }
 if(e.type==="token"){if(!streamNodes[e.stream])bubble(e.role,e.label,e.stream);streamNodes[e.stream].textContent+=e.text;const id=e.role==="student"?"studentFeed":"teacherFeed";$(id).scrollTop=$(id).scrollHeight;return}
 if(e.type==="message"){if(streamNodes[e.stream])streamNodes[e.stream].textContent=e.text;else bubble(e.role,e.label,e.stream||("m"+count)).textContent=e.text;log(e.label,e.summary||e.text.slice(0,130));return}
 if(e.type==="saveWarning"){log("تنبيه الحفظ",e.message);return}
 if(e.type==="done"){
  lastExample=e.example;$("save").disabled=!lastExample;
  if($("correctionPanel"))$("correctionPanel").hidden=false;
  const reference=lastExample?.teacherCorrection||{};
  if($("teacherFeedback"))$("teacherFeedback").value=[reference.explanation,reference.whyThis,reference.whyNot].filter(Boolean).join("\n\n");
  if($("teacherAnswer"))$("teacherAnswer").value=reference.answer||"";
  if($("correctionStatus"))$("correctionStatus").textContent=lastExample?.autoTeacherVerified?"المعلمان أنشآ وراجعا إجابة مرجعية؛ المثال دخل تلقائياً في بيانات التدريب.":"المحاولة محفوظة تلقائياً، لكن الإجابة المرجعية تحتاج مراجعة قبل إدخالها في التدريب.";
  refreshCorrectionButtons();
  try{
   await localSave(lastExample);
   $("save").disabled=true;
   const verified=!!lastExample?.autoTeacherVerified;
   const cloud=e.autoSaved?" وحُفظت نسخة D1 السحابية.":(e.saveResult?.localOnly?" التخزين السحابي غير مربوط، والنسخة المحلية محفوظة.":"");
   $("saveStatus").textContent="حُفظت المحاولة تلقائياً"+(verified?" وهي مؤهلة للتدريب.":"، وتحتاج مراجعة المعلم.")+cloud;
  }catch(err){$("saveStatus").textContent="تعذّر الحفظ المحلي: "+err.message}
  await refreshStats();
  if(e.models){
   if(e.models.student)$("studentModel").textContent=e.models.student;
   if(e.models.teacherA||e.models.teacherB)$("teacherModels").textContent=(e.models.teacherA||"—")+" + "+(e.models.teacherB||"—");
  }
  const j=e.judge;
  log("اكتملت الجلسة","التقييم: "+(j?.score??"—")+" / 100 · "+(j?.verdict??"غير محدد")+" · حفظ تلقائي");
  $("state").textContent="مكتملة";$("live").textContent="DONE";
  document.querySelectorAll(".agent").forEach(el=>el.classList.remove("active"));return
 }
 if(e.type==="partial"){
  try{await localSave(e.example);await refreshStats();log("حفظ محاولة جزئية","حُفظت الإجابات المتوفرة رغم فشل أحد النماذج. تُراجع لاحقاً ولا تدخل التدريب تلقائياً.");
   $("saveStatus").textContent="انحفظت المحاولة الجزئية تلقائياً للمراجعة؛ لم تدخل بيانات تدريب لأن المعلم لم يكمل التحقق.";
  }catch(error){$("saveStatus").textContent="تعذر حفظ المحاولة الجزئية: "+error.message}
  return
 }
 if(e.type==="error"){
  lastExample=null;if($("correctionPanel"))$("correctionPanel").hidden=true;log("خطأ",e.message);$("state").textContent="فشلت الجلسة";
  $("save").disabled=true;$("saveStatus").textContent="الجلسة لم تكتمل. أي إجابات وصلت قبل التعطّل حُفظت كمحاولة جزئية للمراجعة، لكنها لم تدخل بيانات تدريب الأوزان. السبب: "+e.message;
  $("live").textContent="ERROR";document.querySelectorAll(".agent").forEach(el=>el.classList.remove("active"));return
 }
}
async function parse(buffer,flush=false){
 const frames=buffer.split(/\r?\n\r?\n/),tail=frames.pop()||"";
 const handle=async frame=>{const data=frame.split(/\r?\n/).filter(x=>x.startsWith("data:")).map(x=>x.slice(5).trim()).join("\n");if(data){try{await eventData(JSON.parse(data))}catch(e){log("خطأ في قراءة الحدث",e.message)}}};
 for(const frame of frames)await handle(frame);
 if(flush&&tail.trim())await handle(tail);
 return flush?"":tail;
}
async function connect(){try{const r=await fetch(api+"/api/config"),d=await r.json();if(!r.ok)throw Error(d.error||"تعذر الاتصال");$("studentModel").textContent=d.models.student;$("teacherModels").textContent=d.models.teacherA+" + "+d.models.teacherB;if($("challengeCount"))$("challengeCount").textContent=d.challengeCount+" سؤالاً · "+(d.challengeCounts?.programming||250)+" برمجة + "+(d.challengeCounts?.psychology||250)+" علم نفس";if($("bankTotal"))$("bankTotal").textContent=d.challengeCount;status("متصل · تجربة مفتوحة",true);$("saveStatus").textContent=d.database?"قاعدة البيانات السحابية متصلة.":"التخزين المحلي للمتصفح مفعّل حالياً؛ قاعدة D1 لم تُربط بعد.";if(d.trainedStudentActive){$("studentModel").textContent=d.trainingRuntimeModel+" · نموذج مدرّب";$("saveStatus").textContent="نسخة الطالب المدربة مفعّلة عبر Cloudflare LoRA."}await refreshStats()}catch(e){status(e.message,false)}}
async function start(auto,questionOverride=null){
 const question=questionOverride&&typeof questionOverride==="object"?questionOverride:{};
 const prompt=String(question.prompt||$("prompt").value||"").trim();
 if(!auto&&!prompt){if(!batchState?.running)alert("اكتب سؤالاً أو استورد بنك أسئلة أولاً.");return null}
 controller=new AbortController();$("auto").disabled=$("manual").disabled=true;$("stop").disabled=false;$("save").disabled=true;
 $("state").textContent="تعمل";$("live").textContent="LIVE";$("studentFeed").innerHTML="";$("teacherFeed").innerHTML="";$("log").innerHTML="";
 count=0;streamNodes={};lastExample=null;if($("correctionPanel"))$("correctionPanel").hidden=true;if($("approveTraining"))$("approveTraining").disabled=true;if($("extraTraining"))$("extraTraining").disabled=true;
 $("events").textContent="0";startAt=Date.now();
 if(timer)clearInterval(timer);
 timer=setInterval(()=>{const n=Math.floor((Date.now()-startAt)/1000);$("elapsed").textContent=String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0")},1000);
 log("النظام",batchState?.running?"بدأت جلسة من التدريب التلقائي":"بدأت الجلسة");
 try{
  const payload={prompt,topic:question.topic||$("topic").value,difficulty:question.difficulty||$("difficulty").value,autoGenerate:auto,questionId:question.id||null,rubric:question.rubric||"",providedAnswer:question.referenceAnswer||"",research:$("teacherWebSearch")?.checked===true};
  const r=await fetch(api+"/api/arena",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:controller.signal});
  if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.error||"HTTP "+r.status)}
  const reader=r.body.getReader(),dec=new TextDecoder();let buf="";
  while(true){const x=await reader.read();if(x.done){buf=await parse(buf+dec.decode(),true);break}buf+=dec.decode(x.value,{stream:true});buf=await parse(buf)}
 }catch(e){if(e.name!=="AbortError"){log("خطأ",e.message);$("saveStatus").textContent="فشل السؤال الحالي: "+e.message}}
 finally{if(timer){clearInterval(timer);timer=null}controller=null;if(!batchState?.running){$("auto").disabled=$("manual").disabled=false;$("stop").disabled=true}
  if($("state").textContent==="تعمل"){$("state").textContent="توقفت";$("live").textContent="IDLE"}else if($("live").textContent==="LIVE")$("live").textContent="IDLE";
  document.querySelectorAll(".agent").forEach(el=>el.classList.remove("active"))
 }
 return lastExample;
}
$("auto").onclick=()=>start(true);$("manual").onclick=()=>start(false);$("stop").onclick=()=>{if(batchState){batchState.stop=true;batchState.paused=false;controller?.abort();$("batchStatus").textContent="جاري إيقاف التدريب بعد إنهاء الجلسة الحالية..."}else controller?.abort()};
$("save").onclick=async()=>{if(!lastExample)return;try{await localSave(lastExample);$("saveStatus").textContent="تم حفظ المثال في تخزين المتصفح."; $("save").disabled=true;await refreshStats()}catch(e){$("saveStatus").textContent="فشل الحفظ المحلي: "+e.message}};
$("export").onclick=()=>{if(!lastExample)return alert("ما في مثال جاهز.");download([lastExample],"academy-example.jsonl")};
$("exportAll").onclick=async()=>{try{const rows=await localAll();if(!rows.length)return alert("ما في أمثلة محفوظة.");download(rows,"mini-ai-academy-dataset.jsonl")}catch(e){$("saveStatus").textContent=e.message}};
function download(rows,name){downloadText(rows.map(x=>JSON.stringify(x)).join("\n")+"\n",name)}
function downloadText(text,name){const blob=new Blob([text],{type:"application/x-ndjson;charset=utf-8"}),a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
async function runExtraTraining(){if(!lastExample)return;const feedback=$("teacherFeedback").value.trim(),referenceAnswer=$("teacherAnswer").value.trim();if(!feedback&&!referenceAnswer)return;const button=$("extraTraining");button.disabled=true;button.textContent="جاري إعادة المحاولة...";try{const revised=lastExample.extraPracticeAnswer||lastExample.messages.find(m=>m.role==="student_revised")?.content||"";const response=await fetch(api+"/api/practice",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:lastExample.prompt,previousAnswer:revised,feedback,referenceAnswer})});const data=await response.json();if(!response.ok)throw Error(data.error||"تعذرت المحاولة");const id="extra-"+Date.now();bubble("student","الطالب · تدريب إضافي",id).textContent=data.answer;lastExample.extraPracticeAnswer=data.answer;lastExample.practiceModel=data.model;lastExample.messages.push({role:"teacher_correction",content:"ملاحظة المعلم:\n"+feedback+"\nالإجابة المرجعية:\n"+referenceAnswer},{role:"student_extra_practice",content:data.answer});log("زيادة تدريب","أعاد الطالب المحاولة باستخدام تصحيح المعلم. لم تتغير الأوزان.");$("correctionStatus").textContent="اكتملت محاولة إضافية. راجع الإجابة، ثم عدّل الإجابة المرجعية قبل اعتمادها.";refreshCorrectionButtons()}catch(error){$("correctionStatus").textContent="فشلت المحاولة الإضافية: "+error.message}finally{button.textContent="زيادة تدريب الطالب";refreshCorrectionButtons()}}
async function approveTrainingExample(){if(!lastExample)return;const answer=$("teacherAnswer").value.trim(),feedback=$("teacherFeedback").value.trim();if(answer.length<10){$("correctionStatus").textContent="اكتب إجابة مرجعية كاملة قبل الاعتماد.";return}lastExample.teacherCorrection={...(lastExample.teacherCorrection||{}),feedback,answer,approved:true,answerVerified:true,approvedAt:new Date().toISOString()};lastExample.trainingApproved=true;lastExample.id=lastExample.id||("human-"+Date.now()+"-"+Math.random().toString(36).slice(2));try{await localSave(lastExample);let cloud="";try{const r=await fetch(api+"/api/examples",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(lastExample)});const d=await r.json().catch(()=>({}));if(r.ok)cloud=d.trainingReady?" وحُفظت نسخة سحابية جاهزة للتدريب.":" والحفظ السحابي اكتمل.";else cloud=" قاعدة D1 غير مربوطة؛ بقيت النسخة محلياً."}catch{cloud=" تعذر الحفظ السحابي؛ بقيت النسخة محلياً."}$("correctionStatus").textContent="اعتمدت الإجابة بشرياً وحُفظت محلياً لبيانات التدريب."+cloud;$("approveTraining").disabled=true;await refreshStats()}catch(error){$("correctionStatus").textContent="فشل الحفظ المحلي: "+error.message}}
async function exportTrainingData(){try{const rows=await localAll(),records=rows.map(makeTrainingRecord).filter(Boolean),seen=new Set(),unique=[];for(const item of records){const key=JSON.stringify(item.messages);if(!seen.has(key)){seen.add(key);unique.push(item)}}try{const r=await fetch(api+"/api/training/export");if(r.ok){const raw=await r.text();for(const line of raw.split(/\r?\n/)){if(!line.trim())continue;try{const item=JSON.parse(line),key=JSON.stringify(item.messages);if(item.messages&&!seen.has(key)){seen.add(key);unique.push(item)}}catch{}}}}catch{}if(!unique.length){$("correctionStatus").textContent="ما في أمثلة معتمدة بعد. صحّح إجابة ثم اعتمدها أولاً.";return}download(unique,"mini-ai-academy-training.jsonl");$("correctionStatus").textContent="تم تصدير "+unique.length+" مثالاً معتمداً بصيغة SFT."}catch(error){$("correctionStatus").textContent="تعذر تصدير البيانات: "+error.message}}
async function addCustomQuestion(){
 const question={id:"custom-"+Date.now()+"-"+Math.random().toString(36).slice(2),source:"custom",topic:$("customTopic").value,difficulty:$("customDifficulty").value,prompt:$("customPrompt").value.trim(),referenceAnswer:$("customReference").value.trim(),rubric:$("customRubric").value.trim()};
 if(question.prompt.length<20){$("customQuestionStatus").textContent="اكتب سؤالاً واضحاً من 20 حرفاً على الأقل. الإجابة المرجعية والمعيار اختياريان.";return}
 try{await localQuestionSave(question);let note="حُفظ السؤال بهذا المتصفح وسيحلّه المعلم من الصفر.";try{const r=await fetch(api+"/api/questions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(question)});if(r.ok)note+=" وتم حفظه سحابياً.";else note+=" قاعدة D1 غير مربوطة؛ النسخة المحلية محفوظة."}catch{note+=" تعذر الحفظ السحابي؛ النسخة المحلية محفوظة."}
  $("customQuestionStatus").textContent=note;$("customPrompt").value="";$("customReference").value="";$("customRubric").value="";await refreshStats()
 }catch(error){$("customQuestionStatus").textContent="فشل الحفظ: "+error.message}
}
function parseCsvRows(text){
 const lines=String(text||"").split(/\r?\n/).filter(line=>line.trim());
 const parseLine=line=>{const out=[];let value="",quoted=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'&&quoted&&line[i+1]==='"'){value+='"';i++}else if(ch==='"')quoted=!quoted;else if(ch===","&&!quoted){out.push(value.trim());value=""}else value+=ch}out.push(value.trim());return out};
 if(lines.length<2)return [];
 const headers=parseLine(lines.shift()).map(x=>x.toLowerCase());
 return lines.map(line=>{const values=parseLine(line),row={};headers.forEach((header,index)=>row[header]=values[index]||"");return row});
}
function normalizeImportedQuestion(row,index){
 if(typeof row==="string")row={prompt:row};if(!row||typeof row!=="object")return null;
 const messages=Array.isArray(row.messages)?row.messages:[];
 const prompt=String(row.prompt||row.question||row.text||row.problem||row.task||messages.find(item=>item&&item.role==="user")?.content||"").trim();if(prompt.length<20)return null;
 const rawTopic=String(row.topic||row.category||row.subject||$("customTopic")?.value||"programming").toLowerCase();
 const topic=rawTopic.includes("psych")||rawTopic.includes("نفس")||rawTopic.includes("سلوك")?"psychology":"programming";
 const rawDifficulty=String(row.difficulty||row.level||"expert").toLowerCase();
 const difficulty=rawDifficulty.includes("hard")||rawDifficulty.includes("متقدم")?"hard":"expert";
 return {id:"import-"+Date.now()+"-"+index+"-"+Math.random().toString(36).slice(2),source:"uploaded-bank",topic,difficulty,prompt,rubric:String(row.rubric||row.gradingRubric||"").trim(),referenceAnswer:String(row.referenceAnswer||row.answer||row.expected_answer||messages.find(item=>item&&item.role==="assistant")?.content||"").trim()};
}
async function importQuestionBank(){
 const file=$("questionBankFile")?.files?.[0];if(!file){$("importStatus").textContent="اختَر ملف بنك الأسئلة أولاً.";return}
 const button=$("importQuestionBank");button.disabled=true;$("importStatus").textContent="جاري قراءة الملف...";
 try{
  const text=await file.text();let rows=[];const lower=file.name.toLowerCase();
  if(lower.endsWith(".csv"))rows=parseCsvRows(text);
  else if(lower.endsWith(".txt")){const groups=text.split(/\n\s*\n/).filter(part=>part.trim());rows=(groups.length>1?groups: text.split(/\r?\n/).filter(line=>line.trim())).map(prompt=>({prompt:prompt.trim()}))}
  else if(lower.endsWith(".jsonl"))rows=text.split(/\r?\n/).filter(line=>line.trim()).map(line=>JSON.parse(line));
  else{const parsed=JSON.parse(text);rows=Array.isArray(parsed)?parsed:(Array.isArray(parsed.questions)?parsed.questions:Array.isArray(parsed.items)?parsed.items:[])}
  const questions=rows.map(normalizeImportedQuestion).filter(Boolean);
  if(!questions.length)throw Error("ما لقيت أسئلة واضحة. استخدم عمود prompt أو question، أو افصل أسئلة TXT بسطر فارغ.");
  for(const question of questions)await localQuestionSave(question);
  let cloud="";try{const response=await fetch(api+"/api/questions/bulk",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({questions})});const result=await response.json().catch(()=>({}));if(response.ok&&!result.localOnly)cloud=" وتم حفظها سحابياً."}catch{}
  $("importStatus").textContent="استوردت "+questions.length+" سؤالاً وحفظتها تلقائياً."+cloud;$("questionBankFile").value="";await refreshStats();
 }catch(error){$("importStatus").textContent="فشل الاستيراد: "+error.message}finally{button.disabled=false}
}
async function runAutoBatch(questions,label){
 if(batchState?.running)return;if(!Array.isArray(questions)||!questions.length){$("batchStatus").textContent="ما في أسئلة للتدريب. استورد ملفاً أو استخدم بنك الأكاديمية.";return}
 batchState={running:true,paused:false,stop:false};let completed=0,failed=0,verified=0;
 $("autoTrainBank").disabled=$("autoTrainImported").disabled=true;$("batchPause").disabled=$("batchStop").disabled=false;
 $("batchProgress").max=questions.length;$("batchProgress").value=0;$("batchStatus").textContent="بدأ التدريب التلقائي: "+label+" · "+questions.length+" سؤالاً.";
 try{for(let index=0;index<questions.length;index++){
  while(batchState?.paused&&!batchState.stop)await new Promise(resolve=>setTimeout(resolve,250));if(!batchState||batchState.stop)break;
  const question=questions[index];$("batchStatus").textContent="السؤال "+(index+1)+" / "+questions.length+" · "+label;
  const result=await start(false,question);if(result){completed++;if(makeTrainingRecord(result))verified++;batchState.failStreak=0}else{failed++;batchState.failStreak=(batchState.failStreak||0)+1}
  $("batchProgress").value=index+1;$("batchStatus").textContent="التقدم "+(index+1)+" / "+questions.length+" · محفوظ "+completed+" · صالح للتدريب "+verified+" · فشل "+failed;
  await refreshStats();if(batchState?.stop)break;if(batchState.failStreak>=3){batchState.paused=true;$("batchPause").textContent="استئناف التدريب";$("batchStatus").textContent="توقّف مؤقتاً بعد 3 إخفاقات متتالية لتجنب استهلاك الحصة. افحص الاتصال أو الحصة ثم استأنف.";log("إيقاف وقائي","3 أسئلة متتالية فشلت؛ التدريب متوقف حتى تستأنف.");}await new Promise(resolve=>setTimeout(resolve,650));
 }}finally{
  const stopped=!!batchState?.stop;batchState=null;$("autoTrainBank").disabled=$("autoTrainImported").disabled=false;$("batchPause").disabled=$("batchStop").disabled=true;$("batchPause").textContent="إيقاف مؤقت";
  $("batchStatus").textContent=(stopped?"أُوقف التدريب":"انتهى التدريب")+" · مكتمل "+completed+" · صالح للتدريب "+verified+" · فشل "+failed+" من "+questions.length+". كل محاولة مكتملة محفوظة تلقائياً.";await refreshStats();
 }
}
async function trainBuiltInBank(){
 const button=$("autoTrainBank");button.disabled=true;$("batchStatus").textContent="جاري تحميل بنك الأكاديمية...";
 try{const response=await fetch(api+"/api/challenges");const data=await response.json();if(!response.ok)throw Error(data.error||"تعذر تحميل البنك");await runAutoBatch(data.questions||[],"بنك الأكاديمية")}catch(error){$("batchStatus").textContent="تعذر بدء التدريب: "+error.message;button.disabled=false}
}
async function trainImportedBank(){const local=await localQuestions();let cloud=[];try{const response=await fetch(api+"/api/questions");if(response.ok){const data=await response.json();cloud=Array.isArray(data.questions)?data.questions:[]}}catch{}const seen=new Set(),questions=[];for(const item of [...local,...cloud]){const key=String(item.topic||"programming")+"::"+String(item.prompt||"").trim().toLowerCase();if(item.prompt&& !seen.has(key)){seen.add(key);questions.push(item)}}if(!questions.length){$("batchStatus").textContent="استورد بنك أسئلة أولاً أو أضف أسئلة محفوظة.";return}for(const question of questions){if(question.id!=null)await localQuestionSave(question)}await refreshStats();await runAutoBatch(questions,"بنكك المستورد")}
$("autoTrainBank")?.addEventListener("click",trainBuiltInBank);
$("autoTrainImported")?.addEventListener("click",trainImportedBank);
$("importQuestionBank")?.addEventListener("click",importQuestionBank);
$("batchPause")?.addEventListener("click",()=>{if(!batchState)return;batchState.paused=!batchState.paused;$("batchPause").textContent=batchState.paused?"استئناف التدريب":"إيقاف مؤقت";$("batchStatus").textContent=batchState.paused?"التدريب متوقف مؤقتاً بعد السؤال الجاري.":"تم استئناف التدريب التلقائي."});
$("batchStop")?.addEventListener("click",()=>{if(!batchState)return;batchState.stop=true;batchState.paused=false;controller?.abort();$("batchStatus").textContent="جاري إيقاف التدريب..."});
$("teacherFeedback")?.addEventListener("input",refreshCorrectionButtons);$("teacherAnswer")?.addEventListener("input",refreshCorrectionButtons);
$("extraTraining")?.addEventListener("click",runExtraTraining);$("approveTraining")?.addEventListener("click",approveTrainingExample);$("exportTraining")?.addEventListener("click",exportTrainingData);$("addCustomQuestion")?.addEventListener("click",addCustomQuestion);
$("loadSavedExample")?.addEventListener("click",async()=>{const selected=$("savedExamplePicker").value;if(!selected)return;const rows=await localAll(),example=rows.find(row=>String(row.id)===String(selected));if(!example)return;lastExample=example;$("correctionPanel").hidden=false;const messages=Array.isArray(example.messages)?example.messages:[];const priorReview=messages.find(item=>item.role==="teacher_a_review")?.content||messages.find(item=>item.role==="teacher_b_review")?.content||"";const priorAnswer=example.teacherCorrection?.answer||messages.find(item=>item.role==="student_revised")?.content||messages.find(item=>item.role==="student_initial")?.content||"";$("teacherFeedback").value=example.teacherCorrection?.feedback||priorReview;$("teacherAnswer").value=priorAnswer;$("correctionStatus").textContent="هذا مثال محفوظ سابقاً. راجع إجابة الطالب وعدّل الإجابة المرجعية بنفسك قبل الاعتماد للتدريب.";$("approveTraining").disabled=$("teacherAnswer").value.trim().length<10;$("extraTraining").disabled=!($("teacherFeedback").value.trim()||$("teacherAnswer").value.trim());$("saveStatus").textContent="تم تحميل مثال سابق للمراجعة؛ لم نعدّل بياناته بعد.";$("correctionPanel").scrollIntoView({behavior:"smooth",block:"center"})});
$("loadSavedQuestion")?.addEventListener("click",async()=>{const selected=$("savedQuestionPicker").value;if(!selected)return;const questions=await localQuestions(),question=questions.find(q=>String(q.id)===String(selected));if(question){$("topic").value=question.topic;$("difficulty").value=question.difficulty;$("prompt").value=question.prompt;$("customQuestionStatus").textContent="تم تحميل السؤال في حقل الجولة."}});
try{sessionStorage.removeItem("academy-access")}catch{}
connect();
})();