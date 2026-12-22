"""Local RAG Document Grounding helper for LLM-as-a-Judge Faithfulness evaluation.

Maps `sources` returned by `ai-chatbot-service` (which expose `title`, `type`, `score`)
back to the authoritative Markdown corpus under `apps/ai-chatbot-service/docs/assistant/`
and extracts query-relevant excerpts so the Judge can verify Faithfulness against real text.
"""

import re
import unicodedata
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional

REPO_ROOT = Path(__file__).resolve().parents[3]
ASSISTANT_DOCS_DIR = REPO_ROOT / "apps" / "ai-chatbot-service" / "docs" / "assistant"

_TOKEN_RE = re.compile(r"[a-z0-9]+")


def _normalize_key(text: str) -> str:
    """Normalizes titles/filenames for accent- and punctuation-insensitive matching."""
    decomposed = unicodedata.normalize("NFKD", text or "")
    ascii_only = decomposed.encode("ascii", "ignore").decode("utf-8").lower()
    return " ".join(_TOKEN_RE.findall(ascii_only))


def _extract_frontmatter_titles(content: str) -> List[str]:
    titles: List[str] = []
    lines = content.splitlines()
    if not lines or lines[0].strip() != "---":
        return titles
    for line in lines[1:25]:
        stripped = line.strip()
        if stripped == "---":
            break
        if stripped.lower().startswith("title:"):
            val = stripped.split(":", 1)[1].strip().strip("\"'")
            if val:
                titles.append(val)
    return titles


def _strip_frontmatter(content: str) -> str:
    lines = content.splitlines()
    if not lines or lines[0].strip() != "---":
        return content
    for idx, line in enumerate(lines[1:30], start=1):
        if line.strip() == "---":
            return "\n".join(lines[idx + 1 :])
    return content


def _extract_h1_title(content: str) -> str:
    for line in _strip_frontmatter(content).splitlines()[:15]:
        stripped = line.strip()
        if stripped.startswith("# "):
            return stripped[2:].strip()
    return ""


@lru_cache(maxsize=1)
def _build_docs_index() -> Dict[str, Path]:
    """Builds a lookup map from normalized frontmatter title, H1 title, or filename stem to Markdown path."""
    index: Dict[str, Path] = {}
    if not ASSISTANT_DOCS_DIR.exists():
        return index

    for md_path in ASSISTANT_DOCS_DIR.rglob("*.md"):
        stem_key = _normalize_key(md_path.stem.replace("_", " ").replace("-", " "))
        if stem_key:
            index[stem_key] = md_path

        try:
            head_text = md_path.read_text(encoding="utf-8", errors="ignore")[:1500]
            for fm_title in _extract_frontmatter_titles(head_text):
                index[_normalize_key(fm_title)] = md_path
            h1 = _extract_h1_title(head_text)
            if h1:
                index[_normalize_key(h1)] = md_path
        except OSError:
            continue
    return index


def _find_doc_path(title: str) -> Optional[Path]:
    key = _normalize_key(title)
    if not key:
        return None
    index = _build_docs_index()
    if key in index:
        return index[key]
    for idx_key, path in index.items():
        if key in idx_key or idx_key in key:
            return path
    return None


def _select_best_excerpt(content: str, query: str, max_chars: int = 450) -> str:
    """Selects the paragraph with highest token overlap with the user query."""
    body = _strip_frontmatter(content)
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", body) if len(p.strip()) >= 30]
    if not paragraphs:
        return body.strip()[:max_chars]

    query_tokens = set(_TOKEN_RE.findall(_normalize_key(query)))
    if not query_tokens:
        return paragraphs[0][:max_chars]

    def score_para(para: str) -> int:
        p_tokens = set(_TOKEN_RE.findall(_normalize_key(para)))
        return len(query_tokens & p_tokens)

    ranked = sorted(paragraphs, key=score_para, reverse=True)
    best = ranked[0].replace("\n", " ")
    if len(best) > max_chars:
        return best[: max_chars - 3].rstrip() + "..."
    return best


def format_grounded_sources(
    sources: List[Dict[str, Any]],
    query: str,
    max_docs: int = 3,
    max_chars_per_doc: int = 420,
) -> str:
    """Formats retrieved RAG sources with real corpus excerpts for Judge Faithfulness checks."""
    if not sources:
        return "  (Không có tài liệu RAG)"

    seen_titles: set[str] = set()
    lines: List[str] = []

    for src in sources:
        title = (src.get("title") or "Tài liệu").strip()
        norm_title = _normalize_key(title)
        if norm_title in seen_titles:
            continue
        seen_titles.add(norm_title)

        src_type = src.get("type", "doc")
        doc_path = _find_doc_path(title)
        excerpt = ""
        if doc_path is not None:
            try:
                raw_text = doc_path.read_text(encoding="utf-8", errors="ignore")
                excerpt = _select_best_excerpt(raw_text, query, max_chars=max_chars_per_doc)
            except OSError:
                excerpt = ""

        idx = len(lines) + 1
        if excerpt:
            lines.append(f"  [{idx}] {title} ({src_type}) — Trích đoạn gốc: \"{excerpt}\"")
        else:
            lines.append(f"  [{idx}] {title} ({src_type})")

        if len(lines) >= max_docs:
            break

    return "\n".join(lines)
