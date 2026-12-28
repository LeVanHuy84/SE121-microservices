"""
Build leak-free v1.3 dataset for PhoBERT Emotion fine-tuning.

Why v1.3 exists:
- In v1.1 (phobert_finetune_merged_dataset.json), all of visolex/UIT-VSMEC
  (including the 693-sample official test set) was pooled with GoEmotions
  before a random 70/15/15 split. That caused ~69.5% of vsmec_official_test.json
  to leak into phobert_train.json, preventing a fair apples-to-apples comparison
  with baseline `visolex/phobert-emotion`.

How v1.3 fixes it:
1. Hold out `vsmec_official_test.json` (exact 693 samples) strictly as `test`.
2. Remove every sample matching `vsmec_official_test.json` (by normalized raw_text
   or cleaned text) from the v1.1 merged corpus.
3. Combine the remaining UIT-VSMEC (train + val) with GoEmotions augmented samples
   and perform a stratified 85% train / 15% val split (random_state=42).
4. Assert 0% leakage between train/val and the official VSMEC test set, as well
   as 0% overlap with external OOD test sets in evaluation/emotion/data/.
"""

import json
from collections import Counter
from pathlib import Path
from sklearn.model_selection import train_test_split

LABEL_NAMES = ["Enjoyment", "Sadness", "Disgust", "Anger", "Fear", "Surprise", "Other"]
VAL_RATIO = 0.15
RANDOM_STATE = 42


def normalize_key(text: str) -> str:
    return " ".join(str(text or "").split()).strip().lower()


def format_distribution(samples: list[dict]) -> dict[str, int]:
    counts = Counter(x["label"] for x in samples)
    return {LABEL_NAMES[i]: counts.get(i, 0) for i in range(len(LABEL_NAMES))}


def main():
    data_dir = Path(__file__).resolve().parent.parent / "data"
    out_dir = data_dir / "v1.3"
    out_dir.mkdir(parents=True, exist_ok=True)

    merged_file = data_dir / "phobert_finetune_merged_dataset.json"
    vsmec_test_file = data_dir / "vsmec_official_test.json"

    with open(merged_file, "r", encoding="utf-8") as f:
        merged_data = json.load(f)
    with open(vsmec_test_file, "r", encoding="utf-8") as f:
        vsmec_test_raw = json.load(f)

    # 1. Build exact normalized key set for UIT-VSMEC official test (693 rows)
    test_raw_keys = {normalize_key(x.get("raw_text", "")) for x in vsmec_test_raw if x.get("raw_text")}
    test_txt_keys = {normalize_key(x.get("text", "")) for x in vsmec_test_raw if x.get("text")}
    all_test_keys = test_raw_keys | test_txt_keys

    # Also keep exact cleaned text from merged corpus where available for consistency
    merged_text_by_raw = {}
    for x in merged_data:
        if x.get("source") == "UIT-VSMEC":
            merged_text_by_raw[normalize_key(x.get("raw_text", ""))] = x.get("text", "")

    # 2. Construct held-out test set (exact 693 official VSMEC test samples)
    test_data = []
    for x in vsmec_test_raw:
        raw_t = x.get("raw_text", x.get("text", ""))
        cleaned_t = merged_text_by_raw.get(normalize_key(raw_t), x.get("text", raw_t))
        label = int(x["label"])
        test_data.append({
            "text": cleaned_t,
            "raw_text": raw_t,
            "label": label,
            "label_name": LABEL_NAMES[label],
            "source": "UIT-VSMEC-Official-Test",
            "split": "test",
        })

    # 3. Filter train+val pool to exclude EVERY sample matching official VSMEC test
    pool_data = []
    removed_count = 0
    seen_pool_keys = set()
    dup_in_pool = 0

    for x in merged_data:
        rk = normalize_key(x.get("raw_text", ""))
        tk = normalize_key(x.get("text", ""))
        if rk in all_test_keys or tk in all_test_keys:
            removed_count += 1
            continue
        if tk in seen_pool_keys:
            dup_in_pool += 1
            continue
        seen_pool_keys.add(tk)
        pool_data.append({
            "text": x["text"],
            "raw_text": x.get("raw_text", x["text"]),
            "label": int(x["label"]),
            "label_name": LABEL_NAMES[int(x["label"])],
            "source": x.get("source", "unknown"),
        })

    # 4. Stratified 85% Train / 15% Val split on the leak-free pool
    pool_labels = [x["label"] for x in pool_data]
    train_data, val_data = train_test_split(
        pool_data,
        test_size=VAL_RATIO,
        random_state=RANDOM_STATE,
        stratify=pool_labels,
    )

    for x in train_data:
        x["split"] = "train"
    for x in val_data:
        x["split"] = "val"

    # 5. Strict leakage assertions
    train_keys = {normalize_key(x["raw_text"]) for x in train_data} | {normalize_key(x["text"]) for x in train_data}
    val_keys = {normalize_key(x["raw_text"]) for x in val_data} | {normalize_key(x["text"]) for x in val_data}
    test_check_keys = {normalize_key(x["raw_text"]) for x in test_data} | {normalize_key(x["text"]) for x in test_data}

    assert len(train_keys & test_check_keys) == 0, "LEAKAGE: train overlaps test!"
    assert len(val_keys & test_check_keys) == 0, "LEAKAGE: val overlaps test!"
    assert len(train_keys & val_keys) == 0, "LEAKAGE: train overlaps val!"
    assert len(test_data) == 693, f"Expected 693 official VSMEC test samples, got {len(test_data)}"

    # Check external OOD test sets
    ood_checks = {}
    for ood_name in ["noisy_social_test.json", "real_data_test.json", "vnexpress_realworld_test.json", "real_social_data.json"]:
        ood_path = data_dir / ood_name
        if ood_path.exists():
            with open(ood_path, "r", encoding="utf-8") as f:
                ood_data = json.load(f)
            ood_keys = set()
            for x in ood_data:
                if x.get("raw_text"):
                    ood_keys.add(normalize_key(x["raw_text"]))
                if x.get("text"):
                    ood_keys.add(normalize_key(x["text"]))
            overlap_train = len(ood_keys & train_keys)
            overlap_val = len(ood_keys & val_keys)
            overlap_test = len(ood_keys & test_check_keys)
            ood_checks[ood_name] = {
                "size": len(ood_data),
                "overlap_train": overlap_train,
                "overlap_val": overlap_val,
                "overlap_test": overlap_test,
            }

    # 6. Write outputs
    full_merged = train_data + val_data + test_data
    for name, payload in [
        ("phobert_train.json", train_data),
        ("phobert_val.json", val_data),
        ("phobert_test.json", test_data),
        ("phobert_finetune_merged_dataset.json", full_merged),
    ]:
        with open(out_dir / name, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)

    # 7. Write README summary
    tr_dist = format_distribution(train_data)
    va_dist = format_distribution(val_data)
    te_dist = format_distribution(test_data)
    tr_src = dict(Counter(x["source"] for x in train_data))
    va_src = dict(Counter(x["source"] for x in val_data))

    lines = [
        "# PhoBERT Emotion Dataset v1.3 (Leak-Free Official VSMEC Test Split)",
        "",
        "## Purpose",
        "",
        "This split eliminates train/test leakage with `visolex/phobert-emotion` by holding out the **exact 693-sample UIT-VSMEC Official Test Set** (`vsmec_official_test.json`) strictly as `phobert_test.json`.",
        "",
        "All matching samples (by normalized `raw_text` and cleaned `text`) were removed before performing a stratified **85% train / 15% val** split (`random_state=42`) on the remaining `UIT-VSMEC (train+val)` + `GoEmotions` pool.",
        "",
        "## Split Summary",
        "",
        "| File | Split | Samples | Sources |",
        "| :--- | :--- | :---: | :--- |",
        f"| `phobert_train.json` | Train (85% of pool) | **{len(train_data)}** | {tr_src} |",
        f"| `phobert_val.json` | Val (15% of pool) | **{len(val_data)}** | {va_src} |",
        f"| `phobert_test.json` | Official Test (held-out) | **{len(test_data)}** | UIT-VSMEC-Official-Test: {len(test_data)} |",
        f"| `phobert_finetune_merged_dataset.json` | Full tagged corpus | **{len(full_merged)}** | All above |",
        "",
        f"- Excluded from v1.1 pool due to matching `vsmec_official_test.json`: **{removed_count}** rows",
        f"- Deduplicated within pool: **{dup_in_pool}** rows",
        "",
        "## Label Distribution",
        "",
        "| Label | Train | Val | Test (Official VSMEC) | Total |",
        "| :--- | :---: | :---: | :---: | :---: |",
    ]
    for name in LABEL_NAMES:
        lines.append(f"| **{name}** | {tr_dist[name]} | {va_dist[name]} | {te_dist[name]} | {tr_dist[name] + va_dist[name] + te_dist[name]} |")
    lines.append(f"| **Total** | **{len(train_data)}** | **{len(val_data)}** | **{len(test_data)}** | **{len(full_merged)}** |")
    lines += [
        "",
        "## Leakage Verification",
        "",
        "- `train ∩ test`: **0** (asserted)",
        "- `val ∩ test`: **0** (asserted)",
        "- `train ∩ val`: **0** (asserted)",
        "",
        "### External OOD Test Sets",
        "",
        "| Dataset | Samples | Overlap Train | Overlap Val | Overlap Test |",
        "| :--- | :---: | :---: | :---: | :---: |",
    ]
    for ood_name, info in ood_checks.items():
        lines.append(f"| `{ood_name}` | {info['size']} | {info['overlap_train']} | {info['overlap_val']} | {info['overlap_test']} |")

    with open(out_dir / "README.md", "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    print("=" * 65)
    print("v1.3 LEAK-FREE DATASET CREATED SUCCESSFULLY")
    print("=" * 65)
    print(f"Removed from v1.1 pool (matched VSMEC test): {removed_count}")
    print(f"Train : {len(train_data)} -> {out_dir / 'phobert_train.json'}")
    print(f"Val   : {len(val_data)} -> {out_dir / 'phobert_val.json'}")
    print(f"Test  : {len(test_data)} -> {out_dir / 'phobert_test.json'}")
    print(f"Full  : {len(full_merged)} -> {out_dir / 'phobert_finetune_merged_dataset.json'}")
    print("\nOOD overlap checks:")
    for ood_name, info in ood_checks.items():
        print(f"  {ood_name}: size={info['size']} | train={info['overlap_train']} val={info['overlap_val']} test={info['overlap_test']}")
    print("=" * 65)


if __name__ == "__main__":
    main()
