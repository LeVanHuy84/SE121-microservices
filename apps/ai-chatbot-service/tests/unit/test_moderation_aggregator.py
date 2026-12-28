import unittest
from unittest.mock import MagicMock

from app.modules.analysis.services.ml_models.text_moderation.keyword_moderator import (
    KeywordModerator,
)
from app.modules.analysis.services.ml_models.text_moderation.moderation_aggregator import (
    ModerationAggregator,
)


class TestModerationAggregatorThreshold(unittest.TestCase):
    def setUp(self):
        self.mock_phobert = MagicMock()
        self.mock_keyword = MagicMock()
        self.mock_keyword.analyze.return_value = {"blocked": False}
        self.aggregator = ModerationAggregator(
            phobert=self.mock_phobert,
            keyword=self.mock_keyword,
            hard_block_threshold=0.50,
            crisis_threshold=0.75,
        )

    def test_hate_speech_below_threshold_returns_warning(self):
        self.mock_phobert.infer.return_value = {
            "available": True,
            "predicted_label": "HATE_SPEECH",
            "predicted_class_id": 2,
            "confidence": 0.45,
            "all_scores": {
                "CLEAN": 0.14,
                "PROFANITY_VENTING": 0.40,
                "HATE_SPEECH": 0.45,
                "EMOTIONAL_CRISIS": 0.01,
            },
            "model": "phobert_multiclass",
        }

        result = self.aggregator.moderate("Câu có dấu hiệu hơi gắt...")

        self.assertFalse(result["isViolation"])
        self.assertEqual(result["action"], "ALLOW_WITH_WARNING")
        self.assertEqual(result["label"], "HATE_SPEECH")
        self.assertEqual(result["confidence"], 0.45)

    def test_hate_speech_above_0_5_returns_hard_block(self):
        self.mock_phobert.infer.return_value = {
            "available": True,
            "predicted_label": "HATE_SPEECH",
            "predicted_class_id": 2,
            "confidence": 0.5659,
            "all_scores": {
                "CLEAN": 0.0654,
                "PROFANITY_VENTING": 0.4559,
                "HATE_SPEECH": 0.5659,
                "EMOTIONAL_CRISIS": 0.0047,
            },
            "model": "phobert_multiclass",
        }

        result = self.aggregator.moderate("Dm th sv trong nhóm...")

        self.assertTrue(result["isViolation"])
        self.assertEqual(result["action"], "HARD_BLOCK")
        self.assertEqual(result["label"], "HATE_SPEECH")
        self.assertEqual(result["confidence"], 0.5659)

    def test_hate_speech_above_threshold_returns_hard_block(self):
        self.mock_phobert.infer.return_value = {
            "available": True,
            "predicted_label": "HATE_SPEECH",
            "predicted_class_id": 2,
            "confidence": 0.88,
            "all_scores": {
                "CLEAN": 0.01,
                "PROFANITY_VENTING": 0.11,
                "HATE_SPEECH": 0.88,
                "EMOTIONAL_CRISIS": 0.0,
            },
            "model": "phobert_multiclass",
        }

        result = self.aggregator.moderate("Thằng này ngu ngốc...")

        self.assertTrue(result["isViolation"])
        self.assertEqual(result["action"], "HARD_BLOCK")
        self.assertEqual(result["label"], "HATE_SPEECH")
        self.assertEqual(result["confidence"], 0.88)

    def test_emotional_crisis_below_threshold_downgrades_to_clean(self):
        self.mock_phobert.infer.return_value = {
            "available": True,
            "predicted_label": "EMOTIONAL_CRISIS",
            "predicted_class_id": 3,
            "confidence": 0.6155,
            "all_scores": {
                "CLEAN": 0.3312,
                "PROFANITY_VENTING": 0.0371,
                "HATE_SPEECH": 0.0163,
                "EMOTIONAL_CRISIS": 0.6155,
            },
            "model": "phobert_multiclass_longtext",
        }

        result = self.aggregator.moderate(
            "Hôm nay quá tuyệt, mình vừa deploy được server lên azure"
        )

        self.assertFalse(result["isViolation"])
        self.assertEqual(result["action"], "ALLOW")
        self.assertEqual(result["label"], "CLEAN")
        self.assertEqual(result["labelCode"], 0)
        self.assertFalse(result["mentalHealthSupport"])
        self.assertEqual(result["flaggedCategories"], [])
        self.assertEqual(result["allScores"]["EMOTIONAL_CRISIS"], 0.6155)

    def test_emotional_crisis_above_threshold_returns_allow_with_support(self):
        self.mock_phobert.infer.return_value = {
            "available": True,
            "predicted_label": "EMOTIONAL_CRISIS",
            "predicted_class_id": 3,
            "confidence": 0.86,
            "all_scores": {
                "CLEAN": 0.08,
                "PROFANITY_VENTING": 0.04,
                "HATE_SPEECH": 0.02,
                "EMOTIONAL_CRISIS": 0.86,
            },
            "model": "phobert_multiclass_longtext",
        }

        result = self.aggregator.moderate("Mình bế tắc quá không muốn sống nữa.")

        self.assertFalse(result["isViolation"])
        self.assertEqual(result["action"], "ALLOW_WITH_SUPPORT")
        self.assertEqual(result["label"], "EMOTIONAL_CRISIS")
        self.assertEqual(result["labelCode"], 3)
        self.assertTrue(result["mentalHealthSupport"])
        self.assertEqual(result["flaggedCategories"], ["EMOTIONAL_CRISIS"])


class TestKeywordModeratorSevereProfanity(unittest.TestCase):
    def setUp(self):
        self.keyword = KeywordModerator()

    def test_blocks_severe_vulgar_profanity(self):
        for text in ["cặc", "cái lồn", "vãi lồn", "đầu buồi", "địt mẹ"]:
            res = self.keyword.analyze(text)
            self.assertTrue(res["blocked"], f"Expected block for: {text}")
            self.assertEqual(res["label"], "HATE_SPEECH")
            self.assertEqual(res["label_code"], 2)

    def test_allows_mild_venting_and_ambiguous_clean_words(self):
        for text in ["chán vl", "mệt vc", "vãi thật", "con bướm xinh", "lon bia", "thằng cu"]:
            res = self.keyword.analyze(text)
            self.assertFalse(res["blocked"], f"Did not expect block for: {text}")


if __name__ == "__main__":
    unittest.main()
