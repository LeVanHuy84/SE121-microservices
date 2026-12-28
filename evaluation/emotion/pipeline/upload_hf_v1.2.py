"""
Upload PhoBERT Emotion v1.2 (leak-free UIT-VSMEC 693 Official Test) model & dataset
to Hugging Face Hub, overwriting the canonical repos used by ai-chatbot-service
and cited in the thesis report.

Targets:
  - Model   : huyleit/phobert-emotion-social   (from evaluation/weights/phobert_emotion_v1.2/)
  - Dataset : huyleit/vietnamese-social-emotion (from evaluation/emotion/data/v1.2/)

Usage:
  set HF_TOKEN=hf_xxx   (PowerShell: $env:HF_TOKEN="hf_xxx")
  python evaluation/emotion/pipeline/upload_hf_v1.2.py --target all
"""

import argparse
import os
import sys
from pathlib import Path
from huggingface_hub import HfApi, create_repo

PROJECT_ROOT = Path(__file__).resolve().parents[3]
EVAL_DIR = PROJECT_ROOT / "evaluation"
MODEL_DIR = EVAL_DIR / "weights" / "phobert_emotion_v1.2"
DATA_DIR = EVAL_DIR / "emotion" / "data" / "v1.2"

MODEL_REPO_ID = "huyleit/phobert-emotion-social"
DATASET_REPO_ID = "huyleit/vietnamese-social-emotion"


def generate_dataset_card() -> str:
    return """---
language:
- vi
license: mit
task_categories:
- text-classification
tags:
- emotion-classification
- vietnamese
- social-media
- phobert
- nlp
source_datasets:
- uitnlp/vsmec
- google-research-datasets/go_emotions
size_categories:
- 10K<n<100K
---

# Vietnamese Social Media Emotion Dataset (v1.2 — Leak-Free Official VSMEC Test Split)

Tập dữ liệu nhận diện cảm xúc tiếng Việt **7 lớp** (*Enjoyment, Sadness, Disgust, Anger, Fear, Surprise, Other*), được hợp nhất từ **UIT-VSMEC** và **Google GoEmotions** (dịch ngữ cảnh tiếng Việt để bổ sung các nhãn thiểu số).

Phiên bản **v1.2** khắc phục triệt để vấn đề chồng lấp dữ liệu (data leakage) khi so sánh với baseline `visolex/phobert-emotion` bằng cách **tách cứng nguyên bản 693 mẫu UIT-VSMEC Official Test** làm `test.json`, loại bỏ toàn bộ mẫu trùng khỏi pool trước khi chia phân tầng **85% Train / 15% Val** (`random_state=42`).

## 1. Phân Bố Split (Tổng 11,194 mẫu)

| File | Split | Số mẫu | Nguồn dữ liệu |
| :--- | :--- | :---: | :--- |
| `train.json` | Train (85% pool) | **8,925** | UIT-VSMEC (5,284) + GoEmotions (3,641) |
| `val.json` | Val (15% pool) | **1,576** | UIT-VSMEC (945) + GoEmotions (631) |
| `test.json` | Official Test (held-out) | **693** | UIT-VSMEC Official Test (693) |
| `merged_dataset.json` | Full tagged corpus | **11,194** | Toàn bộ 3 split trên |

## 2. Phân Bố Nhãn

| ID | Nhãn | Train | Val | Test (Official VSMEC) | Tổng |
| :-: | :--- | :---: | :---: | :---: | :---: |
| `0` | **Enjoyment** | 1,506 | 266 | 193 | 1,965 |
| `1` | **Sadness** | 1,322 | 233 | 116 | 1,671 |
| `2` | **Disgust** | 1,339 | 236 | 132 | 1,707 |
| `3` | **Anger** | 1,381 | 244 | 40 | 1,665 |
| `4` | **Fear** | 1,147 | 203 | 46 | 1,396 |
| `5` | **Surprise** | 1,243 | 220 | 37 | 1,500 |
| `6` | **Other** | 987 | 174 | 129 | 1,290 |
| — | **Tổng** | **8,925** | **1,576** | **693** | **11,194** |

## 3. Kiểm Chứng Không Rò Rỉ Dữ Liệu (0% Leakage)

- `train ∩ test = 0` (đã xác minh theo cả `raw_text` và `text` đã chuẩn hóa)
- `val ∩ test = 0`
- `train ∩ val = 0`

## 4. Schema

```json
{
  "text": "văn bản đã chuẩn hóa",
  "raw_text": "văn bản gốc tiếng Việt",
  "label": 0,
  "label_name": "Enjoyment",
  "source": "UIT-VSMEC",
  "split": "train"
}
```

## 5. Cách Sử Dụng

```python
from datasets import load_dataset

dataset = load_dataset("huyleit/vietnamese-social-emotion")
print(dataset["train"][0])
```

## 6. Trích Dẫn Nguồn Gốc

1. **UIT-VSMEC**: Ho et al. (2020), *Emotion Recognition for Vietnamese Social Media Text*, ECTI-CON.
2. **GoEmotions**: Demszky et al. (2020), *GoEmotions: A Dataset of Fine-Grained Emotions*, ACL.
"""


def upload_model(api: HfApi, token: str, repo_id: str):
    print(f"\n[MODEL] Preparing upload: {MODEL_DIR} -> {repo_id}")
    if not MODEL_DIR.exists():
        raise FileNotFoundError(f"Model directory not found: {MODEL_DIR}")

    create_repo(repo_id=repo_id, token=token, repo_type="model", exist_ok=True)
    api.upload_folder(
        folder_path=str(MODEL_DIR),
        repo_id=repo_id,
        repo_type="model",
        ignore_patterns=["reports/*", "onnx/*.txt", "onnx/*.codes", "onnx/*.json"],
        commit_message="Update PhoBERT Emotion v1.2 (leak-free UIT-VSMEC 693 Official Test, PyTorch + ONNX FP32/INT8)",
    )
    print(f"[MODEL] Uploaded successfully: https://huggingface.co/{repo_id}")


def upload_dataset(api: HfApi, token: str, repo_id: str):
    print(f"\n[DATASET] Preparing upload: {DATA_DIR} -> {repo_id}")
    if not DATA_DIR.exists():
        raise FileNotFoundError(f"Dataset directory not found: {DATA_DIR}")

    create_repo(repo_id=repo_id, token=token, repo_type="dataset", exist_ok=True)

    # Upload generated Dataset Card README.md
    temp_readme = EVAL_DIR / "emotion" / "_temp_dataset_v1.2_README.md"
    temp_readme.write_text(generate_dataset_card(), encoding="utf-8")
    try:
        api.upload_file(
            path_or_fileobj=str(temp_readme),
            path_in_repo="README.md",
            repo_id=repo_id,
            repo_type="dataset",
            commit_message="Update Dataset Card for v1.2 (leak-free UIT-VSMEC 693 Official Test)",
        )
    finally:
        if temp_readme.exists():
            temp_readme.unlink()

    mapping = {
        "phobert_train.json": "train.json",
        "phobert_val.json": "val.json",
        "phobert_test.json": "test.json",
        "phobert_finetune_merged_dataset.json": "merged_dataset.json",
    }
    for local_name, remote_name in mapping.items():
        src = DATA_DIR / local_name
        if not src.exists():
            raise FileNotFoundError(f"Missing dataset file: {src}")
        size_mb = src.stat().st_size / (1024 * 1024)
        print(f"  Uploading {local_name} -> {remote_name} ({size_mb:.2f} MB)...")
        api.upload_file(
            path_or_fileobj=str(src),
            path_in_repo=remote_name,
            repo_id=repo_id,
            repo_type="dataset",
            commit_message=f"Update {remote_name} to v1.2 (leak-free official VSMEC test)",
        )
    print(f"[DATASET] Uploaded successfully: https://huggingface.co/datasets/{repo_id}")


def main():
    parser = argparse.ArgumentParser(description="Upload PhoBERT Emotion v1.2 model & dataset to Hugging Face Hub")
    parser.add_argument("--target", choices=["model", "dataset", "all"], default="all")
    parser.add_argument("--model-repo", type=str, default=MODEL_REPO_ID)
    parser.add_argument("--dataset-repo", type=str, default=DATASET_REPO_ID)
    parser.add_argument("--token", type=str, default=None, help="Hugging Face Write Token")
    args = parser.parse_args()

    hf_token = args.token or os.getenv("HF_TOKEN")
    if not hf_token:
        print("Error: HF_TOKEN not found. Pass --token or set HF_TOKEN env var.")
        sys.exit(1)

    api = HfApi(token=hf_token)
    if args.target in ("model", "all"):
        upload_model(api, hf_token, args.model_repo)
    if args.target in ("dataset", "all"):
        upload_dataset(api, hf_token, args.dataset_repo)


if __name__ == "__main__":
    main()
