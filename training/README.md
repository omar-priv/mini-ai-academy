# تدريب Gemma 2B بإضافة LoRA وربطها بـCloudflare

هاي الطريقة الأخف المناسبة للمشروع. بتدرّب أوزان LoRA حقيقية على Gemma 2B Instruct، وبعدها بتشغّل الإضافة على Cloudflare نفسه. نماذج Cloudflare الحالية بتشتغل كمعلمين؛ التدريب لا يعدّل أوزان Gemma 4 أو GLM أو Qwen المستضافة.

## المتطلبات المجانية

- حساب Kaggle مع GPU متاح. Kaggle يوفر خيار P100 مجاني أحياناً، لكن ممكن يكون في انتظار أو حدود استخدام.
- حساب Hugging Face مجاني. لازم تقبل شروط نموذج Google Gemma 2B Instruct قبل تنزيله.
- أنشئ Hugging Face read token وضعه في Kaggle Notebook Secrets تحت الاسم `HF_TOKEN`. لا تضعه في GitHub أو داخل الملف.
- ملف JSONL صادر من زر «تنزيل بيانات التدريب المعتمدة» في الأكاديمية. الملف يجب أن يحتوي 20 مثالاً معتمداً على الأقل، والأفضل مئات الأمثلة المتنوعة.

## خطوات التدريب

1. من الأكاديمية اعتمد إجابات صحيحة بعد مراجعتها، أو حمّل أمثلة قديمة من قائمة «مراجعة مثال قديم محفوظ» وصححها قبل اعتمادها، ثم نزّل بيانات التدريب.
2. افتح [Kaggle Notebooks](https://www.kaggle.com/code) وأنشئ Notebook جديد.
3. من Settings اختَر Accelerator = GPU، وأضف ملف JSONL من Add Input.
4. افتح هذا الملف في المستودع: `training/kaggle_gemma2_lora.ipynb` وانسخ خلاياه إلى Notebook جديد، أو استورده كـNotebook.
5. أضف HF_TOKEN إلى Notebook Secrets ثم نفّذ الخلايا بالترتيب.
6. الناتج ZIP يحتوي `adapter_config.json` و`adapter_model.safetensors`.

النموذج الأساسي هو `google/gemma-2-2b-it`، وإعداد LoRA هو rank 8 وq_proj/v_proj. قاعدة Gemma تبقى محفوظة، بينما تتغير أوزان الإضافة. هذه Fine-tuning فعلية وليست مجرد حفظ أسئلة.

## رفع النموذج وتشغيله داخل الأكاديمية

بعد فك ضغط ZIP على Windows، تأكد أن المجلد الناتج اسمه cloudflare_adapter ويحتوي الملفين المطلوبين:

```powershell
./training/upload_to_cloudflare.ps1 -FinetuneName academy-gemma-round1 -AdapterPath ./cloudflare_adapter
```

تأكد أنك مسجل دخول Wrangler إلى حساب Cloudflare. سيُنشئ الأمر Fine-tune ويرفع ملفات الإضافة إلى:
`@cf/google/gemma-2b-it-lora`

بعد نجاح الرفع، انسخ Fine-tune ID الذي يظهر. من Cloudflare Dashboard افتح Worker ثم Settings > Variables and Secrets، وأضف:

- Variable name: `STUDENT_LORA_ID`
- Value: Fine-tune ID الذي أعطاك Wrangler

بعد إعادة النشر، Worker يحوّل دور الطالب تلقائياً إلى `@cf/google/gemma-2b-it-lora` مع الإضافة المدربة. المعلّمان A وB يظلان على نماذجهما الحالية. لا تغيّر متغيرات المعلمين.

Cloudflare يطلب ملفين بأسماء دقيقة، adapter أقل من 300MB، ونوع Gemma، ويستضيف inference عبر نموذج Gemma 2B المخصص لـLoRA. خاصية LoRA موصوفة حالياً كـOpen Beta؛ راجع حدودها قبل الرفع.

## ملاحظات مهمة

- زر «زيادة تدريب الطالب» يعيد المحاولة باستخدام شرح المعلم؛ لا يغيّر الأوزان مباشرة.
- تغيير الأوزان يحدث فقط عند تشغيل Notebook ثم رفع Adapter الناتج.
- لا تدرب على كل المحاولات الخاطئة؛ استخدم الإجابة المرجعية البشرية الصحيحة فقط.
- لا تكرر نفس الأسئلة مئات المرات بهدف الوصول إلى 100؛ الاختبار بأسئلة جديدة هو مقياس التحسن.
- ما في GPU مجاني مضمون يومياً، وما في أي دفع تلقائي أو خدمة مدفوعة مفعّلة من هذا المشروع.
