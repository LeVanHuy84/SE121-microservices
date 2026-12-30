# app/services/ai/text_moderation/__init__.py

from .phobert_moderator import (
    phobert_moderator,
    ensure_phobert_moderator_loaded,
)
from .keyword_moderator import KeywordModerator
from .moderation_aggregator import ModerationAggregator

import os

# -------------------------------------------------
# Optional auto warmup
# -------------------------------------------------

AUTO_WARMUP = (
    os.getenv("AUTO_WARMUP_MODELS", "false").lower() == "true"
    and os.getenv("UNIT_TEST_MODE", "false").lower() != "true"
)

if AUTO_WARMUP:
    ensure_phobert_moderator_loaded()

# -------------------------------------------------
# Composition root
# -------------------------------------------------

keyword_moderator = KeywordModerator()

moderation_aggregator = ModerationAggregator(
    phobert=phobert_moderator,
    keyword=keyword_moderator,
)

# -------------------------------------------------
# Public exports
# -------------------------------------------------

__all__ = [
    "keyword_moderator",
    "moderation_aggregator",
]
