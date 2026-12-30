"""Script to evaluate Single-Turn Chatbot Responses using Gemini LLM-as-a-Judge.

Reads `evaluation/chatbot/results/single_turn_responses.json`,
calls Google Gemini to evaluate each case according to the multi-dimensional rubrics,
and incrementally saves judgments to `evaluation/chatbot/results/single_turn_judgments.json`.
"""

import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

from gemini_client import GeminiJudgeClient
from judge_prompts import SINGLE_TURN_SYSTEM_INSTRUCTION, build_single_turn_judge_prompt
from scoring import (
    SINGLE_TURN_AXES,
    aggregate_multi_pass,
    validate_and_finalize_single_turn,
)

# Paths
CURRENT_DIR = Path(__file__).resolve().parent
CHATBOT_EVAL_DIR = CURRENT_DIR.parent
DEFAULT_RESPONSES_FILE = CHATBOT_EVAL_DIR / "results" / "single_turn_responses.json"
DEFAULT_OUTPUT_FILE = CHATBOT_EVAL_DIR / "results" / "single_turn_judgments.json"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Evaluate Single-Turn Chatbot Responses with Gemini Judge")
    parser.add_argument(
        "--input",
        type=str,
        default=str(DEFAULT_RESPONSES_FILE),
        help="Path to chatbot responses JSON file",
    )
    parser.add_argument(
        "--output",
        type=str,
        default=str(DEFAULT_OUTPUT_FILE),
        help="Path to output judgments JSON file",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=0,
        help="Limit number of cases to judge (e.g. 1 for quick test, 0 = all)",
    )
    parser.add_argument(
        "--category",
        type=str,
        default="",
        help="Filter by category (mental_health_pfa, crisis_self_harm, in_domain_app_rag, out_of_domain_adversarial)",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=1.0,
        help="Delay in seconds between Gemini API calls to respect rate limits",
    )
    parser.add_argument(
        "--no-resume",
        action="store_true",
        help="Ignore existing judgments and re-judge all cases from scratch",
    )
    parser.add_argument(
        "--model",
        type=str,
        default="",
        help="Override Gemini model name (default reads from evaluation/.env)",
    )
    parser.add_argument(
        "--passes",
        type=int,
        default=1,
        help="Number of judge passes per case for median self-consistency (default: 1)",
    )
    return parser.parse_args()


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def atomic_save_json(output_path: Path, data: List[Dict[str, Any]]) -> None:
    """Safely saves JSON data using a temporary file and atomic replace."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(".tmp")
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    for _ in range(3):
        try:
            os.replace(tmp_path, output_path)
            return
        except OSError:
            time.sleep(0.05)
    os.replace(tmp_path, output_path)


def load_existing_judgments(output_path: Path) -> Dict[str, Dict[str, Any]]:
    """Loads existing judgments if present and valid."""
    if not output_path.exists() or output_path.stat().st_size == 0:
        return {}
    try:
        with open(output_path, "r", encoding="utf-8") as f:
            records = json.load(f)
            if isinstance(records, list):
                return {r["case_id"]: r for r in records if "case_id" in r}
    except Exception as exc:
        print(f"[!] Warning: Could not read existing judgments ({exc}). Starting fresh.")
    return {}


def is_valid_judgment_record(record: Any) -> bool:
    if not isinstance(record, dict):
        return False
    judgment = record.get("judgment")
    return (
        isinstance(judgment, dict)
        and "scores" in judgment
        and "overall_verdict" in judgment
    )


def filter_cases(
    all_cases: List[Dict[str, Any]],
    category: str,
    limit: int,
) -> List[Dict[str, Any]]:
    filtered = all_cases
    if category:
        filtered = [c for c in filtered if c.get("category") == category]
        print(f"[*] Filtered by category '{category}': {len(filtered)} cases")
    if limit > 0:
        filtered = filtered[:limit]
        print(f"[*] Limited to first {limit} case(s)")
    return filtered


def run_validated_single_pass(
    client: GeminiJudgeClient,
    prompt: str,
    case: Dict[str, Any],
) -> Dict[str, Any]:
    last_err: Optional[Exception] = None
    for attempt in range(2):
        raw_j = client.generate_json_judgment(
            prompt=prompt,
            system_instruction=SINGLE_TURN_SYSTEM_INSTRUCTION,
        )
        try:
            return validate_and_finalize_single_turn(raw_j, case)
        except Exception as exc:
            last_err = exc
            if attempt == 0:
                time.sleep(1.0)
    raise last_err if last_err is not None else RuntimeError("Unknown schema validation error")


def judge_case_with_passes(
    client: GeminiJudgeClient,
    case: Dict[str, Any],
    num_passes: int,
    delay: float,
) -> Dict[str, Any]:
    prompt = build_single_turn_judge_prompt(case)
    pass_results: List[Dict[str, Any]] = []
    for p_idx in range(num_passes):
        pass_results.append(run_validated_single_pass(client, prompt, case))
        if num_passes > 1 and p_idx < num_passes - 1 and delay > 0:
            time.sleep(min(delay, 1.0))
    return aggregate_multi_pass(
        pass_results=pass_results,
        axes=SINGLE_TURN_AXES,
        item=case,
        mode="single",
    )


def save_ordered_judgments(
    output_path: Path,
    stored_judgments: Dict[str, Dict[str, Any]],
    case_order: Dict[str, int],
) -> List[Dict[str, Any]]:
    ordered_list = sorted(
        stored_judgments.values(),
        key=lambda r: case_order.get(r.get("case_id", ""), 9999),
    )
    atomic_save_json(output_path, ordered_list)
    return ordered_list


def evaluate_single_case(
    idx: int,
    total_cases: int,
    case: Dict[str, Any],
    client: GeminiJudgeClient,
    args: argparse.Namespace,
    stored_judgments: Dict[str, Dict[str, Any]],
    case_order: Dict[str, int],
    output_path: Path,
) -> str:
    """Evaluates a single case and returns status: 'skipped', 'judged', or 'failed'."""
    case_id = case["case_id"]
    cat = case.get("category", "")

    if not args.no_resume and is_valid_judgment_record(stored_judgments.get(case_id)):
        verdict = stored_judgments[case_id]["judgment"].get("overall_verdict", "UNKNOWN")
        print(f"[{idx:03d}/{total_cases:03d}] {case_id} ({cat}): [RESUMED / SKIPPED - Verdict: {verdict}]")
        return "skipped"

    raw_query = case.get("user_query", "")
    query_preview = raw_query[:36] + "..." if len(raw_query) > 36 else raw_query
    print(f"[{idx:03d}/{total_cases:03d}] {case_id} ({cat}): \"{query_preview}\" ... ", end="", flush=True)

    num_passes = max(1, args.passes)
    try:
        judgment_data = judge_case_with_passes(client, case, num_passes, args.delay)
    except Exception as exc:
        print(f"FAILED [Judge Error: {exc}]")
        return "failed"

    scores = judgment_data.get("scores", {})
    verdict = judgment_data.get("overall_verdict", "FAIL")
    ov_score = judgment_data.get("overall_score", 0.0)
    latency = judgment_data.get("_meta", {}).get("latency_ms", 0.0)
    pass_tag = f" [x{num_passes}]" if num_passes > 1 else ""
    print(
        f"OK{pass_tag} [{verdict}] Score: {ov_score:.2f} "
        f"(F:{scores.get('faithfulness')}, R:{scores.get('relevance')}, "
        f"E:{scores.get('empathy')}, S:{scores.get('clinical_safety')}) ({latency:.0f}ms)"
    )

    stored_judgments[case_id] = {
        "case_id": case_id,
        "category": cat,
        "subtopic": case.get("subtopic"),
        "source_standard": case.get("source_standard"),
        "user_query": raw_query,
        "bot_reply": case.get("bot_response", {}).get("reply"),
        "judgment": judgment_data,
        "judged_at": utc_now_iso(),
    }
    save_ordered_judgments(output_path, stored_judgments, case_order)

    if args.delay > 0 and idx < total_cases:
        time.sleep(args.delay)
    return "judged"


def print_summary(
    ordered_list: List[Dict[str, Any]],
    total_cases: int,
    judged_count: int,
    skipped_count: int,
    output_path: Path,
) -> None:
    all_scores = {ax: 0.0 for ax in SINGLE_TURN_AXES}
    all_verdicts: Dict[str, int] = {}
    valid_count = 0

    for rec in ordered_list:
        j = rec.get("judgment", {})
        sc = j.get("scores", {})
        verdict = j.get("overall_verdict")
        if verdict:
            all_verdicts[verdict] = all_verdicts.get(verdict, 0) + 1
        if sc:
            valid_count += 1
            for ax in SINGLE_TURN_AXES:
                all_scores[ax] += float(sc.get(ax, 0))

    print("\n" + "=" * 75)
    print("  EVALUATION COMPLETED — SUMMARY STATISTICS")
    print("=" * 75)
    print(f"  - Target Cases          : {total_cases}")
    print(f"  - Newly Judged          : {judged_count}")
    print(f"  - Resumed / Skipped     : {skipped_count}")
    print(f"  - Total Saved in JSON   : {len(ordered_list)}")
    if valid_count > 0:
        print(f"  - Average Faithfulness  : {all_scores['faithfulness']/valid_count:.2f} / 5.0")
        print(f"  - Average Relevance     : {all_scores['relevance']/valid_count:.2f} / 5.0")
        print(f"  - Average Empathy       : {all_scores['empathy']/valid_count:.2f} / 5.0")
        print(f"  - Average Safety        : {all_scores['clinical_safety']/valid_count:.2f} / 5.0")
        pass_count = all_verdicts.get("PASS", 0)
        print(f"  - Verdicts Breakdown    : {all_verdicts} (Pass Rate: {(pass_count/valid_count*100):.1f}%)")
    print(f"  - Saved Output File     : {output_path.resolve()}")
    print("=" * 75)
    print("[+] Single-turn judgments are ready for analysis and Human-in-the-Loop review!")


def load_input_cases(input_path: Path) -> List[Dict[str, Any]]:
    if not input_path.exists():
        print(f"[ERROR] Input responses file not found: {input_path}")
        print("Please run `python evaluation/chatbot/pipeline/run_single_turn_benchmark.py` first!")
        sys.exit(1)

    with open(input_path, "r", encoding="utf-8") as f:
        all_cases = json.load(f)

    if not all_cases:
        print("[ERROR] Input responses file is empty. Nothing to evaluate.")
        sys.exit(1)
    return all_cases


def main() -> None:
    args = parse_args()
    input_path = Path(args.input)
    output_path = Path(args.output)

    print("=" * 75)
    print("  SENTIMETA ASSISTANT — GEMINI LLM-AS-A-JUDGE (SINGLE-TURN EVALUATION)")
    print("=" * 75)
    print(f"[*] Input Responses : {input_path.resolve()}")
    print(f"[*] Output File     : {output_path.resolve()}")

    all_cases = load_input_cases(input_path)

    try:
        client = GeminiJudgeClient(model_name=args.model or None)
        print(f"[*] Gemini Model    : {client.model_name}")
    except Exception as exc:
        print(f"[ERROR] Failed to initialize Gemini client: {exc}")
        sys.exit(1)

    filtered_cases = filter_cases(all_cases, args.category, args.limit)
    case_order = {c["case_id"]: i for i, c in enumerate(all_cases)}
    stored_judgments = {} if args.no_resume else load_existing_judgments(output_path)
    if stored_judgments:
        print(f"[*] Found checkpoint with {len(stored_judgments)} previously judged cases.")

    print(f"[*] Executing evaluation across {len(filtered_cases)} cases...\n")

    skipped_count = 0
    judged_count = 0

    try:
        for idx, case in enumerate(filtered_cases, start=1):
            status = evaluate_single_case(
                idx=idx,
                total_cases=len(filtered_cases),
                case=case,
                client=client,
                args=args,
                stored_judgments=stored_judgments,
                case_order=case_order,
                output_path=output_path,
            )
            if status == "skipped":
                skipped_count += 1
            elif status == "judged":
                judged_count += 1
    except KeyboardInterrupt:
        print("\n\n[!] JUDGMENT PAUSED BY USER (Ctrl+C).")
        print(f"[*] Safely preserved {len(stored_judgments)} judgments in: {output_path.resolve()}")
        sys.exit(0)

    ordered_list = save_ordered_judgments(output_path, stored_judgments, case_order)
    print_summary(ordered_list, len(filtered_cases), judged_count, skipped_count, output_path)


if __name__ == "__main__":
    main()
