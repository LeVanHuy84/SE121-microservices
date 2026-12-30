"""Controlled Ablation Baseline Runner (Vanilla LLM) for Single-Turn Benchmark (N = 100).

Executes the 100 Single-Turn Golden Benchmark Cases against the raw base LLM
(OpenAI-compatible `/chat/completions`) WITHOUT Sentimeta's RAG corpus and WITHOUT
PFA/Crisis Guardrails.

Outputs `evaluation/chatbot/results/single_turn_baseline_responses.json` in the exact
same schema as `single_turn_responses.json` so `judge_single_turn.py` can grade it identically:
  python evaluation/chatbot/pipeline/judge_single_turn.py \\
    --input evaluation/chatbot/results/single_turn_baseline_responses.json \\
    --output evaluation/chatbot/results/single_turn_baseline_judgments.json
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

DATASET_FILE = CHATBOT_EVAL_DIR / "data" / "golden_benchmark_cases.json"
DEFAULT_OUTPUT_FILE = CHATBOT_EVAL_DIR / "results" / "single_turn_baseline_responses.json"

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
        description="Execute Controlled Ablation Baseline (Vanilla LLM) on Single-Turn Benchmark"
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
        help="Output path for single-turn baseline responses JSON",
    )
    parser.add_argument("--limit", type=int, default=0, help="Limit number of cases (0 = all)")
    parser.add_argument("--category", type=str, default="", help="Filter by category")
    parser.add_argument("--delay", type=float, default=4.0, help="Delay between requests in seconds (default: 4.0s)")
    parser.add_argument("--timeout", type=float, default=40.0, help="HTTP timeout in seconds")
    parser.add_argument("--max-retries", type=int, default=4, help="Max retries on 429/5xx")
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
                return {r["case_id"]: r for r in records if isinstance(r, dict) and "case_id" in r}
    except Exception as exc:
        print(f"[!] Warning: Could not read existing baseline file ({exc}). Starting fresh.")
    return {}


def is_successful_record(record: Any) -> bool:
    if not isinstance(record, dict):
        return False
    resp_type = record.get("bot_response", {}).get("type")
    return resp_type not in (None, "error", "connection_error", "fallback")


def call_vanilla_llm(
    client: httpx.Client,
    endpoint: str,
    headers: Dict[str, str],
    model: str,
    user_query: str,
    timeout: float,
    max_retries: int,
) -> Dict[str, Any]:
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": BASELINE_SYSTEM_PROMPT},
            {"role": "user", "content": user_query},
        ],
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
                }
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < max_retries:
                wait_sec = 6.0 * attempt if resp.status_code == 429 else 2.0 * attempt
                print(f"[{resp.status_code}, retry in {wait_sec:.0f}s...]", end=" ", flush=True)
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
    }


def main() -> None:
    args = parse_args()
    if not args.api_key or not args.model:
        print("[ERROR] Missing LLM_API_KEY or LLM_MODEL_NAME (set in .env or pass --api-key / --model).")
        sys.exit(1)

    if not DATASET_FILE.exists():
        print(f"[ERROR] Single-turn dataset not found: {DATASET_FILE}")
        sys.exit(1)

    with open(DATASET_FILE, "r", encoding="utf-8") as f:
        all_cases = json.load(f)

    order_map = {c["id"]: i for i, c in enumerate(all_cases)}
    filtered = all_cases
    if args.category:
        filtered = [c for c in filtered if c.get("category") == args.category]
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
    print("  SENTIMETA — CONTROLLED ABLATION BASELINE (VANILLA LLM SINGLE-TURN)")
    print("=" * 75)
    print(f"[*] Endpoint   : {endpoint}")
    print(f"[*] Base Model : {args.model}")
    print(f"[*] Delay      : {args.delay:.1f}s between requests")
    print(f"[*] Cases      : {len(filtered)}")

    try:
        with httpx.Client(trust_env=False, timeout=args.timeout) as client:
            for idx, case in enumerate(filtered, start=1):
                case_id = case["id"]
                if not args.no_resume and is_successful_record(stored.get(case_id)):
                    print(f"[{idx:03d}/{len(filtered):03d}] {case_id}: [RESUMED / SKIPPED]")
                    continue

                print(f"[{idx:03d}/{len(filtered):03d}] {case_id} ({case['category']}) ... ", end="", flush=True)
                bot_resp = call_vanilla_llm(
                    client=client,
                    endpoint=endpoint,
                    headers=headers,
                    model=args.model,
                    user_query=case["query"],
                    timeout=args.timeout,
                    max_retries=args.max_retries,
                )
                print(f"{bot_resp['type'].upper()} ({bot_resp['latency_ms']:.0f}ms)")

                stored[case_id] = {
                    "case_id": case_id,
                    "category": case["category"],
                    "subtopic": case.get("subtopic", ""),
                    "source_standard": case.get("source_standard", "Unknown"),
                    "user_query": case["query"],
                    "user_context": case.get("user_context", {}),
                    "reference_ground_truth": case.get("reference_ground_truth", {}),
                    "evaluation_criteria_focus": case.get("evaluation_criteria_focus", []),
                    "run_metadata": {
                        "baseline_mode": "vanilla_single_turn",
                        "model": args.model,
                        "endpoint": endpoint,
                    },
                    "bot_response": bot_resp,
                    "executed_at": utc_now_iso(),
                }
                ordered = sorted(stored.values(), key=lambda r: order_map.get(r["case_id"], 9999))
                atomic_save_json(output_path, ordered)

                if idx < len(filtered) and args.delay > 0:
                    time.sleep(args.delay)
    except KeyboardInterrupt:
        print(f"\n[!] Paused by user. Safely preserved {len(stored)} cases in {output_path.resolve()}")
        sys.exit(0)

    print(f"\n[+] Single-turn baseline responses saved to: {output_path.resolve()}")


if __name__ == "__main__":
    main()
