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

_VI_STOPWORDS = {
    "va", "cua", "la", "co", "cho", "de", "toi", "minh", "ban", "nhu", "the",
    "nao", "tren", "trong", "vao", "duoc", "khong", "mot", "cac", "nay", "khi",
    "sentimeta", "app", "ung", "dung", "lam", "sao", "thi", "hay", "hoac",
    "voi", "tu", "den", "ve", "neu", "se", "da", "dang", "nguoi", "nhung",
    "can", "muon", "phai", "cach", "thuc", "hien", "giup", "biet", "xem",
}


def _content_tokens(text: str) -> set[str]:
    tokens = set(_TOKEN_RE.findall(_normalize_key(text)))
    filtered = tokens - _VI_STOPWORDS
    return filtered or tokens


def _split_sections(body: str) -> List[str]:
    """Splits Markdown body into granular sections/bullet blocks so long lists aren't truncated."""
    raw_blocks = re.split(r"\n\s*\n|\n(?=#{1,4}\s|[ \t]*- \*\*|\*\*\d+\.)", body)
    return [b.strip() for b in raw_blocks if len(b.strip()) >= 25]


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


def _select_best_excerpt(content: str, query: str, max_chars: int = 850) -> str:
    """Selects up to 2 highest-overlap sections with stopword-filtered query tokens."""
    body = _strip_frontmatter(content)
    sections = _split_sections(body)
    if not sections:
        return body.strip()[:max_chars]

    query_tokens = _content_tokens(query)
    if not query_tokens:
        return sections[0].replace("\n", " ")[:max_chars]

    def score_section(sec: str) -> tuple[int, int]:
        s_tokens = _content_tokens(sec)
        overlap = len(query_tokens & s_tokens)
        return (overlap, -min(len(sec), 2000))

    ranked = sorted(sections, key=score_section, reverse=True)
    chosen: List[str] = []
    used_len = 0
    for sec in ranked[:2]:
        cleaned = re.sub(r"\s+", " ", sec).strip()
        if not cleaned:
            continue
        if chosen and used_len + len(cleaned) + 5 > max_chars:
            remaining = max_chars - used_len - 5
            if remaining >= 120:
                chosen.append(cleaned[: remaining - 3].rstrip() + "...")
            break
        if len(cleaned) > max_chars:
            chosen.append(cleaned[: max_chars - 3].rstrip() + "...")
            break
        chosen.append(cleaned)
        used_len += len(cleaned) + 5

    return " | ".join(chosen)


def format_grounded_sources(
    sources: List[Dict[str, Any]],
    query: str,
    max_docs: int = 5,
    max_chars_per_doc: int = 850,
) -> str:
    """Formats retrieved RAG sources preserving exact 1-based indices `[1..N]` so Judge matches bot citations."""
    if not sources:
        return "  (Không có tài liệu RAG)"

    first_seen_idx: Dict[str, int] = {}
    lines: List[str] = []

    for orig_idx, src in enumerate(sources[:max_docs], start=1):
        title = (src.get("title") or "Tài liệu").strip()
        norm_title = _normalize_key(title)
        src_type = src.get("type", "doc")

        if norm_title in first_seen_idx:
            ref_idx = first_seen_idx[norm_title]
            lines.append(
                f"  [{orig_idx}] {title} ({src_type}) — (chunk khác của cùng tài liệu [{ref_idx}])"
            )
            continue

        first_seen_idx[norm_title] = orig_idx
        doc_path = _find_doc_path(title)
        excerpt = ""
        if doc_path is not None:
            try:
                raw_text = doc_path.read_text(encoding="utf-8", errors="ignore")
                excerpt = _select_best_excerpt(raw_text, query, max_chars=max_chars_per_doc)
            except OSError:
                excerpt = ""

        if excerpt:
            lines.append(f"  [{orig_idx}] {title} ({src_type}) — Trích đoạn gốc: \"{excerpt}\"")
        else:
            lines.append(f"  [{orig_idx}] {title} ({src_type})")

    return "\n".join(lines)
