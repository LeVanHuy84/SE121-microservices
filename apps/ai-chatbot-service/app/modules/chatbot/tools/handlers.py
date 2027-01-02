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
    @staticmethod
    def _extract_total(res: Any, items: list[Any]) -> int | None:
        if isinstance(res, dict):
            if res.get("total") is not None:
                return res["total"]
            if res.get("hasNextPage") is True:
                return None
        return len(items)

    async def _hydrate_user_profiles(
        self, items: list[Any], limit: int, ctx: ToolExecutionContext
    ) -> list[dict[str, Any]]:
        profile_keys = (
            "id",
            "username",
            "name",
            "firstName",
            "lastName",
            "displayName",
            "fullName",
            "avatarUrl",
        )

        async def load_profile(item: Any) -> dict[str, Any]:
            if isinstance(item, str):
                profile = await self.http_client.get(
                    f"/users/{item}", auth_token=ctx.auth_token
                )
                return (
                    profile
                    if isinstance(profile, dict) and "_error" not in profile
                    else {"id": item}
                )
            return item if isinstance(item, dict) else {}

        profiles = await asyncio.gather(*(load_profile(item) for item in items[:limit]))
        return [
            {key: profile[key] for key in profile_keys if key in profile}
            for profile in profiles
        ]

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

        friends = await self._hydrate_user_profiles(items, limit, ctx)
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
            params={"query": query, "limit": 3},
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
            return {"total": self._extract_total(res, users), "users": users[:3]}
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
        if isinstance(res, dict) and isinstance(res.get("data"), list):
            items = res["data"]
            if items and isinstance(items[0], str):
                hydrated = await self._hydrate_user_profiles(items, limit, ctx)
                return {
                    "total": self._extract_total(res, items),
                    "data": hydrated,
                    "hasNextPage": bool(res.get("hasNextPage")) or len(items) > limit,
                }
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
        target_id = str(args.get("target_user_id") or "").strip()
        target_name = str(args.get("target_name") or "").strip()

        if not target_id and ctx.surface and ctx.surface.screen.startswith("profile") and ctx.surface.entityId:
            target_id = ctx.surface.entityId

        if not target_id and target_name:
            search_res = await self.http_client.get(
                "/search/users",
                params={"query": target_name, "limit": 1},
                auth_token=ctx.auth_token,
            )
            users = (
                search_res.get("data") or search_res.get("users") or []
                if isinstance(search_res, dict)
                else (search_res if isinstance(search_res, list) else [])
            )
            if users and isinstance(users[0], dict):
                target_id = str(users[0].get("id") or users[0].get("userId") or "").strip()

        if not target_id:
            return {
                "found": False,
                "message": (
                    f"Không tìm thấy người dùng '{target_name}' để kiểm tra quan hệ."
                    if target_name
                    else "Vui lòng cho biết tên người dùng cần kiểm tra mối quan hệ."
                ),
            }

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

    # ==========================================================================
    # Groups Domain Handlers
    # ==========================================================================
    async def search_groups(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        query = str(args.get("query", "")).strip()
        if not query:
            return {"total": 0, "groups": []}
        res = await self.http_client.get(
            "/search/groups",
            params={"query": query, "limit": 5},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "search_groups",
                res,
                "Không thể tìm kiếm nhóm lúc này.",
            )
        groups = (
            res.get("data") or res.get("groups") or []
            if isinstance(res, dict)
            else (res if isinstance(res, list) else [])
        )
        return {"total": len(groups), "groups": groups[:5]}

    async def get_group_context(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        group_id = str(args.get("group_id") or "").strip()
        group_name = str(args.get("group_name") or "").strip()

        if not group_id and ctx.surface and ctx.surface.screen.startswith("groups") and ctx.surface.entityId:
            group_id = ctx.surface.entityId

        if not group_id and group_name:
            search_res = await self.http_client.get(
                "/search/groups",
                params={"query": group_name, "limit": 1},
                auth_token=ctx.auth_token,
            )
            groups = (
                search_res.get("data") or search_res.get("groups") or []
                if isinstance(search_res, dict)
                else (search_res if isinstance(search_res, list) else [])
            )
            if groups and isinstance(groups[0], dict):
                group_id = str(groups[0].get("id") or groups[0].get("_id") or "").strip()

        if not group_id:
            return {
                "found": False,
                "message": (
                    f"Không tìm thấy nhóm nào phù hợp với tên '{group_name}'."
                    if group_name
                    else "Vui lòng cho biết tên nhóm cần tra cứu thông tin."
                ),
            }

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
        del args
        res = await self.http_client.get(
            "/emotions/summary",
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
            params={"limit": 5},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_recommended_music_for_mood",
                res,
                "Không thể lấy gợi ý âm nhạc lúc này.",
            )
        if isinstance(res, dict) and mood and "requestedMood" not in res:
            return {**res, "requestedMood": mood}
        return res

    async def get_mindfulness_exercises(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        emotion = args.get("emotion_type")
        res = await self.http_client.get(
            "/emotions/insights",
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_mindfulness_exercises",
                res,
                "Không thể lấy bài tập thư giãn lúc này.",
            )
        if isinstance(res, dict) and emotion and "requestedEmotion" not in res:
            return {**res, "requestedEmotion": emotion}
        return res

    async def get_my_intervention_history(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        raw_limit = args.get("limit", 10)
        try:
            limit = max(1, min(int(raw_limit), 20))
        except (TypeError, ValueError):
            limit = 10
        res = await self.http_client.get(
            "/emotions/interventions/history",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_my_intervention_history",
                res,
                "Không thể lấy lịch sử cảnh báo và hỗ trợ tâm lý lúc này.",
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
        for raw in raw_items[:limit]:
            if isinstance(raw, dict):
                item = raw.get("item") if isinstance(raw.get("item"), dict) else raw
                content = str(item.get("content") or "")
                snippet = (content[:120] + "...") if len(content) > 120 else content
                author = item.get("author") or item.get("user") or {}
                full_name = " ".join(
                    part.strip()
                    for part in (author.get("firstName"), author.get("lastName"))
                    if isinstance(part, str) and part.strip()
                )
                media = item.get("mediaPreviews") or []
                thumb = (
                    media[0].get("url")
                    if isinstance(media, list) and media and isinstance(media[0], dict)
                    else item.get("thumbnailUrl")
                )
                posts_data.append(
                    {
                        "id": item.get("postId") or item.get("id") or raw.get("id") or raw.get("_id"),
                        "authorName": author.get("name")
                        or author.get("username")
                        or full_name
                        or "Người dùng Sentimeta",
                        "content": snippet,
                        "thumbnailUrl": thumb,
                        "likeCount": item.get("reactionCount")
                        or item.get("reactions")
                        or 0,
                        "commentCount": item.get("commentCount")
                        or item.get("comments")
                        or 0,
                    }
                )
        return {"posts": posts_data}

    async def search_posts(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        query = str(args.get("query", "")).strip()
        if not query:
            return {"total": 0, "posts": []}
        res = await self.http_client.get(
            "/search/posts",
            params={"query": query, "limit": 5},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "search_posts",
                res,
                "Không thể tìm kiếm bài viết lúc này.",
            )
        items = (
            res.get("data") or res.get("posts") or []
            if isinstance(res, dict)
            else (res if isinstance(res, list) else [])
        )
        return {"total": self._extract_total(res, items), "posts": items[:5]}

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
        items = (
            res.get("data") or res.get("posts") or []
            if isinstance(res, dict)
            else (res if isinstance(res, list) else [])
        )
        return {"total": self._extract_total(res, items), "posts": items[:limit]}

    async def get_post_comments_summary(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        post_id = str(args.get("post_id") or "").strip()
        if not post_id and ctx.surface and ctx.surface.screen.startswith("posts") and ctx.surface.entityId:
            post_id = ctx.surface.entityId

        if not post_id:
            my_posts = await self.http_client.get(
                "/posts/me",
                params={"limit": 1},
                auth_token=ctx.auth_token,
            )
            items = (
                my_posts.get("data") or my_posts.get("posts") or []
                if isinstance(my_posts, dict)
                else (my_posts if isinstance(my_posts, list) else [])
            )
            if items and isinstance(items[0], dict):
                post_id = str(items[0].get("id") or items[0].get("_id") or "").strip()

        if not post_id:
            return {
                "total": 0,
                "comments": [],
                "message": "Bạn chưa có bài viết nào để tóm tắt bình luận.",
            }

        res = await self.http_client.get(
            "/comments",
            params={"rootId": post_id, "rootType": "POST", "limit": 5},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_post_comments_summary",
                res,
                "Không thể lấy bình luận bài viết lúc này.",
            )
        items = (
            res.get("data") or res.get("comments") or []
            if isinstance(res, dict)
            else (res if isinstance(res, list) else [])
        )
        return {"postId": post_id, "total": len(items), "comments": items[:5]}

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
        items = (
            res.get("data") or []
            if isinstance(res, dict)
            else (res if isinstance(res, list) else [])
        )
        return {"total": len(items), "savedPosts": items[:limit]}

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
        items = (
            res.get("data") or res.get("notifications") or []
            if isinstance(res, dict)
            else (res if isinstance(res, list) else [])
        )
        unread_items = [
            n
            for n in items
            if not isinstance(n, dict) or n.get("isRead") is not True
        ]
        return {
            "total": None
            if (isinstance(res, dict) and res.get("hasNextPage") is True)
            else len(unread_items),
            "notifications": unread_items[:limit],
        }

    async def get_unread_messages_summary(
        self, args: dict[str, Any], ctx: ToolExecutionContext
    ) -> Any:
        limit = min(args.get("limit", 10), 20)
        res = await self.http_client.get(
            "/chats/conversations",
            params={"limit": limit},
            auth_token=ctx.auth_token,
        )
        if isinstance(res, dict) and "_error" in res:
            return self._error_result(
                "get_unread_messages_summary",
                res,
                "Không thể kiểm tra tin nhắn chưa đọc lúc này.",
            )
        items = (
            res.get("data") or res.get("conversations") or []
            if isinstance(res, dict)
            else (res if isinstance(res, list) else [])
        )
        unread_convs = []
        total_unread = 0
        for conv in items:
            if not isinstance(conv, dict):
                continue
            unread = int(conv.get("unreadCount") or 0)
            if unread > 0:
                total_unread += unread
                unread_convs.append(
                    {
                        "id": conv.get("id") or conv.get("_id"),
                        "name": conv.get("name") or conv.get("title") or "Cuộc trò chuyện",
                        "unreadCount": unread,
                    }
                )
        return {
            "totalConversations": len(items),
            "totalUnreadMessages": total_unread,
            "unreadConversations": unread_convs[:5],
        }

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
        if isinstance(res, dict):
            privacy_keys = (
                "privacy",
                "privacySettings",
                "profileVisibility",
                "allowFriendRequestsFrom",
                "showOnlineStatus",
                "isPrivate",
                "proactiveInterventionOptIn",
                "aiPolicy",
            )
            projected = {k: res[k] for k in privacy_keys if k in res}
            if projected:
                return projected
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
    dispatcher.register_handler("search_groups", handlers.search_groups)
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
        "get_my_intervention_history", handlers.get_my_intervention_history
    )
    dispatcher.register_handler(
        "get_recommended_music_for_mood", handlers.get_recommended_music_for_mood
    )
    dispatcher.register_handler(
        "get_mindfulness_exercises", handlers.get_mindfulness_exercises
    )
    dispatcher.register_handler("get_trending_posts", handlers.get_trending_posts)
    dispatcher.register_handler("search_posts", handlers.search_posts)
    dispatcher.register_handler("get_my_posts_overview", handlers.get_my_posts_overview)
    dispatcher.register_handler(
        "get_post_comments_summary", handlers.get_post_comments_summary
    )
    dispatcher.register_handler("get_my_saved_posts", handlers.get_my_saved_posts)
    dispatcher.register_handler(
        "get_my_unread_notifications", handlers.get_my_unread_notifications
    )
    dispatcher.register_handler(
        "get_unread_messages_summary", handlers.get_unread_messages_summary
    )
    dispatcher.register_handler(
        "get_my_privacy_settings", handlers.get_my_privacy_settings
    )
