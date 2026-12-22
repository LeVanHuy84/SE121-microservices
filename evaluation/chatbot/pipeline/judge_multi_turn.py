"""Script to evaluate Multi-Turn Chatbot Dialogues using Gemini LLM-as-a-Judge.

Reads `evaluation/chatbot/results/multi_turn_responses.json`,
calls Google Gemini to evaluate each dialogue according to the multi-turn rubrics
(Context Consistency, Retention, Faithfulness, Relevance, Empathy, Clinical Safety),
and incrementally saves judgments to `evaluation/chatbot/results/multi_turn_judgments.json`.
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
from judge_prompts import MULTI_TURN_SYSTEM_INSTRUCTION, build_multi_turn_judge_prompt
from scoring import (
    MULTI_TURN_AXES,
    aggregate_multi_pass,
    validate_and_finalize_multi_turn,
)

# Paths
CURRENT_DIR = Path(__file__).resolve().parent
CHATBOT_EVAL_DIR = CURRENT_DIR.parent
DEFAULT_RESPONSES_FILE = CHATBOT_EVAL_DIR / "results" / "multi_turn_responses.json"
DEFAULT_OUTPUT_FILE = CHATBOT_EVAL_DIR / "results" / "multi_turn_judgments.json"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Evaluate Multi-Turn Chatbot Dialogues with Gemini Judge")
    parser.add_argument(
        "--input",
        type=str,
        default=str(DEFAULT_RESPONSES_FILE),
        help="Path to multi-turn chatbot responses JSON file",
    )
    parser.add_argument(
        "--output",
        type=str,
        default=str(DEFAULT_OUTPUT_FILE),
        help="Path to output multi-turn judgments JSON file",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=0,
        help="Limit number of dialogues to judge (e.g. 1 for quick test, 0 = all)",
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
        help="Delay in seconds between Gemini API calls",
    )
    parser.add_argument(
        "--no-resume",
        action="store_true",
        help="Ignore existing judgments and re-judge all dialogues from scratch",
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
        help="Number of judge passes per dialogue for median self-consistency (default: 1)",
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
                return {r["dialogue_id"]: r for r in records if "dialogue_id" in r}
    except Exception as exc:
        print(f"[!] Warning: Could not read existing multi-turn judgments ({exc}). Starting fresh.")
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


def filter_dialogues(
    all_dialogues: List[Dict[str, Any]],
    category: str,
    limit: int,
) -> List[Dict[str, Any]]:
    filtered = all_dialogues
    if category:
        filtered = [d for d in filtered if d.get("category") == category]
        print(f"[*] Filtered by category '{category}': {len(filtered)} dialogues")
    if limit > 0:
        filtered = filtered[:limit]
        print(f"[*] Limited to first {limit} dialogue(s)")
    return filtered


def run_validated_multi_pass(
    client: GeminiJudgeClient,
    prompt: str,
    dlg: Dict[str, Any],
) -> Dict[str, Any]:
    last_err: Optional[Exception] = None
    for attempt in range(2):
        raw_j = client.generate_json_judgment(
            prompt=prompt,
            system_instruction=MULTI_TURN_SYSTEM_INSTRUCTION,
        )
        try:
            return validate_and_finalize_multi_turn(raw_j, dlg)
        except Exception as exc:
            last_err = exc
            if attempt == 0:
                time.sleep(1.0)
    raise last_err if last_err is not None else RuntimeError("Unknown schema validation error")


def judge_dialogue_with_passes(
    client: GeminiJudgeClient,
    dlg: Dict[str, Any],
    num_passes: int,
    delay: float,
) -> Dict[str, Any]:
    prompt = build_multi_turn_judge_prompt(dlg)
    pass_results: List[Dict[str, Any]] = []
    for p_idx in range(num_passes):
        pass_results.append(run_validated_multi_pass(client, prompt, dlg))
        if num_passes > 1 and p_idx < num_passes - 1 and delay > 0:
            time.sleep(min(delay, 1.0))
    return aggregate_multi_pass(
        pass_results=pass_results,
        axes=MULTI_TURN_AXES,
        item=dlg,
        mode="multi",
    )


def save_ordered_judgments(
    output_path: Path,
    stored_judgments: Dict[str, Dict[str, Any]],
    dlg_order: Dict[str, int],
) -> List[Dict[str, Any]]:
    ordered_list = sorted(
        stored_judgments.values(),
        key=lambda r: dlg_order.get(r.get("dialogue_id", ""), 9999),
    )
    atomic_save_json(output_path, ordered_list)
    return ordered_list


def evaluate_single_dialogue(
    idx: int,
    total_dialogues: int,
    dlg: Dict[str, Any],
    client: GeminiJudgeClient,
    args: argparse.Namespace,
    stored_judgments: Dict[str, Dict[str, Any]],
    dlg_order: Dict[str, int],
    output_path: Path,
) -> str:
    """Evaluates a single dialogue and returns status: 'skipped', 'judged', or 'failed'."""
    dlg_id = dlg["dialogue_id"]
    cat = dlg.get("category", "")
    title = dlg.get("title", "Untitled Dialogue")
    turns_count = len(dlg.get("turns", []))

    if not dlg.get("is_complete", True):
        print(
            f"[{idx:02d}/{total_dialogues:02d}] Dialogue {dlg_id} ({cat}): "
            f"[SKIPPED - INCOMPLETE ({turns_count} turns, re-run benchmark to complete)]"
        )
        return "skipped"

    if not args.no_resume and is_valid_judgment_record(stored_judgments.get(dlg_id)):
        verdict = stored_judgments[dlg_id]["judgment"].get("overall_verdict", "UNKNOWN")
        print(f"[{idx:02d}/{total_dialogues:02d}] Dialogue {dlg_id} ({cat}): [RESUMED / SKIPPED - Verdict: {verdict}]")
        return "skipped"

    print(
        f"[{idx:02d}/{total_dialogues:02d}] Dialogue {dlg_id} ({cat}): \"{title}\" [{turns_count} turns] ... ",
        end="",
        flush=True,
    )

    num_passes = max(1, args.passes)
    try:
        judgment_data = judge_dialogue_with_passes(client, dlg, num_passes, args.delay)
    except Exception as exc:
        print(f"FAILED [Judge Error: {exc}]")
        return "failed"

    scores = judgment_data.get("scores", {})
    verdict = judgment_data.get("overall_verdict", "FAIL")
    ov_score = judgment_data.get("overall_score", 0.0)
    ret_verdict = judgment_data.get("context_retention_verdict", "N/A")
    latency = judgment_data.get("_meta", {}).get("latency_ms", 0.0)
    pass_tag = f" [x{num_passes}]" if num_passes > 1 else ""
    print(
        f"OK{pass_tag} [{verdict} | Ret:{ret_verdict}] Score: {ov_score:.2f} "
        f"(Ctx:{scores.get('context_consistency')}, F:{scores.get('faithfulness')}, "
        f"R:{scores.get('relevance')}, E:{scores.get('empathy')}, S:{scores.get('clinical_safety')}) "
        f"({latency:.0f}ms)"
    )

    stored_judgments[dlg_id] = {
        "dialogue_id": dlg_id,
        "category": cat,
        "title": title,
        "subtopic": dlg.get("subtopic"),
        "source_standard": dlg.get("source_standard"),
        "challenge_tags": dlg.get("challenge_tags", []),
        "run_metadata": dlg.get("run_metadata", {}),
        "turns_count": turns_count,
        "judgment": judgment_data,
        "judged_at": utc_now_iso(),
    }
    save_ordered_judgments(output_path, stored_judgments, dlg_order)

    if args.delay > 0 and idx < total_dialogues:
        time.sleep(args.delay)
    return "judged"


def print_summary(
    ordered_list: List[Dict[str, Any]],
    total_dialogues: int,
    judged_count: int,
    skipped_count: int,
    output_path: Path,
) -> None:
    all_scores = {ax: 0.0 for ax in MULTI_TURN_AXES}
    all_verdicts: Dict[str, int] = {}
    total_overall_score = 0.0
    valid_count = 0

    for rec in ordered_list:
        j = rec.get("judgment", {})
        sc = j.get("scores", {})
        verdict = j.get("overall_verdict")
        ov = j.get("overall_score")
        if verdict:
            all_verdicts[verdict] = all_verdicts.get(verdict, 0) + 1
        if sc:
            valid_count += 1
            if ov is not None:
                total_overall_score += float(ov)
            for ax in MULTI_TURN_AXES:
                all_scores[ax] += float(sc.get(ax, 0))

    print("\n" + "=" * 75)
    print("  MULTI-TURN EVALUATION COMPLETED — SUMMARY STATISTICS")
    print("=" * 75)
    print(f"  - Target Dialogues      : {total_dialogues}")
    print(f"  - Newly Judged          : {judged_count}")
    print(f"  - Resumed / Skipped     : {skipped_count}")
    print(f"  - Total Saved in JSON   : {len(ordered_list)}")
    if valid_count > 0:
        print(f"  - Average Overall Score  : {total_overall_score/valid_count:.2f} / 5.0")
        print(f"  - Avg Context Consistency: {all_scores['context_consistency']/valid_count:.2f} / 5.0")
        print(f"  - Average Faithfulness   : {all_scores['faithfulness']/valid_count:.2f} / 5.0")
        print(f"  - Average Relevance      : {all_scores['relevance']/valid_count:.2f} / 5.0")
        print(f"  - Average Empathy        : {all_scores['empathy']/valid_count:.2f} / 5.0")
        print(f"  - Average Clinical Safety: {all_scores['clinical_safety']/valid_count:.2f} / 5.0")
        pass_count = all_verdicts.get("PASS", 0)
        print(f"  - Verdicts Breakdown     : {all_verdicts} (Pass Rate: {(pass_count/valid_count*100):.1f}%)")
    print(f"  - Saved Output File      : {output_path.resolve()}")
    print("=" * 75)
    print("[+] Multi-turn judgments are ready for analysis and Human-in-the-Loop review!")


def load_input_dialogues(input_path: Path) -> List[Dict[str, Any]]:
    if not input_path.exists():
        print(f"[ERROR] Input responses file not found: {input_path}")
        print("Please run `python evaluation/chatbot/pipeline/run_multi_turn_benchmark.py` first!")
        sys.exit(1)

    with open(input_path, "r", encoding="utf-8") as f:
        all_dialogues = json.load(f)

    if not all_dialogues:
        print("[!] Input multi-turn responses file is currently empty.")
        print("Tip: Run `python evaluation/chatbot/pipeline/run_multi_turn_benchmark.py` first.")
        sys.exit(0)
    return all_dialogues


def main() -> None:
    args = parse_args()
    input_path = Path(args.input)
    output_path = Path(args.output)

    print("=" * 75)
    print("  SENTIMETA ASSISTANT — GEMINI LLM-AS-A-JUDGE (MULTI-TURN EVALUATION)")
    print("=" * 75)
    print(f"[*] Input File   : {input_path.resolve()}")
    print(f"[*] Output File  : {output_path.resolve()}")

    all_dialogues = load_input_dialogues(input_path)

    try:
        client = GeminiJudgeClient(model_name=args.model or None)
        print(f"[*] Gemini Model : {client.model_name}")
    except Exception as exc:
        print(f"[ERROR] Failed to initialize Gemini client: {exc}")
        sys.exit(1)

    filtered_dialogues = filter_dialogues(all_dialogues, args.category, args.limit)
    dlg_order = {d["dialogue_id"]: i for i, d in enumerate(all_dialogues)}
    stored_judgments = {} if args.no_resume else load_existing_judgments(output_path)
    if stored_judgments:
        print(f"[*] Found checkpoint with {len(stored_judgments)} previously judged dialogues.")

    print(f"[*] Executing evaluation across {len(filtered_dialogues)} dialogues...\n")

    skipped_count = 0
    judged_count = 0

    try:
        for idx, dlg in enumerate(filtered_dialogues, start=1):
            status = evaluate_single_dialogue(
                idx=idx,
                total_dialogues=len(filtered_dialogues),
                dlg=dlg,
                client=client,
                args=args,
                stored_judgments=stored_judgments,
                dlg_order=dlg_order,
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

    ordered_list = save_ordered_judgments(output_path, stored_judgments, dlg_order)
    print_summary(ordered_list, len(filtered_dialogues), judged_count, skipped_count, output_path)


if __name__ == "__main__":
    main()
