#!/usr/bin/env python3
"""Train a Cloudflare-compatible Gemma 2B LoRA adapter from human-approved data.

This updates adapter weights (not the frozen base model). The adapter can be
uploaded to Cloudflare Workers AI's @cf/google/gemma-2b-it-lora endpoint.
Run on a free cloud GPU notebook when one is available, not on the local laptop.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
from collections import defaultdict
from pathlib import Path
from typing import Any

BASE_MODEL = "google/gemma-2-2b-it"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Fine-tune Gemma 2B with a Cloudflare-compatible LoRA adapter.")
    parser.add_argument("--dataset", default="mini-ai-academy-training.jsonl")
    parser.add_argument("--output", default="mini-ai-academy-gemma-2b-lora")
    parser.add_argument("--model", default=BASE_MODEL)
    parser.add_argument("--epochs", type=float, default=2.0)
    parser.add_argument("--max-length", type=int, default=1024)
    parser.add_argument("--seed", type=int, default=3407)
    parser.add_argument("--min-gpu-gb", type=float, default=7.0)
    return parser.parse_args()


def load_examples(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        raise FileNotFoundError(f"Dataset not found: {path}")
    examples: list[dict[str, Any]] = []
    seen: set[str] = set()
    rejected = 0
    for line_number, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not raw.strip():
            continue
        try:
            row = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON on line {line_number}: {exc}") from exc
        messages = row.get("messages") if isinstance(row, dict) else None
        if not isinstance(messages, list):
            rejected += 1
            continue
        cleaned = []
        for message in messages:
            if not isinstance(message, dict):
                continue
            role, content = message.get("role"), message.get("content")
            if role in {"system", "user", "assistant"} and isinstance(content, str) and content.strip():
                cleaned.append({"role": role, "content": content.strip()})
        users = [message for message in cleaned if message["role"] == "user"]
        assistants = [message for message in cleaned if message["role"] == "assistant"]
        if not users or not assistants or cleaned[-1]["role"] != "assistant":
            rejected += 1
            continue
        prompt = [message for message in cleaned if message["role"] in {"system", "user"}]
        answer = assistants[-1]
        canonical = json.dumps(
            {"prompt": prompt, "answer": answer},
            ensure_ascii=False,
            sort_keys=True
        )
        digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        if digest in seen:
            rejected += 1
            continue
        seen.add(digest)
        prompt_text = next(message["content"] for message in reversed(prompt) if message["role"] == "user")
        group = hashlib.sha256(prompt_text.strip().encode("utf-8")).hexdigest()
        examples.append({"prompt": prompt, "answer": answer, "group": group})

    print(f"Loaded {len(examples)} unique approved examples; ignored {rejected} invalid/duplicate rows.")
    if len(examples) < 20:
        raise ValueError("Need at least 20 unique human-approved examples before training.")
    return examples


def split_by_prompt(examples: list[dict[str, Any]], seed: int):
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for example in examples:
        groups[example["group"]].append(
            {"prompt": example["prompt"], "answer": example["answer"]}
        )
    keys = list(groups)
    if len(keys) < 10:
        raise ValueError("Need at least 10 distinct prompts for train/validation/test splits.")
    random.Random(seed).shuffle(keys)
    test_count = max(1, round(len(keys) * 0.10))
    validation_count = max(1, round(len(keys) * 0.10))
    test_keys = set(keys[:test_count])
    validation_keys = set(keys[test_count:test_count + validation_count])
    train_keys = set(keys[test_count + validation_count:])
    flatten = lambda selected: [item for key in selected for item in groups[key]]
    train_rows = flatten(train_keys)
    validation_rows = flatten(validation_keys)
    test_rows = flatten(test_keys)
    if not train_rows or not validation_rows or not test_rows:
        raise ValueError("A required dataset split is empty.")
    return train_rows, validation_rows, test_rows


def tokenize_rows(rows, tokenizer, max_length: int):
    from datasets import Dataset

    prepared = []
    for index, row in enumerate(rows):
        prompt_text = tokenizer.apply_chat_template(
            row["prompt"], tokenize=False, add_generation_prompt=True
        )
        full_messages = row["prompt"] + [row["answer"]]
        full_text = tokenizer.apply_chat_template(
            full_messages, tokenize=False, add_generation_prompt=False
        )
        prompt_ids = tokenizer(
            prompt_text, add_special_tokens=False, truncation=True,
            max_length=max_length
        )["input_ids"]
        full_ids = tokenizer(
            full_text, add_special_tokens=False, truncation=True,
            max_length=max_length
        )["input_ids"]
        # Mask the prompt so the loss is computed only on the teacher-approved answer.
        prefix_length = 0
        for left, right in zip(prompt_ids, full_ids):
            if left != right:
                break
            prefix_length += 1
        if prefix_length < 8 or prefix_length >= len(full_ids):
            continue
        labels = [-100] * prefix_length + full_ids[prefix_length:]
        prepared.append({
            "input_ids": full_ids,
            "attention_mask": [1] * len(full_ids),
            "labels": labels,
        })
    if not prepared:
        raise ValueError("No examples remained after chat-template/tokenization validation.")
    return Dataset.from_list(prepared)


def main() -> None:
    args = parse_args()
    dataset_path = Path(args.dataset)
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    import torch
    if not torch.cuda.is_available():
        raise RuntimeError("No GPU detected. Select a GPU runtime in Kaggle/Colab; no local CPU training.")
    gpu = torch.cuda.get_device_properties(0)
    gpu_gb = gpu.total_memory / (1024 ** 3)
    print(f"GPU: {gpu.name} · {gpu_gb:.1f} GB")
    if gpu_gb < args.min_gpu_gb:
        raise RuntimeError(
            f"Gemma 2B LoRA needs approximately {args.min_gpu_gb:.0f} GB VRAM for this setup; "
            f"this GPU has {gpu_gb:.1f} GB. Stop rather than silently falling back to CPU."
        )

    from datasets import Dataset
    from transformers import (
        AutoModelForCausalLM,
        AutoTokenizer,
        DataCollatorForSeq2Seq,
        Trainer,
        TrainingArguments,
    )
    from peft import LoraConfig, TaskType, get_peft_model

    token = os.environ.get("HF_TOKEN") or os.environ.get("HUGGING_FACE_HUB_TOKEN")
    print("Hugging Face token:", "provided" if token else "not provided (Gemma access may be denied)")
    tokenizer = AutoTokenizer.from_pretrained(args.model, token=token)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    examples = load_examples(dataset_path)
    train_rows, validation_rows, test_rows = split_by_prompt(examples, args.seed)
    print(
        "Leakage-safe split: "
        f"train={len(train_rows)}, validation={len(validation_rows)}, test={len(test_rows)}"
    )
    train_data = tokenize_rows(train_rows, tokenizer, args.max_length)
    validation_data = tokenize_rows(validation_rows, tokenizer, args.max_length)
    test_data = tokenize_rows(test_rows, tokenizer, args.max_length)
    print(
        "Tokenized split: "
        f"train={len(train_data)}, validation={len(validation_data)}, test={len(test_data)}"
    )

    model = AutoModelForCausalLM.from_pretrained(
        args.model,
        torch_dtype=torch.float16,
        low_cpu_mem_usage=True,
        token=token,
    )
    model.config.use_cache = False
    model.gradient_checkpointing_enable()
    model.enable_input_require_grads()

    # Cloudflare-compatible adapter: Gemma base, q_proj/v_proj, rank <= 8, no quantization.
    lora_config = LoraConfig(
        r=8,
        lora_alpha=16,
        lora_dropout=0.05,
        bias="none",
        task_type=TaskType.CAUSAL_LM,
        target_modules=["q_proj", "v_proj"],
    )
    model = get_peft_model(model, lora_config)
    model.print_trainable_parameters()
    total_parameters = sum(parameter.numel() for parameter in model.parameters())
    trainable_parameters = sum(
        parameter.numel() for parameter in model.parameters() if parameter.requires_grad
    )
    if not 0 < trainable_parameters < total_parameters:
        raise RuntimeError("LoRA parameter check failed; refusing to start invalid training.")

    collator = DataCollatorForSeq2Seq(
        tokenizer=tokenizer,
        padding=True,
        label_pad_token_id=-100,
        pad_to_multiple_of=8,
    )
    training_args = TrainingArguments(
        output_dir=str(output_dir / "checkpoints"),
        per_device_train_batch_size=1,
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=8,
        num_train_epochs=args.epochs,
        learning_rate=5e-5,
        warmup_ratio=0.05,
        weight_decay=0.01,
        fp16=True,
        gradient_checkpointing=True,
        optim="adamw_torch",
        logging_steps=5,
        eval_strategy="epoch",
        save_strategy="epoch",
        load_best_model_at_end=True,
        metric_for_best_model="eval_loss",
        greater_is_better=False,
        save_total_limit=1,
        report_to="none",
        seed=args.seed,
        data_seed=args.seed,
        remove_unused_columns=False,
    )
    trainer = Trainer(
        model=model,
        args=training_args,
        train_dataset=train_data,
        eval_dataset=validation_data,
        data_collator=collator,
    )
    trainer.train()
    test_metrics = trainer.evaluate(test_data, metric_key_prefix="test")

    adapter_dir = output_dir / "cloudflare_adapter"
    adapter_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(adapter_dir, safe_serialization=True)
    tokenizer.save_pretrained(output_dir / "tokenizer")

    config_path = adapter_dir / "adapter_config.json"
    config = json.loads(config_path.read_text(encoding="utf-8"))
    config["model_type"] = "gemma"
    config["base_model_name_or_path"] = args.model
    config["target_modules"] = ["q_proj", "v_proj"]
    config["r"] = 8
    config_path.write_text(
        json.dumps(config, ensure_ascii=False, indent=2),
        encoding="utf-8"
    )

    weights_path = adapter_dir / "adapter_model.safetensors"
    if not weights_path.exists():
        raise RuntimeError("PEFT did not produce adapter_model.safetensors.")
    if weights_path.stat().st_size >= 300 * 1024 * 1024:
        raise RuntimeError("Adapter exceeds Cloudflare's 300 MB upload limit.")

    report = {
        "base_model": args.model,
        "runtime_model": "@cf/google/gemma-2b-it-lora",
        "method": "LoRA",
        "full_base_weights_updated": False,
        "adapter_rank": 8,
        "target_modules": ["q_proj", "v_proj"],
        "examples_total": len(examples),
        "train_examples": len(train_data),
        "validation_examples": len(validation_data),
        "test_examples": len(test_data),
        "trainable_parameters": int(trainable_parameters),
        "total_parameters": int(total_parameters),
        "adapter_bytes": weights_path.stat().st_size,
        "test_metrics": {
            key: float(value) for key, value in test_metrics.items()
            if isinstance(value, (int, float))
        },
        "warning": "Test loss alone is not proof of broad skill improvement. Test on unseen coding and psychology tasks."
    }
    (output_dir / "training-report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2),
        encoding="utf-8"
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"Cloudflare adapter ready: {adapter_dir.resolve()}")


if __name__ == "__main__":
    main()
