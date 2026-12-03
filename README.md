# Mini AI Academy

Arabic-first cloud learning lab for software engineering and evidence-based psychology.

## Training design

- 500 advanced challenges: exactly 250 programming/software-engineering and 250 psychology.
- Cloudflare Workers AI keeps the existing Gemma 4 / GLM / Qwen models as cloud teachers and reviewers.
- The teacher correction panel supports another practice attempt and human-approved answer collection. Previously saved browser examples remain available in a review queue; you can load them, verify/correct the answer, and approve them instead of discarding old work.
- Training data is exported separately as JSONL; practice and teacher feedback do not themselves change any model weights.
- The recommended trainable student is Google Gemma 2B Instruct with a small LoRA adapter.
- Once trained and uploaded, the student runs on Cloudflare through `@cf/google/gemma-2b-it-lora`. The existing teacher models stay unchanged.

## Why this model?

Cloudflare documents a dedicated Gemma 2B LoRA inference model and supports custom LoRA uploads. This provides a direct path from a free external GPU training session to the existing Workers AI runtime, without running a separate paid inference server.

Cloudflare currently documents adapter constraints including unquantized base training, rank up to 32, adapter files below 300 MB, and exact filenames `adapter_config.json` and `adapter_model.safetensors`. This project trains rank-8 Gemma adapters with q_proj/v_proj modules and checks the exported file size.

## What changes the model?

1. A cloud teacher answers and reviews a challenge.
2. A human enters the corrected answer and explicitly approves it.
3. The Academy exports only approved prompt/answer examples.
4. A GPU notebook runs LoRA training against `google/gemma-2-2b-it`.
5. The training produces real adapter weights.
6. The adapter is uploaded to Cloudflare and its fine-tune ID is set as the Worker variable `STUDENT_LORA_ID`.
7. When that variable is set, the Worker automatically routes the student role to `@cf/google/gemma-2b-it-lora`. Teacher A and B remain on their existing configured models.

LoRA updates a small set of adapter weights while preserving the base model. It is not a full update of every Gemma parameter, but it is real fine-tuning and the adapter can be merged or used with its matching base model. Full fine-tuning is not suitable for the free GPU and memory limits targeted here.

## Train for free when GPU access is available

1. Accept Google's Gemma terms on Hugging Face for `google/gemma-2-2b-it` and create a read-only Hugging Face token. This is a free access credential, not a payment method.
2. Add that token to Kaggle Notebook Secrets as `HF_TOKEN`.
3. Download an approved JSONL file from the Academy and attach it as a Kaggle Notebook input.
4. Open `training/kaggle_gemma2_lora.ipynb`, select GPU in Kaggle Settings, and run the notebook cells.
5. Download the generated adapter ZIP from Kaggle notebook outputs.
6. On Windows, run `training/upload_to_cloudflare.ps1` after installing/login to Wrangler.
7. Set Worker variable `STUDENT_LORA_ID` to the fine-tune ID printed by Wrangler. Leave the existing teacher model variables unchanged.

Kaggle documents a free P100 GPU option, but availability can be queued or limited. No free GPU runtime is guaranteed every day. The training notebook never falls back to CPU silently.

## Data rules

- Start with at least 20 distinct human-approved examples; more diverse approved examples are better.
- The trainer deduplicates examples and keeps identical prompts together when splitting train/validation/test.
- It trains only on the training partition and reports a held-out test loss.
- A separate unseen benchmark is still needed to check whether coding and psychology performance really improved.
- Do not train on teacher scores alone, raw wrong student answers, or unverified medical/psychological diagnoses.

## Storage

The browser stores local examples/questions in IndexedDB. If you want central storage across devices, create a Cloudflare D1 database, bind it as `DB`, and apply `migrations/0001_training.sql`. Until then, export approved examples before clearing browser data.

## Current cloud model settings

The existing student/reviewer IDs remain configured as they were. The trained Gemma student activates only when `STUDENT_LORA_ID` is present; the current student setting is otherwise used as the fallback.

## Deployment and security

Deploy the latest `main` branch from Cloudflare Workers Builds and verify `/api/health`. The experimental Worker remains publicly reachable; anyone with the URL can make calls that consume your Workers AI quota. Do not share it publicly without authentication and rate limiting.
