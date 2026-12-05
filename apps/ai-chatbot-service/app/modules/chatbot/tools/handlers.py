from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.modules.chatbot.tools.dispatcher import ToolExecutionContext
from app.modules.chatbot.tools.http_client import GatewayHttpClient, gateway_http_client

logger = logging.getLogger("uvicorn.error")


class MicroserviceToolHandlers:
    """Production handlers querying downstream microservices via api-gateway HTTP endpoints.

    Every handler:
    1. Forwards user auth token if available.
    2. Enforces circuit-breaker / timeout.
    3. Propagates downstream errors explicitly instead of fabricating mock data.
    """

    def __init__(self, http_client: GatewayHttpClient | None = None):
        self.http_client = http_client or gateway_http_client

    @staticmethod
    def _error_result(
        tool_name: str, res: dict[str, Any], default_message: str
    ) -> dict[str, Any]:
        message = res.get("message") or default_message
        logger.warning(
            "Tool %s failed (%s): %s",
            tool_name,
            res.get("_error", "unknown_error"),
            message,
        )
        return {
            "_error": res.get("_error", "downstream_error"),
            "error": message,
        }

    # ==========================================================================
    # Social Domain Handlers
    # ==========================================================================
    async def get_my_friends(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = min(args.get("limit", 5), 10)
        res = await self.http_client.get(
            "/social/friends/me",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_friends",
                res,
                "Không thể lấy danh sách bạn bè lúc này.",
            )
        page = res if isinstance(res, dict) else {}
        items = page.get("data", page.get("friends", res))
        if not isinstance(items, list):
            return self._error_result(
                "get_my_friends",
                {"_error": "invalid_response"},
                "Không thể đọc danh sách bạn bè lúc này.",
            )

        async def load_friend(item: Any) -> dict[str, Any]:
            if isinstance(item, str):
                profile = await self.http_client.get(
                    f"/users/{item}", auth_token=ctx.auth_token
                )
                return (
                    profile
                    if isinstance(profile, dict) and "_error" not in profile
                    else {}
                )
            return item if isinstance(item, dict) else {}

        profiles = await asyncio.gather(*(load_friend(item) for item in items[:limit]))
        friends = [
            {
                key: profile[key]
                for key in (
                    "id",
                    "name",
                    "firstName",
                    "lastName",
                    "displayName",
                    "fullName",
                    "avatarUrl",
                )
                if key in profile
            }
            for profile in profiles
        ]
        return {
            "total": page.get(
                "total",
                len(items) if page.get("hasNextPage") is False else None,
            ),
            "friends": friends,
            "hasNextPage": bool(page.get("hasNextPage")) or len(items) > limit,
        }

    async def search_users(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        query = str(args.get("query", "")).strip()
        if not query:
            return {"total": 0, "users": []}
        res = await self.http_client.get(
            "/search/users",
            params={"q": query, "limit": 3},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "search_users",
                res,
                "Không thể tìm kiếm người dùng lúc này.",
            )
        if isinstance(res, dict):
            users = res.get("data") or res.get("users") or []
            return {"total": len(users), "users": users[:3]}
        if isinstance(res, list):
            return {"total": len(res), "users": res[:3]}
        return res

    async def get_my_friend_requests(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = args.get("limit", 10)
        res = await self.http_client.get(
            "/social/requests",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_friend_requests",
                res,
                "Không thể lấy danh sách lời mời kết bạn lúc này.",
            )
        return res

    async def get_friend_recommendations(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = args.get("limit", 5)
        res = await self.http_client.get(
            "/social/friends/recommend",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_friend_recommendations",
                res,
                "Không thể lấy gợi ý bạn bè lúc này.",
            )
        return res

    async def get_user_relationship(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        target_id = args.get("target_user_id", "")
        if not target_id:
            return {"error": "Thiếu mã target_user_id cần kiểm tra"}
        res = await self.http_client.get(
            f"/social/relationship/{target_id}",
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_user_relationship",
                res,
                "Không thể kiểm tra mối quan hệ người dùng lúc này.",
            )
        return res

    async def get_my_blocked_list(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = args.get("limit", 10)
        res = await self.http_client.get(
            "/social/blocked",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_blocked_list",
                res,
                "Không thể lấy danh sách người dùng đã chặn lúc này.",
            )
        return res

    # ==========================================================================
    # Groups Domain Handlers
    # ==========================================================================
    async def get_group_context(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        group_id = args.get("group_id") or (ctx.surface.entityId if ctx.surface else "")
        if not group_id:
            return {"error": "Không tìm thấy mã nhóm cần tra cứu thông tin."}
        res = await self.http_client.get(
            f"/groups/{group_id}",
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_group_context",
                res,
                "Không thể lấy thông tin nhóm lúc này.",
            )
        return res

    async def get_my_groups(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = args.get("limit", 10)
        res = await self.http_client.get(
            "/groups/my-groups",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_groups",
                res,
                "Không thể lấy danh sách nhóm.",
            )
        return res

    async def get_group_invitations(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = args.get("limit", 5)
        res = await self.http_client.get(
            "/groups/invited-groups",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_group_invitations",
                res,
                "Không thể lấy lời mời vào nhóm lúc này.",
            )
        return res

    async def get_group_recommendations(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = args.get("limit", 5)
        res = await self.http_client.get(
            "/groups/recommendations",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_group_recommendations",
                res,
                "Không thể lấy gợi ý nhóm lúc này.",
            )
        return res

    # ==========================================================================
    # Emotions & Music Domain Handlers
    # ==========================================================================
    async def get_my_emotion_summary(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        days = args.get("days", 7)
        res = await self.http_client.get(
            "/emotions/summary",
            params={"days": days},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_emotion_summary",
                res,
                "Không thể lấy tóm tắt cảm xúc lúc này.",
            )
        return res

    async def get_my_emotion_trends(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        period = str(args.get("period", "week")).strip().lower()
        window_map = {
            "day": "1d",
            "1d": "1d",
            "today": "1d",
            "week": "7d",
            "7d": "7d",
            "month": "30d",
            "30d": "30d",
        }
        window = window_map.get(period, "7d")
        res = await self.http_client.get(
            "/emotions/trend",
            params={"window": window},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_emotion_trends",
                res,
                "Không thể lấy xu hướng cảm xúc lúc này.",
            )
        return res

    async def get_recommended_music_for_mood(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        mood = args.get("mood", "thư giãn")
        res = await self.http_client.get(
            "/musics/recommendations",
            params={"mood": mood},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_recommended_music_for_mood",
                res,
                "Không thể lấy gợi ý âm nhạc lúc này.",
            )
        return res

    async def get_mindfulness_exercises(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        emotion = args.get("emotion_type", "căng thẳng")
        res = await self.http_client.get(
            "/emotions/insights",
            params={"emotion": emotion},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_mindfulness_exercises",
                res,
                "Không thể lấy bài tập thư giãn lúc này.",
            )
        return res

    # ==========================================================================
    # Content & Feed Domain Handlers
    # ==========================================================================
    async def get_trending_posts(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = min(args.get("limit", 3), 5)
        res = await self.http_client.get(
            "/feeds/trending",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_trending_posts",
                res,
                "Không thể lấy bài viết thịnh hành lúc này.",
            )

        posts_data = []
        raw_items = (
            res.get("data")
            if isinstance(res, dict)
            else (res if isinstance(res, list) else [])
        )
        for item in raw_items[:limit]:
            if isinstance(item, dict):
                content = str(item.get("content", ""))
                snippet = (content[:120] + "...") if len(content) > 120 else content
                author = item.get("author") or {}
                posts_data.append(
                    {
                        "id": item.get("id") or item.get("_id"),
                        "authorName": author.get("name")
                        or author.get("username")
                        or "Người dùng Sentimeta",
                        "content": snippet,
                        "likeCount": item.get("reactionCount")
                        or item.get("reactions")
                        or 0,
                        "commentCount": item.get("commentCount")
                        or item.get("comments")
                        or 0,
                    }
                )
        return {"posts": posts_data}

    async def get_my_posts_overview(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = args.get("limit", 5)
        res = await self.http_client.get(
            "/posts/me",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_posts_overview",
                res,
                "Không thể lấy thông tin bài viết.",
            )
        return res

    async def get_post_comments_summary(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        post_id = args.get("post_id") or (ctx.surface.entityId if ctx.surface else "")
        if not post_id:
            return {"error": "Không có mã post_id để xem bình luận."}
        res = await self.http_client.get(
            "/comments",
            params={"postId": post_id, "limit": 5},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_post_comments_summary",
                res,
                "Không thể lấy bình luận bài viết lúc này.",
            )
        return res

    async def get_my_saved_posts(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = args.get("limit", 5)
        res = await self.http_client.get(
            "/shares/me",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_saved_posts",
                res,
                "Không thể lấy danh sách bài viết đã lưu lúc này.",
            )
        return res

    # ==========================================================================
    # Account & Safety Domain Handlers
    # ==========================================================================
    async def get_my_unread_notifications(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = args.get("limit", 5)
        res = await self.http_client.get(
            "/notifications",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_unread_notifications",
                res,
                "Không thể lấy thông báo chưa đọc lúc này.",
            )
        return res

    async def get_my_privacy_settings(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        res = await self.http_client.get(
            f"/users/{ctx.user_id}",
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_privacy_settings",
                res,
                "Không thể lấy cài đặt quyền riêng tư vào lúc này.",
            )
        return res

    async def get_my_moderation_history(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = args.get("limit", 5)
        res = await self.http_client.get(
            "/reports",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_moderation_history",
                res,
                "Không thể lấy lịch sử kiểm duyệt lúc này.",
            )
        return res


def register_production_handlers(
    dispatcher, http_client: GatewayHttpClient | None = None
) -> None:
    handlers = MicroserviceToolHandlers(http_client)
    dispatcher.register_handler("get_my_friends", handlers.get_my_friends)
    dispatcher.register_handler("search_users", handlers.search_users)
    dispatcher.register_handler(
        "get_my_friend_requests", handlers.get_my_friend_requests
    )
    dispatcher.register_handler(
        "get_friend_recommendations", handlers.get_friend_recommendations
    )
    dispatcher.register_handler("get_user_relationship", handlers.get_user_relationship)
    dispatcher.register_handler("get_my_blocked_list", handlers.get_my_blocked_list)
    dispatcher.register_handler("get_group_context", handlers.get_group_context)
    dispatcher.register_handler("get_my_groups", handlers.get_my_groups)
    dispatcher.register_handler("get_group_invitations", handlers.get_group_invitations)
    dispatcher.register_handler(
        "get_group_recommendations", handlers.get_group_recommendations
    )
    dispatcher.register_handler(
        "get_my_emotion_summary", handlers.get_my_emotion_summary
    )
    dispatcher.register_handler("get_my_emotion_trends", handlers.get_my_emotion_trends)
    dispatcher.register_handler(
        "get_recommended_music_for_mood", handlers.get_recommended_music_for_mood
    )
    dispatcher.register_handler(
        "get_mindfulness_exercises", handlers.get_mindfulness_exercises
    )
    dispatcher.register_handler("get_trending_posts", handlers.get_trending_posts)
    dispatcher.register_handler("get_my_posts_overview", handlers.get_my_posts_overview)
    dispatcher.register_handler(
        "get_post_comments_summary", handlers.get_post_comments_summary
    )
    dispatcher.register_handler("get_my_saved_posts", handlers.get_my_saved_posts)
    dispatcher.register_handler(
        "get_my_unread_notifications", handlers.get_my_unread_notifications
    )
    dispatcher.register_handler(
        "get_my_privacy_settings", handlers.get_my_privacy_settings
    )
    dispatcher.register_handler(
        "get_my_moderation_history", handlers.get_my_moderation_history
    )
