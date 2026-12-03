#!/usr/bin/env python3
"""Supervised fine-tuning for Qwen3.5-4B using reviewed academy data.

Default mode updates ALL base-model parameters (full fine-tuning).
Run on a supported cloud GPU, not on a 4 GB RAM laptop.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
from collections import defaultdict
from pathlib import Path
from typing import Any

SYSTEM_PROMPT = (
    "أنت مساعد عربي متخصص في هندسة البرمجيات وعلم النفس المبني على الأدلة. "
    "حلّل المطلوب بدقة، وميّز بين الحقيقة والافتراض، واذكر حدود المعرفة عند الحاجة. "
    "في البرمجة قدّم حلولاً قابلة للاختبار وراعِ الأمن والحالات الحدّية. "
    "في علم النفس لا تشخّص الأشخاص من وصف مختصر ولا تعرض الارتباط كسببية."
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train Qwen3.5-4B on approved academy examples.")
    parser.add_argument("--dataset", default="mini-ai-academy-training.jsonl")
    parser.add_argument("--output", default="mini-ai-academy-qwen35-4b")
    parser.add_argument("--model", default="unsloth/Qwen3.5-4B-Base")
    parser.add_argument("--mode", choices=("full", "lora"), default="full",
                        help="full updates all base parameters; lora trains an adapter only.")
    parser.add_argument("--epochs", type=float, default=2.0)
    parser.add_argument("--max-steps", type=int, default=-1)
    parser.add_argument("--max-length", type=int, default=2048)
    parser.add_argument("--seed", type=int, default=3407)
    parser.add_argument("--min-gpu-gb", type=float, default=0,
                        help="Optional override. Defaults: about 40 GB for full, 10 GB for LoRA.")
    return parser.parse_args()


def load_examples(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        raise FileNotFoundError(f"Dataset not found: {path}")
    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    rejected = 0
    for line_number, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not raw.strip():
            continue
        try:
            item = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON on line {line_number}: {exc}") from exc
        messages = item.get("messages") if isinstance(item, dict) else None
        if not isinstance(messages, list):
            rejected += 1
            continue
        cleaned = []
        for message in messages:
            if not isinstance(message, dict):
                continue
            role, text = message.get("role"), message.get("content")
            if role in {"system", "user", "assistant"} and isinstance(text, str) and text.strip():
                cleaned.append({"role": role, "content": text.strip()})
        users = [m for m in cleaned if m["role"] == "user"]
        assistants = [m for m in cleaned if m["role"] == "assistant"]
        if not users or not assistants or cleaned[-1]["role"] != "assistant":
            rejected += 1
            continue
        if not any(m["role"] == "system" for m in cleaned):
            cleaned.insert(0, {"role": "system", "content": SYSTEM_PROMPT})
        # Keep only the final user request and the human-approved target answer.
        # The academy export intentionally contains the corrected answer here.
        prompt_messages = [m for m in cleaned if m["role"] in {"system", "user"}]
        completion_messages = [m for m in cleaned if m["role"] == "assistant"]
        if not completion_messages:
            rejected += 1
            continue
        canonical = json.dumps(
            {"prompt": prompt_messages, "completion": completion_messages},
            ensure_ascii=False, sort_keys=True
        )
        digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        if digest in seen:
            rejected += 1
            continue
        seen.add(digest)
        user_prompt = next(m["content"] for m in reversed(prompt_messages) if m["role"] == "user")
        group = hashlib.sha256(user_prompt.strip().encode("utf-8")).hexdigest()
        rows.append({
            "prompt": prompt_messages,
            "completion": completion_messages,
            "group": group,
        })
    print(f"Loaded {len(rows)} unique approved examples; ignored {rejected} invalid/duplicate rows.")
    if len(rows) < 20:
        raise ValueError("At least 20 unique human-approved examples are required before training.")
    return rows


def split_without_prompt_leakage(rows: list[dict[str, Any]], seed: int):
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        grouped[row["group"]].append({"prompt": row["prompt"], "completion": row["completion"]})
    keys = list(grouped)
    if len(keys) < 10:
        raise ValueError("Need at least 10 distinct prompts to keep train/validation/test separate.")
    random.Random(seed).shuffle(keys)
    test_n = max(1, round(len(keys) * 0.10))
    val_n = max(1, round(len(keys) * 0.10))
    test_keys = set(keys[:test_n])
    val_keys = set(keys[test_n:test_n + val_n])
    train_keys = set(keys[test_n + val_n:])
    if not train_keys:
        raise ValueError("Not enough distinct prompts for a training split.")
    flatten = lambda selected: [row for key in selected for row in grouped[key]]
    train_rows, val_rows, test_rows = flatten(train_keys), flatten(val_keys), flatten(test_keys)
    if not val_rows or not test_rows:
        raise ValueError("Training split failed: validation and test sets must both be non-empty.")
    return train_rows, val_rows, test_rows


def main() -> None:
    args = parse_args()
    dataset_path = Path(args.dataset)
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    import torch
    if not torch.cuda.is_available():
        raise RuntimeError("No GPU detected. Start a GPU notebook/runtime; local CPU training is not supported.")
    gpu = torch.cuda.get_device_properties(0)
    gpu_gb = gpu.total_memory / (1024 ** 3)
    required_gb = args.min_gpu_gb or (40 if args.mode == "full" else 10)
    print(f"GPU: {gpu.name} · {gpu_gb:.1f} GB")
    if gpu_gb < required_gb:
        raise RuntimeError(
            f"{args.mode} mode requires approximately {required_gb:.0f} GB GPU memory for this model; "
            f"available: {gpu_gb:.1f} GB. Use --mode lora for the lighter real fine-tuning option."
        )

    # Import after the memory check to avoid unnecessary package/model downloads on unsuitable GPUs.
    from datasets import Dataset
    from unsloth import FastLanguageModel
    from trl import SFTConfig, SFTTrainer

    rows = load_examples(dataset_path)
    train_rows, validation_rows, test_rows = split_without_prompt_leakage(rows, args.seed)
    print(
        "Leakage-safe split: "
        f"train={len(train_rows)}, validation={len(validation_rows)}, test={len(test_rows)}"
    )

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=args.model,
        max_seq_length=args.max_length,
        load_in_4bit=False,
        load_in_16bit=True,
        full_finetuning=(args.mode == "full"),
    )
    if args.mode == "lora":
        model = FastLanguageModel.get_peft_model(
            model,
            r=16,
            target_modules=[
                "q_proj", "k_proj", "v_proj", "o_proj",
                "gate_proj", "up_proj", "down_proj",
            ],
            lora_alpha=16,
            lora_dropout=0,
            bias="none",
            use_gradient_checkpointing="unsloth",
            random_state=args.seed,
            max_seq_length=args.max_length,
        )
    else:
        # Fail closed if the backend did not enable gradients for the full base model.
        frozen = [name for name, parameter in model.named_parameters()
                  if parameter.numel() and not parameter.requires_grad]
        if frozen:
            raise RuntimeError(
                f"Full fine-tuning requested, but {len(frozen)} model tensors remain frozen. "
                "Refusing to label this run as full fine-tuning."
            )

    total_parameters = sum(p.numel() for p in model.parameters())
    trainable_parameters = sum(p.numel() for p in model.parameters() if p.requires_grad)
    print(f"Trainable parameters: {trainable_parameters:,} / {total_parameters:,}")
    if args.mode == "full" and trainable_parameters != total_parameters:
        raise RuntimeError("Not every base parameter is trainable; aborting full fine-tuning.")

    train_data = Dataset.from_list(train_rows)
    validation_data = Dataset.from_list(validation_rows)
    test_data = Dataset.from_list(test_rows)

    training_args = SFTConfig(
        output_dir=str(output_dir / "checkpoints"),
        max_length=args.max_length,
        per_device_train_batch_size=1,
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=4,
        num_train_epochs=args.epochs,
        max_steps=args.max_steps,
        learning_rate=2e-5 if args.mode == "full" else 2e-4,
        warmup_ratio=0.03,
        weight_decay=0.01,
        optim="adamw_8bit",
        logging_steps=5,
        eval_strategy="epoch",
        save_strategy="epoch",
        load_best_model_at_end=True,
        metric_for_best_model="eval_loss",
        greater_is_better=False,
        packing=False,
        completion_only_loss=True,
        dataset_num_proc=1,
        report_to="none",
        seed=args.seed,
    )
    trainer = SFTTrainer(
        model=model,
        processing_class=tokenizer,
        train_dataset=train_data,
        eval_dataset=validation_data,
        args=training_args,
    )
    trainer.train()
    test_metrics = trainer.evaluate(eval_dataset=test_data, metric_key_prefix="test")

    if args.mode == "full":
        export_dir = output_dir / "full_model"
        model.save_pretrained(str(export_dir), safe_serialization=True)
        tokenizer.save_pretrained(str(export_dir))
    else:
        export_dir = output_dir / "lora_adapter"
        model.save_pretrained(str(export_dir))
        tokenizer.save_pretrained(str(export_dir))
        merged_dir = output_dir / "merged_16bit"
        model.save_pretrained_merged(str(merged_dir), tokenizer, save_method="merged_16bit")

    gguf_dir = output_dir / "gguf"
    if hasattr(model, "save_pretrained_gguf"):
        model.save_pretrained_gguf(str(gguf_dir), tokenizer, quantization_method="q4_k_m")
    else:
        print("GGUF export helper is unavailable in this Unsloth build; Hugging Face weights were saved.")

    report = {
        "base_model": args.model,
        "training_mode": args.mode,
        "all_base_weights_updated": args.mode == "full",
        "dataset": str(dataset_path),
        "examples_total": len(rows),
        "train_examples": len(train_data),
        "validation_examples": len(validation_data),
        "test_examples": len(test_data),
        "total_parameters": int(total_parameters),
        "trainable_parameters": int(trainable_parameters),
        "test_metrics": {
            key: float(value) for key, value in test_metrics.items()
            if isinstance(value, (int, float))
        },
        "exports": [str(export_dir), str(gguf_dir)],
        "warning": "Test loss is not proof of general reasoning improvement. Run a separate unseen benchmark.",
    }
    (output_dir / "training-report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"Training complete. Exports: {output_dir.resolve()}")


if __name__ == "__main__":
    main()
