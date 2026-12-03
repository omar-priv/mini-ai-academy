# Mini AI Academy

Arabic-first cloud learning lab for software engineering and evidence-based psychology.

## Training design

- 500 advanced challenges: exactly 250 programming/software-engineering and 250 psychology.
- Cloudflare Workers AI keeps the existing cloud teacher models.
- The teacher correction panel supports another practice attempt and human-approved answer collection. Previously saved browser examples remain available in a review queue.
- Training data is exported separately as JSONL; practice and teacher feedback do not themselves change model weights.
- The trainable student target is **Mistral 7B Instruct v0.2 + LoRA**.
- After the adapter is trained and uploaded, the student runs on Cloudflare through `@cf/mistral/mistral-7b-instruct-v0.2-lora`.

## Why Mistral 7B?

The previous Gemma 2B LoRA runtime `@cf/google/gemma-2b-it-lora` was deprecated by Cloudflare on November 20, 2026. The active compatible general-purpose LoRA runtime in the current Cloudflare catalogue is Mistral 7B Instruct v0.2 LoRA. The training adapter is based on the matching public Hugging Face checkpoint `mistralai/Mistral-7B-Instruct-v0.2` (Apache 2.0).

Cloudflare's LoRA feature accepts adapter files named exactly `adapter_config.json` and `adapter_model.safetensors`, requires a non-quantized base, accepts rank up to 32, and limits the adapter weights file to less than 300 MB. This project uses rank 8 and `q_proj` / `v_proj`.

## What actually updates weights?

1. A Cloudflare teacher answers and reviews a challenge.
2. A human enters and approves a corrected reference answer.
3. The Academy exports approved prompt/answer pairs as JSONL.
4. A Kaggle GPU notebook runs LoRA fine-tuning against Mistral 7B using two T4 GPUs and FSDP2.
5. The run produces real LoRA weight tensors and a training report.
6. Upload the adapter to Cloudflare and set the fine-tune ID in Worker variable `STUDENT_LORA_ID`.
7. With that variable set, only the student role routes to the trained Mistral LoRA model; existing teacher models are unchanged.

LoRA changes adapter weights, not every original Mistral parameter. It is real fine-tuning, but not full-model fine-tuning.

## Free training workflow

1. In the Academy, approve corrected examples and download `mini-ai-academy-training.jsonl`.
2. Open `training/kaggle_mistral7b_lora.ipynb` in Kaggle.
3. Select **T4 x2** in notebook settings and add the JSONL file as an input.
4. Run the notebook cells. It uses FSDP2 to shard the model across the two GPUs.
5. Download the adapter ZIP and run `training/upload_to_cloudflare.ps1` on Windows.
6. Set `STUDENT_LORA_ID` in Cloudflare Worker variables, then redeploy.

Kaggle announced that P100 was retired on September 15, 2026, and T4 x2 remains the accelerator option. The two 16GB GPU memories are distributed by FSDP2; they are not a single 32GB GPU. Free GPU availability and quotas are not guaranteed, and the 7B training run may still encounter memory limits.

## Dataset quality

- Do not accept an AI teacher score as proof of correctness. Human approval is required.
- Programming examples should be checked by executable tests where possible.
- Psychology examples should be evidence-aware and must not train on unsupported diagnoses.
- The trainer deduplicates examples and groups identical prompts in the same train/validation/test partition.
- The test split is never used for gradient updates. Add additional unseen benchmark questions before claiming an improvement.
- More repeated examples are not automatically better; new, correct, diverse data matters more.

## Storage

The browser stores examples and custom questions in IndexedDB. For durable shared storage, create a Cloudflare D1 database, bind it as `DB`, and apply `migrations/0001_training.sql`. Until then, export approved examples before clearing browser data or switching devices.

## Existing inference models

Current cloud teacher model variables remain as configured in `wrangler.toml`. The trained Mistral LoRA student is activated only when `STUDENT_LORA_ID` is set; before that the existing student model remains the fallback.

## Security and cost

The experimental Worker is publicly accessible. Anyone with its URL can trigger inference and consume the account's Workers AI allocation. Keep it private or add authentication and rate limits before public sharing. No paid GPU is enabled by this project.
