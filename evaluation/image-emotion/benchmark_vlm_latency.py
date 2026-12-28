"""
Standalone VLM Latency Benchmark (Decoupled from Accuracy Evaluation)
---------------------------------------------------------------------
Measures clean, reproducible latency for VLMAnalyzer without touching
benchmark_evaluation_results.json (678-sample accuracy evaluation).

Records per sample:
  - attempt_count       : Number of HTTP calls executed (1 = no retry)
  - status_codes        : HTTP status codes across attempts (e.g. [200] or [429, 200])
  - raw_api_latency_s   : Final successful HTTP call duration (excludes retries/backoff/image prep)
  - total_latency_s     : End-to-end duration of vlm.analyze_post()
"""

import argparse
import asyncio
import json
import logging
import random
import statistics
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("VLMLatencyBench")

BASE_DIR = Path(__file__).resolve().parent
REPO_ROOT = BASE_DIR.parent.parent
DATA_DIR = BASE_DIR / "data"
RESULTS_DIR = BASE_DIR / "results"
RESULTS_DIR.mkdir(parents=True, exist_ok=True)

GOLD_CLEAN_FILE = DATA_DIR / "benchmark_gold_clean.json"
OUT_JSON = RESULTS_DIR / "vlm_latency_benchmark.json"
OUT_MD = RESULTS_DIR / "vlm_latency_report.md"

AI_SERVICE_DIR = REPO_ROOT / "apps" / "ai-chatbot-service"
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

try:
    from dotenv import load_dotenv

    load_dotenv(BASE_DIR / ".env")
    load_dotenv(AI_SERVICE_DIR / ".env")
    load_dotenv(REPO_ROOT / ".env")
except ImportError:
    pass

from app.modules.analysis.services.ml_models.vlm.vlm_analyzer import VLMAnalyzer


def percentile(sorted_vals: List[float], p: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, int(round((p / 100.0) * (len(sorted_vals) - 1)))))
    return sorted_vals[idx]


def summarize(vals: List[float]) -> Dict[str, float]:
    if not vals:
        return {}
    s = sorted(vals)
    return {
        "count": len(s),
        "min": round(s[0], 3),
        "mean": round(statistics.mean(s), 3),
        "p50": round(statistics.median(s), 3),
        "p90": round(percentile(s, 90), 3),
        "p95": round(percentile(s, 95), 3),
        "max": round(s[-1], 3),
        "pct_le_2_5s": round(sum(1 for x in s if x <= 2.5) / len(s) * 100, 1),
    }


def resolve_image_path(sample: Dict[str, Any]) -> List[str]:
    img_rel = sample.get("image_path", "")
    if not img_rel:
        return []
    full = REPO_ROOT / img_rel.replace("\\", "/")
    if not full.exists():
        full = DATA_DIR / "images" / Path(img_rel).name
    return [str(full)] if full.exists() else []


def build_report_md(payload: Dict[str, Any]) -> str:
    s_raw_all = payload["summary"]["raw_api_all"]
    s_raw_clean = payload["summary"]["raw_api_no_retry"]
    s_total_all = payload["summary"]["total_all"]
    n_total = payload["metadata"]["completed_samples"]
    n_retried = payload["metadata"]["retried_samples"]
    n_errors = payload["metadata"]["error_samples"]

    def row(label: str, d: Dict[str, float]) -> str:
        if not d:
            return f"| {label} | 0 | - | - | - | - | - | - | - |"
        return (
            f"| {label} | {d['count']} | {d['min']:.2f}s | **{d['p50']:.2f}s** | "
            f"**{d['mean']:.2f}s** | {d['p90']:.2f}s | {d['p95']:.2f}s | "
            f"{d['max']:.2f}s | {d['pct_le_2_5s']:.1f}% |"
        )

    return f"""# Báo cáo đối chứng độ trễ VLM (tách riêng khỏi benchmark độ chính xác)

- **Thời gian chạy:** {payload['metadata']['run_at']}
- **Model:** `{payload['metadata']['model']}`
- **Cỡ mẫu:** {n_total} mẫu ngẫu nhiên (`seed={payload['metadata']['seed']}`, `delay={payload['metadata']['delay_seconds']}s`)
- **Số mẫu có retry (`429/503/...`):** {n_retried} / {n_total} ({(n_retried / n_total * 100) if n_total else 0:.1f}%)
- **Số mẫu lỗi:** {n_errors}

| Phép đo | n | Min | P50 | Mean | P90 | P95 | Max | ≤ 2,5s |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
{row("HTTP thuần (tất cả mẫu)", s_raw_all)}
{row("HTTP thuần (không retry)", s_raw_clean)}
{row("End-to-end (gồm ảnh + retry)", s_total_all)}
"""


async def main() -> None:
    parser = argparse.ArgumentParser(description="Standalone VLM latency benchmark")
    parser.add_argument("--samples", type=int, default=50, help="Number of random samples")
    parser.add_argument("--delay", type=float, default=4.5, help="Delay between requests (s)")
    parser.add_argument("--warmup", type=int, default=2, help="Warmup requests excluded from stats")
    parser.add_argument("--seed", type=int, default=42, help="Random seed")
    args = parser.parse_args()

    with open(GOLD_CLEAN_FILE, "r", encoding="utf-8") as f:
        dataset = json.load(f)

    rng = random.Random(args.seed)
    pool = list(dataset)
    rng.shuffle(pool)
    warmup_samples = pool[: args.warmup]
    test_samples = pool[args.warmup : args.warmup + args.samples]

    vlm = VLMAnalyzer()
    client = await vlm.get_client()

    # Track per-sample HTTP attempts cleanly without modifying vlm_analyzer.py
    current_attempts: List[Dict[str, Any]] = []
    orig_post = client.post

    async def instrumented_post(*p_args: Any, **p_kwargs: Any) -> Any:
        t0 = time.perf_counter()
        try:
            resp = await orig_post(*p_args, **p_kwargs)
            dt = time.perf_counter() - t0
            current_attempts.append({"status": resp.status_code, "elapsed_s": round(dt, 4)})
            return resp
        except Exception as e:
            dt = time.perf_counter() - t0
            current_attempts.append({"status": type(e).__name__, "elapsed_s": round(dt, 4)})
            raise

    client.post = instrumented_post  # type: ignore[method-assign]

    logger.info(
        "Starting VLM latency benchmark: model=%s, warmup=%d, samples=%d, delay=%.1fs",
        vlm.model_name,
        len(warmup_samples),
        len(test_samples),
        args.delay,
    )

    try:
        for i, sample in enumerate(warmup_samples, start=1):
            current_attempts.clear()
            text = sample.get("text_vi") or sample.get("text") or ""
            images = resolve_image_path(sample)
            logger.info("[Warmup %d/%d] %s", i, len(warmup_samples), sample["id"])
            try:
                await vlm.analyze_post(text_content=text, image_inputs=images)
            except Exception as e:
                logger.warning("Warmup error: %s", e)
            await asyncio.sleep(args.delay)

        records: List[Dict[str, Any]] = []
        for i, sample in enumerate(test_samples, start=1):
            current_attempts.clear()
            text = sample.get("text_vi") or sample.get("text") or ""
            images = resolve_image_path(sample)
            t_start = time.perf_counter()
            error_msg = None
            try:
                await vlm.analyze_post(text_content=text, image_inputs=images)
            except Exception as e:
                error_msg = str(e)
            total_s = round(time.perf_counter() - t_start, 4)

            attempts = list(current_attempts)
            status_codes = [a["status"] for a in attempts]
            raw_api_s = attempts[-1]["elapsed_s"] if (attempts and status_codes[-1] == 200) else None
            rec = {
                "id": sample["id"],
                "attempt_count": len(attempts),
                "status_codes": status_codes,
                "raw_api_latency_s": raw_api_s,
                "total_latency_s": total_s,
                "error": error_msg,
            }
            records.append(rec)
            logger.info(
                "[%d/%d] %s | attempts=%d | status=%s | raw=%.2fs | total=%.2fs",
                i,
                len(test_samples),
                sample["id"],
                rec["attempt_count"],
                status_codes,
                raw_api_s if raw_api_s is not None else -1.0,
                total_s,
            )
            if i < len(test_samples):
                await asyncio.sleep(args.delay)
    finally:
        await vlm.close()

    ok = [r for r in records if r["error"] is None and r["raw_api_latency_s"] is not None]
    no_retry = [r for r in ok if r["attempt_count"] == 1]

    payload = {
        "metadata": {
            "run_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "model": vlm.model_name,
            "seed": args.seed,
            "delay_seconds": args.delay,
            "warmup_samples": len(warmup_samples),
            "target_samples": len(test_samples),
            "completed_samples": len(ok),
            "retried_samples": sum(1 for r in ok if r["attempt_count"] > 1),
            "error_samples": len(records) - len(ok),
        },
        "summary": {
            "raw_api_all": summarize([r["raw_api_latency_s"] for r in ok]),
            "raw_api_no_retry": summarize([r["raw_api_latency_s"] for r in no_retry]),
            "total_all": summarize([r["total_latency_s"] for r in ok]),
        },
        "records": records,
    }

    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    md = build_report_md(payload)
    with open(OUT_MD, "w", encoding="utf-8") as f:
        f.write(md)

    print("\n" + md)
    logger.info("Saved JSON: %s", OUT_JSON)
    logger.info("Saved MD  : %s", OUT_MD)


if __name__ == "__main__":
    asyncio.run(main())
