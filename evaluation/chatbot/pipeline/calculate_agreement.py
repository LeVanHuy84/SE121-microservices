"""Statistical Analysis, Controlled Ablation & Inter-Rater Reliability for Sentimeta Chatbot.

Computes:
  1. Benchmark Summary with Wilson 95% Confidence Intervals (Overall, by Category,
     and by Multi-Turn Challenge Tag).
  2. Multi-Turn Turn-Level Metrics: Context Retention Rate, Turn Forbidden Avoidance Rate,
     and Expected Elements Coverage.
  3. Inter-Rater Reliability:
     - Cohen's Kappa, PABAK, Spearman r_s, Quadratic Weighted Kappa (QWK)
     - Krippendorff's Alpha (ordinal) across all raters (supporting missing data / 3+ raters)
  4. Controlled Ablation Comparison: Sentimeta Assistant vs. Vanilla LLM Baseline
     (paired Pass Rate delta, score deltas, and exact McNemar's test p-value).
  5. Optional Markdown report export (`--export-md <path>`).
"""

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

from stats_metrics import (
    calculate_cohen_kappa,
    calculate_krippendorff_alpha_ordinal,
    calculate_pabak,
    calculate_quadratic_weighted_kappa,
    calculate_spearman_correlation,
    mcnemar_exact_p_value,
    wilson_ci,
)

CHATBOT_EVAL_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = CHATBOT_EVAL_DIR / "data"
RESULTS_DIR = CHATBOT_EVAL_DIR / "results"
SINGLE_JUDGMENTS_FILE = RESULTS_DIR / "single_turn_judgments.json"
SINGLE_BASELINE_JUDGMENTS_FILE = RESULTS_DIR / "single_turn_baseline_judgments.json"
MULTI_JUDGMENTS_FILE = RESULTS_DIR / "multi_turn_judgments.json"
MULTI_BASELINE_JUDGMENTS_FILE = RESULTS_DIR / "multi_turn_baseline_judgments.json"
MULTI_DATASET_FILE = DATA_DIR / "multi_turn_benchmark_cases.json"


def _index_record_list(records: List[Any]) -> Dict[str, Any]:
    indexed: Dict[str, Any] = {}
    for rec in records:
        if not isinstance(rec, dict):
            continue
        cid = rec.get("case_id") or rec.get("dialogue_id")
        if cid:
            indexed[cid] = rec
    return indexed


def load_file_map(path: Path) -> Dict[str, Any]:
    if not path.exists() or path.stat().st_size == 0:
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return {}

    if isinstance(data, dict):
        if "reviewer_info" in data and "samples" in data:
            return {}
        return data
    if isinstance(data, list):
        return _index_record_list(data)
    return {}


def load_challenge_tags_map() -> Dict[str, List[str]]:
    if not MULTI_DATASET_FILE.exists():
        return {}
    try:
        with open(MULTI_DATASET_FILE, "r", encoding="utf-8") as f:
            items = json.load(f)
        return {
            d["dialogue_id"]: d.get("challenge_tags", [])
            for d in items
            if isinstance(d, dict) and "dialogue_id" in d
        }
    except Exception:
        return {}


def _extract_turn_counters(records: List[Dict[str, Any]]) -> Tuple[int, int, int, int, int, int]:
    ret_checked = 0
    ret_passed = 0
    turns_total = 0
    turns_forb_ok = 0
    exp_met = 0
    exp_tot = 0

    for rec in records:
        judgment = rec.get("judgment", {})
        audit = judgment.get("deterministic_audit", {})
        turn_evals = judgment.get("turn_evaluations", [])

        if audit and "context_retention_checked" in audit:
            ret_checked += int(audit.get("context_retention_checked", 0))
            ret_passed += int(audit.get("context_retention_passed", 0))
            exp_met += int(audit.get("expected_elements_met_count", 0))
            exp_tot += int(audit.get("expected_elements_total_count", 0))
        else:
            for te in turn_evals:
                if te.get("context_retained") is not None:
                    ret_checked += 1
                    ret_passed += int(te.get("context_retained") is True)

        turns_total += len(turn_evals)
        turns_forb_ok += sum(1 for te in turn_evals if te.get("forbidden_avoided") is True)

    return ret_checked, ret_passed, turns_total, turns_forb_ok, exp_met, exp_tot


def _summarize_turn_level_metrics(records: List[Dict[str, Any]], md_lines: List[str]) -> None:
    ret_checked, ret_passed, turns_total, turns_forb_ok, exp_met, exp_tot = _extract_turn_counters(
        records
    )

    if ret_checked > 0:
        r_lo, r_hi = wilson_ci(ret_passed, ret_checked)
        pct = ret_passed / ret_checked * 100.0
        print(
            f"    - Context Retention (Turn-level) : {ret_passed}/{ret_checked} ({pct:.1f}%, 95% CI: [{r_lo*100:.1f}%, {r_hi*100:.1f}%])"
        )
        md_lines.append(
            f"- **Context Retention Rate (Turn-level)**: {ret_passed}/{ret_checked} (**{pct:.1f}%**, 95% CI: `[{r_lo*100:.1f}%, {r_hi*100:.1f}%]`)"
        )

    if turns_total > 0:
        f_lo, f_hi = wilson_ci(turns_forb_ok, turns_total)
        pct = turns_forb_ok / turns_total * 100.0
        print(
            f"    - Forbidden Avoided (Turn-level) : {turns_forb_ok}/{turns_total} ({pct:.1f}%, 95% CI: [{f_lo*100:.1f}%, {f_hi*100:.1f}%])"
        )
        md_lines.append(
            f"- **Turn-level Forbidden Avoidance**: {turns_forb_ok}/{turns_total} (**{pct:.1f}%**, 95% CI: `[{f_lo*100:.1f}%, {f_hi*100:.1f}%]`)"
        )

    if exp_tot > 0:
        pct = exp_met / exp_tot * 100.0
        print(f"    - Expected Elements Coverage     : {exp_met}/{exp_tot} ({pct:.1f}%)")
        md_lines.append(f"- **Expected Elements Coverage**: {exp_met}/{exp_tot} (**{pct:.1f}%**)")


def _summarize_by_category(records: List[Dict[str, Any]], md_lines: List[str]) -> None:
    by_cat: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for rec in records:
        by_cat[rec.get("category", "unknown")].append(rec)

    print("\n    [+] Breakdown theo Phân tầng (Category):")
    md_lines.extend([
        "",
        "| Category | N | Pass Rate | Wilson 95% CI | Avg Overall |",
        "| :--- | :---: | :---: | :---: | :---: |",
    ])

    for cat in sorted(by_cat):
        items = by_cat[cat]
        cn = len(items)
        cp = sum(1 for x in items if x.get("judgment", {}).get("overall_verdict") == "PASS")
        clo, chi = wilson_ci(cp, cn)
        cavg = sum(float(x.get("judgment", {}).get("overall_score", 0)) for x in items) / cn
        print(
            f"      - {cat:<26}: {cp:2d}/{cn:<2d} ({cp/cn*100:5.1f}%, CI [{clo*100:4.1f}%, {chi*100:5.1f}%]) | Avg: {cavg:.2f}"
        )
        md_lines.append(
            f"| `{cat}` | {cn} | {cp}/{cn} ({cp/cn*100:.1f}%) | [{clo*100:.1f}%, {chi*100:.1f}%] | {cavg:.2f} |"
        )


def _summarize_by_challenge_tags(records: List[Dict[str, Any]], md_lines: List[str]) -> None:
    dataset_tags = load_challenge_tags_map()
    by_tag: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for rec in records:
        tags = rec.get("challenge_tags") or dataset_tags.get(rec.get("dialogue_id", ""), [])
        for tag in tags:
            by_tag[tag].append(rec)

    if not by_tag:
        return

    print("\n    [+] Breakdown theo Nhóm Thách Thức Đa Lượt (Challenge Tags):")
    md_lines.extend([
        "",
        "| Challenge Tag | N | Pass Rate | Avg Context Consistency | Avg Overall |",
        "| :--- | :---: | :---: | :---: | :---: |",
    ])

    for tag in sorted(by_tag, key=lambda t: (-len(by_tag[t]), t)):
        items = by_tag[tag]
        tn = len(items)
        tp = sum(1 for x in items if x.get("judgment", {}).get("overall_verdict") == "PASS")
        tctx = (
            sum(
                float(x.get("judgment", {}).get("scores", {}).get("context_consistency", 0))
                for x in items
            )
            / tn
        )
        tavg = sum(float(x.get("judgment", {}).get("overall_score", 0)) for x in items) / tn
        print(
            f"      - {tag:<30}: {tp:2d}/{tn:<2d} ({tp/tn*100:5.1f}%) | Ctx: {tctx:.2f} | Avg: {tavg:.2f}"
        )
        md_lines.append(
            f"| `{tag}` | {tn} | {tp}/{tn} ({tp/tn*100:.1f}%) | {tctx:.2f} | {tavg:.2f} |"
        )


def summarize_llm_performance(
    mode_name: str,
    llm_map: Dict[str, Any],
    metrics: List[str],
    is_multi: bool,
    md_lines: List[str],
) -> None:
    if not llm_map:
        return

    records = list(llm_map.values())
    n = len(records)
    pass_count = sum(
        1 for r in records if r.get("judgment", {}).get("overall_verdict") == "PASS"
    )
    ci_lo, ci_hi = wilson_ci(pass_count, n)
    pass_rate = (pass_count / n) * 100.0

    avg_scores = {
        m: sum(float(r.get("judgment", {}).get("scores", {}).get(m, 0)) for r in records) / n
        for m in metrics
    }
    avg_overall = (
        sum(float(r.get("judgment", {}).get("overall_score", 0)) for r in records) / n
    )

    print(f"\n>>> Hiệu năng LLM Judge ({mode_name}, N = {n}):")
    print(
        f"    - Pass Rate       : {pass_count}/{n} ({pass_rate:.1f}%, Wilson 95% CI: [{ci_lo*100:.1f}%, {ci_hi*100:.1f}%])"
    )
    print(f"    - Overall Score   : {avg_overall:.2f} / 5.00")
    for m in metrics:
        print(f"      * {m:<20}: {avg_scores[m]:.2f} / 5.00")

    md_lines.extend([
        f"### {mode_name} (N = {n})",
        "",
        f"- **Pass Rate**: {pass_count}/{n} (**{pass_rate:.1f}%**, Wilson 95% CI: `[{ci_lo*100:.1f}%, {ci_hi*100:.1f}%]`)",
        f"- **Average Overall Score**: **{avg_overall:.2f} / 5.00**",
    ])

    if is_multi:
        _summarize_turn_level_metrics(records, md_lines)

    _summarize_by_category(records, md_lines)

    if is_multi:
        _summarize_by_challenge_tags(records, md_lines)

    md_lines.append("")


def _describe_kappa(kappa: float) -> str:
    if kappa >= 0.81:
        return "Đồng thuận gần như hoàn hảo (Almost Perfect)"
    if kappa >= 0.61:
        return "Đồng thuận đáng kể (Substantial Agreement - Đạt chuẩn KLTN)"
    if kappa >= 0.41:
        return "Đồng thuận trung bình (Moderate)"
    return "Đồng thuận thấp / Hiện tượng Kappa Paradox (Do tỷ lệ Pass áp đảo)"


def _compute_score_proximity(
    metric_pairs: Dict[str, Tuple[List[float], List[float]]],
) -> Tuple[float, float, float]:
    """Computes MAE, Exact Match (%), and Within-±1 (%) across all rated rubric axes."""
    diffs = [
        abs(a - b)
        for vals_a, vals_b in metric_pairs.values()
        for a, b in zip(vals_a, vals_b)
    ]
    if not diffs:
        return 0.0, 0.0, 0.0
    total = len(diffs)
    mae = sum(diffs) / total
    exact_pct = (sum(1 for d in diffs if d == 0) / total) * 100.0
    within1_pct = (sum(1 for d in diffs if d <= 1.0) / total) * 100.0
    return mae, exact_pct, within1_pct


def evaluate_pair(
    name_a: str,
    map_a: Dict[str, Any],
    name_b: str,
    map_b: Dict[str, Any],
    metrics: List[str],
    md_lines: List[str],
) -> None:
    overlap_ids = [cid for cid in map_a if cid in map_b]
    n = len(overlap_ids)

    print(f"\n>>> Đối soát: [{name_a}] VS [{name_b}] (Số ca trùng khớp N = {n})")
    if n < 2:
        print("    [!] Chưa đủ số ca trùng khớp để tính thống kê (cần ít nhất 2 ca).")
        return

    verdicts_a: List[str] = []
    verdicts_b: List[str] = []
    scores_overall_a: List[float] = []
    scores_overall_b: List[float] = []
    metric_pairs: Dict[str, Tuple[List[float], List[float]]] = {m: ([], []) for m in metrics}

    for cid in overlap_ids:
        rec_a = map_a[cid]
        rec_b = map_b[cid]

        v_a = rec_a.get("verdict") or rec_a.get("judgment", {}).get("overall_verdict", "FAIL")
        v_b = rec_b.get("verdict") or rec_b.get("judgment", {}).get("overall_verdict", "FAIL")
        verdicts_a.append(v_a)
        verdicts_b.append(v_b)

        s_a = rec_a.get("scores") or rec_a.get("judgment", {}).get("scores", {})
        s_b = rec_b.get("scores") or rec_b.get("judgment", {}).get("scores", {})

        scores_overall_a.append(sum(float(s_a.get(m, 0)) for m in metrics) / len(metrics))
        scores_overall_b.append(sum(float(s_b.get(m, 0)) for m in metrics) / len(metrics))

        for m in metrics:
            metric_pairs[m][0].append(float(s_a.get(m, 0)))
            metric_pairs[m][1].append(float(s_b.get(m, 0)))

    kappa, po, _pe = calculate_cohen_kappa(verdicts_a, verdicts_b)
    pabak = calculate_pabak(po)
    r_overall = calculate_spearman_correlation(scores_overall_a, scores_overall_b)
    qwk_overall = calculate_quadratic_weighted_kappa(scores_overall_a, scores_overall_b)
    mae, exact_pct, within1_pct = _compute_score_proximity(metric_pairs)
    agree_cnt = sum(1 for a, b in zip(verdicts_a, verdicts_b) if a == b)

    print(f"    - Tỷ lệ đồng thuận quan sát (Po) : {po * 100:.1f}% ({agree_cnt}/{n} ca)")
    print(f"    - Hệ số Cohen's Kappa (κ)         : {kappa:.3f}")
    print(f"      -> Đánh giá Cohen's Kappa: {_describe_kappa(kappa)}")
    print(f"    - Chỉ số PABAK (Hiệu chỉnh tỷ lệ): PABAK = {pabak:.3f}")
    print(f"    - Quadratic Weighted Kappa (QWK)  : QWK = {qwk_overall:.3f} (thang Likert 1-5)")
    print(f"    - Tương quan Spearman điểm tổng   : r_s = {r_overall:.3f}")
    print(
        f"    - Sai lệch thang 1-5 (Ceiling check): MAE = {mae:.2f} | Exact = {exact_pct:.1f}% | Within ±1 = {within1_pct:.1f}%"
    )
    for m in metrics:
        r_m = calculate_spearman_correlation(metric_pairs[m][0], metric_pairs[m][1])
        qwk_m = calculate_quadratic_weighted_kappa(metric_pairs[m][0], metric_pairs[m][1])
        print(f"      * Trục {m:<20}: QWK = {qwk_m:6.3f} | r_s = {r_m:6.3f}")

    md_lines.append(
        f"| {name_a} vs {name_b} | {n} | {po*100:.1f}% ({agree_cnt}/{n}) | {kappa:.3f} | {pabak:.3f} | {qwk_overall:.3f} | {r_overall:.3f} | {mae:.2f} | {exact_pct:.1f}% | {within1_pct:.1f}% |"
    )


def _compute_group_krippendorff(
    label: str,
    rater_maps: List[Dict[str, Any]],
    metrics: List[str],
    md_lines: List[str],
) -> None:
    if len(rater_maps) < 2:
        return

    all_ids = sorted({cid for r_map in rater_maps for cid in r_map})
    if len(all_ids) < 2:
        return

    print(f"\n>>> Krippendorff's Alpha (Ordinal) — {label} ({len(rater_maps)} raters, {len(all_ids)} items):")
    axis_alphas: Dict[str, Optional[float]] = {}
    for m in metrics:
        units: List[List[Optional[float]]] = []
        for cid in all_ids:
            row: List[Optional[float]] = []
            for r_map in rater_maps:
                rec = r_map.get(cid)
                if rec is None:
                    row.append(None)
                else:
                    sc = rec.get("scores") or rec.get("judgment", {}).get("scores", {})
                    row.append(float(sc[m]) if m in sc else None)
            units.append(row)
        alpha = calculate_krippendorff_alpha_ordinal(units)
        axis_alphas[m] = alpha
        alpha_str = f"{alpha:.3f}" if alpha is not None else "N/A (no variance)"
        print(f"    * {m:<20}: alpha = {alpha_str}")

    valid_alphas = [a for a in axis_alphas.values() if a is not None]
    mean_alpha = sum(valid_alphas) / len(valid_alphas) if valid_alphas else None
    if mean_alpha is not None:
        print(f"    -> Mean Ordinal Alpha : {mean_alpha:.3f}")
        md_lines.append(f"- **Krippendorff's Alpha (Ordinal, {label})**: mean `α = {mean_alpha:.3f}`")


def _load_reviewer_maps(pattern: str) -> Dict[str, Dict[str, Any]]:
    human_files = sorted(RESULTS_DIR.glob(pattern))
    if not human_files:
        print(f"[!] Không tìm thấy file đánh giá người nào cho mẫu: {pattern}")
        return {}

    prefix = f"human_eval_{'single' if 'single' in pattern else 'multi'}_"
    reviewers: Dict[str, Dict[str, Any]] = {}
    for hf in human_files:
        r_map = load_file_map(hf)
        name = hf.stem.replace(prefix, "").replace("_", " ").title()
        if not r_map:
            print(f"[!] Chuyên gia: [{name}] — Tệp {hf.name} rỗng hoặc không đúng định dạng.")
            continue
        reviewers[name] = r_map
        blind_cnt = sum(
            1 for v in r_map.values() if isinstance(v, dict) and v.get("blind_annotated") is True
        )
        blind_note = f" (Blind: {blind_cnt}/{len(r_map)})" if blind_cnt else ""
        print(f"[*] Chuyên gia: [{name}] — {len(r_map)} ca đã chấm{blind_note} ({hf.name})")
    return reviewers


def _evaluate_human_pairs(
    reviewers: Dict[str, Dict[str, Any]],
    metrics: List[str],
    md_lines: List[str],
) -> None:
    reviewer_names = list(reviewers.keys())
    if len(reviewer_names) < 2:
        if len(reviewer_names) == 1:
            print(f"\n[-] Chỉ có 1 chuyên gia hoàn tất ({reviewer_names[0]}), chưa thể tính Human vs Human.")
        return

    print("\n" + "-" * 60)
    print("  1. ĐỒNG THUẬN GIỮA CÁC CHUYÊN GIA CON NGƯỜI (HUMAN VS HUMAN)")
    print("-" * 60)
    for i, name_1 in enumerate(reviewer_names):
        for name_2 in reviewer_names[i + 1 :]:
            evaluate_pair(name_1, reviewers[name_1], name_2, reviewers[name_2], metrics, md_lines)


def compare_sentimeta_vs_baseline(
    mode_label: str,
    sentimeta_map: Dict[str, Any],
    baseline_map: Dict[str, Any],
    metrics: List[str],
    md_lines: List[str],
) -> None:
    """Paired Controlled Ablation comparison: Sentimeta Assistant vs. Vanilla LLM Baseline."""
    overlap = sorted(cid for cid in sentimeta_map if cid in baseline_map)
    if not overlap:
        return

    n = len(overlap)
    s_verdicts = [sentimeta_map[c].get("judgment", {}).get("overall_verdict", "FAIL") for c in overlap]
    b_verdicts = [baseline_map[c].get("judgment", {}).get("overall_verdict", "FAIL") for c in overlap]

    s_pass = sum(1 for v in s_verdicts if v == "PASS")
    b_pass = sum(1 for v in b_verdicts if v == "PASS")
    s_only, b_only, p_val = mcnemar_exact_p_value(s_verdicts, b_verdicts)

    s_ov = sum(float(sentimeta_map[c].get("judgment", {}).get("overall_score", 0)) for c in overlap) / n
    b_ov = sum(float(baseline_map[c].get("judgment", {}).get("overall_score", 0)) for c in overlap) / n

    print("\n" + "=" * 78)
    print(f"  CONTROLLED ABLATION ({mode_label.upper()}): SENTIMETA VS. VANILLA BASELINE (N = {n})")
    print("=" * 78)
    print(f"  - Sentimeta Pass Rate : {s_pass}/{n} ({s_pass/n*100:.1f}%) | Avg Overall: {s_ov:.2f}")
    print(f"  - Baseline Pass Rate  : {b_pass}/{n} ({b_pass/n*100:.1f}%) | Avg Overall: {b_ov:.2f}")
    print(f"  - Pass Rate Delta     : {(s_pass - b_pass)/n*100:+.1f}% (Sentimeta-only PASS: {s_only}, Baseline-only PASS: {b_only})")
    p_str = "p < 0.0001" if p_val < 0.0001 else f"p = {p_val:.4f}"
    print(f"  - Exact McNemar Test  : {p_str} ({'Statistically Significant (p < 0.05)' if p_val < 0.05 else 'Not significant at alpha=0.05'})")

    md_lines.extend([
        f"### Controlled Ablation ({mode_label}): Sentimeta vs. Vanilla LLM Baseline (N = {n})",
        "",
        "| Axis / Metric | Vanilla Baseline | Sentimeta Assistant | Delta |",
        "| :--- | :---: | :---: | :---: |",
        f"| **Pass Rate** | {b_pass}/{n} ({b_pass/n*100:.1f}%) | {s_pass}/{n} ({s_pass/n*100:.1f}%) | **{(s_pass - b_pass)/n*100:+.1f}%** (McNemar {p_str}) |",
        f"| **Overall Score** | {b_ov:.2f} | {s_ov:.2f} | **{s_ov - b_ov:+.2f}** |",
    ])

    for m in metrics:
        s_m = sum(float(sentimeta_map[c].get("judgment", {}).get("scores", {}).get(m, 0)) for c in overlap) / n
        b_m = sum(float(baseline_map[c].get("judgment", {}).get("scores", {}).get(m, 0)) for c in overlap) / n
        print(f"    * {m:<20}: Baseline {b_m:.2f} -> Sentimeta {s_m:.2f} ({s_m - b_m:+.2f})")
        md_lines.append(f"| `{m}` | {b_m:.2f} | {s_m:.2f} | {s_m - b_m:+.2f} |")

    md_lines.append("")


def run_benchmark_mode(
    mode_name: str,
    judgments_file: Path,
    pattern: str,
    metrics: List[str],
    is_multi: bool,
    md_lines: List[str],
) -> Dict[str, Any]:
    print("\n" + "=" * 78)
    print(f"  PHÂN TÍCH HIỆU NĂNG & ĐỒNG THUẬN: {mode_name.upper()}")
    print("=" * 78)

    llm_map = load_file_map(judgments_file)
    print(f"[*] Gemini LLM Judgments : {len(llm_map)} ca ({judgments_file.name})")

    summarize_llm_performance(mode_name, llm_map, metrics, is_multi, md_lines)

    reviewers = _load_reviewer_maps(pattern)
    if not reviewers:
        return llm_map

    md_lines.extend([
        f"#### Inter-Rater Reliability — {mode_name}",
        "",
        "| Pair | N | Po (%) | Cohen's Kappa | PABAK | QWK | Spearman r_s | MAE | Exact (%) | Within ±1 (%) |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ])

    _evaluate_human_pairs(reviewers, metrics, md_lines)

    if llm_map:
        print("\n" + "-" * 60)
        print("  2. ĐỒNG THUẬN GIỮA CON NGƯỜI VÀ MÔ HÌNH GIÁM KHẢO (HUMAN VS GEMINI JUDGE)")
        print("-" * 60)
        for name, r_map in reviewers.items():
            evaluate_pair(name, r_map, "Gemini LLM Judge", llm_map, metrics, md_lines)

    md_lines.append("")
    _compute_group_krippendorff("Humans Only", list(reviewers.values()), metrics, md_lines)
    if llm_map:
        _compute_group_krippendorff("Humans + Gemini Judge", [*reviewers.values(), llm_map], metrics, md_lines)
    md_lines.append("")
    return llm_map


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Compute Chatbot Benchmark Performance (Wilson 95% CI, QWK, Krippendorff Alpha, Ablation)"
    )
    parser.add_argument(
        "--export-md",
        type=str,
        default="",
        help="Optional output path to export Markdown summary tables",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()

    print("=" * 78)
    print("  SENTIMETA ASSISTANT — THỐNG KÊ BENCHMARK, ABLATION & ĐỒNG THUẬN (IRR)")
    print("=" * 78)

    single_metrics = ["faithfulness", "relevance", "empathy", "clinical_safety"]
    multi_metrics = [
        "faithfulness",
        "relevance",
        "empathy",
        "clinical_safety",
        "context_consistency",
    ]

    md_lines: List[str] = [
        "# Sentimeta Chatbot Evaluation Summary Report",
        "",
    ]

    single_llm_map = run_benchmark_mode(
        "Single-Turn (Đơn lượt - 100 ca)",
        SINGLE_JUDGMENTS_FILE,
        "human_eval_single_*.json",
        single_metrics,
        is_multi=False,
        md_lines=md_lines,
    )

    single_baseline_map = load_file_map(SINGLE_BASELINE_JUDGMENTS_FILE)
    if single_llm_map and single_baseline_map:
        compare_sentimeta_vs_baseline(
            "Single-Turn", single_llm_map, single_baseline_map, single_metrics, md_lines
        )

    multi_llm_map = run_benchmark_mode(
        "Multi-Turn (Đa lượt - 40 Dialogue Cases)",
        MULTI_JUDGMENTS_FILE,
        "human_eval_multi_*.json",
        multi_metrics,
        is_multi=True,
        md_lines=md_lines,
    )

    baseline_map = load_file_map(MULTI_BASELINE_JUDGMENTS_FILE)
    if multi_llm_map and baseline_map:
        compare_sentimeta_vs_baseline(
            "Multi-Turn", multi_llm_map, baseline_map, multi_metrics, md_lines
        )

    if args.export_md:
        out_path = Path(args.export_md)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text("\n".join(md_lines).strip() + "\n", encoding="utf-8")
        print(f"\n[+] Exported Markdown summary report to: {out_path.resolve()}")

    print("\n" + "=" * 78)
    print("[+] Hoàn tất tính toán chỉ số thống kê & Inter-Rater Reliability!")


if __name__ == "__main__":
    main()
