#!/usr/bin/env python3
"""Real supervised LoRA fine-tuning for Mini AI Academy datasets.

Run in a GPU notebook or compatible Linux GPU machine, never on the 4 GB Windows laptop.
Input JSONL must contain one JSON object per line with a conversational "messages" array.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

SYSTEM_PROMPT = (
    "أنت مساعد عربي متخصص في هندسة البرمجيات وعلم النفس المبني على الأدلة. "
    "حلّل المطلوب بدقة، وميّز بين الحقيقة والافتراض، واذكر حدود المعرفة عند الحاجة. "
    "في البرمجة قدّم حلولاً قابلة للاختبار وراعِ الأمن والحالات الحدّية. "
    "في علم النفس لا تشخّص الأشخاص من وصف مختصر ولا تعرض الارتباط كسببية."
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Fine-tune Qwen3.5-4B with approved academy examples.")
    parser.add_argument("--dataset", default="mini-ai-academy-training.jsonl")
    parser.add_argument("--output", default="mini-ai-academy-qwen35-4b")
    parser.add_argument("--model", default="Qwen/Qwen3.5-4B")
    parser.add_argument("--epochs", type=float, default=2.0)
    parser.add_argument("--max-steps", type=int, default=-1)
    parser.add_argument("--max-length", type=int, default=2048)
    parser.add_argument("--seed", type=int, default=3407)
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
            role = message.get("role")
            content = message.get("content")
            if role in {"system", "user", "assistant"} and isinstance(content, str) and content.strip():
                cleaned.append({"role": role, "content": content.strip()})
        if not any(m["role"] == "user" for m in cleaned) or not any(m["role"] == "assistant" for m in cleaned):
            rejected += 1
            continue
        if cleaned[-1]["role"] != "assistant":
            rejected += 1
            continue
        if not any(m["role"] == "system" for m in cleaned):
            cleaned.insert(0, {"role": "system", "content": SYSTEM_PROMPT})
        canonical = json.dumps(cleaned, ensure_ascii=False, sort_keys=True)
        digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        if digest in seen:
            rejected += 1
            continue
        seen.add(digest)
        rows.append({"messages": cleaned})
    print(f"Loaded {len(rows)} unique approved examples; ignored {rejected} invalid/duplicate rows.")
    if len(rows) < 10:
        raise ValueError(
            "At least 10 unique, human-approved examples are required for a meaningful train/validation/test split."
        )
    return rows


def main() -> None:
    args = parse_args()
    dataset_path = Path(args.dataset)
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    from datasets import Dataset
    from unsloth import FastLanguageModel
    from trl import SFTConfig, SFTTrainer

    rows = load_examples(dataset_path)
    full = Dataset.from_list(rows)
    outer = full.train_test_split(test_size=0.20, seed=args.seed, shuffle=True)
    validation_test = outer["test"].train_test_split(test_size=0.50, seed=args.seed, shuffle=True)
    train_data = outer["train"]
    validation_data = validation_test["train"]
    test_data = validation_test["test"]
    print(
        "Split (no test leakage): "
        f"train={len(train_data)}, validation={len(validation_data)}, test={len(test_data)}"
    )

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=args.model,
        max_seq_length=args.max_length,
        load_in_4bit=False,
        load_in_16bit=True,
        full_finetuning=False,
    )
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

    training_args = SFTConfig(
        output_dir=str(output_dir / "checkpoints"),
        max_length=args.max_length,
        per_device_train_batch_size=1,
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=4,
        num_train_epochs=args.epochs,
        max_steps=args.max_steps,
        learning_rate=2e-4,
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
    adapter_dir = output_dir / "lora_adapter"
    adapter_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(str(adapter_dir))
    tokenizer.save_pretrained(str(adapter_dir))

    merged_dir = output_dir / "merged_16bit"
    model.save_pretrained_merged(str(merged_dir), tokenizer, save_method="merged_16bit")
    gguf_dir = output_dir / "gguf"
    model.save_pretrained_gguf(str(gguf_dir), tokenizer, quantization_method="q4_k_m")

    report = {
        "base_model": args.model,
        "dataset": str(dataset_path),
        "examples_total": len(rows),
        "train_examples": len(train_data),
        "validation_examples": len(validation_data),
        "test_examples": len(test_data),
        "test_metrics": {k: float(v) for k, v in test_metrics.items() if isinstance(v, (int, float))},
        "exports": ["lora_adapter", "merged_16bit", "gguf"],
        "warning": "A lower test loss does not prove general reasoning improvement; run a separate unseen challenge benchmark.",
    }
    (output_dir / "training-report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"Finished. Model exports are in: {output_dir.resolve()}")


if __name__ == "__main__":
    main()
