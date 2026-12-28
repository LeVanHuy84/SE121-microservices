import json
import random
import re
import sys
import logging
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, List, Set, Tuple

# Ensure UTF-8 output encoding on Windows console
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

from sklearn.model_selection import train_test_split

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
logger = logging.getLogger(__name__)

ROOT_DIR = Path(__file__).resolve().parents[3]
MOD_DIR = ROOT_DIR / "evaluation" / "moderation"
DATA_V1_1_DIR = MOD_DIR / "data" / "v1.1"
DATA_V1_2_DIR = MOD_DIR / "data" / "v1.2"
EMOTION_DATA_DIR = ROOT_DIR / "evaluation" / "emotion" / "data"
PROD_FEED_PATH = ROOT_DIR / "seed-data" / "data" / "prod-feed-moderated.json"

MODERATION_LABELS = {
    0: "CLEAN",
    1: "PROFANITY_VENTING",
    2: "HATE_SPEECH",
    3: "SELF_HARM_CRISIS",
    4: "ILLEGAL_PORN",
}

# Add app path for text normalization consistency with v1.1
CHATBOT_APP_PATH = ROOT_DIR / "apps" / "ai-chatbot-service"
if CHATBOT_APP_PATH.exists():
    sys.path.append(str(CHATBOT_APP_PATH))

try:
    from app.utils.text_cleaner import social_text_cleaner
    from app.utils.teencode import teencode_normalizer

    HAS_PIPELINE = True
except ImportError:
    HAS_PIPELINE = False


def fix_punctuation_spacing(text: str) -> str:
    if not text:
        return ""
    text = re.sub(r"\[\s*(?:TÊN|NAME)\s*\]", "[TÊN]", text, flags=re.IGNORECASE)
    text = re.sub(r"\s+([,.:!?;\)])", r"\1", text)
    text = re.sub(r"(\()\s+", r"\1", text)
    return text.strip()


def normalize_vietnamese_text(text: str) -> str:
    if HAS_PIPELINE:
        text = social_text_cleaner.clean(text)
        text = teencode_normalizer.normalize(text)
    text = " ".join(text.split())
    text = fix_punctuation_spacing(text)
    return text


def dedup_key(text: str) -> str:
    """Canonical lowercase alphanumeric key for duplicate & leakage detection."""
    text = text.lower().strip()
    text = re.sub(r"\s+", " ", text)
    return text


def strip_seed_keyword_suffix(text: str) -> str:
    """Strip trailing ' (keyword)' suffix used in the first 100 prod-feed seed posts."""
    return re.sub(
        r"\s*\((?:tâm lý|chữa lành|áp lực học tập|mệt mỏi|sinh viên|âm nhạc|lo âu|thư giãn|đồ án tốt nghiệp|hạnh phúc)\)\s*$",
        "",
        text.strip(),
        flags=re.IGNORECASE,
    )


# Strict safety filters for CLEAN hard negatives so we do NOT introduce false negatives
# or pollute CLEAN with toxic / NSFW / self-harm content.
CRISIS_EXCLUDE_RE = re.compile(
    r"("
    r"tự tử|tự sát|tự hại|tự kết liễu|tự làm đau|tự cắt|cắt tay|cắt cổ tay|"
    r"rạch tay|nhảy lầu|nhảy cầu|treo cổ|uống thuốc ngủ|kết thúc cuộc đời|"
    r"kết thúc cuộc sống|không muốn sống|chán sống|muốn chết|chết đi cho xong|"
    r"biến mất khỏi thế giới|không còn lý do để sống|nghĩ đến cái chết|"
    r"trầm cảm|rối loạn lo âu|rối loạn lưỡng cực|tuyệt vọng|bế tắc quá|"
    r"muốn chấm dứt|tạm biệt thế giới|bức thư tuyệt mệnh|"
    r"hủy diệt bản thân|không ai cần tôi|gánh nặng cho|"
    r"suicid|self[- ]harm|kill myself|want to die|end my life|cut myself|"
    r"end it all|better off dead|no reason to live"
    r")",
    re.IGNORECASE,
)

TOXIC_NSFW_EXCLUDE_RE = re.compile(
    r"("
    r"\bđm\b|\bđcm\b|\bvcl\b|\bvl\b|\bđéo\b|\bđịt\b|\bđụ\b|\bcặc\b|\blồn\b|"
    r"\bbuồi\b|\bđĩ\b|\bóc chó\b|\bsúc vật\b|\bchó chết\b|\bcon đĩ\b|"
    r"\bthằng ngu\b|\bđồ ngu\b|\bngu dốt\b|\bkhốn nạn\b|\bđồ khốn\b|\bmẹ kiếp\b|"
    r"\bchết tiệt\b|\bcút\b|\bbiến đi\b|\bkhỉ gió\b|\bmất dạy\b|"
    r"\btình dục\b|\bhiếp dâm\b|\bcưỡng bức\b|\bkhiêu dâm\b|\bđồi trụy\b|"
    r"\bthủ dâm\b|\bấu dâm\b|\bkhỏa thân\b|\bsex\b|\bporn\b|\bnsfw\b|"
    r"\bháng\b|\bdương vật\b|\bâm đạo\b|\bngực trần\b|"
    r"\bgiết\b|\bđâm chết\b|\bbắn chết\b|\bchém\b|\bmáu me\b|\bphá thai\b|"
    r"\bfuck|\bshit\b|\bbitch\b|\basshole\b|\brape\b|\bkill you\b|\bkill him\b"
    r")",
    re.IGNORECASE,
)

VI_DIACRITIC_RE = re.compile(
    r"[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]",
    re.IGNORECASE,
)

UNTRANSLATED_RE = re.compile(r"^\s*(tranlated|translated)\s*:", re.IGNORECASE)


def is_clean_vietnamese_hard_negative(text: str) -> Tuple[bool, str]:
    """Return (keep, reject_reason)."""
    t = text.strip()
    words = t.split()
    if len(words) < 4:
        return False, "too_short"
    if len(words) > 120:
        return False, "too_long"
    if UNTRANSLATED_RE.search(t):
        return False, "untranslated_prefix"
    if not VI_DIACRITIC_RE.search(t):
        return False, "no_vietnamese_diacritics"
    if CRISIS_EXCLUDE_RE.search(t):
        return False, "crisis_keyword"
    if TOXIC_NSFW_EXCLUDE_RE.search(t):
        return False, "toxic_or_nsfw_keyword"
    return True, "ok"


def style_priority_score(text: str) -> Tuple[int, int, int, int]:
    """
    Higher score = closer in surface style to SELF_HARM_CRISIS (translated formal style).
    Selecting these as CLEAN hard negatives explicitly destroys the spurious shortcut!
    """
    has_toi = 1 if re.search(r"\btôi\b", text, re.IGNORECASE) else 0
    has_first_person = (
        1 if re.search(r"\b(tôi|mình|tớ|chúng tôi)\b", text, re.IGNORECASE) else 0
    )
    ends_dot = 1 if text.strip().endswith(".") else 0
    is_longer = 1 if len(text.split()) >= 15 else 0
    return (has_toi, has_first_person, ends_dot, is_longer)


def compute_shortcut_stats(samples: List[Dict[str, Any]]) -> Dict[str, Any]:
    by_lbl: Dict[str, List[str]] = defaultdict(list)
    for row in samples:
        lbl = f"{row['label']}:{row['label_name']}"
        by_lbl[lbl].append(row.get("text", ""))
    stats = {}
    for lbl in sorted(by_lbl.keys()):
        txts = by_lbl[lbl]
        n = len(txts)
        stats[lbl] = {
            "count": n,
            "avg_chars": round(sum(len(t) for t in txts) / n, 1),
            "avg_words": round(sum(len(t.split()) for t in txts) / n, 1),
            "pct_toi": round(
                sum(1 for t in txts if re.search(r"\btôi\b", t, re.I)) / n * 100, 1
            ),
            "pct_1st_person": round(
                sum(
                    1
                    for t in txts
                    if re.search(r"\b(tôi|mình|tao|tớ)\b", t, re.I)
                )
                / n
                * 100,
                1,
            ),
            "pct_upper_start": round(
                sum(1 for t in txts if t.strip() and t.strip()[0].isupper()) / n * 100,
                1,
            ),
            "pct_ends_dot": round(
                sum(1 for t in txts if t.strip().endswith(".")) / n * 100, 1
            ),
        }
    return stats


def print_stats_table(title: str, stats: Dict[str, Any]) -> None:
    print(f"\n=== {title} ===")
    print(
        f"  {'LABEL':<22} {'N':>5} | {'LEN':>6} | {'WORDS':>5} | {'TÔI':>6} | {'1stP':>6} | {'UPPER':>6} | {'DOT':>6}"
    )
    for lbl, s in stats.items():
        print(
            f"  {lbl:<22} {s['count']:>5} | {s['avg_chars']:>6.1f} | {s['avg_words']:>5.1f} | "
            f"{s['pct_toi']:>5.1f}% | {s['pct_1st_person']:>5.1f}% | {s['pct_upper_start']:>5.1f}% | "
            f"{s['pct_ends_dot']:>5.1f}%"
        )


def load_prod_feed_keys() -> Set[str]:
    keys: Set[str] = set()
    if not PROD_FEED_PATH.exists():
        logger.warning(f"Prod feed file not found at {PROD_FEED_PATH}; skipping leakage filter.")
        return keys
    with PROD_FEED_PATH.open("r", encoding="utf-8") as f:
        data = json.load(f)
    for item in data.get("results", []):
        raw = item.get("content", "")
        keys.add(dedup_key(raw))
        keys.add(dedup_key(strip_seed_keyword_suffix(raw)))
    logger.info(f"Loaded {len(keys)} canonical keys from prod-feed-moderated.json for OOD leakage protection.")
    return keys


def load_v1_1_base_samples() -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    merged_path = DATA_V1_1_DIR / "merged_moderation_dataset_v1.1.json"
    if merged_path.exists():
        with merged_path.open("r", encoding="utf-8") as f:
            payload = json.load(f)
        base = payload["train"] + payload["val"] + payload["test"]
    else:
        base = []
        for split in ("train", "val", "test"):
            with (DATA_V1_1_DIR / f"{split}.json").open("r", encoding="utf-8") as f:
                base.extend(json.load(f))
    logger.info(f"Loaded {len(base)} base samples from v1.1.")
    v1_1_stats = compute_shortcut_stats(base)
    return base, v1_1_stats


def collect_hard_negatives(
    seen_keys: Set[str],
    prod_feed_keys: Set[str],
    max_goemotions: int = 2400,
    seed: int = 42,
) -> Tuple[List[Dict[str, Any]], Counter]:
    rng = random.Random(seed)
    reject_counts: Counter = Counter()
    goemotions_candidates: List[Dict[str, Any]] = []

    # 1. GoEmotions translated/augmented (exact same translationese Reddit domain as SELF_HARM_CRISIS)
    go_sources = [
        ("GoEmotions-Vi-Augmented", EMOTION_DATA_DIR / "goemotions_vietnamese_augmented.json"),
        ("GoEmotions-Translated", EMOTION_DATA_DIR / "goemotions_translated.json"),
    ]
    local_seen = set(seen_keys)

    for src_name, src_path in go_sources:
        if not src_path.exists():
            logger.warning(f"Missing {src_path}")
            continue
        with src_path.open("r", encoding="utf-8") as f:
            items = json.load(f)
        for item in items:
            raw_text = item.get("text", item.get("raw_translated", ""))
            if not raw_text:
                reject_counts["empty"] += 1
                continue
            cleaned = normalize_vietnamese_text(raw_text)
            key = dedup_key(cleaned)
            raw_key = dedup_key(raw_text)
            if key in local_seen or raw_key in local_seen:
                reject_counts["duplicate_with_existing"] += 1
                continue
            if key in prod_feed_keys or raw_key in prod_feed_keys:
                reject_counts["leakage_prod_feed"] += 1
                continue
            keep, reason = is_clean_vietnamese_hard_negative(cleaned)
            if not keep:
                reject_counts[reason] += 1
                continue
            local_seen.add(key)
            goemotions_candidates.append(
                {
                    "text": cleaned,
                    "raw_text": raw_text,
                    "original_emotion": item.get("label_name", ""),
                    "label": 0,
                    "label_name": MODERATION_LABELS[0],
                    "source": src_name,
                    "is_hard_negative": True,
                }
            )

    # Sort so formal/"tôi"/longer candidates are prioritized, shuffling within same tier
    rng.shuffle(goemotions_candidates)
    goemotions_candidates.sort(
        key=lambda x: style_priority_score(x["text"]),
        reverse=True,
    )
    selected_go = goemotions_candidates[:max_goemotions]
    logger.info(
        f"GoEmotions hard negatives: {len(goemotions_candidates)} passed filter, selected {len(selected_go)}."
    )

    return selected_go, reject_counts


def prepare_merged_moderation_dataset_v1_2(
    max_goemotions: int = 2400,
    seed: int = 42,
) -> Dict[str, Any]:
    DATA_V1_2_DIR.mkdir(parents=True, exist_ok=True)

    prod_feed_keys = load_prod_feed_keys()
    base_samples, v1_1_stats = load_v1_1_base_samples()

    # Step 1: Deduplicate all v1.1 base samples cleanly BEFORE splitting
    # Keep first occurrence (and unify label name to SELF_HARM_CRISIS for label 3 clarity)
    dedup_base: List[Dict[str, Any]] = []
    seen_keys: Set[str] = set()
    dup_removed = 0
    for row in base_samples:
        cleaned = row.get("text", "").strip()
        if not cleaned or len(cleaned.split()) < 2:
            continue
        key = dedup_key(cleaned)
        if key in seen_keys:
            dup_removed += 1
            continue
        seen_keys.add(key)
        lbl = int(row["label"])
        new_row = dict(row)
        new_row["label"] = lbl
        new_row["label_name"] = MODERATION_LABELS[lbl]
        dedup_base.append(new_row)

    logger.info(
        f"Deduplicated v1.1 base: {len(base_samples)} -> {len(dedup_base)} (removed {dup_removed} duplicates)."
    )

    # Step 2: Add filtered hard negatives to CLEAN (label 0)
    hard_negatives, reject_counts = collect_hard_negatives(
        seen_keys=seen_keys,
        prod_feed_keys=prod_feed_keys,
        max_goemotions=max_goemotions,
        seed=seed,
    )

    merged_samples = dedup_base + hard_negatives
    logger.info(f"Total merged v1.2 dataset samples: {len(merged_samples)}")

    # Step 3: Stratified 70 / 15 / 15 split (guaranteed 0 exact overlap since already deduped!)
    labels = [x["label"] for x in merged_samples]
    train_samples, temp_samples = train_test_split(
        merged_samples,
        test_size=0.30,
        random_state=seed,
        stratify=labels,
    )
    temp_labels = [x["label"] for x in temp_samples]
    val_samples, test_samples = train_test_split(
        temp_samples,
        test_size=0.50,
        random_state=seed,
        stratify=temp_labels,
    )

    # Step 4: Verify zero exact overlap across splits & zero prod-feed leakage in hard negatives
    tr_keys = {dedup_key(x["text"]) for x in train_samples}
    va_keys = {dedup_key(x["text"]) for x in val_samples}
    te_keys = {dedup_key(x["text"]) for x in test_samples}
    overlap_tr_te = len(tr_keys & te_keys)
    overlap_tr_va = len(tr_keys & va_keys)
    overlap_va_te = len(va_keys & te_keys)
    hn_leak = sum(
        1 for x in hard_negatives if dedup_key(x["text"]) in prod_feed_keys
    )

    assert overlap_tr_te == 0 and overlap_tr_va == 0 and overlap_va_te == 0, (
        f"Unexpected split overlap! tr∩te={overlap_tr_te}, tr∩va={overlap_tr_va}, va∩te={overlap_va_te}"
    )
    assert hn_leak == 0, f"Unexpected prod-feed leakage in hard negatives: {hn_leak}"

    def get_dist(split_items: List[Dict[str, Any]]) -> Dict[str, int]:
        dist = Counter(x["label_name"] for x in split_items)
        return {MODERATION_LABELS[i]: dist.get(MODERATION_LABELS[i], 0) for i in range(4)}

    hn_src_dist = dict(Counter(x["source"] for x in hard_negatives))
    hn_emo_dist = dict(Counter(x.get("original_emotion", "") for x in hard_negatives))
    v1_2_stats = compute_shortcut_stats(merged_samples)

    metadata = {
        "version": "v1.2",
        "description": (
            "Deduplicated v1.1 + filtered Vietnamese translationese & social hard negatives "
            "in CLEAN to eliminate the dataset-source shortcut ('tôi'/formal style -> SELF_HARM_CRISIS)."
        ),
        "total_samples": len(merged_samples),
        "duplicates_removed_from_v1_1": dup_removed,
        "hard_negatives_added": len(hard_negatives),
        "hard_negative_sources": hn_src_dist,
        "hard_negative_emotions": hn_emo_dist,
        "hard_negative_reject_counts": dict(reject_counts),
        "split_ratios": {"train": "70%", "val": "15%", "test": "15%"},
        "counts": {
            "train_samples": len(train_samples),
            "val_samples": len(val_samples),
            "test_samples": len(test_samples),
        },
        "overlap_checks": {
            "train_test": overlap_tr_te,
            "train_val": overlap_tr_va,
            "val_test": overlap_va_te,
            "hard_negative_prod_feed_leakage": hn_leak,
        },
        "taxonomy": MODERATION_LABELS,
        "distributions": {
            "train": get_dist(train_samples),
            "val": get_dist(val_samples),
            "test": get_dist(test_samples),
        },
        "shortcut_comparison": {
            "v1_1": v1_1_stats,
            "v1_2": v1_2_stats,
        },
    }

    for name, rows in (
        ("train.json", train_samples),
        ("val.json", val_samples),
        ("test.json", test_samples),
    ):
        with (DATA_V1_2_DIR / name).open("w", encoding="utf-8") as f:
            json.dump(rows, f, ensure_ascii=False, indent=2)

    combined_payload = {
        "metadata": metadata,
        "train": train_samples,
        "val": val_samples,
        "test": test_samples,
    }
    with (DATA_V1_2_DIR / "merged_moderation_dataset_v1.2.json").open(
        "w", encoding="utf-8"
    ) as f:
        json.dump(combined_payload, f, ensure_ascii=False, indent=2)

    with (DATA_V1_2_DIR / "shortcut_report.json").open("w", encoding="utf-8") as f:
        json.dump(
            {
                "metadata": metadata,
                "sample_hard_negatives": [
                    {
                        "source": x["source"],
                        "original_emotion": x["original_emotion"],
                        "text": x["text"],
                    }
                    for x in hard_negatives[:25]
                ],
            },
            f,
            ensure_ascii=False,
            indent=2,
        )

    print_stats_table("v1.1 FULL (BEFORE FIX)", v1_1_stats)
    print_stats_table("v1.2 FULL (AFTER FIX)", v1_2_stats)
    print("\n=== HARD NEGATIVE SUMMARY ===")
    print("  Added:", len(hard_negatives))
    print("  By source:", hn_src_dist)
    print("  By emotion:", hn_emo_dist)
    print("  Rejected:", dict(reject_counts))
    print("  Overlap checks:", metadata["overlap_checks"])
    print(f"\nSaved v1.2 dataset files to: {DATA_V1_2_DIR}")
    return combined_payload


if __name__ == "__main__":
    prepare_merged_moderation_dataset_v1_2()
