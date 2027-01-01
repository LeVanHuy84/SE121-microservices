import argparse
from collections import Counter
import json
import os
from pathlib import Path
from random import Random
import sys
from tempfile import NamedTemporaryFile


ROOT = Path(__file__).resolve().parents[2]
SOURCE = (
    ROOT / "evaluation/emotion/data/phobert_finetune_merged_dataset_full_results.json"
)
OUTPUT = ROOT / "seed-data/data/prod-feed-moderated.json"
MODEL_REPO = "huyleit/phobert-vi-moderation-v1.2"
MODEL_FILE = "onnx/phobert_moderation_int8.onnx"
DEFAULT_TOKENIZER = "huyleit/phobert-emotion-social"
EMOTIONS = ("anger", "disgust", "fear", "joy", "neutral", "sadness", "surprise")
DEFAULT_TOTAL_POSTS = 1500
DEFAULT_EMOTION_RATIOS = {
    "neutral": 0.30,
    "joy": 0.26,
    "sadness": 0.14,
    "anger": 0.10,
    "surprise": 0.08,
    "fear": 0.06,
    "disgust": 0.06,
}
PREVIOUS_SEED_SIZE = 400
SEARCH_KEYWORDS = (
    "tâm lý",
    "chữa lành",
    "áp lực học tập",
    "mệt mỏi",
    "sinh viên",
    "âm nhạc",
    "lo âu",
    "thư giãn",
    "đồ án tốt nghiệp",
    "hạnh phúc",
)
SEVERITIES = {
    "ALLOW": "NONE",
    "ALLOW_WITH_WARNING": "LOW",
    "ALLOW_WITH_SUPPORT": "NONE",
    "HARD_BLOCK": "HIGH",
}


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Prepare a moderated dataset for the prod feed seed."
    )
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--per-label", type=int, default=None)
    parser.add_argument("--total", type=int, default=DEFAULT_TOTAL_POSTS)
    parser.add_argument("--onnx", type=Path)
    parser.add_argument("--tokenizer", default=DEFAULT_TOKENIZER)
    args = parser.parse_args()
    if args.per_label is not None:
        target_counts = dict.fromkeys(EMOTIONS, args.per_label)
    else:
        if args.total <= 0:
            parser.error("--total must be a positive integer")
        raw_counts = {
            emotion: DEFAULT_EMOTION_RATIOS[emotion] * args.total
            for emotion in EMOTIONS
        }
        target_counts = {emotion: int(value) for emotion, value in raw_counts.items()}
        remainder = args.total - sum(target_counts.values())
        for emotion in sorted(
            EMOTIONS, key=lambda name: raw_counts[name] - target_counts[name], reverse=True
        )[:remainder]:
            target_counts[emotion] += 1

    with args.source.open(encoding="utf-8-sig") as stream:
        samples = json.load(stream)["results"]
    random = Random(123)
    indices = []
    for emotion in EMOTIONS:
        available = [
            index
            for index, sample in enumerate(samples)
            if sample["prediction"]["dominantEmotion"].lower() == emotion
        ]
        previous = [index for index in available if index < PREVIOUS_SEED_SIZE]
        target = target_counts[emotion]
        if not len(previous) <= target <= len(available):
            parser.error(
                f"Target count {target} for {emotion} must be between {len(previous)} and {len(available)}"
            )
        new = random.sample(
            [index for index in available if index >= PREVIOUS_SEED_SIZE],
            target - len(previous),
        )
        indices.extend(previous + new)
    random.shuffle(indices)

    # Run the real local model without starting the AI service or loading its credentials.
    os.environ["PYTHON_DOTENV_DISABLED"] = "1"
    os.environ["UNIT_TEST_MODE"] = "false"
    os.environ["MOCK_EXTERNAL_MODELS"] = "false"
    os.environ["AUTO_WARMUP_MODELS"] = "false"
    os.environ["INTERNAL_SERVICE_KEY"] = "offline-feed-moderation"
    os.environ["HF_HUB_OFFLINE"] = "1"
    from huggingface_hub import hf_hub_download

    model_path = args.onnx or Path(
        hf_hub_download(MODEL_REPO, MODEL_FILE, local_files_only=True)
    )
    if not model_path.is_file():
        parser.error(f"Missing ONNX weights at {model_path}")
    os.environ["PHOBERT_MODERATION_ONNX_PATH"] = str(model_path.resolve())
    os.environ["PHOBERT_MODERATION_MODEL_PATH"] = args.tokenizer
    sys.path.insert(0, str(ROOT / "apps/ai-chatbot-service"))
    from app.modules.analysis.services.ml_models.text_moderation import (
        ensure_phobert_moderator_loaded,
        moderation_aggregator,
        phobert_moderator,
    )
    from app.modules.analysis.utils.moderation_mapper import (
        build_display_message,
        build_violations,
    )
    from app.modules.analysis.services.ml_models.tokenizer_adapter import MockTokenizer

    ensure_phobert_moderator_loaded()
    if not phobert_moderator.initialized or isinstance(
        phobert_moderator.tokenizer, MockTokenizer
    ):
        raise RuntimeError(
            "PhoBERT moderation model is unavailable. Prepare its local ONNX weights and tokenizer first."
        )

    results = []
    counts: Counter[str] = Counter()
    for position, index in enumerate(indices, start=1):
        sample = samples[index]
        text = sample["input_text"]
        if not isinstance(text, str) or not text.strip():
            raise ValueError(f"Missing text at source row {index + 1}")
        # Moderate the exact post body, including the existing seed search keywords.
        content = (
            f"{text} ({SEARCH_KEYWORDS[index % len(SEARCH_KEYWORDS)]})"
            if index < 100
            else text
        )
        moderation = moderation_aggregator.moderate(content)
        if moderation["source"] == "keyword_only":
            raise RuntimeError(
                f"Moderation model fell back to keyword-only at source row {index + 1}"
            )
        violations = build_violations(moderation)
        action = moderation["action"]
        counts[action] += 1
        results.append(
            {
                "sourceIndex": index,
                "content": content,
                "prediction": sample["prediction"],
                "moderation": {
                    "action": action,
                    "label": moderation["label"],
                    "isViolation": moderation["isViolation"],
                    "mentalHealthSupport": moderation["mentalHealthSupport"],
                    "confidence": moderation["confidence"],
                    "violations": violations,
                    "maxSeverity": SEVERITIES[action],
                    "displayMessage": build_display_message(
                        moderation["isViolation"],
                        violations,
                        action,
                        moderation["mentalHealthSupport"],
                        moderation["label"],
                    ),
                    "source": moderation["source"],
                },
            }
        )
        if position % 100 == 0:
            print(f"Moderated {position}/{len(indices)} posts", flush=True)

    total_count = len(results)
    metadata = {
        "source": args.source.name,
        "model": str(model_path.resolve().relative_to(ROOT)).replace("\\", "/")
        if args.onnx and model_path.resolve().is_relative_to(ROOT)
        else (model_path.name if args.onnx else f"{MODEL_REPO}/{MODEL_FILE}"),
        "tokenizer": args.tokenizer,
        "totalPosts": total_count,
        "samplesPerEmotion": target_counts,
        "emotionRatios": {
            emotion: round(target_counts[emotion] / total_count, 4)
            for emotion in EMOTIONS
        },
        "precision": phobert_moderator.precision,
        "hardBlockThreshold": moderation_aggregator.hard_block_threshold,
        "crisisThreshold": moderation_aggregator.crisis_threshold,
        "actionCounts": dict(counts),
    }
    with NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=args.output.parent, delete=False
    ) as stream:
        temporary_path = Path(stream.name)
        try:
            json.dump(
                {"metadata": metadata, "results": results},
                stream,
                ensure_ascii=False,
                indent=2,
                allow_nan=False,
            )
            stream.write("\n")
            stream.close()
            temporary_path.replace(args.output)
        finally:
            temporary_path.unlink(missing_ok=True)
    print(
        f"Wrote {len(results)} moderated posts to {args.output}. Actions: {dict(counts)}"
    )


if __name__ == "__main__":
    main()
