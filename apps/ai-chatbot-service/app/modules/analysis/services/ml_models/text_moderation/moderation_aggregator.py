from typing import Dict, Any
from app.core.settings import settings


class ModerationAggregator:
    """
    Tier 3 Policy Decision Engine:
    Combines Tier 1 Hard Regex Keyword (Label 4: ILLEGAL_PORN)
    and Tier 2 PhoBERT Multi-class Model (Labels 0..3).

    Taxonomy & Policy Matrix:
      - Label 0: CLEAN -> Action: ALLOW (isViolation: False)
      - Label 1: PROFANITY_VENTING -> Action: ALLOW_WITH_WARNING (isViolation: False, maxSeverity: low)
      - Label 2: HATE_SPEECH:
          * score > hard_block_threshold (default 0.50): Action: HARD_BLOCK (isViolation: True, maxSeverity: high)
          * score <= hard_block_threshold: Action: ALLOW_WITH_WARNING (isViolation: False, maxSeverity: low)
      - Label 3: EMOTIONAL_CRISIS -> Action: ALLOW_WITH_SUPPORT (isViolation: False, maxSeverity: none, mentalHealthSupport: True)
      - Label 4: ILLEGAL_PORN (Regex) -> Action: HARD_BLOCK (isViolation: True, maxSeverity: high)
    """

    def __init__(
        self,
        phobert,
        keyword,
        hard_block_threshold: float = None,
        crisis_threshold: float = None,
    ):
        self.phobert = phobert
        self.keyword = keyword
        self.hard_block_threshold = (
            hard_block_threshold
            if hard_block_threshold is not None
            else getattr(settings, "MODERATION_HARD_BLOCK_THRESHOLD", 0.5)
        )
        self.crisis_threshold = (
            crisis_threshold
            if crisis_threshold is not None
            else getattr(settings, "MODERATION_CRISIS_THRESHOLD", 0.75)
        )

    def moderate(self, text: str) -> Dict[str, Any]:
        # ======================================================
        # TIER 1: FAST REGEX KEYWORD FILTER (< 1ms)
        # ======================================================
        kw = self.keyword.analyze(text)

        # Hard Block Hit: Tier 1 Keyword (ILLEGAL_PORN / HATE_SPEECH)
        if kw.get("blocked"):
            label = kw.get("label", "ILLEGAL_PORN")
            label_code = kw.get("label_code", 4)
            return {
                "content": text,
                "isViolation": True,
                "action": "HARD_BLOCK",
                "label": label,
                "labelCode": label_code,
                "confidence": 1.0,
                "source": "keyword_regex_hard",
                "flags": {},
                "mentalHealthSupport": False,
                "reason": kw.get(
                    "reason",
                    "Chứa nội dung khiêu dâm hoặc đồi trụy vi phạm tiêu chuẩn cộng đồng.",
                ),
                "flaggedCategories": [label],
                "allScores": {label: 1.0},
            }

        # ======================================================
        # TIER 2: PHOBERT MULTI-CLASS AI INFERENCE
        # ======================================================
        ph = self.phobert.infer(text)

        if ph.get("available"):
            pred_label = ph["predicted_label"]
            label_code = ph["predicted_class_id"]
            confidence = ph["confidence"]
            all_scores = ph["all_scores"]

            hate_speech_score = float(
                all_scores.get(
                    "HATE_SPEECH", confidence if pred_label == "HATE_SPEECH" else 0.0
                )
            )

            # Map Label -> Policy Action
            if hate_speech_score > self.hard_block_threshold:
                is_violation = True
                action = "HARD_BLOCK"
                pred_label = "HATE_SPEECH"
                label_code = 2
                confidence = hate_speech_score
                mental_health_support = False
                reason = "Phát hiện ngôn từ thù ghét hoặc công kích cá nhân mức độ nghiêm trọng."
                flagged_cats = ["HATE_SPEECH"]
            elif pred_label == "HATE_SPEECH":
                is_violation = False
                action = "ALLOW_WITH_WARNING"
                mental_health_support = False
                reason = (
                    "Phát hiện ngôn từ có dấu hiệu công kích hoặc gây tranh cãi."
                )
                flagged_cats = ["HATE_SPEECH"]
            elif pred_label == "PROFANITY_VENTING":
                is_violation = False
                action = "ALLOW_WITH_WARNING"
                mental_health_support = False
                reason = "Nội dung có chứa ngôn từ thô mộc xả stress."
                flagged_cats = ["PROFANITY_VENTING"]
            elif pred_label == "EMOTIONAL_CRISIS":
                crisis_score = float(all_scores.get("EMOTIONAL_CRISIS", confidence))
                if crisis_score >= self.crisis_threshold:
                    is_violation = False
                    action = "ALLOW_WITH_SUPPORT"
                    mental_health_support = True
                    reason = "Bày tỏ tâm trạng bế tắc/khủng hoảng cảm xúc."
                    flagged_cats = ["EMOTIONAL_CRISIS"]
                else:
                    # Low-confidence crisis predictions (e.g. OOD/positive posts) fall back to CLEAN
                    is_violation = False
                    action = "ALLOW"
                    pred_label = "CLEAN"
                    label_code = 0
                    confidence = float(all_scores.get("CLEAN", confidence))
                    mental_health_support = False
                    reason = "Nội dung an toàn."
                    flagged_cats = []
            else:  # CLEAN
                is_violation = False
                action = "ALLOW"
                mental_health_support = False
                reason = "Nội dung an toàn."
                flagged_cats = []

            return {
                "content": text,
                "isViolation": is_violation,
                "action": action,
                "label": pred_label,
                "labelCode": label_code,
                "confidence": confidence,
                "source": ph["model"],
                "flags": {},
                "mentalHealthSupport": mental_health_support,
                "reason": reason,
                "flaggedCategories": flagged_cats,
                "allScores": all_scores,
            }

        # ======================================================
        # FALLBACK: MODEL UNAVAILABLE
        # ======================================================
        return {
            "content": text,
            "isViolation": False,
            "action": "ALLOW",
            "label": "CLEAN",
            "labelCode": 0,
            "confidence": 1.0,
            "source": "keyword_only",
            "flags": {},
            "mentalHealthSupport": False,
            "reason": "Nội dung an toàn.",
            "flaggedCategories": [],
            "allScores": {"CLEAN": 1.0},
        }
