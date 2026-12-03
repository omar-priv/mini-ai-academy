# Mini AI Academy

**Cloud-first AI learning and distillation lab.** A lightweight browser dashboard where a cloud student model attempts a task, two teacher models review it independently, and the student produces a revised answer.

## Principles

- No local model, GPU training, Python, Node.js, Docker, or database server on the user's Windows laptop.
- Browser-only dashboard; model inference runs on Cloudflare Workers AI.
- Free-plan first: do not activate paid billing or paid-only models. Workers AI's daily free allocation is limited; once exhausted, requests stop until reset.
- No claim that the hidden internal reasoning of a model is visible. The dashboard displays generated answers, explanations, phases, and reviews.
- No automatic training on unchecked answers.

## Current workflow

1. Teacher A can generate a challenge automatically.
2. Student makes an initial attempt.
3. Teacher A reviews the answer.
4. Teacher B independently critiques and scores it.
5. Student creates a revised answer.
6. Optional automatic save only when the judge returns ACCEPT with a score of at least 85; otherwise the user may review and save manually.
7. Examples are saved in this browser's IndexedDB and can be exported as JSONL.

## Default models

- Student: `@cf/google/gemma-4-26b-a4b-it`
- Teacher A: `@cf/zai-org/glm-4.7-flash`
- Teacher B: `@cf/qwen/qwen3.8-27b`

These defaults use current Workers AI model IDs. They are configurable in `wrangler.toml` or Worker variables. Availability, account quotas, and model access can change; the application does not enable paid billing.

For a future trained student, the Worker supports switching `STUDENT_MODEL` to a Cloudflare LoRA-capable model and setting `STUDENT_LORA_ID` to an adapter already uploaded to the same Cloudflare account. Training and adapter upload are separate operations and are not silently automated.

## Deploy with Cloudflare Workers Builds

Connect this repository to Cloudflare Workers Builds:

- Repository: `omar-priv/mini-ai-academy`
- Branch: `main`
- Root directory: `/` (repository root)
- Build command: `npm test`
- Deploy command: `npx wrangler deploy`
- Worker name: `mini-ai-academy`

The `AI` binding is configured in `wrangler.toml`. No custom domain or D1 database is required for the first deployment.

### Required secret

In Cloudflare > Workers & Pages > mini-ai-academy > Settings > Variables and Secrets, add:

- `ACADEMY_ACCESS_CODE`: a long random private access code.

Do not put this value into GitHub files, source code, screenshots, or chat. Enter it into the dashboard's connection box after deployment.

## Optional variables

The model IDs can be overridden with Worker variables:

- `STUDENT_MODEL`
- `TEACHER_A_MODEL`
- `TEACHER_B_MODEL`
- `STUDENT_LORA_ID` (only after uploading a compatible fine-tune adapter)

## Cost and limits

The project is configured for a Workers Free workflow. Workers AI has a limited daily free allocation, not unlimited inference. When the free allocation is exhausted, requests can fail until the next reset. Keep Cloudflare billing on the Free plan and do not add a paid plan or prepaid credits if the requirement is zero cost. The app limits output token counts to avoid waste, but it cannot guarantee a particular number of sessions per day.

## Data and privacy

Examples are stored in IndexedDB in the browser where they were saved. They are not automatically synchronized to other devices. Use **تنزيل كل الأمثلة** to export JSONL. The backend currently does not require D1.

## Local resource use

The laptop does not run model inference or training. Only the static dashboard runs in the browser. Browser RAM use depends on the browser and open tabs; the project has no background model process.

## Checks

GitHub Actions runs syntax checks for the Worker and browser JavaScript on pushes and pull requests to `main`.

## Project status

The repository contains the deployable foundation. A successful GitHub syntax check does not equal a successful Cloudflare deployment or a live model test. First deployment requires connecting this repository to Cloudflare Workers Builds and setting `ACADEMY_ACCESS_CODE`.
