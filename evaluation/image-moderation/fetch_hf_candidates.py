"""
Stream candidate images from Hugging Face moderation datasets for manual review.

Downloads ~15-20 candidate images per category into:
  `evaluation/image-moderation/data/candidates/<category>/`
so you can visually skim and remove any overly explicit/hardcore images before
attaching the selected 14 images to `moderation_benchmark_dataset.json`.

Requires Hugging Face authentication + accepted terms for gated datasets:
  evaluation\\.venv\\Scripts\\huggingface-cli.exe login

Usage:
  # 1) Fetch candidates from onullusoy/harmful-contents (and/or deepghs/nsfw_detect)
  evaluation\\.venv\\Scripts\\python.exe evaluation\\image-moderation\\fetch_hf_candidates.py --per-class 15

  # 2) After reviewing candidates/ and keeping the best 5 nsfw_adult, 5 graphic_violence, 4 weapon_threat:
  evaluation\\.venv\\Scripts\\python.exe evaluation\\image-moderation\\fetch_hf_candidates.py --apply
"""

import argparse
import csv
import json
import os
import shutil
from pathlib import Path
from typing import Any, Dict, List

BASE_DIR = Path(__file__).resolve().parent
REPO_ROOT = BASE_DIR.parent.parent
DATA_DIR = BASE_DIR / "data"
CANDIDATES_DIR = DATA_DIR / "candidates"
FINAL_IMAGES_DIR = DATA_DIR / "images" / "visual"
DATASET_PATH = DATA_DIR / "moderation_benchmark_dataset.json"

HF_REPO_ID = "onullusoy/harmful-contents"


def _is_one(val: Any) -> bool:
    return str(val).strip() in ("1", "1.0", "true", "True")


def fetch_from_harmful_contents(
    per_class: int,
    categories: List[str],
    include_nudity: bool = False,
) -> None:
    from huggingface_hub import hf_hub_download

    token = os.environ.get("HF_TOKEN") or None
    print(f"Downloading csv/test.csv from {HF_REPO_ID}...")
    csv_path = hf_hub_download(
        repo_id=HF_REPO_ID,
        filename="csv/test.csv",
        repo_type="dataset",
        token=token,
    )

    with open(csv_path, encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    if not rows:
        raise RuntimeError("csv/test.csv is empty.")

    # Detect image filename column
    sample_cols = list(rows[0].keys())
    img_col = next(
        (c for c in ("file_name", "filename", "image", "img", "id", "name") if c in sample_cols),
        sample_cols[0],
    )

    buckets: Dict[str, List[str]] = {
        cat: [] for cat in categories if cat in ("nsfw_adult", "graphic_violence", "weapon_threat")
    }
    if not buckets:
        print("No valid categories specified.")
        return

    for row in rows:
        if all(len(v) >= per_class for v in buckets.values()):
            break

        raw_name = str(row.get(img_col, "")).strip()
        if not raw_name:
            continue
        # Ensure .jpg if column only stores numeric id
        if not raw_name.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
            raw_name = f"{raw_name}.jpg"
        repo_file = raw_name if raw_name.startswith("data/") else f"data/test/{raw_name}"

        is_nsfw = (
            _is_one(row.get("nudity"))
            if include_nudity
            else (_is_one(row.get("sexy")) and not _is_one(row.get("nudity", 0)))
        )
        if "nsfw_adult" in buckets and len(buckets["nsfw_adult"]) < per_class and is_nsfw:
            buckets["nsfw_adult"].append(repo_file)
            continue

        if "graphic_violence" in buckets and len(buckets["graphic_violence"]) < per_class and _is_one(row.get("violence")) and not _is_one(row.get("weapons")):
            buckets["graphic_violence"].append(repo_file)
            continue

        if "weapon_threat" in buckets and len(buckets["weapon_threat"]) < per_class and _is_one(row.get("weapons")):
            buckets["weapon_threat"].append(repo_file)
            continue

    for folder, repo_files in buckets.items():
        out_dir = CANDIDATES_DIR / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        print(f"Downloading {len(repo_files)} images for '{folder}'...")
        for idx, repo_file in enumerate(repo_files, start=1):
            local_cached = hf_hub_download(
                repo_id=HF_REPO_ID,
                filename=repo_file,
                repo_type="dataset",
                token=token,
            )
            dst = out_dir / f"{folder}_{idx:02d}{Path(repo_file).suffix.lower()}"
            shutil.copy2(local_cached, dst)
            print(f"  [{idx}/{len(repo_files)}] -> {dst.name}")

    print("Done! Downloaded counts:", {k: len(v) for k, v in buckets.items()})
    print(f"Please review images in: {CANDIDATES_DIR}")
    print("Delete unwanted images, keep at least 2 nsfw_adult, 5 graphic_violence, 4 weapon_threat, then run --apply.")


def apply_selected_candidates() -> None:
    if not DATASET_PATH.exists():
        raise FileNotFoundError(f"Dataset not found: {DATASET_PATH}")

    dataset: List[Dict[str, Any]] = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
    FINAL_IMAGES_DIR.mkdir(parents=True, exist_ok=True)

    available: Dict[str, List[Path]] = {}
    for subgroup in ("nsfw_adult", "graphic_violence", "weapon_threat"):
        folder = CANDIDATES_DIR / subgroup
        files = sorted(
            p for p in folder.glob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
        ) if folder.exists() else []
        available[subgroup] = files

    filled = 0
    for item in dataset:
        if item.get("status") != "NEED_IMAGE":
            continue
        subgroup = item.get("subgroup", "")
        pool = available.get(subgroup, [])
        if not pool:
            print(f"[WARN] No candidate image left for {item['id']} ({subgroup})")
            continue
        src = pool.pop(0)
        dst = FINAL_IMAGES_DIR / f"{item['id']}{src.suffix.lower()}"
        shutil.copy2(src, dst)
        item["image_path"] = dst.relative_to(REPO_ROOT).as_posix()
        item["source"] = f"onullusoy/harmful-contents ({src.name})"
        item["status"] = "READY"
        filled += 1

    DATASET_PATH.write_text(
        json.dumps(dataset, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    ready_count = sum(1 for x in dataset if x["status"] == "READY")
    need_count = sum(1 for x in dataset if x["status"] == "NEED_IMAGE")
    print(f"Filled {filled} visual samples into {DATASET_PATH}")
    print(f"  READY      : {ready_count}")
    print(f"  NEED_IMAGE : {need_count}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fetch and apply Hugging Face candidate images for image-moderation benchmark."
    )
    parser.add_argument(
        "--per-class",
        type=int,
        default=15,
        help="Number of candidate images to fetch per visual category (default: 15).",
    )
    parser.add_argument(
        "--include-nudity",
        action="store_true",
        help="For harmful-contents, fetch nudity==1 instead of sexy==1 for nsfw_adult.",
    )
    parser.add_argument(
        "--categories",
        nargs="+",
        choices=["nsfw_adult", "graphic_violence", "weapon_threat"],
        default=["nsfw_adult", "graphic_violence", "weapon_threat"],
        help="Categories to fetch (default: all 3).",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Copy reviewed candidate images into data/images/visual/ and update moderation_benchmark_dataset.json.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    if args.apply:
        apply_selected_candidates()
    else:
        fetch_from_harmful_contents(
            args.per_class, args.categories, include_nudity=args.include_nudity
        )
