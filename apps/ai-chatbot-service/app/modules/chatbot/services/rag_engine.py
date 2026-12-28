from __future__ import annotations

import asyncio
import hashlib
import logging
import re
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from elasticsearch import AsyncElasticsearch
from langchain_text_splitters import (
    MarkdownHeaderTextSplitter,
    RecursiveCharacterTextSplitter,
)

from app.core.settings import settings
from app.modules.chatbot.schemas import AssistantContextItem
from app.modules.chatbot.services.embedding import embedding_service
from app.utils.text_normalizer import normalize_query_text

logger = logging.getLogger("uvicorn.error")


def _trim_memory():
    import gc

    gc.collect()
    try:
        import ctypes

        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except Exception:
        pass


@dataclass(frozen=True)
class RagDocumentChunk:
    id: str
    doc_id: str
    chunk_index: int
    title: str
    section: str
    lang: str
    updated_at: str
    visibility: str
    version: str
    type: str
    text: str
    source_path: str
    topic: str | None = None
    tier: str | None = None


class RagDocumentService:
    def __init__(self, es: AsyncElasticsearch | None = None):
        self._es = es
        self._index_exists_cache: bool | None = None
        self._index_exists_cache_expires_at: float = 0.0

    async def index_assistant_docs(
        self,
        force_reindex: bool = False,
        file_filters: list[str] | None = None,
    ) -> dict[str, int]:
        chunks, manifest_signature = self._load_markdown_chunks_with_signature()
        if not chunks:
            return {"documents": 0, "chunks": 0}

        normalized_filters = [
            f.strip().replace("\\", "/").lower()
            for f in (file_filters or [])
            if f and f.strip()
        ]
        is_partial = bool(normalized_filters)

        if (
            not is_partial
            and not force_reindex
            and await self._is_index_signature_unchanged(manifest_signature)
        ):
            logger.info("RAG index skipped: assistant docs signature unchanged")
            return {"documents": len({chunk.doc_id for chunk in chunks}), "chunks": 0}

        if is_partial:
            chunks = [
                c
                for c in chunks
                if any(
                    c.source_path.replace("\\", "/").lower().endswith(flt)
                    or c.doc_id.lower() == flt.removesuffix(".md")
                    for flt in normalized_filters
                )
            ]
            if not chunks:
                logger.warning(
                    "[RAG Index] No chunks matched --files filter: %s",
                    normalized_filters,
                )
                return {"documents": 0, "chunks": 0}

        # Probe embedding dimension using sample query
        sample_emb = await embedding_service.encode_query_async("dimension_probe")
        if not sample_emb:
            return {"documents": 0, "chunks": 0}
        await self._ensure_index(len(sample_emb))

        if is_partial:
            target_doc_ids = sorted({chunk.doc_id for chunk in chunks})
            await self.es.delete_by_query(
                index=settings.RAG_INDEX_NAME,
                query={"terms": {"docId": target_doc_ids}},
                conflicts="proceed",
            )
            logger.info(
                "[RAG Index] Partial reindex for %d doc(s): %s (%d chunks)",
                len(target_doc_ids),
                target_doc_ids,
                len(chunks),
            )

        batch_size = 512
        total_chunks = len(chunks)
        total_batches = (total_chunks + batch_size - 1) // batch_size
        indexed_count = 0
        all_batches_clean = True
        started_at = time.perf_counter()

        logger.info(
            "[RAG Index] Starting indexing: %d documents, %d chunks (%d batches of %d)",
            len({chunk.doc_id for chunk in chunks}),
            total_chunks,
            total_batches,
            batch_size,
        )

        for batch_idx, i in enumerate(range(0, total_chunks, batch_size), start=1):
            batch_start = time.perf_counter()
            chunk_batch = chunks[i : i + batch_size]
            batch_embeddings = await embedding_service.encode_documents_async(
                [c.text for c in chunk_batch]
            )
            if not batch_embeddings:
                continue

            operations: list[dict[str, Any]] = []
            for chunk, embedding in zip(chunk_batch, batch_embeddings, strict=False):
                operations.append(
                    {"index": {"_index": settings.RAG_INDEX_NAME, "_id": chunk.id}}
                )
                operations.append(
                    {
                        "docId": chunk.doc_id,
                        "chunkIndex": chunk.chunk_index,
                        "title": chunk.title,
                        "section": chunk.section,
                        "lang": chunk.lang,
                        "updatedAt": chunk.updated_at,
                        "visibility": chunk.visibility,
                        "version": chunk.version,
                        "type": chunk.type,
                        "text": chunk.text,
                        "sourcePath": chunk.source_path,
                        "topic": chunk.topic,
                        "tier": chunk.tier,
                        "manifestSignature": manifest_signature,
                        "embedding": embedding,
                    }
                )

            bulk_resp = await self.es.bulk(operations=operations, refresh=False)
            if bulk_resp.get("errors"):
                all_batches_clean = False
            indexed_count += len(chunk_batch)
            pct = (indexed_count / total_chunks) * 100.0
            logger.info(
                "[RAG Index] Batch %d/%d done: %d/%d chunks (%.1f%%) in %.1fs (total %.1fs)",
                batch_idx,
                total_batches,
                indexed_count,
                total_chunks,
                pct,
                time.perf_counter() - batch_start,
                time.perf_counter() - started_at,
            )
            del operations
            del batch_embeddings

        if not is_partial and all_batches_clean and indexed_count > 0:
            await self.es.delete_by_query(
                index=settings.RAG_INDEX_NAME,
                query={
                    "bool": {
                        "must_not": [
                            {"term": {"manifestSignature": manifest_signature}}
                        ]
                    }
                },
                conflicts="proceed",
            )

        await self.es.indices.refresh(index=settings.RAG_INDEX_NAME)
        self._write_index_signature(manifest_signature)
        _trim_memory()
        return {
            "documents": len({chunk.doc_id for chunk in chunks}),
            "chunks": indexed_count,
        }

    async def search_assistant_docs(
        self,
        dense_query: str,
        top_k: int | None = None,
        *,
        bm25_query: str | None = None,
        allowed_tiers: tuple[str, ...] | None = None,
    ) -> list[AssistantContextItem]:
        normalized_dense_query = normalize_query_text(dense_query)
        if not normalized_dense_query or not await self._index_exists_cached():
            return []

        query_embedding = await embedding_service.encode_query_async(
            normalized_dense_query
        )
        if not query_embedding:
            return []

        normalized_bm25_query = (
            normalize_query_text(bm25_query) if bm25_query else normalized_dense_query
        ) or normalized_dense_query

        resolved_top_k = top_k or settings.RAG_DOC_TOP_K
        candidate_size = max(
            resolved_top_k * settings.RAG_HYBRID_CANDIDATE_MULTIPLIER,
            resolved_top_k,
        )
        visibility = settings.RAG_DOC_SEARCH_VISIBILITY

        vector_hits, bm25_hits = await asyncio.gather(
            self._search_vector(
                normalized_dense_query,
                query_embedding,
                candidate_size,
                visibility,
                allowed_tiers=allowed_tiers,
            ),
            self._search_bm25(
                normalized_bm25_query,
                candidate_size,
                visibility,
                allowed_tiers=allowed_tiers,
            ),
        )
        hybrid_candidates = self._rrf_merge([vector_hits, bm25_hits])

        per_doc_limit = settings.RAG_DOC_MAX_CHUNKS_PER_DOC
        contexts: list[AssistantContextItem] = []
        chunk_count_by_doc: dict[str, int] = {}
        for hit in hybrid_candidates:
            source = hit.get("_source") or {}
            doc_id = str(source.get("docId") or "")
            if not doc_id:
                continue
            used_chunks = chunk_count_by_doc.get(doc_id, 0)
            if used_chunks >= per_doc_limit:
                continue

            chunk_id = str(hit.get("_id") or "")
            if not chunk_id:
                continue

            contexts.append(
                AssistantContextItem(
                    type=str(source.get("type") or "help_doc"),
                    id=chunk_id,
                    title=source.get("title"),
                    content=str(source.get("text") or ""),
                    score=float(hit.get("_hybrid_score") or hit.get("_score") or 0),
                    source="assistant_docs",
                    metadata={
                        "docId": doc_id,
                        "section": source.get("section"),
                        "lang": source.get("lang"),
                        "updatedAt": source.get("updatedAt"),
                        "visibility": source.get("visibility"),
                        "version": source.get("version"),
                        "sourcePath": source.get("sourcePath"),
                        "topic": source.get("topic"),
                        "tier": source.get("tier"),
                    },
                )
            )
            chunk_count_by_doc[doc_id] = used_chunks + 1
            if len(contexts) >= resolved_top_k:
                break
        return contexts

    async def warm_up_async(self):
        if not settings.RAG_DOCS_ENABLED:
            return
        try:
            # Auto-index assistant docs on startup if signature changed or not indexed yet
            logger.info("Auto-indexing assistant documents on startup...")
            await self.index_assistant_docs(force_reindex=False)

            await self._index_exists_cached(force_refresh=True)
            await embedding_service.encode_query_async("Tro ly Sentimeta")
            logger.info("Assistant docs RAG warmup completed")
        except Exception as exc:
            logger.warning("Assistant docs RAG warmup skipped: %s", exc)
        finally:
            _trim_memory()

    async def close(self):
        if self._es is not None:
            try:
                await self._es.close()
            except Exception:
                pass
            finally:
                self._es = None

    def warm_up(self):
        asyncio.run(self.warm_up_async())

    @property
    def es(self) -> AsyncElasticsearch:
        if self._es is None:
            self._es = AsyncElasticsearch(settings.ES_NODE)
        return self._es

    async def _ensure_index(self, dimensions: int):
        if await self._index_exists_cached():
            try:
                await self.es.indices.put_mapping(
                    index=settings.RAG_INDEX_NAME,
                    properties={
                        "manifestSignature": {"type": "keyword"},
                        "tier": {"type": "keyword"},
                    },
                )
            except Exception as exc:
                logger.warning(
                    "Failed to put manifestSignature/tier mapping on existing RAG index: %s",
                    exc,
                )
            return
        await self.es.indices.create(
            index=settings.RAG_INDEX_NAME,
            mappings={
                "properties": {
                    "docId": {"type": "keyword"},
                    "chunkIndex": {"type": "integer"},
                    "title": {"type": "text"},
                    "section": {"type": "text"},
                    "lang": {"type": "keyword"},
                    "updatedAt": {"type": "keyword"},
                    "visibility": {"type": "keyword"},
                    "version": {"type": "keyword"},
                    "type": {"type": "keyword"},
                    "text": {"type": "text"},
                    "sourcePath": {"type": "keyword"},
                    "topic": {"type": "keyword"},
                    "tier": {"type": "keyword"},
                    "manifestSignature": {"type": "keyword"},
                    "embedding": {
                        "type": "dense_vector",
                        "dims": dimensions,
                        "index": True,
                        "similarity": "cosine",
                    },
                }
            },
        )
        self._index_exists_cache = True
        self._index_exists_cache_expires_at = time.time() + 60

    @staticmethod
    def _build_es_filters(
        visibility: str, allowed_tiers: tuple[str, ...] | None = None
    ) -> list[dict[str, Any]]:
        from app.modules.chatbot.services.assistant_support.turn_mode import (
            is_mental_health_only_tiers,
            is_system_guide_only_tiers,
        )

        filters: list[dict[str, Any]] = [{"term": {"visibility": visibility}}]
        if is_system_guide_only_tiers(allowed_tiers):
            filters.append({"term": {"tier": "system_guide"}})
        elif is_mental_health_only_tiers(allowed_tiers):
            filters.append(
                {"bool": {"must_not": [{"term": {"tier": "system_guide"}}]}}
            )
        return filters

    async def _search_vector(
        self,
        normalized_query: str,
        query_embedding: list[float],
        candidate_size: int,
        visibility: str,
        *,
        allowed_tiers: tuple[str, ...] | None = None,
    ) -> list[dict[str, Any]]:
        del normalized_query
        es_filters = self._build_es_filters(visibility, allowed_tiers)
        knn_filter: dict[str, Any] = (
            es_filters[0] if len(es_filters) == 1 else {"bool": {"filter": es_filters}}
        )
        result = await self.es.search(
            index=settings.RAG_INDEX_NAME,
            size=candidate_size,
            knn={
                "field": "embedding",
                "query_vector": query_embedding,
                "k": candidate_size,
                "num_candidates": max(50, candidate_size * 5),
                "filter": knn_filter,
            },
            source=[
                "docId",
                "chunkIndex",
                "title",
                "section",
                "lang",
                "updatedAt",
                "visibility",
                "version",
                "type",
                "text",
                "sourcePath",
                "topic",
                "tier",
            ],
        )
        return result.get("hits", {}).get("hits", [])

    async def _search_bm25(
        self,
        normalized_query: str,
        candidate_size: int,
        visibility: str,
        *,
        allowed_tiers: tuple[str, ...] | None = None,
    ) -> list[dict[str, Any]]:
        es_filters = self._build_es_filters(visibility, allowed_tiers)
        result = await self.es.search(
            index=settings.RAG_INDEX_NAME,
            size=candidate_size,
            query={
                "bool": {
                    "must": [
                        {
                            "multi_match": {
                                "query": normalized_query,
                                "fields": ["title^1.5", "section^2.5", "text^2"],
                                "type": "most_fields",
                            }
                        }
                    ],
                    "filter": es_filters,
                }
            },
            source=[
                "docId",
                "chunkIndex",
                "title",
                "section",
                "lang",
                "updatedAt",
                "visibility",
                "version",
                "type",
                "text",
                "sourcePath",
                "topic",
                "tier",
            ],
        )
        return result.get("hits", {}).get("hits", [])

    def _rrf_merge(
        self, ranked_lists: list[list[dict[str, Any]]], k: int = 60
    ) -> list[dict[str, Any]]:
        active_lists = [r for r in ranked_lists if r]
        if not active_lists:
            return []

        max_possible = max(1, len(ranked_lists)) / (k + 1.0)
        scores: dict[str, float] = {}
        hit_map: dict[str, dict[str, Any]] = {}
        for ranked in active_lists:
            for rank, hit in enumerate(ranked, start=1):
                doc_id = str(hit.get("_id") or "")
                if not doc_id:
                    continue
                scores[doc_id] = scores.get(doc_id, 0.0) + (1.0 / (k + rank))
                hit_map[doc_id] = hit
        merged = []
        for doc_id, score in sorted(
            scores.items(), key=lambda item: item[1], reverse=True
        ):
            hit = hit_map[doc_id]
            hit["_hybrid_score"] = score / max_possible
            merged.append(hit)
        return merged

    async def _index_exists_cached(self, force_refresh: bool = False) -> bool:
        now = time.time()
        if (
            not force_refresh
            and self._index_exists_cache is not None
            and self._index_exists_cache_expires_at > now
        ):
            return self._index_exists_cache
        try:
            exists = await self.es.indices.exists(index=settings.RAG_INDEX_NAME)
        except RuntimeError as exc:
            # Recover from loop-bound async client created on a closed loop.
            if "Event loop is closed" in str(exc):
                self._es = None
                exists = await self.es.indices.exists(index=settings.RAG_INDEX_NAME)
            else:
                raise
        self._index_exists_cache = bool(exists)
        self._index_exists_cache_expires_at = now + 20
        return self._index_exists_cache

    def _load_markdown_chunks_with_signature(
        self,
    ) -> tuple[list[RagDocumentChunk], str]:
        docs_dir = self._resolve_docs_dir()
        if not docs_dir.exists():
            return [], ""

        manifest_parts: list[str] = []
        chunks: list[RagDocumentChunk] = []

        for path in sorted(docs_dir.rglob("*.md")):
            raw_text = path.read_text(encoding="utf-8")
            metadata, body = self._parse_markdown(raw_text)
            doc_id = str(metadata.get("id") or path.stem)
            title = str(metadata.get("title") or path.stem)
            doc_type = str(metadata.get("type") or "help_doc")
            visibility = str(metadata.get("visibility") or "public")
            lang = str(metadata.get("lang") or "vi")
            version = str(metadata.get("version") or "v1")
            topic = metadata.get("topic")
            tier = str(metadata.get("tier")) if metadata.get("tier") else None
            updated_at = str(metadata.get("updated_at") or "")
            if not updated_at:
                updated_at = time.strftime(
                    "%Y-%m-%d", time.gmtime(path.stat().st_mtime)
                )

            headers_to_split_on = [
                ("#", "Header 1"),
                ("##", "Header 2"),
                ("###", "Header 3"),
            ]
            markdown_splitter = MarkdownHeaderTextSplitter(
                headers_to_split_on=headers_to_split_on, strip_headers=False
            )
            md_header_splits = markdown_splitter.split_text(body)

            char_splitter = RecursiveCharacterTextSplitter(
                chunk_size=settings.RAG_CHUNK_SIZE,
                chunk_overlap=settings.RAG_CHUNK_OVERLAP,
            )
            splits = char_splitter.split_documents(md_header_splits)

            chunk_cursor = 0
            for doc_split in splits:
                text = doc_split.page_content.strip()
                if not text:
                    continue

                header_parts = []
                for h in ["Header 1", "Header 2", "Header 3"]:
                    if h in doc_split.metadata:
                        header_parts.append(doc_split.metadata[h])
                section_title = " > ".join(header_parts) if header_parts else title

                chunk_id = hashlib.sha256(
                    f"{doc_id}:{chunk_cursor}:{text}".encode()
                ).hexdigest()
                chunks.append(
                    RagDocumentChunk(
                        id=chunk_id,
                        doc_id=doc_id,
                        chunk_index=chunk_cursor,
                        title=title,
                        section=section_title,
                        lang=lang,
                        updated_at=updated_at,
                        visibility=visibility,
                        version=version,
                        type=doc_type,
                        text=text,
                        source_path=str(path),
                        topic=topic,
                        tier=tier,
                    )
                )
                chunk_cursor += 1

            manifest_parts.append(
                f"{path}:{hashlib.sha256(raw_text.encode('utf-8')).hexdigest()}"
            )

        signature = hashlib.sha256(
            ("v2-tiered\n" + "\n".join(manifest_parts)).encode("utf-8")
        ).hexdigest()
        return chunks, signature

    def _resolve_docs_dir(self) -> Path:
        configured = Path(settings.ASSISTANT_DOCS_DIR)
        if configured.is_absolute():
            return configured
        service_root = Path(__file__).resolve().parents[4]
        return (service_root / configured).resolve()

    def _parse_markdown(self, text: str) -> tuple[dict[str, str], str]:
        text = text.lstrip("\ufeff")
        if not text.startswith("---"):
            return {}, text
        match = re.match(r"^---\s*\n(.*?)\n---\s*\n(.*)$", text, re.DOTALL)
        if not match:
            return {}, text
        metadata: dict[str, str] = {}
        for line in match.group(1).splitlines():
            if ":" not in line:
                continue
            key, value = line.split(":", 1)
            metadata[key.strip()] = value.strip()
        return metadata, match.group(2).strip()

    def _manifest_path(self) -> Path:
        path = Path(settings.RAG_REINDEX_MANIFEST_PATH)
        if path.is_absolute():
            return path
        service_root = Path(__file__).resolve().parents[4]
        return (
            service_root / "docs" / "assistant" / ".rag-index-manifest.json"
        ).resolve()

    async def _is_index_signature_unchanged(self, signature: str) -> bool:
        manifest_path = self._manifest_path()
        if not manifest_path.exists():
            return False
        try:
            existing = manifest_path.read_text(encoding="utf-8").strip()
            if existing != signature:
                return False
            if not await self._index_exists_cached(force_refresh=True):
                return False
            count_result = await self.es.count(index=settings.RAG_INDEX_NAME)
            return int(count_result.get("count", 0)) > 0
        except Exception:
            return False

    def _write_index_signature(self, signature: str):
        try:
            manifest_path = self._manifest_path()
            manifest_path.parent.mkdir(parents=True, exist_ok=True)
            manifest_path.write_text(signature, encoding="utf-8")
        except Exception as exc:
            logger.warning("Unable to write RAG manifest signature: %s", exc)


rag_document_service = RagDocumentService()
