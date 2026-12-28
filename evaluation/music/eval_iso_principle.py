"""Evaluate Iso-principle music recommendation algorithm against test.csv (386 tracks).

Faithfully mirrors the production TypeScript logic from:
- apps/search-recommendation-service/src/modules/music/recommendation/services/emotion-mapping.service.ts
- apps/search-recommendation-service/src/modules/music/recommendation/services/emotion-state.service.ts
- apps/search-recommendation-service/src/modules/music/recommendation/services/recommendation.service.ts
"""

from __future__ import annotations

import csv
import json
import math
from pathlib import Path
from typing import Dict, List, Tuple

ROOT = Path(__file__).resolve().parent
TEST_CSV = ROOT / "data" / "splits" / "test.csv"
OUT_JSON = ROOT / "results" / "iso_principle_eval.json"
OUT_MD = ROOT / "results" / "iso_principle_eval.md"

EMOTION_WEIGHTS: Dict[str, Tuple[float, float]] = {
    "joy": (0.9, 0.7),
    "sadness": (0.1, 0.3),
    "anger": (0.15, 0.9),
    "fear": (0.2, 0.8),
    "disgust": (0.2, 0.6),
    "surprise": (0.6, 0.75),
    "neutral": (0.5, 0.5),
}

TARGET_BY_STATE: Dict[str, Tuple[float, float]] = {
    "STRESS": (0.6, 0.3),
    "SAD": (0.7, 0.4),
    "ANGRY": (0.5, 0.4),
    "CALM": (0.6, 0.5),
    "NEUTRAL": (0.55, 0.5),
}

ALPHA = 0.4
RANGE = 0.15
TOP_K = 5


def to_valence_arousal(emotion_vector: Dict[str, float]) -> Tuple[float, float]:
    total = sum(max(0.0, float(v)) for v in emotion_vector.values())
    if total <= 1e-6:
        return 0.5, 0.5
    v_sum = 0.0
    a_sum = 0.0
    has_mapped = False
    for emo, val in emotion_vector.items():
        if emo in EMOTION_WEIGHTS:
            has_mapped = True
            w_v, w_a = EMOTION_WEIGHTS[emo]
            norm_val = max(0.0, float(val)) / total
            v_sum += norm_val * w_v
            a_sum += norm_val * w_a
    if not has_mapped:
        return 0.5, 0.5
    return min(1.0, max(0.0, v_sum)), min(1.0, max(0.0, a_sum))


def classify_state(valence: float, arousal: float, risk: str = "NORMAL") -> str:
    if risk in ("HIGH_RISK", "CRISIS"):
        return "STRESS"
    if valence < 0.4:
        if arousal > 0.7:
            return "ANGRY"
        if arousal < 0.3:
            return "SAD"
        return "STRESS"
    if valence > 0.65:
        if arousal < 0.4:
            return "CALM"
        return "NEUTRAL"
    if arousal < 0.35:
        return "CALM"
    if arousal > 0.7:
        return "ANGRY"
    return "NEUTRAL"


def get_weights(state: str) -> Tuple[float, float]:
    w_v = 0.7 if state in ("SAD", "STRESS") else (0.5 if state == "ANGRY" else 0.6)
    w_a = 0.8 if state == "STRESS" else (0.7 if state == "ANGRY" else 0.4)
    return w_v, w_a


def compute_target(v_u: float, a_u: float, state: str) -> Tuple[float, float]:
    v_base, a_base = TARGET_BY_STATE[state]
    return (
        v_u + ALPHA * (v_base - v_u),
        a_u + ALPHA * (a_base - a_u),
    )


def dist_euclidean(v1: float, a1: float, v2: float, a2: float) -> float:
    return math.sqrt((v1 - v2) ** 2 + (a1 - a2) ** 2)


def dist_weighted(
    v1: float, a1: float, v2: float, a2: float, w_v: float, w_a: float
) -> float:
    return math.sqrt(w_v * (v1 - v2) ** 2 + w_a * (a1 - a2) ** 2)


def load_catalog() -> List[Dict]:
    tracks = []
    with TEST_CSV.open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            tracks.append(
                {
                    "track_id": row["track_id"],
                    "source_dataset": row["source_dataset"],
                    "valence": float(row["valence"]),
                    "arousal": float(row["arousal"]),
                    "quadrant": row["quadrant"],
                }
            )
    return tracks


def recommend(
    catalog: List[Dict],
    v_target: float,
    a_target: float,
    state: str,
    top_k: int = TOP_K,
) -> Tuple[int, List[Dict]]:
    v_min, v_max = max(0.0, v_target - RANGE), min(1.0, v_target + RANGE)
    a_min, a_max = max(0.0, a_target - RANGE), min(1.0, a_target + RANGE)
    w_v, w_a = get_weights(state)
    filtered = [
        t
        for t in catalog
        if v_min <= t["valence"] <= v_max and a_min <= t["arousal"] <= a_max
    ]
    ranked = sorted(
        filtered,
        key=lambda t: dist_weighted(t["valence"], t["arousal"], v_target, a_target, w_v, w_a),
    )
    return len(filtered), ranked[:top_k]


def recommend_direct_happy_baseline(catalog: List[Dict], top_k: int = TOP_K) -> List[Dict]:
    # Naive baseline: always recommend energetic happy songs near Q1 center (0.80, 0.75)
    return sorted(
        catalog,
        key=lambda t: dist_euclidean(t["valence"], t["arousal"], 0.80, 0.75),
    )[:top_k]


def mean(vals: List[float]) -> float:
    return sum(vals) / len(vals) if vals else 0.0


def main() -> None:
    catalog = load_catalog()
    happy_top = recommend_direct_happy_baseline(catalog)

    scenarios = [
        {
            "id": "STRESS_VECTOR",
            "label": "Căng thẳng / lo âu (vector 7 cảm xúc)",
            "emotion_vector": {"fear": 0.55, "sadness": 0.25, "neutral": 0.20},
            "risk": "NORMAL",
        },
        {
            "id": "STRESS_HIGH_RISK",
            "label": "Căng thẳng (ghi đè HIGH_RISK)",
            "emotion_vector": {"sadness": 0.40, "neutral": 0.60},
            "risk": "HIGH_RISK",
        },
        {
            "id": "ANGRY_VECTOR",
            "label": "Tức giận / bức xúc (vector 7 cảm xúc)",
            "emotion_vector": {"anger": 0.70, "disgust": 0.20, "neutral": 0.10},
            "risk": "NORMAL",
        },
        {
            "id": "SAD_VECTOR_ACTUAL",
            "label": "Thuần buồn qua vector (kiểm tra biên phân lớp)",
            "emotion_vector": {"sadness": 0.85, "neutral": 0.10, "joy": 0.05},
            "risk": "NORMAL",
        },
        {
            "id": "SAD_DIRECT_VA",
            "label": "Buồn bã sâu (tọa độ V-A trực tiếp)",
            "direct_va": (0.15, 0.25),
            "risk": "NORMAL",
        },
        {
            "id": "CALM_DIRECT_VA",
            "label": "Bình ổn / thư giãn (tọa độ V-A trực tiếp)",
            "direct_va": (0.70, 0.30),
            "risk": "NORMAL",
        },
        {
            "id": "NEUTRAL_COLD_START",
            "label": "Trung tính / người dùng mới",
            "emotion_vector": {"neutral": 1.0},
            "risk": "NORMAL",
        },
    ]

    scenario_results = []
    for sc in scenarios:
        if "direct_va" in sc:
            v_u, a_u = sc["direct_va"]
        else:
            v_u, a_u = to_valence_arousal(sc["emotion_vector"])
        state = classify_state(v_u, a_u, sc["risk"])
        v_base, a_base = TARGET_BY_STATE[state]
        v_t, a_t = compute_target(v_u, a_u, state)
        in_window_count, top_tracks = recommend(catalog, v_t, a_t, state, TOP_K)

        mae_v = mean([abs(t["valence"] - v_t) for t in top_tracks])
        mae_a = mean([abs(t["arousal"] - a_t) for t in top_tracks])
        dist_to_target = mean(
            [dist_euclidean(t["valence"], t["arousal"], v_t, a_t) for t in top_tracks]
        )
        iso_jump = mean(
            [dist_euclidean(t["valence"], t["arousal"], v_u, a_u) for t in top_tracks]
        )
        happy_jump = mean(
            [dist_euclidean(t["valence"], t["arousal"], v_u, a_u) for t in happy_top]
        )
        d_start_base = dist_euclidean(v_u, a_u, v_base, a_base)
        d_top_base = mean(
            [dist_euclidean(t["valence"], t["arousal"], v_base, a_base) for t in top_tracks]
        )
        progress_pct = (
            ((d_start_base - d_top_base) / d_start_base) * 100.0
            if d_start_base > 1e-6
            else 0.0
        )

        scenario_results.append(
            {
                "id": sc["id"],
                "label": sc["label"],
                "user_va": [round(v_u, 4), round(a_u, 4)],
                "classified_state": state,
                "base_va": [v_base, a_base],
                "target_va": [round(v_t, 4), round(a_t, 4)],
                "in_window_count": in_window_count,
                "top_k": TOP_K,
                "top_k_mean_va": [
                    round(mean([t["valence"] for t in top_tracks]), 4),
                    round(mean([t["arousal"] for t in top_tracks]), 4),
                ],
                "mae_v_to_target": round(mae_v, 4),
                "mae_a_to_target": round(mae_a, 4),
                "mean_dist_to_target": round(dist_to_target, 4),
                "iso_jump_from_user": round(iso_jump, 4),
                "direct_happy_jump_from_user": round(happy_jump, 4),
                "progress_toward_base_pct": round(progress_pct, 2),
                "top_track_ids": [t["track_id"] for t in top_tracks],
            }
        )

    # Multi-step Iso-trajectory (3 steps) from STRESS and ANGRY
    trajectories = {}
    for name, start_va, state in [
        ("STRESS", to_valence_arousal({"fear": 0.55, "sadness": 0.25, "neutral": 0.20}), "STRESS"),
        ("ANGRY", to_valence_arousal({"anger": 0.70, "disgust": 0.20, "neutral": 0.10}), "ANGRY"),
        ("SAD_DIRECT", (0.15, 0.25), "SAD"),
    ]:
        v_cur, a_cur = start_va
        v_base, a_base = TARGET_BY_STATE[state]
        d0 = dist_euclidean(v_cur, a_cur, v_base, a_base)
        steps = []
        for step in range(1, 4):
            v_t, a_t = compute_target(v_cur, a_cur, state)
            cnt, top_tracks = recommend(catalog, v_t, a_t, state, TOP_K)
            v_rec = mean([t["valence"] for t in top_tracks])
            a_rec = mean([t["arousal"] for t in top_tracks])
            d_cur = dist_euclidean(v_rec, a_rec, v_base, a_base)
            steps.append(
                {
                    "step": step,
                    "from_va": [round(v_cur, 4), round(a_cur, 4)],
                    "target_va": [round(v_t, 4), round(a_t, 4)],
                    "recommended_mean_va": [round(v_rec, 4), round(a_rec, 4)],
                    "in_window_count": cnt,
                    "dist_to_base": round(d_cur, 4),
                    "reduction_from_start_pct": round(((d0 - d_cur) / d0) * 100.0, 2),
                }
            )
            v_cur, a_cur = v_rec, a_rec
        trajectories[name] = {
            "start_va": [round(start_va[0], 4), round(start_va[1], 4)],
            "base_va": [v_base, a_base],
            "initial_dist_to_base": round(d0, 4),
            "steps": steps,
        }

    # Check sadness vector edge case across pure sadness
    sad_pure_va = to_valence_arousal({"sadness": 1.0})
    edge_case = {
        "pure_sadness_va": [round(sad_pure_va[0], 4), round(sad_pure_va[1], 4)],
        "classified_state": classify_state(*sad_pure_va, "NORMAL"),
        "note": "Do EMOTION_WEIGHTS gán arousal >= 0.30 cho mọi cảm xúc và EmotionStateService kiểm tra arousal < 0.30 (nghiêm ngặt), nên vector 7 cảm xúc thuần sadness vẫn rơi vào STRESS thay vì SAD.",
    }

    report = {
        "catalog_source": str(TEST_CSV.relative_to(ROOT)),
        "catalog_size": len(catalog),
        "alpha": ALPHA,
        "window_range": RANGE,
        "top_k": TOP_K,
        "scenarios": scenario_results,
        "trajectories_3_steps": trajectories,
        "edge_case_finding": edge_case,
    }

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    lines = [
        "# Đánh giá định lượng thuật toán gợi ý nhạc Iso-principle",
        "",
        f"- **Kho nhạc kiểm thử:** `{TEST_CSV.name}` (**{len(catalog)}** bài hát held-out DEAM + PMEmo)",
        f"- **Tham số code thực tế:** `alpha = {ALPHA}`, cửa sổ `±{RANGE}`, `Top-K = {TOP_K}`",
        "",
        "## 1. Kết quả theo từng trạng thái cảm xúc (1 bước)",
        "",
        "| Kịch bản | Trạng thái | V-A hiện tại | V-A mục tiêu | Số bài trong ±0,15 | V-A TB Top-5 | MAE(V) / MAE(A) | Độ nhảy Iso | Độ nhảy nhạc vui Q1 | Tiến gần đích |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]
    for r in scenario_results:
        lines.append(
            f"| {r['label']} | `{r['classified_state']}` | "
            f"({r['user_va'][0]:.2f}, {r['user_va'][1]:.2f}) | "
            f"({r['target_va'][0]:.2f}, {r['target_va'][1]:.2f}) | "
            f"{r['in_window_count']} | "
            f"({r['top_k_mean_va'][0]:.2f}, {r['top_k_mean_va'][1]:.2f}) | "
            f"{r['mae_v_to_target']:.3f} / {r['mae_a_to_target']:.3f} | "
            f"{r['iso_jump_from_user']:.3f} | {r['direct_happy_jump_from_user']:.3f} | "
            f"{r['progress_toward_base_pct']:.1f}% |"
        )

    lines.extend(["", "## 2. Quỹ đạo dịch chuyển 3 bước (Multi-step Iso-trajectory)", ""])
    for name, tr in trajectories.items():
        lines.append(f"### `{name}`: bắt đầu ({tr['start_va'][0]:.2f}, {tr['start_va'][1]:.2f}) → đích ({tr['base_va'][0]:.2f}, {tr['base_va'][1]:.2f})")
        lines.append("")
        lines.append("| Bước | Từ (V, A) | Mục tiêu (V, A) | Top-5 TB (V, A) | Số bài ±0,15 | Khoảng cách tới đích | Giảm so với ban đầu |")
        lines.append("| :---: | :---: | :---: | :---: | :---: | :---: | :---: |")
        for s in tr["steps"]:
            lines.append(
                f"| {s['step']} | ({s['from_va'][0]:.2f}, {s['from_va'][1]:.2f}) | "
                f"({s['target_va'][0]:.2f}, {s['target_va'][1]:.2f}) | "
                f"({s['recommended_mean_va'][0]:.2f}, {s['recommended_mean_va'][1]:.2f}) | "
                f"{s['in_window_count']} | {s['dist_to_base']:.3f} | {s['reduction_from_start_pct']:.1f}% |"
            )
        lines.append("")

    lines.extend(
        [
            "## 3. Phát hiện biên phân lớp đáng lưu ý",
            "",
            f"- Vector thuần `sadness = 1.0` cho tọa độ `{edge_case['pure_sadness_va']}` → bị phân vào **`{edge_case['classified_state']}`** (do ngưỡng `arousal < 0.30` nghiêm ngặt trong `EmotionStateService`).",
            "",
        ]
    )

    OUT_MD.write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
