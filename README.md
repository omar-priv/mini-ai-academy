# Mini AI Academy

Arabic-first cloud learning lab focused on **software engineering** and **evidence-based psychology**.

## What this project does

1. Serves a 500-challenge advanced bank: 250 software-engineering/programming questions and 250 psychology questions.
2. Lets you create additional questions with a reference answer and grading rubric.
3. Runs a student attempt and two independent AI reviews using Cloudflare Workers AI.
4. Lets a human teacher explain the mistake, supply a corrected reference answer, and request another practice attempt.
5. Stores ordinary reviewed examples separately from **human-approved training examples**.
6. Exports only approved prompt/answer pairs as JSONL for supervised fine-tuning.
7. Provides an actual full fine-tuning pipeline for Qwen3.5-4B on a supported external GPU.

## Critical distinction: practice is not weight training

Calling the cloud model, showing it feedback, or asking it to answer again does **not** change that model's parameters. The teacher-correction panel is a learning/practice loop only.

An example becomes eligible for the training dataset only after a human enters and approves a corrected reference answer. The export is training data, not a model checkpoint.

To change model weights, run the separate GPU training job in [training/README.md](training/README.md). Its default mode is **full fine-tuning**, which updates every base-model parameter and verifies that all parameters are trainable. It requires about 40 GB or more of GPU memory for this 4B model; availability of free GPUs is not guaranteed. A lower-memory LoRA mode is also provided, but it updates adapter weights rather than all base parameters. It can later be merged into one exported model file.

## Dataset quality

- Do not accept an AI teacher score as proof of correctness. Human review is required for training approval.
- Programming tasks should be checked by executable tests whenever possible.
- Psychology answers must be evidence-aware and should not diagnose people from short descriptions.
- Repeating the same 500 questions is not proof of generalization. Use unseen benchmark questions before declaring a model improved.
- The trainer deduplicates examples and groups identical prompts into the same train/validation/test split to reduce data leakage.

## Models

The current cloud student/reviewer IDs remain unchanged in `wrangler.toml`:
- Student: `@cf/google/gemma-4-26b-a4b-it`
- Teacher A: `@cf/zai-org/glm-4.7-flash`
- Teacher B: `@cf/qwen/qwen3.8-27b`

The separate trainable base model is `unsloth/Qwen3.5-4B-Base`. Do not confuse the three Cloudflare inference models with the model being fine-tuned.

## Storage

The browser keeps examples and custom questions in IndexedDB. For durable shared storage, create a Cloudflare D1 database, bind it to the Worker as `DB`, and apply `migrations/0001_training.sql`. Until D1 is configured, export approved data from the browser before clearing browser data or switching devices.

## Security and cost

The experimental Worker is publicly accessible. Anyone with its URL can trigger inference and consume the account's Workers AI allocation. Keep this setup for private testing only or add proper authentication and rate limits before public sharing. Workers AI free allocation and free GPU sessions are limited and not guaranteed.

## Deployment

- Repository: `omar-priv/mini-ai-academy`
- Branch: `main`
- Runtime: Cloudflare Workers + Workers AI
- Browser: plain HTML/CSS/JavaScript; no local model inference

Deploy the latest `main` branch from Cloudflare Workers Builds, then verify `/api/health` reports version `1.4.0`.
