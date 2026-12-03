# Mini AI Academy

**Cloud-first AI learning and distillation lab.** A lightweight Arabic-first browser workspace where a cloud student attempts a challenge, Teacher A reviews it, the student improves, and Teacher B independently evaluates the improved answer.

## Principles

- No local model, local inference, GPU training, Python, Node.js runtime, Docker, or database server on the user's Windows laptop.
- Model inference runs through Cloudflare Workers AI; the laptop only serves the browser dashboard.
- Free-plan first. Never silently enable paid billing. Workers AI has a limited daily free allocation; capacity and access can vary.
- The UI shows model output and review messages, not hidden internal reasoning.
- Failed or empty model output is never treated as a valid answer or saved training sample.

## Workflow in v1.3.0

1. Auto mode chooses from a curated bank of 64 questions across programming, logic, Arabic, and general knowledge, with four difficulty levels.
2. Each bank question includes a hidden grading rubric. The student never receives that rubric; both teachers do.
3. Student makes an initial attempt.
4. Teacher A reviews the first attempt and gives actionable feedback.
5. Student produces an improved answer.
6. Teacher B independently evaluates the improved answer and returns a structured score/verdict.
7. The app saves automatically only on ACCEPT with score >= 85 when the option is enabled. Examples remain in this browser's IndexedDB and can be exported as JSONL.

Manual mode accepts a custom user prompt and runs the same workflow without a hidden bank rubric.

## Model reliability

The model IDs remain configured as environment variables in wrangler.toml. Current defaults:

- Student: @cf/google/gemma-4-26b-a4b-it
- Teacher A: @cf/zai-org/glm-4.7-flash
- Teacher B: @cf/qwen/qwen3.8-27b

The Worker prefers non-streaming complete responses first, then tries streaming if needed. It disables thinking for Gemma 4 and uses low reasoning effort for Qwen 3.8. If a model returns an error or no readable text, the session tries another configured model instead of grading an empty response. When possible, teacher fallbacks are chosen to keep the two reviewers independent. The actual fallback is recorded in the live event log and final example.

This is fault tolerance, not a promise of zero provider outages. Cloudflare quotas, capacity, model access, and rate limits can still interrupt a session. The app never disguises a total failure as a completed round.

## Open experimental mode

The login gate and access-code checks have been removed in v1.3.0. The dashboard connects automatically and the API endpoints are publicly accessible to anyone with the Worker URL.

**This is not safe as a private production deployment.** Anyone who finds or shares the URL can trigger model calls and consume the account's Workers AI allocation. The Cloudflare variable ACADEMY_ACCESS_CODE may remain in the dashboard but is no longer read by the application. Do not put any real API token, Cloudflare account token, or password in the source code.

## UI and motion

The interface uses a restrained dark-olive learning-lab identity, high-contrast text, purposeful hierarchy, and lightweight CSS motion. It avoids decorative gradient/glass patterns, fake metrics, and perpetual animation. Motion respects prefers-reduced-motion. See DESIGN.md.

## Deploy with Cloudflare Workers Builds

- Repository: omar-priv/mini-ai-academy
- Branch: main
- Root directory: /
- Build command: npm test
- Deploy command: npx wrangler deploy
- Worker name: mini-ai-academy

The AI binding is configured in wrangler.toml. No custom domain or D1 database is required for the first deployment.

## Optional model variables

- STUDENT_MODEL
- TEACHER_A_MODEL
- TEACHER_B_MODEL
- STUDENT_LORA_ID (only after uploading a compatible fine-tune adapter)

Do not add any passwords or tokens to GitHub source files.

## Cost and limits

The project is intended for Workers Free. Workers AI's free allocation is limited, not unlimited. Keep Cloudflare billing on Free and do not add a payment method or prepaid credits if the zero-cost requirement remains. The app uses bounded output lengths but cannot guarantee a fixed number of sessions per day.

## Data and privacy

Examples are saved in IndexedDB in the browser where they were saved. They are not synchronized to other devices. Use **تنزيل كل الأمثلة** to export JSONL. D1 is not required or configured by default.

## Tests

GitHub Actions runs JavaScript syntax checks and automated tests for response parsing and the 64-question bank with npm test.

A passing repository test does not equal a live inference test. After deployment, test a real session from the dashboard and check the model IDs actually used.
