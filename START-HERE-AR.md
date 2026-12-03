# دليل تشغيل Mini AI Academy

## 1) المشروع صار بمستودع مستقل

- المستودع: `omar-priv/mini-ai-academy`
- الفرع الرئيسي: `main`
- ملفات التطبيق في جذر المستودع مباشرة.
- ما في اعتماد على rdp-test أو أي مشروع ثاني.

## 2) ربط Cloudflare بالنشر

من Cloudflare Dashboard:
1. افتح Workers & Pages.
2. اختر Create application ثم Worker.
3. اربط GitHub واختر المستودع `omar-priv/mini-ai-academy`.
4. اختر الفرع `main`.
5. Root directory: `/` أو اتركه فارغاً حتى يستخدم جذر المستودع.
6. Worker name: `mini-ai-academy`.
7. Build command: `npm test`.
8. Deploy command: `npx wrangler deploy`.
9. ابدأ النشر.

إذا طلب Cloudflare Build system اختيار إصدار Node، اختَر Node 22 أو أحدث LTS.

## 3) إضافة رمز الدخول

بعد أول نشر:
1. افتح Worker باسم `mini-ai-academy`.
2. Settings ثم Variables and Secrets.
3. أضف Secret اسمه `ACADEMY_ACCESS_CODE`.
4. أنشئ رمزاً طويلاً وعشوائياً.
5. احفظه ثم أعد النشر إذا طلب Cloudflare ذلك.
6. افتح رابط `workers.dev`، اكتب الرمز في خانة الدخول، واضغط اتصال.

لا تضع الرمز في GitHub ولا ترسله في المحادثة.

## 4) النماذج الافتراضية

| الدور | النموذج |
|---|---|
| الطالب | `@cf/google/gemma-4-26b-a4b-it` |
| المعلّم A | `@cf/zai-org/glm-4.7-flash` |
| المعلّم B | `@cf/qwen/qwen3.8-27b` |

النماذج تعمل عبر Workers AI، ولا تحتاج مفاتيح API منفصلة. الوصول والحصص ممكن تتغير. خليك على خطة Workers Free ولا تضيف وسيلة دفع أو تفعّل خطة مدفوعة.

## 5) كيف تستخدم الأكاديمية؟

- **ولّد تحدياً وابدأ:** المعلّم ينشئ تحدياً تلقائياً.
- **ابدأ بالسؤال:** تكتب أنت التحدي.
- الطالب يحاول أولاً.
- المعلّم A يراجع.
- المعلّم B يقيّم بشكل مستقل.
- الطالب يحسّن إجابته.
- فعّل الحفظ التلقائي فقط إذا بدك نحفظ الأمثلة التي حصلت على ACCEPT ودرجة 85 أو أعلى.
- زر تنزيل كل الأمثلة يصدّر ملف JSONL من المتصفح.

الأمثلة محفوظة في المتصفح نفسه باستخدام IndexedDB، مش في قاعدة سحابية مشتركة. خذ نسخة JSONL احتياطية قبل تغيير الجهاز أو مسح بيانات المتصفح.

## 6) التدريب

التدريب مش شغال تلقائياً على كل جلسة. الأكاديمية تجمع الأمثلة وتصدرها، وملف `training/kaggle_lora_starter.ipynb` هو بداية تجربة LoRA على Kaggle GPU.

التدريب المجاني غير مضمون: GPU قد لا يتوفر، ونموذج 7B قد لا يناسب ذاكرة GPU المجانية. لا تدفع أو تفعّل خطة مدفوعة لمعالجة ذلك.

بعد إنتاج LoRA متوافق، يمكن رفعه إلى Cloudflare Workers AI، ثم تغيير:
- `STUDENT_MODEL` إلى `@cf/mistral/mistral-7b-instruct-v0.2-lora`
- `STUDENT_LORA_ID` إلى اسم أو ID للـfine-tune الذي رفعته.

هذا التفعيل خطوة منفصلة، وليس زرّاً تلقائياً في النسخة الحالية.

## 7) فحص المشاكل

- `/api/health` يعرض حالة Worker والـAI binding بدون كشف الأسرار.
- إذا ظهرت رسالة 401، تأكد من رمز `ACADEMY_ACCESS_CODE`.
- إذا ظهرت رسالة نفاد حصة أو 429، توقف عن إرسال الجلسات وانتظر تجدد الحصة المجانية.
- إذا فشل نموذج بعينه، راجع Cloudflare Workers AI model catalog وغيّر متغير النموذج إلى ID نشط ومتاح على الخطة المجانية.
- لا ترسل API Tokens أو Secrets في صور الأخطاء أو المحادثات.

## 8) فحص GitHub

GitHub Actions يشغّل فحص syntax لملفي:
- `src/index.js`
- `public/app.js`

نجاح الفحص يعني أن JavaScript صالح نحوياً؛ لا يعني أن Cloudflare نشره أو أن كل نموذج نجح في inference.
