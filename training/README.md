# تدريب Mistral 7B بإضافة LoRA وربطها بـCloudflare

**النموذج المستهدف:** `mistralai/Mistral-7B-Instruct-v0.2`

**نموذج التشغيل بعد الرفع:** `@cf/mistral/mistral-7b-instruct-v0.2-lora`

هذا هو المسار الصحيح حالياً لربط أوزان LoRA مدرّبة مع Cloudflare. اخترناه بدل Gemma 2B لأن Cloudflare أعلن إيقاف `@cf/google/gemma-2b-it-lora` بتاريخ 20 نوفمبر 2026. لا تستخدم دفتر Gemma القديم.

## شو اللي بتتغير أوزانه؟

LoRA يدرّب مصفوفات إضافية صغيرة متصلة بطبقات النموذج، بينما أوزان Mistral الأساسية تظل ثابتة. هذي أوزان مدرّبة فعلياً وليست مجرد ملف أسئلة. الخيار أخف بكثير من إعادة تدريب جميع أوزان 7B.

إعدادات Adapter:
- الأساس: Mistral 7B Instruct v0.2.
- LoRA rank: 8.
- الطبقات: `q_proj` و`v_proj`.
- لا نستخدم quantization أثناء التدريب؛ Cloudflare يشترط Adapter متوافقاً مع قاعدة غير مكمّمة.
- الناتج ملفان: `adapter_config.json` و`adapter_model.safetensors`، والحد الأعلى لحجم ملف الأوزان 300MB.

## التدريب المجاني على Kaggle

جهازك المحلي لا يدخل بالتدريب. استخدم Kaggle Notebook:

1. افتح [Kaggle Notebooks](https://www.kaggle.com/code) وأنشئ Notebook جديد.
2. من Settings اختر **Accelerator = T4 x2**. المطلوب بطاقتا T4، وكل بطاقة فيها 16GB VRAM.
3. أضف ملف `mini-ai-academy-training.jsonl` الذي نزّلته من الأكاديمية عبر Add Input.
4. افتح `training/kaggle_mistral7b_lora.ipynb`، وانسخ خلاياه إلى Notebook أو استورده، ثم شغّلها بالترتيب.
5. الدفتر يستخدم FSDP2 لتوزيع أجزاء النموذج بين البطاقتين. البطاقتان ليستا ذاكرة واحدة مشتركة؛ توزيع النموذج يتم أثناء التدريب.
6. يحتاج ملف البيانات إلى 20 مثالاً بشرياً معتمداً على الأقل، والأفضل مئات الأمثلة الجديدة والمتنوعة.

ما في Hugging Face token مطلوب؛ مستودع Mistral Instruct v0.2 عام وترخيصه Apache 2.0. لا تضع أي مفاتيح سرية في Notebook أو GitHub.

Kaggle أوقف P100 في سبتمبر 2026 وذكر أن T4 x2 هو الخيار المتبقي في Notebook accelerator. توفر GPU والحصة المجانية ممكن يتغيروا. إعداد FSDP2 هنا محاولة عملية ضمن المجاني، وليس ضماناً أن كل جلسة ستكفي أو لن تواجه ضغط ذاكرة. إذا ظهر OOM، لا تنتقل لخدمة مدفوعة؛ أوقف الجلسة وخفّض `--max-length` إلى 256 أو جرّب لاحقاً عندما تتوفر الموارد.

## ربط الأوزان بالنموذج

بعد اكتمال التدريب وتنزيل ZIP:

1. فك ضغط الملف على Windows، وتأكد أن المجلد اسمه `cloudflare_adapter` وفيه الملفان المطلوبان.
2. افتح PowerShell داخل مجلد المشروع.
3. سجل دخول Wrangler إلى حساب Cloudflare إذا لم تكن مسجلاً.
4. نفّذ:

```powershell
./training/upload_to_cloudflare.ps1 -FinetuneName academy-mistral-round1 -AdapterPath ./cloudflare_adapter
```

5. انسخ Fine-tune ID الذي يظهر.
6. افتح Cloudflare Worker > Settings > Variables and Secrets وأضف:
   - Name: `STUDENT_LORA_ID`
   - Value: الـFine-tune ID الذي أعطاك Wrangler
7. أعد نشر Worker. الأكاديمية ستحوّل الطالب تلقائياً إلى `@cf/mistral/mistral-7b-instruct-v0.2-lora`. نماذج المعلمين الحالية تظل كما هي.

## كيف نتأكد إن التدريب تعلّم؟

- لا تعتمد على نتيجة نفس أسئلة التدريب.
- احتفظ بمجموعة أسئلة اختبار لا تدخل في التدريب.
- قارن Mistral قبل التدريب وبعده على مسائل جديدة للبرمجة وعلم النفس.
- راجع الدقة، وحالات الفشل، واختبارات الكود الفعلية.
- أعد التدريب على أمثلة صحيحة جديدة فقط. تكرار نفس 500 سؤال أو نسخ إجابات خاطئة قد يسبب حفظاً أو يضعف النموذج.

## حدود واضحة

- هذا تدريب LoRA حقيقي، لكنه لا يغيّر كل أوزان Mistral الأساسية.
- Cloudflare LoRA موصوف كميزة Open Beta وقد تتغير نماذجها وحدودها.
- لن يتغيّر النموذج المستضاف قبل تشغيل Notebook ورفع الـAdapter وإضافة `STUDENT_LORA_ID`.
- إذا لم تتوفر Kaggle T4 x2 مجاناً، ما في تدريب سحابي مضمون بلا GPU أو تكلفة. لا يستطيع لابتوب Windows ذي 4GB RAM تنفيذ هذا التدريب محلياً.
