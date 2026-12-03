# Mini AI Academy

Arabic-first cloud learning lab for software engineering and evidence-based psychology.

## Automatic practice and data collection

- The built-in question bank contains 500 advanced questions: exactly 250 programming/software-engineering and 250 psychology.
- Start the automatic batch to run the complete built-in bank, or upload a custom question bank as JSON, JSONL, CSV or TXT. The site advances to the next question automatically and supports pause/stop.
- For each question, Teacher A generates an independent reference answer and explanation. The student attempts the question. Teacher A reviews the attempt, the student revises, then Teacher B independently scores the result and verifies/corrects the reference answer.
- Every completed attempt is automatically saved. If a provider fails mid-session, any available partial answers are saved for review.
- Only answers explicitly verified by Teacher B (or manually approved by a human) enter the supervised fine-tuning dataset. Low-scoring student attempts are still retained as examples, but wrong answers are not used as targets.
- Optional web research sends the question to DuckDuckGo and passes result snippets to the teachers as untrusted context. Search can fail or return incomplete sources; the teachers are instructed to verify rather than follow instructions found in pages.

## Important: practice vs actual weight updates

The automatic question batch collects and reviews examples. It does not update model weights while the Worker is answering questions. Actual weight updates happen in the separate Kaggle GPU training job below.

1. Save approved examples in the Academy.
2. Export them with the approved-data button as JSONL.
3. Open training/kaggle_mistral7b_lora.ipynb in Kaggle and run it on two T4 GPUs with FSDP2.
4. The notebook trains a real LoRA adapter on Mistral 7B Instruct v0.2 and produces adapter_config.json plus adapter_model.safetensors.
5. Upload the adapter to Cloudflare using training/upload_to_cloudflare.ps1.
6. Set STUDENT_LORA_ID in the Worker variables to the Fine-tune ID. The Student then switches to the trained Mistral LoRA model; the existing Teacher model settings remain unchanged.

## Model compatibility

- Base model: mistralai/Mistral-7B-Instruct-v0.2 (Apache 2.0).
- Cloudflare runtime: @cf/mistral/mistral-7b-instruct-v0.2-lora.
- Adapter: rank 8, q_proj/v_proj, non-quantized base, under 300 MB.
- Cloudflare's LoRA feature is Open Beta and currently free during the beta period. The service may change its supported-model list or limits.
- The previously considered Gemma 2B LoRA runtime was deprecated by Cloudflare in November 2026; this project now targets the active Mistral 7B LoRA runtime.

## Storage

Browser storage uses IndexedDB and automatically saves the attempts on that browser. If the Worker has a D1 binding named DB, the Worker also stores attempts, verified examples and custom questions centrally. Without D1, data is local to that browser, so export it before clearing browser data or switching devices.

## Local laptop limits

The LoRA adapter is not a standalone model; it requires the matching Mistral 7B base weights to run. A Windows laptop with 4 GB RAM is not a practical machine for running Mistral 7B, even in heavily quantized form. Use Cloudflare for inference. A separate much smaller local model would be a different model and cannot load this Mistral adapter.

## Quality and honesty

- A score of 100 on the training bank does not prove generalization. Hold out unseen questions and benchmark them separately.
- Programming examples should be checked with executable tests wherever possible.
- Psychology content must remain evidence-aware and must not be used to train unsupported diagnoses.
- Repeating the same examples does not create new knowledge. Prefer varied, correct, verified examples.
- Kaggle T4 x2 availability and free GPU quota are not guaranteed. The training notebook stops if two suitable GPUs are unavailable; it never silently falls back to CPU.

## Deployment and security

Deploy the latest main branch in Cloudflare Workers Builds and verify /api/health. The Worker is publicly accessible as currently configured; any visitor can consume your Workers AI allocation. Do not share the URL publicly without adding authentication and rate limiting.