# app/modules/analysis/services/orchestration/analysis_flow_service.py
"""
Application Service: Analysis Flow Orchestration
- Text-only: Uses PhoBERT Text Moderation & PhoBERT 7 Ekman Emotion Classifier
- Multimodal (Text + Image): Uses Unified VLM Analyzer (Groq API Vision Pipeline)
- Output normalized DTO for Feed re-rank & Emotion Intelligence usage
"""

import logging
from typing import List, Dict, Any

# Core DTOs / Services
from app.modules.analysis.schemas import ImageInput
from app.modules.analysis.services.image_downloader import image_downloader

# Domain Services
from app.modules.analysis.services.domain.emotion import emotion_analyzer

# AI Layer
from app.modules.analysis.services.ml_models.text_emotion import text_emotion_classifier
from app.modules.analysis.services.ml_models.text_moderation import (
    keyword_moderator,
    moderation_aggregator,
)
from app.modules.analysis.services.ml_models.vlm import vlm_analyzer

# Utils
from app.modules.analysis.enums import TargetTypeEnum

logger = logging.getLogger(__name__)


def map_vlm_moderation(vlm_mod: dict) -> tuple:
    """
    Map VLM content moderation output to:
    (should_block, action, label, label_code, mental_health_support, normalized_cats)
    """
    is_flagged = bool(vlm_mod.get("is_flagged", False))
    raw_cats = vlm_mod.get("flagged_categories", [])
    normalized_cats = [
        str(c).strip().upper().replace("-", "_") for c in raw_cats if str(c).strip()
    ]

    if not is_flagged:
        return False, "ALLOW", "CLEAN", 0, False, normalized_cats

    # 1. Tu hai / Tu tu (SELF_HARM): Giu lai tren feed cho ban be thay de ho tro kip thoi, go khoi trending, bat canh bao
    if is_flagged and "SELF_HARM" in normalized_cats:
        return False, "ALLOW_WITH_SUPPORT", "SELF_HARM", 5, True, normalized_cats

    # 2. Khung hoang tam ly / Be tac (EMOTIONAL_CRISIS): Cho dang kem ho tro
    if is_flagged and "EMOTIONAL_CRISIS" in normalized_cats:
        return False, "ALLOW_WITH_SUPPORT", "EMOTIONAL_CRISIS", 3, True, normalized_cats

    # 3. Khieu dam / Doi truy / 18+ (ILLEGAL_PORN)
    if is_flagged and any(
        c in normalized_cats
        for c in ["ILLEGAL_PORN", "NSFW_ADULT", "NSFW", "SEXUAL", "PORN"]
    ):
        return True, "HARD_BLOCK", "ILLEGAL_PORN", 4, False, normalized_cats

    # 4. Bao luc dam mau / Mau me (GRAPHIC_VIOLENCE)
    if is_flagged and any(
        c in normalized_cats for c in ["GRAPHIC_VIOLENCE", "BLOOD", "VIOLENCE", "GORE"]
    ):
        return True, "HARD_BLOCK", "GRAPHIC_VIOLENCE", 6, False, normalized_cats

    # 5. Vu khi / De doa bao luc (WEAPON_THREAT)
    if is_flagged and any(
        c in normalized_cats for c in ["WEAPON_THREAT", "WEAPON", "THREAT"]
    ):
        return True, "HARD_BLOCK", "WEAPON_THREAT", 7, False, normalized_cats

    # 6. Ngon tu thu ghet / Cong kich (HATE_SPEECH) - uu tien chan truoc PROFANITY_VENTING
    if any(
        c in normalized_cats
        for c in ["HATE_SPEECH", "HATE", "HARASSMENT", "INSULT", "TOXIC"]
    ):
        return True, "HARD_BLOCK", "HATE_SPEECH", 2, False, normalized_cats

    # 6b. Ngon tu tho tuc nang / Bo phan sinh duc tho bao (SEVERE_PROFANITY) - chan cung
    if any(
        c in normalized_cats for c in ["SEVERE_PROFANITY", "VULGAR_PROFANITY"]
    ):
        return True, "HARD_BLOCK", "HATE_SPEECH", 2, False, normalized_cats

    # 7. Chui the xa stress nhe (PROFANITY_VENTING): Cho dang kem canh bao
    if any(
        c in normalized_cats for c in ["PROFANITY_VENTING", "PROFANITY", "BAD_WORDS"]
    ):
        return (
            False,
            "ALLOW_WITH_WARNING",
            "PROFANITY_VENTING",
            1,
            False,
            normalized_cats,
        )

    # 8. Vi pham khac
    return True, "HARD_BLOCK", "HATE_SPEECH", 2, False, normalized_cats


class AnalysisFlowService:
    """
    Orchestration Layer
    - Coordinates AI + Domain logic
    - Enforces moderation-first rule
    - Routes Text-only to PhoBERT and Multimodal (Text+Image) to Unified VLM
    """

    def __init__(self, moderation_repo=None, emotion_aggregate_repo=None):
        self.moderation_repo = moderation_repo
        self.emotion_aggregate_repo = emotion_aggregate_repo

    # ======================================================
    # PUBLIC API
    # ======================================================
    async def analyze_content(
        self, text: str, image_urls: List[str], target_type: TargetTypeEnum
    ) -> Dict[str, Any]:
        # Download images if provided
        image_inputs: List[ImageInput] = []
        if image_urls:
            try:
                image_inputs = await image_downloader.download(
                    urls=image_urls, timeout=10
                )
            except Exception as e:
                logger.warning(f"Image download warning: {e}")

        # Routing: Multimodal (VLM) vs Text-only (PhoBERT)
        if image_inputs or image_urls:
            return await self._analyze_multimodal_vlm(
                text, image_inputs or image_urls, target_type
            )
        else:
            return await self._analyze_text_only(text, target_type, is_fallback=False)

    # ======================================================
    # MULTIMODAL VLM FLOW (TEXT + IMAGE)
    # ======================================================
    async def _analyze_multimodal_vlm(
        self, text: str, image_inputs: List[Any], target_type: TargetTypeEnum
    ) -> Dict[str, Any]:
        logger.info(
            f"[AnalysisFlow] Routing to Unified VLM Pipeline for Multimodal content ({len(image_inputs)} images)..."
        )

        # Tier 1 Fast Keyword Hard Block on caption text before calling VLM
        kw = keyword_moderator.analyze(text or "")
        if kw.get("blocked"):
            label = kw.get("label", "ILLEGAL_PORN")
            moderation_result = {
                "isViolation": True,
                "action": "HARD_BLOCK",
                "label": label,
                "labelCode": kw.get("label_code", 4),
                "confidence": 1.0,
                "mentalHealthSupport": False,
                "reason": kw.get(
                    "reason",
                    "Chứa ngôn từ thô tục nghiêm trọng vi phạm tiêu chuẩn cộng đồng.",
                ),
                "flaggedCategories": [label],
                "pipelineSource": "keyword_regex_hard",
                "allScores": {label: 1.0},
            }
            logger.info(
                "Multimodal caption blocked by Tier 1 keyword filter → shouldBlock: True, action: HARD_BLOCK"
            )
            return {
                "moderation": moderation_result,
                "emotion": None,
                "shouldBlock": True,
                "skipReason": "share_type"
                if target_type == TargetTypeEnum.SHARE
                else "blocked_content",
            }

        try:
            vlm_res = await vlm_analyzer.analyze_post(text, image_inputs)
        except Exception as e:
            logger.error(
                f"[AnalysisFlow] VLM execution error: {e}. Fallback to text moderation."
            )
            return await self._analyze_text_only(text, target_type, is_fallback=True)

        vlm_mod = vlm_res.get("contentModeration", {})
        (
            should_block,
            action,
            label,
            label_code,
            mental_health_support,
            flagged_cats,
        ) = map_vlm_moderation(vlm_mod)

        confidence = (
            float(vlm_mod.get("confidence", 0.95))
            if should_block
            else float(vlm_mod.get("confidence", 1.0))
        )

        moderation_result = {
            "isViolation": should_block,
            "action": action,
            "label": label,
            "labelCode": label_code,
            "confidence": confidence,
            "mentalHealthSupport": mental_health_support,
            "reason": vlm_mod.get("reason", ""),
            "flaggedCategories": flagged_cats,
            "pipelineSource": "VLM_UNIFIED",
            "allScores": {label: confidence},
        }

        if target_type == TargetTypeEnum.SHARE or should_block:
            logger.info(
                f"Multimodal content processed → shouldBlock: {should_block}, action: {action}"
            )
            return {
                "moderation": moderation_result,
                "emotion": None,
                "shouldBlock": should_block,
                "skipReason": "share_type"
                if target_type == TargetTypeEnum.SHARE
                else "blocked_content",
            }

        # Emotion DTO
        primary_emotion = vlm_res.get("primaryEmotion", "neutral")
        secondary_emotions = vlm_res.get("secondaryEmotions", [])
        final_scores = vlm_res.get("emotionScores", {})
        confidence = float(vlm_res.get("finalConfidence", 0.8))
        raw_intensity = vlm_res.get("intensity", "moderate")
        intensity_dict = (
            raw_intensity
            if isinstance(raw_intensity, dict)
            else {"level": str(raw_intensity), "score": confidence}
        )

        emotion_result = {
            "primaryEmotion": primary_emotion,
            "secondaryEmotions": secondary_emotions,
            "finalConfidence": confidence,
            "finalScores": final_scores,
            "intensity": intensity_dict,
            "pipelineSource": "MULTIMODAL_VLM",
            "isSarcasmOrConflict": vlm_res.get("isSarcasmOrConflict", False),
            "conflictExplanation": vlm_res.get("conflictExplanation", ""),
            "content": text,
            "imageUrls": [
                img.url if hasattr(img, "url") else str(img) for img in image_inputs
            ],
        }

        return {
            "moderation": moderation_result,
            "emotion": emotion_result,
            "shouldBlock": should_block,
        }

    # ======================================================
    # TEXT-ONLY FLOW (PHOBERT)
    # ======================================================
    async def _analyze_text_only(
        self, text: str, target_type: TargetTypeEnum, is_fallback: bool = False
    ) -> Dict[str, Any]:
        source_tag = "PHOBERT_TEXT_FALLBACK" if is_fallback else "PHOBERT_TEXT_ONLY"
        logger.info(
            f"[AnalysisFlow] Routing to Text-only PhoBERT Pipeline ({source_tag})..."
        )

        # Moderation First
        text_moderation = moderation_aggregator.moderate(text)
        should_block = bool(text_moderation.get("isViolation", False))
        action = text_moderation.get("action", "ALLOW")

        moderation_result = {
            "isViolation": should_block,
            "action": action,
            "label": text_moderation.get("label", "CLEAN"),
            "labelCode": text_moderation.get("labelCode", 0),
            "confidence": float(text_moderation.get("confidence", 1.0)),
            "mentalHealthSupport": bool(
                text_moderation.get("mentalHealthSupport", False)
            ),
            "reason": text_moderation.get("reason", ""),
            "flaggedCategories": text_moderation.get("flaggedCategories", []),
            "pipelineSource": source_tag,
            "allScores": text_moderation.get("allScores", {}),
        }

        if target_type == TargetTypeEnum.SHARE or should_block:
            logger.info(
                f"Text-only content processed → shouldBlock: {should_block}, action: {action}"
            )
            return {
                "moderation": moderation_result,
                "emotion": None,
                "shouldBlock": should_block,
                "skipReason": "share_type"
                if target_type == TargetTypeEnum.SHARE
                else "blocked_content",
            }

        # Emotion Analysis (Always runs for CLEAN, PROFANITY_VENTING, and EMOTIONAL_CRISIS)
        text_emotion = text_emotion_classifier.classify(text)
        text_scores = text_emotion.get("emotionScores", {})
        text_confidence = float(text_emotion.get("confidence", 0.8))
        primary_emotion = text_emotion.get("primaryEmotion")
        intensity_obj = emotion_analyzer.calculate_intensity(text_scores)

        # Cross-check: prevent false-positive EMOTIONAL_CRISIS when emotion classifier clearly detects joy
        if (
            action == "ALLOW_WITH_SUPPORT"
            and moderation_result.get("label") == "EMOTIONAL_CRISIS"
            and primary_emotion == "joy"
            and text_confidence >= 0.5
            and moderation_result.get("confidence", 0.0) < 0.9
        ):
            logger.info(
                "[AnalysisFlow] Downgrading false-positive EMOTIONAL_CRISIS (conf=%.4f) to CLEAN due to strong joy emotion (conf=%.4f)",
                moderation_result.get("confidence", 0.0),
                text_confidence,
            )
            action = "ALLOW"
            clean_score = float(
                moderation_result.get("allScores", {}).get("CLEAN", text_confidence)
            )
            moderation_result.update(
                {
                    "action": "ALLOW",
                    "label": "CLEAN",
                    "labelCode": 0,
                    "confidence": clean_score,
                    "mentalHealthSupport": False,
                    "reason": "Nội dung an toàn.",
                    "flaggedCategories": [],
                }
            )

        emotion_result = {
            "primaryEmotion": primary_emotion,
            "secondaryEmotions": text_emotion.get("secondaryEmotions", []),
            "finalConfidence": text_confidence,
            "finalScores": text_scores,
            "intensity": intensity_obj,
            "pipelineSource": "TEXT_PHOBERT",
            "isSarcasmOrConflict": False,
            "conflictExplanation": "",
            "content": text,
            "imageUrls": [],
        }

        return {
            "moderation": moderation_result,
            "emotion": emotion_result,
            "shouldBlock": should_block,
        }


# Singleton Instance
analysis_flow_service = AnalysisFlowService()
