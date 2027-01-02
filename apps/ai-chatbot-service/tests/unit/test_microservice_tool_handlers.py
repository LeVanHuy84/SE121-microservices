import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

from app.modules.chatbot.tools.handlers import (
    MicroserviceToolHandlers,
    register_production_handlers,
)


def _make_ctx(screen: str = "home", entity_id: str | None = None):
    return SimpleNamespace(
        user_id="u1",
        auth_token="tok-1",
        surface=SimpleNamespace(screen=screen, entityId=entity_id),
    )


class MicroserviceToolHandlersTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.http = AsyncMock()
        self.handlers = MicroserviceToolHandlers(http_client=self.http)

    async def test_get_my_friends_loads_string_ids_and_handles_errors(self) -> None:
        self.http.get.side_effect = [
            {"data": ["u2"], "total": 1, "hasNextPage": False},
            {"id": "u2", "firstName": "An", "lastName": "Le", "extra": "ignored"},
        ]
        res = await self.handlers.get_my_friends({"limit": 5}, _make_ctx())
        self.assertEqual(res["total"], 1)
        self.assertEqual(res["friends"], [{"id": "u2", "firstName": "An", "lastName": "Le"}])
        self.assertFalse(res["hasNextPage"])

        self.http.get.side_effect = None
        self.http.get.return_value = {"_error": "timeout", "message": "timed out"}
        err = await self.handlers.get_my_friends({}, _make_ctx())
        self.assertEqual(err["_error"], "timeout")

        self.http.get.return_value = {"data": "not-a-list"}
        invalid = await self.handlers.get_my_friends({}, _make_ctx())
        self.assertEqual(invalid["_error"], "invalid_response")

    async def test_search_users_handles_empty_dict_list_and_error(self) -> None:
        self.assertEqual(await self.handlers.search_users({"query": "  "}, _make_ctx()), {"total": 0, "users": []})

        self.http.get.return_value = {"data": [{"id": "u1"}, {"id": "u2"}, {"id": "u3"}, {"id": "u4"}]}
        res = await self.handlers.search_users({"query": "an"}, _make_ctx())
        self.assertEqual(res["total"], 4)
        self.assertEqual(len(res["users"]), 3)

        self.http.get.return_value = [{"id": "u1"}]
        res_list = await self.handlers.search_users({"query": "an"}, _make_ctx())
        self.assertEqual(res_list["total"], 1)

        self.http.get.return_value = {"_error": "http_500"}
        err = await self.handlers.search_users({"query": "an"}, _make_ctx())
        self.assertEqual(err["_error"], "http_500")

    async def test_friend_requests_and_recommendations(self) -> None:
        self.http.get.return_value = {"data": [{"id": "r1"}]}
        self.assertEqual(await self.handlers.get_my_friend_requests({"limit": 3}, _make_ctx()), {"data": [{"id": "r1"}]})
        self.assertEqual(await self.handlers.get_friend_recommendations({"limit": 3}, _make_ctx()), {"data": [{"id": "r1"}]})

        self.http.get.return_value = {"_error": "connection_error"}
        self.assertEqual((await self.handlers.get_my_friend_requests({}, _make_ctx()))["_error"], "connection_error")
        self.assertEqual((await self.handlers.get_friend_recommendations({}, _make_ctx()))["_error"], "connection_error")

    async def test_get_user_relationship_from_surface_name_and_missing(self) -> None:
        missing = await self.handlers.get_user_relationship({}, _make_ctx())
        self.assertFalse(missing["found"])

        self.http.get.return_value = {"status": "FRIEND"}
        res = await self.handlers.get_user_relationship({}, _make_ctx(screen="profile", entity_id="u9"))
        self.assertEqual(res["status"], "FRIEND")

        self.http.get.side_effect = [
            {"data": [{"id": "u10"}]},
            {"status": "NONE"},
        ]
        res2 = await self.handlers.get_user_relationship({"target_name": "Binh"}, _make_ctx())
        self.assertEqual(res2["status"], "NONE")

        self.http.get.side_effect = [{"data": []}]
        not_found = await self.handlers.get_user_relationship({"target_name": "Ghost"}, _make_ctx())
        self.assertFalse(not_found["found"])

    async def test_group_handlers_cover_success_and_error_paths(self) -> None:
        self.assertEqual(await self.handlers.search_groups({"query": ""}, _make_ctx()), {"total": 0, "groups": []})

        self.http.get.return_value = {"groups": [{"id": "g1"}]}
        res = await self.handlers.search_groups({"query": "tam ly"}, _make_ctx())
        self.assertEqual(res["total"], 1)

        self.http.get.return_value = {"_error": "timeout"}
        self.assertEqual((await self.handlers.search_groups({"query": "tam ly"}, _make_ctx()))["_error"], "timeout")

        # get_group_context: missing, surface, lookup by name, error
        self.assertFalse((await self.handlers.get_group_context({}, _make_ctx()))["found"])
        self.http.get.return_value = {"id": "g1", "name": "Calm"}
        self.assertEqual(
            (await self.handlers.get_group_context({}, _make_ctx(screen="groups/detail", entity_id="g1")))["id"],
            "g1",
        )
        self.http.get.side_effect = [{"data": [{"id": "g2"}]}, {"id": "g2"}]
        self.assertEqual((await self.handlers.get_group_context({"group_name": "Calm"}, _make_ctx()))["id"], "g2")
        self.http.get.side_effect = [{"data": []}]
        self.assertFalse((await self.handlers.get_group_context({"group_name": "None"}, _make_ctx()))["found"])
        self.http.get.side_effect = None
        self.http.get.return_value = {"_error": "http_404"}
        self.assertEqual(
            (await self.handlers.get_group_context({"group_id": "g9"}, _make_ctx()))["_error"],
            "http_404",
        )

        # my_groups, invitations, recommendations
        self.http.get.return_value = {"data": [{"id": "g1"}]}
        self.assertEqual(await self.handlers.get_my_groups({}, _make_ctx()), {"data": [{"id": "g1"}]})
        self.assertEqual(await self.handlers.get_group_invitations({}, _make_ctx()), {"data": [{"id": "g1"}]})
        self.assertEqual(await self.handlers.get_group_recommendations({}, _make_ctx()), {"data": [{"id": "g1"}]})

        self.http.get.return_value = {"_error": "http_500"}
        self.assertEqual((await self.handlers.get_my_groups({}, _make_ctx()))["_error"], "http_500")
        self.assertEqual((await self.handlers.get_group_invitations({}, _make_ctx()))["_error"], "http_500")
        self.assertEqual((await self.handlers.get_group_recommendations({}, _make_ctx()))["_error"], "http_500")

    async def test_emotion_and_music_handlers(self) -> None:
        self.http.get.return_value = {"dominant": "calm"}
        self.assertEqual(await self.handlers.get_my_emotion_summary({"days": 7}, _make_ctx()), {"dominant": "calm"})
        self.assertNotIn("params", self.http.get.call_args_list[-1].kwargs)
        self.assertEqual(await self.handlers.get_my_emotion_trends({"period": "month"}, _make_ctx()), {"dominant": "calm"})
        self.assertEqual(
            self.http.get.call_args_list[-1].kwargs["params"],
            {"window": "30d"},
        )
        music = await self.handlers.get_recommended_music_for_mood({"mood": "buồn"}, _make_ctx())
        self.assertEqual(music["requestedMood"], "buồn")
        mindfulness = await self.handlers.get_mindfulness_exercises({"emotion_type": "lo âu"}, _make_ctx())
        self.assertEqual(mindfulness["dominant"], "calm")
        self.assertEqual(mindfulness["requestedEmotion"], "lo âu")
        self.assertNotIn("params", self.http.get.call_args_list[-1].kwargs)

        self.http.get.return_value = [{"id": "i1", "riskLevel": "HIGH_RISK"}]
        history = await self.handlers.get_my_intervention_history({"limit": 99}, _make_ctx())
        self.assertEqual(history, [{"id": "i1", "riskLevel": "HIGH_RISK"}])
        self.assertEqual(
            self.http.get.call_args_list[-1].args[0],
            "/emotions/interventions/history",
        )
        self.assertEqual(
            self.http.get.call_args_list[-1].kwargs["params"],
            {"limit": 20},
        )

        self.http.get.return_value = {"_error": "timeout"}
        self.assertEqual((await self.handlers.get_my_emotion_summary({}, _make_ctx()))["_error"], "timeout")
        self.assertEqual((await self.handlers.get_my_emotion_trends({}, _make_ctx()))["_error"], "timeout")
        self.assertEqual((await self.handlers.get_recommended_music_for_mood({}, _make_ctx()))["_error"], "timeout")
        self.assertEqual((await self.handlers.get_mindfulness_exercises({}, _make_ctx()))["_error"], "timeout")
        self.assertEqual((await self.handlers.get_my_intervention_history({}, _make_ctx()))["_error"], "timeout")

    async def test_content_and_feed_handlers(self) -> None:
        long_text = "x" * 150
        self.http.get.return_value = {
            "data": [
                {
                    "item": {
                        "postId": "p1",
                        "content": long_text,
                        "author": {"firstName": "An", "lastName": "Tran"},
                        "mediaPreviews": [{"url": "https://img/1.png"}],
                        "reactionCount": 12,
                        "commentCount": 3,
                    }
                }
            ]
        }
        trending = await self.handlers.get_trending_posts({"limit": 10}, _make_ctx())
        self.assertEqual(len(trending["posts"]), 1)
        self.assertEqual(trending["posts"][0]["authorName"], "An Tran")
        self.assertEqual(trending["posts"][0]["thumbnailUrl"], "https://img/1.png")
        self.assertTrue(trending["posts"][0]["content"].endswith("..."))

        self.assertEqual(await self.handlers.search_posts({"query": " "}, _make_ctx()), {"total": 0, "posts": []})
        self.http.get.return_value = {"posts": [{"id": "p1"}, {"id": "p2"}]}
        self.assertEqual((await self.handlers.search_posts({"query": "vui"}, _make_ctx()))["total"], 2)
        self.assertEqual((await self.handlers.get_my_posts_overview({"limit": 5}, _make_ctx()))["total"], 2)

        # comments summary: no posts -> empty message
        self.http.get.side_effect = [{"data": []}]
        empty_comments = await self.handlers.get_post_comments_summary({}, _make_ctx())
        self.assertEqual(empty_comments["total"], 0)

        # comments summary: from surface entity
        self.http.get.side_effect = None
        self.http.get.return_value = {"comments": [{"id": "c1"}]}
        cs = await self.handlers.get_post_comments_summary({}, _make_ctx(screen="posts/detail", entity_id="p9"))
        self.assertEqual(cs["postId"], "p9")
        self.assertEqual(cs["total"], 1)

        # comments summary: fallback from /posts/me
        self.http.get.side_effect = [{"data": [{"id": "p1"}]}, {"data": [{"id": "c2"}]}]
        cs2 = await self.handlers.get_post_comments_summary({}, _make_ctx())
        self.assertEqual(cs2["postId"], "p1")

        # saved posts
        self.http.get.side_effect = None
        self.http.get.return_value = {"data": [{"id": "s1"}]}
        saved = await self.handlers.get_my_saved_posts({"limit": 5}, _make_ctx())
        self.assertEqual(saved["total"], 1)

        # error paths
        self.http.get.return_value = {"_error": "http_500"}
        self.assertEqual((await self.handlers.get_trending_posts({}, _make_ctx()))["_error"], "http_500")
        self.assertEqual((await self.handlers.search_posts({"query": "a"}, _make_ctx()))["_error"], "http_500")
        self.assertEqual((await self.handlers.get_my_posts_overview({}, _make_ctx()))["_error"], "http_500")
        self.assertEqual((await self.handlers.get_post_comments_summary({"post_id": "p1"}, _make_ctx()))["_error"], "http_500")
        self.assertEqual((await self.handlers.get_my_saved_posts({}, _make_ctx()))["_error"], "http_500")

    async def test_account_safety_handlers_and_registration(self) -> None:
        self.http.get.return_value = {"notifications": [{"id": "n1"}]}
        self.assertEqual((await self.handlers.get_my_unread_notifications({}, _make_ctx()))["total"], 1)

        self.http.get.return_value = {
            "conversations": [
                {"id": "c1", "name": "Group A", "unreadCount": 3},
                {"id": "c2", "name": "Group B", "unreadCount": 0},
                "invalid",
            ]
        }
        unread = await self.handlers.get_unread_messages_summary({"limit": 50}, _make_ctx())
        self.assertEqual(unread["totalConversations"], 3)
        self.assertEqual(unread["totalUnreadMessages"], 3)
        self.assertEqual(len(unread["unreadConversations"]), 1)

        self.http.get.return_value = {"privacy": "friends"}
        self.assertEqual(await self.handlers.get_my_privacy_settings({}, _make_ctx()), {"privacy": "friends"})

        self.http.get.return_value = {"_error": "http_503"}
        self.assertEqual((await self.handlers.get_my_unread_notifications({}, _make_ctx()))["_error"], "http_503")
        self.assertEqual((await self.handlers.get_unread_messages_summary({}, _make_ctx()))["_error"], "http_503")
        self.assertEqual((await self.handlers.get_my_privacy_settings({}, _make_ctx()))["_error"], "http_503")

        dispatcher = MagicMock()
        register_production_handlers(dispatcher, http_client=self.http)
        self.assertEqual(dispatcher.register_handler.call_count, 23)
