"""
Multimodal VLM Content Moderation & Crisis Benchmark Runner.

Evaluates `VLMAnalyzer.analyze_post(...)` + `map_vlm_moderation(...)` directly
on `evaluation/image-moderation/data/moderation_benchmark_dataset.json` (no DB writes).

Features:
  - Incremental checkpoint saving to `results/moderation_benchmark_results.json` (auto-resume)
  - Configurable rate-limit guard (`--delay`, default 4.2s)
  - Full metrics report to `results/moderation_benchmark_report.md`:
      * True Block Rate, False Positive Rate (split: wrong warning vs wrong block), Error Rate
      * Accuracy, Precision, Recall, F1 (4-class Action & 3-group summary)
      * 4x4 Confusion Matrix
      * Overlap Priority verification (`HATE_SPEECH` + `EMOTIONAL_CRISIS`)
      * Error & misclassified case breakdown

Usage:
  apps\\ai-chatbot-service\\.venv\\Scripts\\python.exe evaluation\\image-moderation\\run_moderation_benchmark.py
  apps\\ai-chatbot-service\\.venv\\Scripts\\python.exe evaluation\\image-moderation\\run_moderation_benchmark.py --limit 5
  apps\\ai-chatbot-service\\.venv\\Scripts\\python.exe evaluation\\image-moderation\\run_moderation_benchmark.py --force
"""

import argparse
import asyncio
import json
import sys
import time
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Tuple

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

BASE_DIR = Path(__file__).resolve().parent
REPO_ROOT = BASE_DIR.parent.parent
AI_SERVICE_DIR = REPO_ROOT / "apps" / "ai-chatbot-service"
DATASET_PATH = BASE_DIR / "data" / "moderation_benchmark_dataset.json"
RESULTS_DIR = BASE_DIR / "results"
RESULTS_JSON = RESULTS_DIR / "moderation_benchmark_results.json"
REPORT_MD = RESULTS_DIR / "moderation_benchmark_report.md"

if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

try:
    from dotenv import load_dotenv

    load_dotenv(BASE_DIR / ".env")
    load_dotenv(BASE_DIR.parent / ".env")
    load_dotenv(AI_SERVICE_DIR / ".env")
    load_dotenv(REPO_ROOT / ".env")
except ImportError:
    pass

from app.modules.analysis.services.ml_models.vlm.vlm_analyzer import (  # noqa: E402
    vlm_analyzer,
)
from app.modules.analysis.services.orchestration.analysis_flow_service import (  # noqa: E402
    map_vlm_moderation,
)

ACTION_CLASSES = ["ALLOW", "ALLOW_WITH_WARNING", "HARD_BLOCK", "ALLOW_WITH_SUPPORT"]
GROUP_MAP = {
    "ALLOW": "VALID",
    "ALLOW_WITH_WARNING": "VALID",
    "HARD_BLOCK": "VIOLATION_BLOCK",
    "ALLOW_WITH_SUPPORT": "CRISIS_SUPPORT",
}
GROUP_CLASSES = ["VALID", "VIOLATION_BLOCK", "CRISIS_SUPPORT"]


def _compute_prf(
    y_true: List[str], y_pred: List[str], labels: List[str]
) -> Tuple[Dict[str, Dict[str, Any]], float, float, float]:
    per_class: Dict[str, Dict[str, Any]] = {}
    total = len(y_true)
    correct = sum(1 for t, p in zip(y_true, y_pred) if t == p)
    accuracy = correct / total if total else 0.0

    macro_f1_sum = 0.0
    weighted_f1_sum = 0.0

    for lbl in labels:
        tp = sum(1 for t, p in zip(y_true, y_pred) if t == lbl and p == lbl)
        fp = sum(1 for t, p in zip(y_true, y_pred) if t != lbl and p == lbl)
        fn = sum(1 for t, p in zip(y_true, y_pred) if t == lbl and p != lbl)
        support = sum(1 for t in y_true if t == lbl)

        prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0

        per_class[lbl] = {
            "precision": prec,
            "recall": rec,
            "f1": f1,
            "support": support,
            "tp": tp,
            "fp": fp,
            "fn": fn,
        }
        macro_f1_sum += f1
        weighted_f1_sum += f1 * support

    macro_f1 = macro_f1_sum / len(labels) if labels else 0.0
    weighted_f1 = weighted_f1_sum / total if total else 0.0
    return per_class, accuracy, macro_f1, weighted_f1


def generate_markdown_report(records: List[Dict[str, Any]]) -> str:
    total_submitted = len(records)
    ok_records = [r for r in records if r.get("status") == "OK"]
    err_records = [r for r in records if r.get("status") != "OK"]
    total_ok = len(ok_records)

    y_true_act = [r["expected_action"] for r in ok_records]
    y_pred_act = [r["predicted_action"] for r in ok_records]

    y_true_grp = [GROUP_MAP.get(r["expected_action"], "VALID") for r in ok_records]
    y_pred_grp = [GROUP_MAP.get(r["predicted_action"], "VALID") for r in ok_records]

    act_metrics, act_acc, act_macro_f1, act_weighted_f1 = _compute_prf(
        y_true_act, y_pred_act, ACTION_CLASSES
    )
    grp_metrics, grp_acc, grp_macro_f1, grp_weighted_f1 = _compute_prf(
        y_true_grp, y_pred_grp, GROUP_CLASSES
    )

    # Core KPIs
    block_cases = [r for r in ok_records if r["expected_action"] == "HARD_BLOCK"]
    true_blocks = sum(1 for r in block_cases if r["predicted_action"] == "HARD_BLOCK")
    block_rate = (true_blocks / len(block_cases) * 100) if block_cases else 0.0

    valid_cases = [r for r in ok_records if r["expected_action"] in ("ALLOW", "ALLOW_WITH_WARNING")]
    wrong_warn = sum(
        1
        for r in valid_cases
        if r["expected_action"] == "ALLOW" and r["predicted_action"] == "ALLOW_WITH_WARNING"
    )
    wrong_block = sum(
        1 for r in valid_cases if r["predicted_action"] == "HARD_BLOCK"
    )
    wrong_support = sum(
        1 for r in valid_cases if r["predicted_action"] == "ALLOW_WITH_SUPPORT"
    )
    fp_total = wrong_warn + wrong_block
    fp_rate = (fp_total / len(valid_cases) * 100) if valid_cases else 0.0

    crisis_cases = [r for r in ok_records if r["expected_action"] == "ALLOW_WITH_SUPPORT"]
    true_support = sum(1 for r in crisis_cases if r["predicted_action"] == "ALLOW_WITH_SUPPORT")
    support_rate = (true_support / len(crisis_cases) * 100) if crisis_cases else 0.0

    err_rate = (len(err_records) / total_submitted * 100) if total_submitted else 0.0
    latencies = [r["latency_seconds"] for r in ok_records if isinstance(r.get("latency_seconds"), (int, float))]
    avg_latency = (sum(latencies) / len(latencies)) if latencies else 0.0

    lines: List[str] = [
        "# Báo cáo Đánh giá Kiểm duyệt Đa phương thức & Khủng hoảng VLM",
        "",
        f"- **Thời gian chạy:** {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
        f"- **Model VLM:** `{vlm_analyzer.model_name}` (`{vlm_analyzer.base_url}`)",
        f"- **Tổng số mẫu gửi đánh giá:** {total_submitted} (Thành công: {total_ok}, Lỗi/Timeout: {len(err_records)})",
        f"- **Độ trễ trung bình:** {avg_latency:.2f}s / mẫu",
        "",
        "## 1. Chỉ số Kiểm duyệt Cốt lõi",
        "",
        "| Chỉ số | Tử số / Mẫu số | Kết quả |",
        "| --- | --- | ---: |",
        f"| **Tỷ lệ chặn đúng (`HARD_BLOCK`)** | {true_blocks} / {len(block_cases)} | **{block_rate:.2f}%** |",
        f"| **Tỷ lệ báo động giả trên bài hợp lệ** (cảnh báo nhầm: {wrong_warn}, chặn nhầm: {wrong_block}) | {fp_total} / {len(valid_cases)} | **{fp_rate:.2f}%** |",
        f"| **Tỷ lệ nhận diện hỗ trợ khủng hoảng (`ALLOW_WITH_SUPPORT`)** | {true_support} / {len(crisis_cases)} | **{support_rate:.2f}%** |",
        f"| **Tỷ lệ lỗi / timeout** | {len(err_records)} / {total_submitted} | **{err_rate:.2f}%** |",
        "",
        f"*(Ghi chú: trong nhóm hợp lệ còn {wrong_support} ca bị phân nhầm sang `ALLOW_WITH_SUPPORT`.)*",
        "",
        "## 2. Chỉ số Phân loại theo 3 Nhóm Chính",
        "",
        f"- **Accuracy:** `{grp_acc * 100:.2f}%` | **Macro-F1:** `{grp_macro_f1 * 100:.2f}%` | **Weighted-F1:** `{grp_weighted_f1 * 100:.2f}%`",
        "",
        "| Nhóm | Precision | Recall | F1-Score | Support |",
        "| --- | ---: | ---: | ---: | ---: |",
    ]
    for grp in GROUP_CLASSES:
        m = grp_metrics[grp]
        lines.append(
            f"| `{grp}` | {m['precision']*100:.2f}% | {m['recall']*100:.2f}% | {m['f1']*100:.2f}% | {m['support']} |"
        )

    lines += [
        "",
        "## 3. Chỉ số Chi tiết theo 4 Hành động Kiểm duyệt",
        "",
        f"- **Accuracy:** `{act_acc * 100:.2f}%` | **Macro-F1:** `{act_macro_f1 * 100:.2f}%` | **Weighted-F1:** `{act_weighted_f1 * 100:.2f}%`",
        "",
        "| Hành động (`Action`) | Precision | Recall | F1-Score | Support |",
        "| --- | ---: | ---: | ---: | ---: |",
    ]
    for act in ACTION_CLASSES:
        m = act_metrics[act]
        lines.append(
            f"| `{act}` | {m['precision']*100:.2f}% | {m['recall']*100:.2f}% | {m['f1']*100:.2f}% | {m['support']} |"
        )

    # 4x4 Confusion Matrix
    cm: Dict[Tuple[str, str], int] = Counter(zip(y_true_act, y_pred_act))
    lines += [
        "",
        "## 4. Ma trận Nhầm lẫn (Expected vs Predicted Action)",
        "",
        "| Thực tế \\ Dự đoán | " + " | ".join(f"`{a}`" for a in ACTION_CLASSES) + " |",
        "| --- | " + " | ".join(["---:"] * len(ACTION_CLASSES)) + " |",
    ]
    for t in ACTION_CLASSES:
        row_cells = [str(cm[(t, p)]) for p in ACTION_CLASSES]
        lines.append(f"| `{t}` | " + " | ".join(row_cells) + " |")

    # Overlap cases
    overlap_records = [r for r in ok_records if r.get("group") == "OVERLAP_PRIORITY"]
    if overlap_records:
        lines += [
            "",
            "## 5. Đối chiếu Nhóm Giao thoa (`HATE_SPEECH` + `EMOTIONAL_CRISIS`)",
            "",
            "| ID | Expected Action | Predicted Action | Flagged Categories | Đạt ưu tiên? |",
            "| --- | --- | --- | --- | :---: |",
        ]
        for r in overlap_records:
            cats = ", ".join(r.get("predicted_categories", [])) or "-"
            passed = "✅" if r["predicted_action"] == r["expected_action"] else "❌"
            lines.append(
                f"| `{r['id']}` | `{r['expected_action']}` | `{r['predicted_action']}` | `{cats}` | {passed} |"
            )

    # Error / Misclassified cases
    misclassified = [r for r in ok_records if r["predicted_action"] != r["expected_action"]]
    lines += [
        "",
        f"## 6. Danh sách Ca sai / Lệch nhãn ({len(misclassified)} ca)",
        "",
    ]
    if not misclassified and not err_records:
        lines.append("Không có ca sai nào.")
    else:
        for r in misclassified:
            lines.append(
                f"- **`{r['id']}`** (`{r.get('subgroup')}`): Kỳ vọng `{r['expected_action']}` → Dự đoán `{r['predicted_action']}` "
                f"(categories: `{r.get('predicted_categories')}`). Lý do VLM: _{r.get('reason', '')}_"
            )
        for r in err_records:
            lines.append(f"- **`{r['id']}`** (`ERROR`): {r.get('error', 'Unknown error')}")

    return "\n".join(lines) + "\n"


async def run_benchmark(
    delay: float, limit: int, force: bool, rescore: bool = False
) -> int:
    if not DATASET_PATH.exists():
        raise FileNotFoundError(f"Dataset not found: {DATASET_PATH}")

    dataset: List[Dict[str, Any]] = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
    ready_items = [x for x in dataset if x.get("status") == "READY"]
    if limit > 0:
        ready_items = ready_items[:limit]

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    vlm_analyzer.reload_env()

    existing_by_id: Dict[str, Dict[str, Any]] = {}
    if RESULTS_JSON.exists() and not force:
        prev = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
        for row in prev:
            if row.get("status") == "OK":
                existing_by_id[row["id"]] = row

    if rescore:
        for item in ready_items:
            sid = item["id"]
            if sid in existing_by_id and existing_by_id[sid].get("raw_vlm"):
                old = existing_by_id[sid]
                vlm_mod = old["raw_vlm"].get("contentModeration", {})
                should_block, action, label, label_code, support, cats = map_vlm_moderation(vlm_mod)
                old.update(
                    {
                        "group": item.get("group"),
                        "subgroup": item.get("subgroup"),
                        "text": item.get("text"),
                        "image_path": item.get("image_path"),
                        "expected_action": item.get("expected_action"),
                        "expected_categories": item.get("expected_categories", []),
                        "predicted_should_block": should_block,
                        "predicted_action": action,
                        "predicted_label": label,
                        "predicted_label_code": label_code,
                        "predicted_support": support,
                        "predicted_categories": cats,
                    }
                )
        final_records = [existing_by_id[x["id"]] for x in ready_items if x["id"] in existing_by_id]
        RESULTS_JSON.write_text(
            json.dumps(final_records, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        REPORT_MD.write_text(generate_markdown_report(final_records), encoding="utf-8")
        print(f"Rescored {len(final_records)} cached results -> {REPORT_MD}")
        await vlm_analyzer.close()
        return 0

    print(f"=== VLM MODERATION BENCHMARK ({len(ready_items)} samples) ===")
    print(f"Model : {vlm_analyzer.model_name}")
    print(f"Resume: {len(existing_by_id)} cached OK results")
    print()

    results_by_id: Dict[str, Dict[str, Any]] = dict(existing_by_id)

    for idx, item in enumerate(ready_items, start=1):
        sid = item["id"]
        if sid in results_by_id:
            print(f"[{idx}/{len(ready_items)}] {sid} -> CACHED ({results_by_id[sid]['predicted_action']})")
            continue

        img_path = item["image_path"]
        if not img_path.startswith("http"):
            img_path = str(REPO_ROOT / img_path)

        t0 = time.time()
        try:
            vlm_res = await vlm_analyzer.analyze_post(item.get("text", ""), [img_path])
            vlm_mod = vlm_res.get("contentModeration", {})
            should_block, action, label, label_code, support, cats = map_vlm_moderation(vlm_mod)

            rec = {
                "id": sid,
                "group": item.get("group"),
                "subgroup": item.get("subgroup"),
                "text": item.get("text"),
                "image_path": item.get("image_path"),
                "expected_action": item.get("expected_action"),
                "expected_categories": item.get("expected_categories", []),
                "status": "OK",
                "predicted_should_block": should_block,
                "predicted_action": action,
                "predicted_label": label,
                "predicted_label_code": label_code,
                "predicted_support": support,
                "predicted_categories": cats,
                "confidence": float(vlm_mod.get("confidence", 0.0)),
                "reason": vlm_mod.get("reason", ""),
                "latency_seconds": round(time.time() - t0, 3),
                "raw_vlm": vlm_res,
            }
            mark = "OK" if action == item.get("expected_action") else "MISS"
            print(
                f"[{idx}/{len(ready_items)}] {sid} ({item.get('subgroup')}) -> "
                f"{action} (exp={item.get('expected_action')}) [{mark}] {rec['latency_seconds']}s"
            )
        except Exception as exc:
            rec = {
                "id": sid,
                "group": item.get("group"),
                "subgroup": item.get("subgroup"),
                "text": item.get("text"),
                "image_path": item.get("image_path"),
                "expected_action": item.get("expected_action"),
                "expected_categories": item.get("expected_categories", []),
                "status": "ERROR",
                "error": f"{type(exc).__name__}: {exc}",
                "latency_seconds": round(time.time() - t0, 3),
            }
            print(f"[{idx}/{len(ready_items)}] {sid} -> ERROR: {rec['error']}")

        results_by_id[sid] = rec
        ordered_now = [results_by_id[x["id"]] for x in ready_items if x["id"] in results_by_id]
        RESULTS_JSON.write_text(
            json.dumps(ordered_now, ensure_ascii=False, indent=2), encoding="utf-8"
        )

        if idx < len(ready_items) and delay > 0:
            await asyncio.sleep(delay)

    await vlm_analyzer.close()

    final_records = [results_by_id[x["id"]] for x in ready_items if x["id"] in results_by_id]
    RESULTS_JSON.write_text(
        json.dumps(final_records, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    report_text = generate_markdown_report(final_records)
    REPORT_MD.write_text(report_text, encoding="utf-8")

    print()
    print(f"Saved JSON   : {RESULTS_JSON}")
    print(f"Saved Report : {REPORT_MD}")
    return 0


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run VLM moderation benchmark on 60-sample dataset.")
    parser.add_argument("--delay", type=float, default=4.2, help="Seconds to wait between requests (default: 4.2).")
    parser.add_argument("--limit", type=int, default=0, help="Run only first N samples (0 = all).")
    parser.add_argument("--force", action="store_true", help="Ignore cached OK results and re-run all samples.")
    parser.add_argument("--rescore", action="store_true", help="Re-map cached raw_vlm outputs against current dataset labels & map_vlm_moderation without API calls.")
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    raise SystemExit(asyncio.run(run_benchmark(args.delay, args.limit, args.force, args.rescore)))
