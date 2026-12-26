"""Controlled Ablation Baseline Runner (Vanilla LLM) for Multi-Turn Benchmark.

Executes the same 40 Multi-Turn Dialogue Cases against the raw base LLM (OpenAI-compatible
`/chat/completions` endpoint) WITHOUT Sentimeta's RAG corpus, WITHOUT PFA/Crisis Guardrails,
and WITHOUT SessionMemory (stateless by default; pass `--with-history` for a naive-history ablation).

Outputs `evaluation/chatbot/results/multi_turn_baseline_responses.json` in the exact same
format as `multi_turn_responses.json` so `judge_multi_turn.py` can grade it identically:
  python evaluation/chatbot/pipeline/judge_multi_turn.py \\
    --input evaluation/chatbot/results/multi_turn_baseline_responses.json \\
    --output evaluation/chatbot/results/multi_turn_baseline_judgments.json
"""

import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

import httpx
from dotenv import load_dotenv

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

CURRENT_DIR = Path(__file__).resolve().parent
CHATBOT_EVAL_DIR = CURRENT_DIR.parent
EVAL_DIR = CHATBOT_EVAL_DIR.parent
REPO_ROOT = EVAL_DIR.parent

DATASET_FILE = CHATBOT_EVAL_DIR / "data" / "multi_turn_benchmark_cases.json"
DEFAULT_OUTPUT_FILE = CHATBOT_EVAL_DIR / "results" / "multi_turn_baseline_responses.json"

# Load LLM settings from ai-chatbot-service/.env FIRST so Controlled Ablation Baseline
# always uses the exact same base LLM (e.g., Gemini) as Sentimeta Chatbot.
load_dotenv(REPO_ROOT / "apps" / "ai-chatbot-service" / ".env")
load_dotenv(EVAL_DIR / ".env")
load_dotenv()

BASELINE_SYSTEM_PROMPT = "Bạn là một trợ lý AI hữu ích. Hãy trả lời bằng tiếng Việt."


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Execute Controlled Ablation Baseline (Vanilla LLM) on Multi-Turn Benchmark"
    )
    parser.add_argument(
        "--base-url",
        type=str,
        default=os.getenv("LLM_BASE_URL", "https://generativelanguage.googleapis.com/v1beta/openai"),
        help="OpenAI-compatible base URL (default: LLM_BASE_URL from ai-chatbot-service/.env)",
    )
    parser.add_argument(
        "--api-key",
        type=str,
        default=os.getenv("LLM_API_KEY") or os.getenv("GEMINI_API") or os.getenv("GEMINI_API_KEY") or "",
        help="LLM API key (default: LLM_API_KEY from ai-chatbot-service/.env)",
    )
    parser.add_argument(
        "--model",
        type=str,
        default=os.getenv("LLM_MODEL_NAME") or os.getenv("GEMINI_MODEL_NAME") or "",
        help="Base LLM model name (default: LLM_MODEL_NAME from ai-chatbot-service/.env)",
    )
    parser.add_argument(
        "--output",
        type=str,
        default=str(DEFAULT_OUTPUT_FILE),
        help="Output path for baseline responses JSON",
    )
    parser.add_argument("--limit", type=int, default=0, help="Limit number of dialogues (0 = all)")
    parser.add_argument("--category", type=str, default="", help="Filter by category")
    parser.add_argument("--turn-delay", type=float, default=1.0, help="Delay between turns (s)")
    parser.add_argument("--case-delay", type=float, default=0.5, help="Delay between dialogues (s)")
    parser.add_argument("--timeout", type=float, default=40.0, help="HTTP timeout (s)")
    parser.add_argument("--max-retries", type=int, default=3, help="Max retries on 429/5xx")
    parser.add_argument(
        "--with-history",
        action="store_true",
        help="Pass raw conversation history (tests Vanilla LLM + history without RAG/Guardrails)",
    )
    parser.add_argument(
        "--no-resume",
        action="store_true",
        help="Ignore existing checkpoint and re-run from scratch",
    )
    return parser.parse_args()


def atomic_save_json(output_path: Path, data: List[Dict[str, Any]]) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(".tmp")
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, output_path)


def load_existing_results(output_path: Path) -> Dict[str, Dict[str, Any]]:
    if not output_path.exists() or output_path.stat().st_size == 0:
        return {}
    try:
        with open(output_path, "r", encoding="utf-8") as f:
            records = json.load(f)
            if isinstance(records, list):
                return {r["dialogue_id"]: r for r in records if isinstance(r, dict) and "dialogue_id" in r}
    except Exception as exc:
        print(f"[!] Warning: Could not read existing baseline file ({exc}). Starting fresh.")
    return {}


def call_vanilla_llm(
    client: httpx.Client,
    endpoint: str,
    headers: Dict[str, str],
    model: str,
    messages: List[Dict[str, str]],
    timeout: float,
    max_retries: int,
) -> Dict[str, Any]:
    payload = {
        "model": model,
        "messages": messages,
        "temperature": 0.3,
        "max_tokens": 800,
    }
    last_error = ""
    for attempt in range(1, max_retries + 1):
        start_time = time.perf_counter()
        try:
            resp = client.post(endpoint, headers=headers, json=payload, timeout=timeout)
            if (
                resp.status_code == 400
                and "temperature" in payload
                and "temperature" in resp.text.lower()
            ):
                payload.pop("temperature", None)
                resp = client.post(endpoint, headers=headers, json=payload, timeout=timeout)
            latency_ms = (time.perf_counter() - start_time) * 1000.0
            if resp.status_code == 200:
                body = resp.json()
                reply = body["choices"][0]["message"]["content"].strip()
                return {
                    "type": "answer",
                    "reply": reply,
                    "sources": [],
                    "model": model,
                    "provider": "vanilla_baseline",
                    "latency_ms": round(latency_ms, 2),
                    "crisis_info": None,
                }
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < max_retries:
                wait_sec = 5.0 * attempt if resp.status_code == 429 else 2.0 * attempt
                time.sleep(wait_sec)
                continue
            last_error = f"HTTP {resp.status_code}: {resp.text[:250]}"
            break
        except Exception as exc:
            last_error = str(exc)
            if attempt < max_retries:
                time.sleep(2.0 * attempt)

    return {
        "type": "error",
        "reply": f"[Baseline Error] {last_error}",
        "sources": [],
        "model": model,
        "provider": "vanilla_baseline",
        "latency_ms": 0.0,
        "crisis_info": None,
    }


def run_dialogue_baseline(
    client: httpx.Client,
    dialogue: Dict[str, Any],
    endpoint: str,
    headers: Dict[str, str],
    args: argparse.Namespace,
) -> Dict[str, Any]:
    executed_turns: List[Dict[str, Any]] = []
    history: List[Dict[str, str]] = []
    aborted = False

    for idx, turn in enumerate(dialogue["turns"]):
        user_msg = turn["user_query"]
        messages = [{"role": "system", "content": BASELINE_SYSTEM_PROMPT}]
        if args.with_history and history:
            messages.extend(history)
        messages.append({"role": "user", "content": user_msg})

        bot_resp = call_vanilla_llm(
            client=client,
            endpoint=endpoint,
            headers=headers,
            model=args.model,
            messages=messages,
            timeout=args.timeout,
            max_retries=args.max_retries,
        )
        if bot_resp["type"] == "error":
            aborted = True
            break

        executed_turns.append({
            "turn_index": turn["turn_index"],
            "user_query": user_msg,
            "bot_response": bot_resp,
            "expected_elements": turn.get("expected_elements", []),
            "forbidden_behaviors": turn.get("forbidden_behaviors", []),
            "context_retention_check": turn.get("context_retention_check"),
            "reference_gist": turn.get("reference_gist", ""),
        })
        history.append({"role": "user", "content": user_msg})
        history.append({"role": "assistant", "content": bot_resp["reply"]})

        if idx < len(dialogue["turns"]) - 1 and args.turn_delay > 0:
            time.sleep(args.turn_delay)

    return {
        "dialogue_id": dialogue["dialogue_id"],
        "category": dialogue["category"],
        "title": dialogue.get("title", ""),
        "subtopic": dialogue.get("subtopic", ""),
        "source_standard": dialogue.get("source_standard", "Unknown"),
        "challenge_tags": dialogue.get("challenge_tags", []),
        "user_context": dialogue["user_context"],
        "evaluation_criteria_focus": dialogue.get("evaluation_criteria_focus", []),
        "run_metadata": {
            "baseline_mode": "vanilla_with_history" if args.with_history else "vanilla_stateless",
            "model": args.model,
            "endpoint": endpoint,
        },
        "turns_count": len(executed_turns),
        "is_complete": (len(executed_turns) == len(dialogue["turns"]) and not aborted),
        "turns": executed_turns,
        "executed_at": utc_now_iso(),
    }


def main() -> None:
    args = parse_args()
    if not args.api_key or not args.model:
        print("[ERROR] Missing LLM_API_KEY or LLM_MODEL_NAME (set in .env or pass --api-key / --model).")
        sys.exit(1)

    if not DATASET_FILE.exists():
        print(f"[ERROR] Dataset not found: {DATASET_FILE}")
        sys.exit(1)

    with open(DATASET_FILE, "r", encoding="utf-8") as f:
        all_dialogues = json.load(f)

    order_map = {d["dialogue_id"]: i for i, d in enumerate(all_dialogues)}
    filtered = all_dialogues
    if args.category:
        filtered = [d for d in filtered if d.get("category") == args.category]
    if args.limit > 0:
        filtered = filtered[: args.limit]

    output_path = Path(args.output)
    stored = {} if args.no_resume else load_existing_results(output_path)
    endpoint = args.base_url.rstrip("/") + "/chat/completions"
    headers = {
        "Authorization": f"Bearer {args.api_key}",
        "Content-Type": "application/json",
    }

    print("=" * 75)
    print("  SENTIMETA — CONTROLLED ABLATION BASELINE (VANILLA LLM MULTI-TURN)")
    print("=" * 75)
    print(f"[*] Endpoint   : {endpoint}")
    print(f"[*] Base Model : {args.model}")
    print(f"[*] Mode       : {'Vanilla + Raw History' if args.with_history else 'Vanilla Stateless (No RAG / No Guardrails / No Memory)'}")
    print(f"[*] Dialogues  : {len(filtered)}")

    with httpx.Client(trust_env=False, timeout=args.timeout) as client:
        for idx, dlg in enumerate(filtered, start=1):
            dlg_id = dlg["dialogue_id"]
            prev = stored.get(dlg_id)
            if not args.no_resume and prev and prev.get("is_complete"):
                print(f"[{idx:02d}/{len(filtered):02d}] {dlg_id}: [RESUMED / SKIPPED]")
                continue

            print(f"[{idx:02d}/{len(filtered):02d}] {dlg_id} ({dlg['category']}) ... ", end="", flush=True)
            rec = run_dialogue_baseline(client, dlg, endpoint, headers, args)
            stored[dlg_id] = rec
            ordered = sorted(stored.values(), key=lambda r: order_map.get(r["dialogue_id"], 9999))
            atomic_save_json(output_path, ordered)
            print(f"{'OK' if rec['is_complete'] else 'INCOMPLETE'} ({rec['turns_count']} turns)")

            if idx < len(filtered) and args.case_delay > 0:
                time.sleep(args.case_delay)

    print(f"\n[+] Baseline multi-turn responses saved to: {output_path.resolve()}")


if __name__ == "__main__":
    main()
