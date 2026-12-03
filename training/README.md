# LoRA training workflow

The Academy generates tasks and reviews student answers. Examples saved in the browser can be exported as JSONL. The Kaggle notebook consumes that export.

## Important limits

- No training runs on the Windows laptop.
- Free Kaggle GPU availability is not guaranteed.
- The Mistral 7B base model in the notebook may exceed free GPU memory. The notebook deliberately uses non-quantized base weights because Cloudflare's LoRA adapter documentation restricts compatible adapters and quantized bases. Stop if it runs out of memory; do not assume a quantized adapter will work.
- Cloudflare LoRA inference is in beta and has adapter size/rank/format limits. Verify current documentation before uploading.

## High-level steps

1. Use the Academy and save a useful set of examples.
2. Export JSONL from the dashboard.
3. Upload the JSONL file once as a Kaggle Dataset input.
4. Open `kaggle_lora_starter.ipynb` in a Kaggle Notebook with GPU enabled.
5. Run the notebook cells. The adapter is saved as a ZIP artifact.
6. Upload the adapter to Cloudflare Workers AI using its supported fine-tune flow.
7. Set `STUDENT_MODEL` to the Mistral LoRA model ID and `STUDENT_LORA_ID` to the uploaded fine-tune ID/name.
8. Test the newly trained student on unseen prompts before keeping it.

Training is not automatic in v1.0. The collection of questions/examples is automated inside the Academy; the free GPU session and adapter upload remain deliberate steps.
