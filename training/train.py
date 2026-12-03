#!/usr/bin/env python3
"""Train a Cloudflare-compatible Mistral 7B LoRA adapter on two free Kaggle T4 GPUs.

This updates real LoRA adapter tensors. The pretrained base weights stay frozen.
The adapter is compatible with Cloudflare's active Mistral 7B v0.2 LoRA runtime.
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

BASE_MODEL = "mistralai/Mistral-7B-Instruct-v0.2"
RUNTIME_MODEL = "@cf/mistral/mistral-7b-instruct-v0.2-lora"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fine-tune Mistral 7B Instruct v0.2 with Cloudflare-compatible LoRA."
    )
    parser.add_argument("--dataset", default="mini-ai-academy-training.jsonl")
    parser.add_argument("--output", default="mini-ai-academy-mistral-7b-lora")
    parser.add_argument("--model", default=BASE_MODEL)
    parser.add_argument("--epochs", type=float, default=2.0)
    parser.add_argument("--max-length", type=int, default=512)
    parser.add_argument("--seed", type=int, default=3407)
    parser.add_argument("--min-gpu-gb", type=float, default=15.0)
    parser.add_argument("--min-gpus", type=int, default=2)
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

        prompt_text = next(
            message["content"] for message in reversed(prompt) if message["role"] == "user"
        )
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
    for row in rows:
        prompt_text = tokenizer.apply_chat_template(
            row["prompt"], tokenize=False, add_generation_prompt=True
        )
        full_text = tokenizer.apply_chat_template(
            row["prompt"] + [row["answer"]],
            tokenize=False,
            add_generation_prompt=False
        )
        prompt_ids = tokenizer(
            prompt_text, add_special_tokens=False, truncation=True,
            max_length=max_length
        )["input_ids"]
        full_ids = tokenizer(
            full_text, add_special_tokens=False, truncation=True,
            max_length=max_length
        )["input_ids"]

        prefix_length = 0
        for left, right in zip(prompt_ids, full_ids):
            if left != right:
                break
            prefix_length += 1

        # Loss is applied only to the teacher-approved assistant completion.
        if prefix_length < 8 or prefix_length >= len(full_ids):
            continue
        labels = [-100] * prefix_length + full_ids[prefix_length:]
        prepared.append({
            "input_ids": full_ids,
            "attention_mask": [1] * len(full_ids),
            "labels": labels,
        })

    if not prepared:
        raise ValueError("No usable examples remained after tokenization.")
    return Dataset.from_list(prepared)


def main() -> None:
    args = parse_args()
    dataset_path = Path(args.dataset)
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    import torch

    world_size = int(os.environ.get("WORLD_SIZE", "1"))
    local_rank = int(os.environ.get("LOCAL_RANK", "0"))
    available_gpus = torch.cuda.device_count()

    if not torch.cuda.is_available():
        raise RuntimeError("No GPU detected. Run this notebook with Kaggle Accelerator = T4 x2.")
    if world_size < args.min_gpus or available_gpus < args.min_gpus:
        raise RuntimeError(
            f"This Mistral 7B setup needs {args.min_gpus} distributed GPUs. "
            f"Detected WORLD_SIZE={world_size}, visible GPUs={available_gpus}. "
            "Choose Kaggle's T4 x2 accelerator; the two 16 GB cards are sharded, not combined as one GPU."
        )

    torch.cuda.set_device(local_rank)
    gpu_details = []
    for index in range(args.min_gpus):
        props = torch.cuda.get_device_properties(index)
        memory_gb = props.total_memory / (1024 ** 3)
        gpu_details.append({"name": props.name, "memory_gb": round(memory_gb, 2)})
        if memory_gb < args.min_gpu_gb:
            raise RuntimeError(
                f"GPU {index} has {memory_gb:.1f} GB; this run requires at least "
                f"{args.min_gpu_gb:.1f} GB on each GPU."
            )

    print("Distributed GPUs:", json.dumps(gpu_details, ensure_ascii=False))
    print("Training mode: FSDP2 sharded LoRA; base weights are frozen and LoRA weights are trainable.")

    # FSDP2 loads the checkpoint once on rank 0, then broadcasts/shards it.
    os.environ["ACCELERATE_USE_FSDP"] = "true"
    os.environ["FSDP_CPU_RAM_EFFICIENT_LOADING"] = "true"

    from datasets import Dataset
    from peft import LoraConfig, TaskType, get_peft_model
    from transformers import (
        AutoModelForCausalLM,
        AutoTokenizer,
        DataCollatorForSeq2Seq,
        Trainer,
        TrainingArguments,
    )

    tokenizer = AutoTokenizer.from_pretrained(args.model)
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

    model = AutoModelForCausalLM.from_pretrained(
        args.model,
        torch_dtype=torch.float16,
        low_cpu_mem_usage=True,
        use_safetensors=True,
        attn_implementation="sdpa",
    )
    model.config.use_cache = False

    # Cloudflare-compatible adapter: Mistral base, rank 8, no quantization.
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
        raise RuntimeError("LoRA parameter check failed; refusing to start training.")

    collator = DataCollatorForSeq2Seq(
        tokenizer=tokenizer,
        padding=True,
        label_pad_token_id=-100,
        pad_to_multiple_of=8,
    )

    fsdp_config = {
        "version": 2,
        "reshard_after_forward": True,
        "cpu_offload": False,
        "activation_checkpointing": True,
        "cpu_ram_efficient_loading": True,
        "auto_wrap_policy": "TRANSFORMER_BASED_WRAP",
        "transformer_layer_cls_to_wrap": ["MistralDecoderLayer"],
        "state_dict_type": "FULL_STATE_DICT",
    }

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
        gradient_checkpointing=False,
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
        fsdp=True,
        fsdp_config=fsdp_config,
        ddp_find_unused_parameters=False,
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
    if trainer.is_world_process_zero():
        adapter_dir.mkdir(parents=True, exist_ok=True)
    trainer.accelerator.wait_for_everyone()
    # FSDP2 must gather the adapter state on every rank before the portable
    # single-file PEFT export. Only the main process writes the files.
    if trainer.is_fsdp_enabled:
        trainer.accelerator.state.fsdp_plugin.set_state_dict_type("FULL_STATE_DICT")
    trainer.save_model(str(adapter_dir))
    trainer.accelerator.wait_for_everyone()

    if trainer.is_world_process_zero():
        tokenizer.save_pretrained(output_dir / "tokenizer")
        config_path = adapter_dir / "adapter_config.json"
        weights_path = adapter_dir / "adapter_model.safetensors"
        if not config_path.exists() or not weights_path.exists():
            raise RuntimeError(
                "FSDP/PEFT export did not produce adapter_config.json and adapter_model.safetensors."
            )

        config = json.loads(config_path.read_text(encoding="utf-8"))
        config["model_type"] = "mistral"
        config["base_model_name_or_path"] = args.model
        config["target_modules"] = ["q_proj", "v_proj"]
        config["r"] = 8
        config_path.write_text(
            json.dumps(config, ensure_ascii=False, indent=2),
            encoding="utf-8"
        )

        adapter_bytes = weights_path.stat().st_size
        if adapter_bytes >= 300 * 1024 * 1024:
            raise RuntimeError("Adapter exceeds Cloudflare's 300 MB upload limit.")

        report = {
            "base_model": args.model,
            "runtime_model": RUNTIME_MODEL,
            "method": "LoRA with FSDP2 distributed across two GPUs",
            "full_base_weights_updated": False,
            "adapter_rank": 8,
            "target_modules": ["q_proj", "v_proj"],
            "examples_total": len(examples),
            "train_examples": len(train_data),
            "validation_examples": len(validation_data),
            "test_examples": len(test_data),
            "gpu_devices": gpu_details,
            "trainable_parameters": int(trainable_parameters),
            "total_parameters": int(total_parameters),
            "adapter_bytes": adapter_bytes,
            "test_metrics": {
                key: float(value) for key, value in test_metrics.items()
                if isinstance(value, (int, float))
            },
            "warning": "Test loss alone does not prove broad skill improvement. Test unseen coding and psychology questions."
        }
        (output_dir / "training-report.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2),
            encoding="utf-8"
        )
        print(json.dumps(report, ensure_ascii=False, indent=2))
        print(f"Cloudflare adapter ready: {adapter_dir.resolve()}")


if __name__ == "__main__":
    main()
