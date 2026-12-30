import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

from app.modules.chatbot.services.rag_engine import RagDocumentChunk, RagDocumentService


class RagEngineTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.es = MagicMock()
        self.es.indices = MagicMock()
        self.es.indices.exists = AsyncMock(return_value=True)
        self.es.indices.create = AsyncMock(return_value={})
        self.es.indices.put_mapping = AsyncMock(return_value={})
        self.es.indices.refresh = AsyncMock(return_value={})
        self.es.bulk = AsyncMock(return_value={"errors": False})
        self.es.delete_by_query = AsyncMock(return_value={})
        self.es.count = AsyncMock(return_value={"count": 5})
        self.es.close = AsyncMock()
        self.es.search = AsyncMock(
            return_value={
                "hits": {
                    "hits": [
                        {
                            "_id": "c1",
                            "_score": 2.5,
                            "_source": {
                                "docId": "d1",
                                "title": "Guide",
                                "section": "Intro",
                                "text": "Content 1",
                                "type": "help_doc",
                                "lang": "vi",
                            },
                        },
                        {
                            "_id": "c2",
                            "_score": 1.2,
                            "_source": {
                                "docId": "d1",
                                "title": "Guide",
                                "section": "Body",
                                "text": "Content 2",
                                "type": "help_doc",
                                "lang": "vi",
                            },
                        },
                    ]
                }
            }
        )
        self.service = RagDocumentService(es=self.es)

    def test_parse_markdown_and_rrf_merge(self) -> None:
        meta, body = self.service._parse_markdown(
            "---\nid: doc-1\ntitle: Hello\ntier: system_guide\n---\n# Section\nText"
        )
        self.assertEqual(meta["id"], "doc-1")
        self.assertEqual(meta["tier"], "system_guide")
        self.assertIn("# Section", body)

        self.assertEqual(self.service._parse_markdown("No frontmatter"), ({}, "No frontmatter"))
        self.assertEqual(self.service._parse_markdown("---\nunclosed"), ({}, "---\nunclosed"))

        self.assertEqual(self.service._rrf_merge([[], []]), [])
        merged = self.service._rrf_merge(
            [
                [{"_id": "a", "_source": {}}, {"_id": "b", "_source": {}}],
                [{"_id": "b", "_source": {}}, {"_id": "c", "_source": {}}],
            ]
        )
        self.assertEqual(merged[0]["_id"], "b")
        self.assertIn("_hybrid_score", merged[0])

    def test_build_es_filters_respects_tiers(self) -> None:
        f_all = self.service._build_es_filters("public", None)
        self.assertEqual(f_all, [{"term": {"visibility": "public"}}])

        f_guide = self.service._build_es_filters("public", ("system_guide",))
        self.assertIn({"term": {"tier": "system_guide"}}, f_guide)

        f_mh = self.service._build_es_filters("public", ("mental_health",))
        self.assertTrue(any("must_not" in flt.get("bool", {}) for flt in f_mh))

    async def test_search_assistant_docs_and_ensure_index(self) -> None:
        with patch(
            "app.modules.chatbot.services.rag_engine.embedding_service.encode_query_async",
            new=AsyncMock(return_value=[0.1, 0.2, 0.3]),
        ):
            results = await self.service.search_assistant_docs("cách đăng bài", top_k=2)
            self.assertGreaterEqual(len(results), 1)
            self.assertEqual(results[0].source, "assistant_docs")

            # Empty query short-circuits
            self.assertEqual(await self.service.search_assistant_docs("   "), [])

        # _ensure_index when index does not exist creates it
        self.service._index_exists_cache = None
        self.es.indices.exists.return_value = False
        await self.service._ensure_index(dimensions=3)
        self.es.indices.create.assert_awaited_once()

        # _ensure_index when index exists updates mapping
        await self.service._ensure_index(dimensions=3)
        self.es.indices.put_mapping.assert_awaited_once()

        await self.service.close()
        self.assertIsNone(self.service._es)

    async def test_index_assistant_docs_and_manifest_helpers(self) -> None:
        chunk = RagDocumentChunk(
            id="id-1",
            doc_id="doc-1",
            chunk_index=0,
            title="Title",
            section="Sec",
            lang="vi",
            updated_at="2026-01-01",
            visibility="public",
            version="v1",
            type="help_doc",
            text="Hello world",
            source_path="docs/doc-1.md",
            topic="general",
            tier="system_guide",
        )
        with tempfile.TemporaryDirectory() as tmp:
            manifest = Path(tmp) / "manifest.json"
            with (
                patch.object(
                    self.service,
                    "_load_markdown_chunks_with_signature",
                    return_value=([chunk], "sig-1"),
                ),
                patch.object(self.service, "_manifest_path", return_value=manifest),
                patch(
                    "app.modules.chatbot.services.rag_engine.embedding_service.encode_query_async",
                    new=AsyncMock(return_value=[0.1, 0.2]),
                ),
                patch(
                    "app.modules.chatbot.services.rag_engine.embedding_service.encode_documents_async",
                    new=AsyncMock(return_value=[[0.1, 0.2]]),
                ),
            ):
                stats = await self.service.index_assistant_docs(force_reindex=True)
                self.assertEqual(stats, {"documents": 1, "chunks": 1})
                self.assertTrue(manifest.exists())

                # Unchanged signature skips reindexing
                skipped = await self.service.index_assistant_docs(force_reindex=False)
                self.assertEqual(skipped, {"documents": 1, "chunks": 0})

                # Partial filter with no match returns 0
                none_match = await self.service.index_assistant_docs(file_filters=["missing.md"])
                self.assertEqual(none_match, {"documents": 0, "chunks": 0})

                # Partial filter matching doc-1 reindexes it
                partial = await self.service.index_assistant_docs(file_filters=["doc-1.md"])
                self.assertEqual(partial, {"documents": 1, "chunks": 1})

    def test_load_markdown_chunks_from_temp_dir(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            md_file = Path(tmp) / "guide.md"
            md_file.write_text(
                "---\nid: guide\ntitle: Guide\nlang: vi\n---\n# Intro\nHello Sentimeta.\n## Tips\nBreathe deeply.",
                encoding="utf-8",
            )
            with patch.object(self.service, "_resolve_docs_dir", return_value=Path(tmp)):
                chunks, sig = self.service._load_markdown_chunks_with_signature()
                self.assertGreaterEqual(len(chunks), 1)
                self.assertTrue(sig)
