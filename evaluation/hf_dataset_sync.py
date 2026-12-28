"""Sync heavy or sensitive evaluation datasets with Hugging Face Hub.

Keeps large audio/image datasets out of Git while allowing one-command
upload (private by default) and local restoration for reproducibility.
"""

from __future__ import annotations

import argparse
from pathlib import Path

EVAL_ROOT = Path(__file__).resolve().parent

MODULE_DATA_DIRS: dict[str, Path] = {
    "music": EVAL_ROOT / "music" / "data",
    "image-moderation": EVAL_ROOT / "image-moderation" / "data",
    "image-emotion": EVAL_ROOT / "image-emotion" / "data" / "images",
    "emotion": EVAL_ROOT / "emotion" / "data",
    "moderation": EVAL_ROOT / "moderation" / "data",
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Upload or download evaluation datasets to/from Hugging Face Hub."
    )
    parser.add_argument(
        "action",
        choices=["upload", "download"],
        help="Whether to upload local data or download from Hugging Face.",
    )
    parser.add_argument(
        "--module",
        required=True,
        choices=sorted(MODULE_DATA_DIRS.keys()),
        help="Evaluation module whose dataset directory to sync.",
    )
    parser.add_argument(
        "--repo-id",
        required=True,
        help="Target Hugging Face dataset repo ID (e.g. huyleit/se121-music-emotion-benchmark).",
    )
    parser.add_argument(
        "--public",
        action="store_true",
        help="Create repo as public on upload (default is private).",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    target_dir = MODULE_DATA_DIRS[args.module]

    try:
        from huggingface_hub import HfApi, snapshot_download
    except ImportError as exc:
        raise SystemExit(
            "huggingface_hub is required. Install with: pip install huggingface_hub"
        ) from exc

    if args.action == "upload":
        if not target_dir.exists():
            raise SystemExit(f"Local dataset directory not found: {target_dir}")
        api = HfApi()
        api.create_repo(
            repo_id=args.repo_id,
            repo_type="dataset",
            private=not args.public,
            exist_ok=True,
        )
        print(f"Uploading {target_dir} -> hf://datasets/{args.repo_id} (private={not args.public})...")
        api.upload_folder(
            folder_path=str(target_dir),
            repo_id=args.repo_id,
            repo_type="dataset",
            ignore_patterns=[
                "__pycache__/**",
                "*.pyc",
                ".DS_Store",
                "*.zip",
                "*.bak*",
                "candidates/**",
                "raw/**",
            ],
        )
        print("Upload complete.")
        return

    target_dir.mkdir(parents=True, exist_ok=True)
    print(f"Downloading hf://datasets/{args.repo_id} -> {target_dir}...")
    snapshot_download(
        repo_id=args.repo_id,
        repo_type="dataset",
        local_dir=str(target_dir),
    )
    print("Download complete.")


if __name__ == "__main__":
    main()
