# Actual model training (full fine-tuning)

The Academy's browser practice loop does not change model weights. This folder contains the separate GPU training pipeline that does.

## Model and method

- Base checkpoint: `unsloth/Qwen3.5-4B-Base` (pretrained model intended for fine-tuning).
- Default method: **full fine-tuning** using `--mode full`; all base-model parameters are expected to be trainable and the script aborts if any remain frozen.
- Alternative: `--mode lora`; updates adapter parameters only and uses substantially less GPU memory.
- Output: Hugging Face weights and GGUF when the installed Unsloth build supports that export.

Unsloth currently estimates Qwen3.5-4B BF16 LoRA at about 10 GB VRAM and says full fine-tuning uses roughly 4x more. Plan for approximately 40 GB or more for full fine-tuning. The actual requirement depends on batch length, optimizer, kernels, and GPU. The script checks available VRAM before downloading/loading the model. See the official [Qwen3.5 Unsloth guide](https://unsloth.ai/docs/models/qwen3.5/fine-tune).

## Requirements

- A compatible Linux GPU runtime with enough dedicated VRAM. Do not run this on the user's 4 GB RAM Windows laptop.
- Python environment.
- An approved JSONL export downloaded from Mini AI Academy.
- Free GPU sessions are not guaranteed. Google Colab says free GPU access and usage limits vary dynamically; do not plan a daily job around guaranteed free capacity.

## Run in a GPU notebook

1. Open a Google Colab or other compatible GPU notebook and enable a GPU if one is offered.
2. Upload `mini-ai-academy-training.jsonl` and the repository's `training` folder.
3. Install dependencies:

   ```bash
   pip install --upgrade --force-reinstall --no-cache-dir unsloth unsloth_zoo
   pip install -r training/requirements.txt
   ```

4. Verify the data contains at least 20 unique, human-approved prompt/answer pairs.
5. Run **full fine-tuning**:

   ```bash
   python training/train.py --dataset mini-ai-academy-training.jsonl --output mini-ai-academy-qwen35-4b --mode full
   ```

6. If and only if full fine-tuning cannot fit the available GPU, the lighter alternative is:

   ```bash
   python training/train.py --dataset mini-ai-academy-training.jsonl --output mini-ai-academy-qwen35-4b-lora --mode lora
   ```

The trainer stops when there is no GPU, insufficient VRAM, malformed data, too few examples, or an invalid trainable-parameter setup. It does not silently claim that a data export is a trained model.

## Data requirements

The export must contain one JSON object per line with a `messages` array and an approved assistant answer. The Academy exports the teacher-entered reference answer, not the original uncorrected student answer.

The trainer:
- removes exact duplicate examples;
- keeps all examples for the same exact prompt in one partition;
- splits by prompt group into train, validation, and test sets;
- trains only on the training split;
- evaluates on validation and held-out test data;
- writes a JSON training report with counts, parameter totals, and test loss.

Do not use the test questions for subsequent training. For a trustworthy benchmark, also keep a separate set of unseen coding tasks and psychology questions that never enter the training JSONL.

## What the outputs mean

- `full_model/`: full fine-tuned model checkpoint (all base weights updated).
- `lora_adapter/`: adapter weights only (LoRA mode).
- `merged_16bit/`: merged model from LoRA mode.
- `gguf/`: quantized GGUF export when available.
- `training-report.json`: run configuration, parameter counts, split sizes, and held-out loss.

A GGUF export must be run with a compatible llama.cpp/Ollama/LM Studio version and correct chat template. A LoRA adapter is not standalone; it needs its matching base model unless merged.

## Honest limitations

- Fine-tuning does not guarantee a score of 100 or expert-level reasoning.
- 500 questions are a starting curriculum, not enough by themselves to make a general coding/psychology expert.
- Training 100/200/400 questions daily is only useful when the examples are new, correct, diverse, and reviewed. More repetitions of bad or duplicated data can make the model worse.
- Full fine-tuning may not fit free GPU runtimes. No paid service is enabled automatically.
