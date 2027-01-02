from __future__ import annotations

from typing import Any, Iterable

from app.modules.chatbot.navigation.resolver import (
    _DATA_RETRIEVAL_INDICATORS,
    _HOWTO_INDICATORS,
    _VIEW_DATA_PREFIXES,
)
from app.modules.chatbot.schemas import SurfaceContext
from app.modules.chatbot.tools.catalog import (
    DOMAIN_TOOLS,
    GET_MY_EMOTION_SUMMARY,
    GET_MY_FRIENDS,
    GET_MY_FRIEND_REQUESTS,
    GET_MY_GROUPS,
    GET_MY_UNREAD_NOTIFICATIONS,
    GET_TRENDING_POSTS,
    PROPOSE_ACCOUNT_ACTION,
    ToolDefinition,
)
from app.utils.text_normalizer import normalize_for_guard

MAX_ACTIVE_TOOLS = 6
SURFACE_SLOT_QUOTA = 2
INTENT_SLOT_QUOTA = 3
GLOBAL_SLOT_QUOTA = 1

_MENTAL_HEALTH_TOOL_CUES: tuple[str, ...] = (
    "nhac",
    "bai hat",
    "am nhac",
    "playlist",
    "nghe nhac",
    "music",
    "bai tap",
    "hit tho",
    "chanh niem",
    "thien",
    "thu gian",
    "mindfulness",
    "xu huong",
    "thong ke",
    "bieu do",
    "tom tat cam xuc",
    "lich su cam xuc",
    "cam xuc 7 ngay",
    "cam xuc 14 ngay",
    "cam xuc 30 ngay",
    "cam xuc tuan nay",
    "tuan nay cam xuc",
    "cam xuc thang nay",
    "thang nay cam xuc",
    "cam xuc cua minh",
    "cam xuc cua toi",
    "cam xuc hom nay",
    "cam xuc gan day",
    "tam trang cua minh",
    "tam trang cua toi",
    "tam trang tuan nay",
    "tam trang hom nay",
    "tam trang gan day",
    "trang thai cam xuc",
    "nhat ky cam xuc",
    "theo doi cam xuc",
    "bao cao cam xuc",
    "chi so cam xuc",
    "chi so cang thang",
    "diem cam xuc",
    "goi y nhac",
    "mo nhac",
    "bat nhac",
    "nhac nhe",
    "nhac thu gian",
    "nhac de ngu",
    "nghe gi",
    "emotion summary",
    "emotion trend",
    "emotion journal",
    "mood summary",
    "mood trend",
    "can thiep",
    "can thiep chu dong",
    "canh bao",
    "canh bao cam xuc",
    "canh bao khung hoang",
    "lich su canh bao",
    "lich su can thiep",
    "ho tro tam ly",
)

GLOBAL_TOOLS: list[ToolDefinition] = [
    GET_MY_UNREAD_NOTIFICATIONS,
    GET_MY_EMOTION_SUMMARY,
]

DEFAULT_ESSENTIAL_TOOLS: list[ToolDefinition] = [
    GET_MY_FRIENDS,
    GET_MY_FRIEND_REQUESTS,
    GET_MY_GROUPS,
    GET_MY_EMOTION_SUMMARY,
    GET_MY_UNREAD_NOTIFICATIONS,
    GET_TRENDING_POSTS,
]

_INTENT_DOMAIN_MAP: dict[str, str] = {
    "mental_health": "emotions",
    "emotion": "emotions",
    "group": "groups",
    "user_social": "social",
    "social": "social",
    "privacy": "account",
    "settings_support": "account",
    "notification": "account",
    "chat": "account",
    "auth": "account",
    "post": "content",
    "search": "content",
}


class ToolRouter:
    """Dynamically routes tool schemas to the LLM using 2-tier intent + surface routing.

    Strict invariant: Never returns more than MAX_ACTIVE_TOOLS (6) to guarantee sub-second
    inference latency and zero tool-calling hallucination.
    """

    def __init__(self, max_tools: int = MAX_ACTIVE_TOOLS):
        self.max_tools = max_tools

    def route(
        self,
        surface: SurfaceContext | None,
        matched_domains: Iterable[str] | None = None,
        ai_policy: str = "RESTRICTED",
        is_system_turn: bool = False,
        *,
        distress_level: str = "none",
        is_mental_health_turn: bool = False,
        message: str = "",
        include_action_proposal_tool: bool = False,
        turn_mode: str | None = None,
    ) -> list[ToolDefinition]:
        policy = str(ai_policy or "RESTRICTED").upper()

        # Hard tool suppression for non-tool TurnModes (prevents DEFAULT_ESSENTIAL_TOOLS
        # leakage on off-topic/casual/PFA/short-circuit turns).
        if turn_mode in {
            "general_fallback",
            "out_of_scope",
            "casual_chat",
            "mental_health_pfa",
            "crisis",
            "policy_restricted",
            "navigation",
        }:
            return []

        # Empathy / PFA isolation: never attach tools on acute PFA turns, and skip
        # tools on pure mental-health venting turns unless the user asks for music,
        # exercises, emotion analytics, or is in mixed_support_app mode.
        if distress_level == "acute_pfa":
            return []
        if is_mental_health_turn and message and turn_mode != "mixed_support_app":
            norm_msg = normalize_for_guard(message)
            if not any(cue in norm_msg for cue in _MENTAL_HEALTH_TOOL_CUES):
                return []

        # Pure APP_GUIDE how-to FAQ suppression: skip attaching tools when the user
        # is only asking how to use a feature (e.g. "làm sao đổi ảnh đại diện?")
        # without data-retrieval cues or global action intent. Non-howto APP_GUIDE
        # queries (e.g. "quyền riêng tư của mình đang là gì?") keep tools normally.
        if (
            turn_mode == "app_guide"
            and message
            and not include_action_proposal_tool
        ):
            norm_msg = normalize_for_guard(message)
            is_howto_faq = any(ind in norm_msg for ind in _HOWTO_INDICATORS)
            has_data_cue = any(
                ind in norm_msg for ind in _DATA_RETRIEVAL_INDICATORS
            ) or any(norm_msg.startswith(p) for p in _VIEW_DATA_PREFIXES)
            if is_howto_faq and not has_data_cue:
                return []

        norm_for_priority = normalize_for_guard(message) if message else ""
        padded_msg = f" {norm_for_priority} " if norm_for_priority else ""

        mapped_intent_domains: list[str] = []
        for domain in matched_domains or ():
            raw_domain = str(domain).lower()
            if raw_domain == "search" and padded_msg:
                if any(
                    kw in padded_msg
                    for kw in (" nguoi dung ", " nguoi ", " tai khoan ", " ban be ", " username ")
                ):
                    if "social" not in mapped_intent_domains:
                        mapped_intent_domains.append("social")
                elif any(kw in padded_msg for kw in (" nhom ", " group ", " cong dong ")):
                    if "groups" not in mapped_intent_domains:
                        mapped_intent_domains.append("groups")
                elif any(kw in padded_msg for kw in (" bai viet ", " bai ", " post ")):
                    if "content" not in mapped_intent_domains:
                        mapped_intent_domains.append("content")
                else:
                    for fallback_domain in ("groups", "social", "content"):
                        if fallback_domain not in mapped_intent_domains:
                            mapped_intent_domains.append(fallback_domain)
                continue
            mapped_key = _INTENT_DOMAIN_MAP.get(raw_domain)
            if mapped_key and mapped_key not in mapped_intent_domains:
                mapped_intent_domains.append(mapped_key)

        # When search/app domains co-occur with 'emotions' (e.g. "tìm kiếm bài viết về cảm xúc"),
        # keep explicit app domains ahead of emotions unless the user specifically asked for emotion tools.
        if "emotions" in mapped_intent_domains and len(mapped_intent_domains) > 1:
            if turn_mode == "mixed_support_app" or not any(
                cue in padded_msg
                for cue in (" tom tat cam xuc ", " xu huong ", " nhac ", " bai hat ", " hit tho ", " chanh niem ")
            ):
                mapped_intent_domains = [
                    d for d in mapped_intent_domains if d != "emotions"
                ] + ["emotions"]

        if (
            padded_msg
            and "emotions" not in mapped_intent_domains
            and any(
                cue in padded_msg
                for cue in (
                    " nhac ",
                    " bai nhac ",
                    " bai hat ",
                    " am nhac ",
                    " playlist ",
                    " nghe nhac ",
                    " music ",
                    " tom tat cam xuc ",
                    " xu huong cam xuc ",
                    " lich su canh bao ",
                    " lich su can thiep ",
                    " chanh niem ",
                    " hit tho ",
                )
            )
        ):
            mapped_intent_domains.insert(0, "emotions")

        tier1_tools: list[ToolDefinition] = []
        for mapped_key in mapped_intent_domains:
            tier1_tools.extend(DOMAIN_TOOLS.get(mapped_key, []))

        tier2_tools: list[ToolDefinition] = []
        surface_domain = self._resolve_surface_domain(surface)
        if surface_domain:
            tier2_tools.extend(DOMAIN_TOOLS.get(surface_domain, []))

        global_tools = [
            tool
            for tool in GLOBAL_TOOLS
            if not (is_system_turn and tool.name == GET_MY_EMOTION_SUMMARY.name)
        ]

        def _filter_allowed(tools: list[ToolDefinition]) -> list[ToolDefinition]:
            out = tools
            if is_system_turn:
                out = [t for t in out if t.name != GET_MY_EMOTION_SUMMARY.name]
            if policy != "FULL":
                out = [t for t in out if t.policy_scope == "public"]
            return out

        def _prioritize_by_message(tools: list[ToolDefinition]) -> list[ToolDefinition]:
            if not norm_for_priority or len(tools) <= 1:
                return tools
            padded = f" {norm_for_priority} "
            keyword_map: dict[str, tuple[str, ...]] = {
                "search_users": (" tim nguoi ", " tim kiem nguoi ", " tim ban ", " username "),
                "get_user_relationship": (" moi quan he ", " quan he "),
                "search_groups": (" tim nhom ", " tim kiem nhom ", " nhom ve "),
                "get_group_context": (
                    " chi tiet nhom ",
                    " quy tac nhom ",
                    " thong tin nhom ",
                    " thong tin chi tiet ",
                    " quy tac ",
                    " nhom ten ",
                ),
                "search_posts": (" tim bai viet ", " tim kiem bai viet ", " bai viet ve ", " bai viet noi ve ", " tim kiem cac bai viet "),
                "get_post_comments_summary": (" binh luan ", " comment "),
                "get_my_saved_posts": (" da luu ", " luu lai "),
                "get_unread_messages_summary": (" tin nhan ", " chua doc "),
                "get_my_intervention_history": (
                    " canh bao ",
                    " can thiep ",
                    " lich su canh bao ",
                    " lich su can thiep ",
                    " ho tro tam ly ",
                ),
                "get_recommended_music_for_mood": (
                    " nhac ",
                    " bai nhac ",
                    " bai hat ",
                    " am nhac ",
                    " playlist ",
                    " nghe nhac ",
                    " the loai nhac ",
                    " nghe gi ",
                    " music ",
                ),
                "get_my_emotion_trends": (
                    " xu huong ",
                    " bien dong ",
                    " tuan nay ",
                    " thang nay ",
                    " 7 ngay ",
                ),
                "get_mindfulness_exercises": (
                    " bai tap ",
                    " hit tho ",
                    " chanh niem ",
                    " thien ",
                    " mindfulness ",
                ),
            }
            prioritized: list[ToolDefinition] = []
            rest: list[ToolDefinition] = []
            for tool in tools:
                cues = keyword_map.get(tool.name)
                if cues and any(kw in padded for kw in cues):
                    prioritized.append(tool)
                else:
                    rest.append(tool)
            return prioritized + rest

        tier1_allowed = _prioritize_by_message(_filter_allowed(tier1_tools))
        tier2_allowed = _prioritize_by_message(_filter_allowed(tier2_tools))
        global_allowed = _filter_allowed(global_tools)

        should_attach_action_tool = policy == "FULL" and bool(
            include_action_proposal_tool
        )

        # Reserve 1 slot for propose_account_action when eligible
        read_budget = (
            max(self.max_tools - 1, 0) if should_attach_action_tool else self.max_tools
        )

        selected: list[ToolDefinition] = []
        seen: set[str] = set()

        def _take(pool: list[ToolDefinition], limit: int) -> None:
            added = 0
            for tool in pool:
                if len(selected) >= read_budget or added >= limit:
                    break
                if tool.name not in seen:
                    seen.add(tool.name)
                    selected.append(tool)
                    added += 1

        if not tier1_tools and not tier2_tools:
            _take(_filter_allowed(list(DEFAULT_ESSENTIAL_TOOLS)), read_budget)
        else:
            # Structured quota: prioritize 3 intent + 2 surface + 1 global
            _take(tier1_allowed, INTENT_SLOT_QUOTA)
            _take(tier2_allowed, SURFACE_SLOT_QUOTA)
            _take(global_allowed, GLOBAL_SLOT_QUOTA)
            # Spill remaining budget to intent -> surface -> global
            if len(selected) < read_budget:
                _take(tier1_allowed, read_budget - len(selected))
            if len(selected) < read_budget:
                _take(tier2_allowed, read_budget - len(selected))
            if len(selected) < read_budget:
                _take(global_allowed, read_budget - len(selected))

        if should_attach_action_tool and len(selected) < self.max_tools:
            if PROPOSE_ACCOUNT_ACTION.name not in seen:
                selected.append(PROPOSE_ACCOUNT_ACTION)

        return selected

    def _resolve_surface_domain(self, surface: SurfaceContext | None) -> str | None:
        if surface is None or not surface.screen:
            return None
        screen = surface.screen.lower()
        if screen.startswith("emotions") or screen.startswith("music"):
            return "emotions"
        if screen.startswith("groups"):
            return "groups"
        if screen.startswith("friends") or screen.startswith("social"):
            return "social"
        if (
            screen.startswith("settings")
            or screen.startswith("privacy")
            or screen.startswith("notifications")
            or screen.startswith("chat")
            or screen.startswith("messages")
        ):
            return "account"
        if (
            screen.startswith("posts")
            or screen.startswith("feed")
            or screen.startswith("profile")
        ):
            return "content"
        return None

    def get_openai_tools(
        self,
        surface: SurfaceContext | None,
        matched_domains: Iterable[str] | None = None,
        ai_policy: str = "RESTRICTED",
        is_system_turn: bool = False,
        *,
        distress_level: str = "none",
        is_mental_health_turn: bool = False,
        message: str = "",
        include_action_proposal_tool: bool = False,
        turn_mode: str | None = None,
    ) -> list[dict[str, Any]]:
        tools = self.route(
            surface,
            matched_domains=matched_domains,
            ai_policy=ai_policy,
            is_system_turn=is_system_turn,
            distress_level=distress_level,
            is_mental_health_turn=is_mental_health_turn,
            message=message,
            include_action_proposal_tool=include_action_proposal_tool,
            turn_mode=turn_mode,
        )
        return [tool.to_openai_tool() for tool in tools]


tool_router = ToolRouter()
