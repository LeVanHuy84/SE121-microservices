from __future__ import annotations

import json
import os
import time
import unittest
from pathlib import Path

from app.modules.chatbot.navigation.catalog import destination_catalog
from app.modules.chatbot.navigation.resolver import NavResolver

_FIXTURES_DIR = Path(__file__).resolve().parent.parent / "fixtures"
_EVAL_FILE = _FIXTURES_DIR / "nav_eval_vi.jsonl"


class NavCatalogTest(unittest.TestCase):
    def test_catalog_loads_destinations(self):
        self.assertGreaterEqual(len(destination_catalog), 18)
        home = destination_catalog.get("home")
        self.assertIsNotNone(home)
        self.assertEqual(home.label_vi, "Trang chủ")

    def test_admin_routes_not_in_catalog(self):
        for entry in destination_catalog.all_destinations():
            self.assertFalse(
                entry.id.startswith("admin"), f"Admin route in catalog: {entry.id}"
            )
            self.assertNotIn("admin", entry.id)


class NavResolverUnitTest(unittest.TestCase):
    def setUp(self):
        self.resolver = NavResolver(destination_catalog)

    def test_emotion_trend_view_phrasings_follow_the_same_route(self) -> None:
        for ai_policy in ("FULL", "RESTRICTED"):
            with self.subTest(ai_policy=ai_policy):
                direct = self.resolver.resolve(
                    "Cho tôi xem xu hướng cảm xúc tuần qua", ai_policy=ai_policy
                )
                conversational = self.resolver.resolve(
                    "Tôi muốn xem xu hướng cảm xúc tuần qua", ai_policy=ai_policy
                )
                self.assertEqual(
                    direct.path, "howto" if ai_policy == "FULL" else "command"
                )
                self.assertEqual(direct.matches[0].destination_id, "emotions")
                self.assertEqual(conversational, direct)

    def test_command_resolves_directly_without_accents(self):
        decision = self.resolver.resolve("mo cai dat thong bao")
        self.assertEqual(decision.path, "command")
        self.assertEqual(decision.matches[0].destination_id, "settings.notifications")

    def test_command_resolves_with_vietnamese_accents(self):
        decision = self.resolver.resolve("mở quyền riêng tư")
        self.assertEqual(decision.path, "command")
        self.assertEqual(decision.matches[0].destination_id, "settings.privacy")

    def test_search_intent_query_extraction(self):
        decision = self.resolver.resolve("tìm nhóm yoga thiền")
        self.assertEqual(decision.path, "command")
        self.assertEqual(decision.matches[0].destination_id, "search")
        self.assertEqual(decision.matches[0].params.get("type"), "groups")
        self.assertIn("yoga", decision.matches[0].params.get("q", ""))

    def test_search_intent_sanitizes_conversational_suffixes(self):
        decision = self.resolver.resolve("tìm cho tôi nhóm yoga nhé")
        self.assertEqual(decision.path, "command")
        self.assertEqual(decision.matches[0].destination_id, "search")
        self.assertEqual(decision.matches[0].params.get("type"), "groups")
        self.assertEqual(decision.matches[0].params.get("q"), "yoga")

    def test_search_intent_extracts_quoted_phrases(self):
        decision = self.resolver.resolve('tìm bài viết về "Sức khỏe tinh thần" đi')
        self.assertEqual(decision.path, "command")
        self.assertEqual(decision.matches[0].destination_id, "search")
        self.assertEqual(decision.matches[0].params.get("type"), "posts")
        self.assertEqual(decision.matches[0].params.get("q"), "Sức khỏe tinh thần")

    def test_search_intent_cleans_punctuation(self):
        decision = self.resolver.resolve("tra cứu người dùng tên Nam với?")
        self.assertEqual(decision.path, "command")
        self.assertEqual(decision.matches[0].destination_id, "search")
        self.assertEqual(decision.matches[0].params.get("type"), "users")
        self.assertEqual(decision.matches[0].params.get("q"), "Nam")

    def test_admin_keywords_rejected(self):
        decision = self.resolver.resolve("mở trang admin quản trị")
        self.assertEqual(decision.path, "none")
        self.assertEqual(len(decision.matches), 0)

    def test_feature_question_not_resolved_as_nav(self):
        decision = self.resolver.resolve("chat hiện tại có chức năng video call không?")
        self.assertEqual(decision.path, "none")

    def test_howto_intent_resolves_as_howto(self):
        decision = self.resolver.resolve("làm sao để tắt thông báo")
        self.assertEqual(decision.path, "howto")
        self.assertTrue(
            any(m.destination_id == "settings.notifications" for m in decision.matches)
        )

    def test_restricted_policy_allows_non_admin_navigation_and_blocks_admin(self):
        # UI navigation only changes client URL and never reads server data,
        # so non-admin screens remain available under RESTRICTED.
        friends_restricted = self.resolver.resolve("mở bạn bè", ai_policy="RESTRICTED")
        self.assertEqual(friends_restricted.path, "command")
        self.assertEqual(friends_restricted.matches[0].destination_id, "friends")

        privacy_restricted = self.resolver.resolve(
            "mở quyền riêng tư", ai_policy="RESTRICTED"
        )
        self.assertEqual(privacy_restricted.path, "command")
        self.assertEqual(
            privacy_restricted.matches[0].destination_id, "settings.privacy"
        )

        # Admin screens stay permanently blocked under any policy
        admin_restricted = self.resolver.resolve(
            "mở trang admin", ai_policy="RESTRICTED"
        )
        self.assertEqual(admin_restricted.path, "none")

        friends_full = self.resolver.resolve("mở bạn bè", ai_policy="FULL")
        self.assertEqual(friends_full.path, "command")
        self.assertEqual(friends_full.matches[0].destination_id, "friends")

    def test_view_prefix_downgrades_read_tool_destinations_under_full(self):
        # Under FULL policy, "xem <read-tool destination>" yields path="howto"
        # so Phase 2 Read Tool runs and attaches the navigation button.
        reqs_view = self.resolver.resolve("xem lời mời kết bạn", ai_policy="FULL")
        self.assertEqual(reqs_view.path, "howto")
        self.assertEqual(reqs_view.matches[0].destination_id, "friends.requests")

        # Pure navigation command ("mở ...") still short-circuits immediately
        reqs_open = self.resolver.resolve("mở lời mời kết bạn", ai_policy="FULL")
        self.assertEqual(reqs_open.path, "command")
        self.assertEqual(reqs_open.matches[0].destination_id, "friends.requests")

        # Static screen without a Read Tool still short-circuits on "xem ..."
        home_view = self.resolver.resolve("xem trang chủ", ai_policy="FULL")
        self.assertEqual(home_view.path, "command")
        self.assertEqual(home_view.matches[0].destination_id, "home")


class NavResolverBenchmarkTest(unittest.TestCase):
    def setUp(self):
        self.resolver = NavResolver(destination_catalog)

    def test_eval_set_gates(self):
        self.assertTrue(_EVAL_FILE.exists(), f"Missing eval file: {_EVAL_FILE}")

        samples = []
        with open(_EVAL_FILE, encoding="utf-8") as f:
            for line in f:
                stripped = line.strip()
                if stripped:
                    samples.append(json.loads(stripped))

        self.assertGreaterEqual(
            len(samples), 100, "Eval set must contain at least 100 utterances"
        )

        nav_samples = [s for s in samples if s["expected_destination"] is not None]
        negative_samples = [s for s in samples if s["expected_destination"] is None]

        top1_hits = 0
        top3_hits = 0
        latencies = []

        for sample in nav_samples:
            utterance = sample["utterance"]
            expected_id = sample["expected_destination"]

            start = time.perf_counter()
            decision = self.resolver.resolve(utterance)
            elapsed_ms = (time.perf_counter() - start) * 1000
            latencies.append(elapsed_ms)

            match_ids = [m.destination_id for m in decision.matches]
            if match_ids and match_ids[0] == expected_id:
                top1_hits += 1
            if expected_id in match_ids[:3]:
                top3_hits += 1

        top1_acc = top1_hits / len(nav_samples)
        top3_acc = top3_hits / len(nav_samples)

        # False positives: negative samples that got a destination match
        false_positives = 0
        for sample in negative_samples:
            decision = self.resolver.resolve(sample["utterance"])
            if decision.path != "none" and decision.matches:
                false_positives += 1

        fp_rate = false_positives / len(negative_samples)

        avg_latency_ms = sum(latencies) / max(len(latencies), 1)

        print(
            f"\n[NavResolver Eval] Top-1: {top1_acc:.2%}, Top-3: {top3_acc:.2%}, "
            f"FP Rate: {fp_rate:.2%}, Avg Latency: {avg_latency_ms:.3f}ms"
        )

        self.assertGreaterEqual(
            top1_acc, 0.85, f"Top-1 accuracy {top1_acc:.2%} must be >= 85%"
        )
        self.assertGreaterEqual(
            top3_acc, 0.95, f"Top-3 accuracy {top3_acc:.2%} must be >= 95%"
        )
        self.assertLessEqual(
            fp_rate, 0.05, f"False positive rate {fp_rate:.2%} must be <= 5%"
        )
        # Latency gate: only enforced locally, completely bypassed on CI
        if not (os.getenv("CI") == "true" or os.getenv("GITHUB_ACTIONS")):
            self.assertLess(
                avg_latency_ms, 5.0, f"Average latency {avg_latency_ms:.3f}ms must be < 5ms"
            )


if __name__ == "__main__":
    unittest.main()
