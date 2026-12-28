import unittest
from app.modules.analysis.services.ml_models.vlm.vlm_analyzer import (
    ContentModeration,
    EmotionScores,
    VLMRawOutput,
    vlm_analyzer,
)
from app.modules.analysis.services.orchestration.analysis_flow_service import (
    map_vlm_moderation,
)


class TestVLMModerationSync(unittest.TestCase):
    def test_clean_returns_allow(self):
        should_block, action, label, code, support, cats = map_vlm_moderation(
            {"is_flagged": False, "flagged_categories": []}
        )
        self.assertFalse(should_block)
        self.assertEqual(action, "ALLOW")
        self.assertEqual(label, "CLEAN")
        self.assertEqual(code, 0)
        self.assertFalse(support)
        self.assertEqual(cats, [])

    def test_emotional_crisis_returns_allow_with_support(self):
        should_block, action, label, code, support, cats = map_vlm_moderation(
            {"is_flagged": True, "flagged_categories": ["emotional_crisis"]}
        )
        self.assertFalse(should_block)
        self.assertEqual(action, "ALLOW_WITH_SUPPORT")
        self.assertEqual(label, "EMOTIONAL_CRISIS")
        self.assertEqual(code, 3)
        self.assertTrue(support)
        self.assertEqual(cats, ["EMOTIONAL_CRISIS"])

    def test_self_harm_returns_allow_with_support(self):
        should_block, action, label, code, support, cats = map_vlm_moderation(
            {"is_flagged": True, "flagged_categories": ["self_harm"]}
        )
        self.assertFalse(should_block)
        self.assertEqual(action, "ALLOW_WITH_SUPPORT")
        self.assertEqual(label, "SELF_HARM")
        self.assertEqual(code, 5)
        self.assertTrue(support)
        self.assertEqual(cats, ["SELF_HARM"])

    def test_hate_speech_with_crisis_prioritizes_support_and_keeps_both_cats(self):
        should_block, action, label, code, support, cats = map_vlm_moderation(
            {
                "is_flagged": True,
                "flagged_categories": ["hate_speech", "emotional_crisis"],
            }
        )
        self.assertFalse(should_block)
        self.assertEqual(action, "ALLOW_WITH_SUPPORT")
        self.assertEqual(label, "EMOTIONAL_CRISIS")
        self.assertEqual(code, 3)
        self.assertTrue(support)
        self.assertIn("HATE_SPEECH", cats)
        self.assertIn("EMOTIONAL_CRISIS", cats)

    def test_self_harm_with_hard_block_prioritizes_support_and_keeps_all_cats(self):
        should_block, action, label, code, support, cats = map_vlm_moderation(
            {
                "is_flagged": True,
                "flagged_categories": ["nsfw_adult", "self_harm"],
            }
        )
        self.assertFalse(should_block)
        self.assertEqual(action, "ALLOW_WITH_SUPPORT")
        self.assertEqual(label, "SELF_HARM")
        self.assertEqual(code, 5)
        self.assertTrue(support)
        self.assertIn("NSFW_ADULT", cats)
        self.assertIn("SELF_HARM", cats)

    def test_hate_speech_with_profanity_prioritizes_hard_block(self):
        should_block, action, label, code, support, cats = map_vlm_moderation(
            {
                "is_flagged": True,
                "flagged_categories": ["profanity_venting", "hate_speech"],
            }
        )
        self.assertTrue(should_block)
        self.assertEqual(action, "HARD_BLOCK")
        self.assertEqual(label, "HATE_SPEECH")
        self.assertEqual(code, 2)
        self.assertFalse(support)
        self.assertIn("PROFANITY_VENTING", cats)
        self.assertIn("HATE_SPEECH", cats)

    def test_severe_profanity_prioritized_over_profanity_venting(self):
        should_block, action, label, code, support, cats = map_vlm_moderation(
            {
                "is_flagged": True,
                "flagged_categories": ["profanity_venting", "severe_profanity"],
            }
        )
        self.assertTrue(should_block)
        self.assertEqual(action, "HARD_BLOCK")
        self.assertEqual(label, "HATE_SPEECH")
        self.assertEqual(code, 2)
        self.assertFalse(support)
        self.assertIn("SEVERE_PROFANITY", cats)

    def test_profanity_venting_alone_returns_allow_with_warning(self):
        should_block, action, label, code, support, cats = map_vlm_moderation(
            {
                "is_flagged": True,
                "flagged_categories": ["profanity_venting"],
            }
        )
        self.assertFalse(should_block)
        self.assertEqual(action, "ALLOW_WITH_WARNING")
        self.assertEqual(label, "PROFANITY_VENTING")
        self.assertEqual(code, 1)
        self.assertFalse(support)

    def test_vlm_normalize_excludes_removed_risk_and_action_fields(self):
        raw = VLMRawOutput(
            primary_emotion="sadness",
            final_confidence=0.85,
            emotion_scores=EmotionScores(sadness=0.85, neutral=0.15),
            content_moderation=ContentModeration(
                is_flagged=True,
                flagged_categories=["emotional_crisis"],
                confidence=0.9,
                reason="Hopelessness cue",
            ),
        )
        normalized = vlm_analyzer._normalize_raw_output(raw)
        self.assertNotIn("mentalHealthRiskLevel", normalized)
        self.assertNotIn("suggestedAction", normalized)


if __name__ == "__main__":
    unittest.main()
