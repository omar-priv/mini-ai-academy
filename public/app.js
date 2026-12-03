(()=>{
const $=id=>document.getElementById(id),api=(window.ACADEMY_CONFIG?.API_BASE||location.origin).replace(/\/$/,"");
let token=sessionStorage.getItem("academy-access")||"",controller=null,lastExample=null,streamNodes={},count=0,startAt=0,timer=null;
const DB_NAME="MiniAIAcademy",STORE="examples";
const clean=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function openDb(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:"id",autoIncrement:true})};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
async function localSave(example){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).add({...example,savedAt:new Date().toISOString()});tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=()=>{db.close();reject(tx.error)}})}
async function localAll(){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readonly"),req=tx.objectStore(STORE).getAll();req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);tx.oncomplete=()=>db.close()})}
function status(s,ok){$("status").textContent=s;$("status").style.color=ok?"#57d6a0":"#91a0b8"}
function log(type,msg){count++;$("events").textContent=count;const box=$("log");if(box.querySelector(".empty"))box.innerHTML="";const el=document.createElement("div");el.className="entry";el.innerHTML="<time>"+new Date().toLocaleTimeString()+"</time><span><b>"+clean(type)+"</b> · "+clean(msg)+"</span>";box.append(el);box.scrollTop=box.scrollHeight}
function bubble(role,label,id){const target=role==="student"?"studentFeed":"teacherFeed",box=$(target);if(box.querySelector(".empty"))box.innerHTML="";const el=document.createElement("div");el.className="bubble "+(role==="student"?"s":"t");el.innerHTML="<small>"+clean(label)+"</small><div></div>";box.append(el);box.scrollTop=box.scrollHeight;streamNodes[id]=el.querySelector("div");return streamNodes[id]}
async function refreshStats(){try{$("saved").textContent=(await localAll()).length}catch{$("saved").textContent="—"}}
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
 if(e.type==="modelFallback"){
  log("تحويل تلقائي",e.label+" · تعذّر "+e.from+"، انتقلنا إلى "+e.to);
  $("saveStatus").textContent="تم تجاوز تعثّر نموذج تلقائياً. النموذج البديل: "+e.to;
  return
 }
 if(e.type==="token"){if(!streamNodes[e.stream])bubble(e.role,e.label,e.stream);streamNodes[e.stream].textContent+=e.text;const id=e.role==="student"?"studentFeed":"teacherFeed";$(id).scrollTop=$(id).scrollHeight;return}
 if(e.type==="message"){if(streamNodes[e.stream])streamNodes[e.stream].textContent=e.text;else bubble(e.role,e.label,e.stream||("m"+count)).textContent=e.text;log(e.label,e.summary||e.text.slice(0,130));return}
 if(e.type==="done"){
  lastExample=e.example;$("save").disabled=!lastExample;
  const j=e.judge;
  if($("autoApprove").checked&&j?.verdict==="ACCEPT"&&j.score>=85){try{await localSave(lastExample);$("save").disabled=true;$("saveStatus").textContent="حُفظ المثال تلقائياً محلياً بعد اجتياز شرط الجودة."}catch(err){$("saveStatus").textContent="تعذّر الحفظ المحلي: "+err.message}}
  else $("saveStatus").textContent="المثال جاهز للمراجعة والحفظ. التقييم: "+(j?.score??"غير متاح")+" / 100.";
  await refreshStats();
  if(e.models){
   if(e.models.student)$("studentModel").textContent=e.models.student;
   if(e.models.teacherA||e.models.teacherB)$("teacherModels").textContent=(e.models.teacherA||"—")+" + "+(e.models.teacherB||"—");
  }
  log("اكتملت الجلسة","التقييم: "+(j?.score??"—")+" / 100 · "+(j?.verdict??"غير محدد"));
  $("state").textContent="مكتملة";$("live").textContent="DONE";
  document.querySelectorAll(".agent").forEach(el=>el.classList.remove("active"));return
 }
 if(e.type==="error"){
  lastExample=null;log("خطأ",e.message);$("state").textContent="فشلت الجلسة";
  $("save").disabled=true;$("saveStatus").textContent="الجلسة لم تكتمل؛ لم يتم اعتماد أو حفظ مثال. السبب: "+e.message;
  $("live").textContent="ERROR";document.querySelectorAll(".agent").forEach(el=>el.classList.remove("active"));return
 }
}
function parse(buffer,flush=false){const frames=buffer.split(/\r?\n\r?\n/),tail=frames.pop()||"";const handle=frame=>{const data=frame.split(/\r?\n/).filter(x=>x.startsWith("data:")).map(x=>x.slice(5).trim()).join("\n");if(data){try{eventData(JSON.parse(data))}catch(e){log("خطأ في قراءة الحدث",e.message)}}};for(const frame of frames)handle(frame);if(flush&&tail.trim())handle(tail);return flush?"":tail}
async function connect(){token=$("access").value.trim();if(!token){status("أدخل رمز الدخول",false);return}try{const r=await fetch(api+"/api/config",{headers:{"X-Academy-Access":token}}),d=await r.json();if(!r.ok)throw Error(d.error||"تعذر الاتصال");sessionStorage.setItem("academy-access",token);$("studentModel").textContent=d.models.student;$("teacherModels").textContent=d.models.teacherA+" + "+d.models.teacherB;if($("challengeCount"))$("challengeCount").textContent=d.challengeCount+" تحدياً معدّاً يدوياً مع معايير تصحيح.";status("متصل",true);$("saveStatus").textContent=d.database?"قاعدة البيانات السحابية متصلة.":"التخزين المحلي للمتصفح مفعّل حالياً؛ قاعدة D1 لم تُربط بعد.";await refreshStats()}catch(e){status(e.message,false)}}
async function start(auto){if(!token){alert("اتصل أولاً برمز الدخول.");return}const prompt=$("prompt").value.trim();if(!auto&&!prompt){alert("اكتب السؤال أو اختر توليد تحدٍ تلقائي.");return}controller=new AbortController();$("auto").disabled=$("manual").disabled=true;$("stop").disabled=false;$("save").disabled=true;$("state").textContent="تعمل";$("live").textContent="LIVE";$("studentFeed").innerHTML="";$("teacherFeed").innerHTML="";$("log").innerHTML="";count=0;streamNodes={};lastExample=null;$("events").textContent="0";startAt=Date.now();timer=setInterval(()=>{const n=Math.floor((Date.now()-startAt)/1000);$("elapsed").textContent=String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0")},1000);log("النظام","بدأت الجلسة");
try{const r=await fetch(api+"/api/arena",{method:"POST",headers:{"Content-Type":"application/json","X-Academy-Access":token},body:JSON.stringify({prompt,topic:$("topic").value,difficulty:$("difficulty").value,autoGenerate:auto,autoApprove:$("autoApprove").checked}),signal:controller.signal});if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.error||"HTTP "+r.status)}const reader=r.body.getReader(),dec=new TextDecoder();let buf="";while(true){const x=await reader.read();if(x.done){buf=parse(buf+dec.decode(),true);break}buf+=dec.decode(x.value,{stream:true});buf=parse(buf)}}catch(e){if(e.name!=="AbortError")log("خطأ",e.message)}finally{clearInterval(timer);controller=null;$("auto").disabled=$("manual").disabled=false;$("stop").disabled=true;if($("state").textContent==="تعمل"){$("state").textContent="توقفت";$("live").textContent="IDLE"}else if($("live").textContent==="LIVE")$("live").textContent="IDLE";document.querySelectorAll(".agent").forEach(el=>el.classList.remove("active"))}}
$("connect").onclick=connect;$("auto").onclick=()=>start(true);$("manual").onclick=()=>start(false);$("stop").onclick=()=>controller?.abort();
$("save").onclick=async()=>{if(!lastExample)return;try{await localSave(lastExample);$("saveStatus").textContent="تم حفظ المثال في تخزين المتصفح."; $("save").disabled=true;await refreshStats()}catch(e){$("saveStatus").textContent="فشل الحفظ المحلي: "+e.message}};
$("export").onclick=()=>{if(!lastExample)return alert("ما في مثال جاهز.");download([lastExample],"academy-example.jsonl")};
$("exportAll").onclick=async()=>{try{const rows=await localAll();if(!rows.length)return alert("ما في أمثلة محفوظة.");download(rows,"mini-ai-academy-dataset.jsonl")}catch(e){$("saveStatus").textContent=e.message}};
function download(rows,name){const blob=new Blob(rows.map(x=>JSON.stringify(x)+"\n"),{type:"application/x-ndjson"}),a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();URL.revokeObjectURL(a.href)}
if(token){$("access").value=token;connect()}else refreshStats();
})();