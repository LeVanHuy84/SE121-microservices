import time
import unittest
from types import SimpleNamespace

from app.modules.chatbot.services.assistant_support.proposals import (
    build_proposal_from_meta_tool,
    detect_action_proposals,
    extract_cards,
    extract_proposals_from_llm_reply,
    is_explicit_action_request,
    sign_proposal_token,
    verify_proposal_token,
)


def _tc(name: str):
    return SimpleNamespace(name=name)


def _tr(data, success: bool = True):
    return SimpleNamespace(success=success, data=data)


class ProposalsTests(unittest.TestCase):
    def test_sign_and_verify_proposal_token(self) -> None:
        token, exp = sign_proposal_token(
            user_id="u1",
            conversation_id="c1",
            action_id="a1",
            action_name="mark_all_notifications_read",
            params={"x": 1},
            idempotency_key="idem-1",
            expires_at=int(time.time()) + 120,
        )
        ok, err = verify_proposal_token(
            token=token,
            user_id="u1",
            conversation_id="c1",
            action_id="a1",
            action_name="mark_all_notifications_read",
            params={"x": 1},
            idempotency_key="idem-1",
        )
        self.assertTrue(ok)
        self.assertIsNone(err)
        self.assertGreater(exp, int(time.time()))

        self.assertEqual(
            verify_proposal_token(
                token="bad-token",
                user_id="u1",
                conversation_id="c1",
                action_id="a1",
                action_name="mark_all_notifications_read",
                params={"x": 1},
                idempotency_key="idem-1",
            ),
            (False, "PROPOSAL_TOKEN_INVALID"),
        )
        self.assertEqual(
            verify_proposal_token(
                token="notanint.sig",
                user_id="u1",
                conversation_id="c1",
                action_id="a1",
                action_name="mark_all_notifications_read",
                params={"x": 1},
                idempotency_key="idem-1",
            ),
            (False, "PROPOSAL_TOKEN_INVALID"),
        )
        self.assertEqual(
            verify_proposal_token(
                token=token,
                user_id="other",
                conversation_id="c1",
                action_id="a1",
                action_name="mark_all_notifications_read",
                params={"x": 1},
                idempotency_key="idem-1",
            ),
            (False, "PROPOSAL_TOKEN_INVALID"),
        )

        expired_tok, _ = sign_proposal_token(
            user_id="u1",
            conversation_id="c1",
            action_id="a1",
            action_name="mark_all_notifications_read",
            params={},
            idempotency_key="idem-1",
            expires_at=int(time.time()) - 10,
        )
        self.assertEqual(
            verify_proposal_token(
                token=expired_tok,
                user_id="u1",
                conversation_id="c1",
                action_id="a1",
                action_name="mark_all_notifications_read",
                params={},
                idempotency_key="idem-1",
            ),
            (False, "PROPOSAL_TOKEN_EXPIRED"),
        )

    def test_extract_cards_covers_all_card_types(self) -> None:
        # Profile card
        profile_cards = extract_cards(
            (_tc("search_users"),),
            [_tr({"users": [{"id": "u2", "firstName": "An", "lastName": "Le", "mutualFriends": 3}]})],
        )
        self.assertEqual(profile_cards[0].payload.cardType, "profile")
        self.assertEqual(profile_cards[0].payload.metadata["inlineAction"], "send_friend_request")

        # Group card
        group_cards = extract_cards(
            (_tc("get_group_recommendations"),),
            [_tr({"groups": [{"id": "g1", "name": "Calm", "memberCount": 12}]})],
        )
        self.assertEqual(group_cards[0].payload.cardType, "group")
        self.assertEqual(group_cards[0].payload.metadata["inlineAction"], "join_group")

        # Music card
        music_cards = extract_cards(
            (_tc("get_recommended_music_for_mood"),),
            [_tr({"tracks": [{"id": "t1", "title": "Rain", "artist": "LoFi", "coverImage": {"url": "img"}, "audio": {"url": "aud"}}]})],
        )
        self.assertEqual(music_cards[0].payload.cardType, "music")

        # Post card
        post_cards = extract_cards(
            (_tc("get_trending_posts"),),
            [_tr({"posts": [{"id": "p1", "content": "a" * 90, "author": {"firstName": "B", "lastName": "C"}}]})],
        )
        self.assertEqual(post_cards[0].payload.cardType, "post")
        self.assertTrue(post_cards[0].payload.subtitle.endswith("..."))

        # Emotion card
        emotion_cards = extract_cards(
            (_tc("get_my_emotion_summary"),),
            [_tr({"dominantEmotion": "HAPPY"})],
        )
        self.assertEqual(emotion_cards[0].payload.cardType, "emotion")

    def test_extract_and_detect_proposals(self) -> None:
        reply = 'Ok\n```action\n{"actionName": "mark_all_notifications_read", "title": "Đọc hết"}\n```'
        cleaned, restricted = extract_proposals_from_llm_reply(reply, ai_policy="RESTRICTED")
        self.assertEqual(cleaned, "Ok")
        self.assertEqual(restricted, [])

        cleaned_full, full = extract_proposals_from_llm_reply(
            reply, ai_policy="FULL", user_id="u1", conversation_id="c1"
        )
        self.assertEqual(cleaned_full, "Ok")
        self.assertEqual(len(full), 1)

        self.assertFalse(is_explicit_action_request("làm sao đánh dấu đã đọc"))
        self.assertTrue(is_explicit_action_request("đánh dấu tất cả thông báo đã đọc"))

        req = SimpleNamespace(
            aiPolicy="FULL",
            userId="u1",
            conversationId="c1",
            message="hãy đánh dấu tất cả thông báo đã đọc giúp tôi",
        )
        self.assertEqual(len(detect_action_proposals(req, (), [])), 1)

        req_neg = SimpleNamespace(
            aiPolicy="FULL",
            userId="u1",
            conversationId="c1",
            message="đừng đánh dấu đã đọc",
        )
        self.assertEqual(detect_action_proposals(req_neg, (), []), [])

        prop, _ = build_proposal_from_meta_tool(
            {"action_name": "mark_all_notifications_read", "params": {}},
            ai_policy="FULL",
            user_id="u1",
            conversation_id="c1",
        )
        self.assertIsNotNone(prop)
        none_prop, _ = build_proposal_from_meta_tool(
            {"action_name": "mark_all_notifications_read"},
            ai_policy="RESTRICTED",
        )
        self.assertIsNone(none_prop)
