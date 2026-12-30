import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

from bson import ObjectId

from app.modules.analysis.enums import EmotionTimeWindowEnum, TargetTypeEnum
from app.modules.analysis.repositories.emotion import EmotionAggregateRepository
from app.modules.analysis.repositories.outbox import (
    ModerationRepository,
    OutboxRepository,
    TaskRepository,
)


def _make_cursor(docs: list[dict]):
    cursor = MagicMock()
    cursor.sort.return_value = cursor
    cursor.limit.return_value = cursor
    cursor.to_list = AsyncMock(return_value=docs)
    return cursor


class AnalysisRepositoriesTests(unittest.IsolatedAsyncioTestCase):
    async def test_emotion_aggregate_repository_crud_and_queries(self) -> None:
        oid = ObjectId()
        col = MagicMock()
        col.insert_one = AsyncMock(return_value=SimpleNamespace(inserted_id=oid))
        col.update_one = AsyncMock(return_value=SimpleNamespace(matched_count=1))
        col.find_one = AsyncMock(return_value={"_id": oid, "userId": "u1"})
        col.find = MagicMock(return_value=_make_cursor([{"_id": oid, "userId": "u1"}]))
        col.count_documents = AsyncMock(return_value=4)

        repo = EmotionAggregateRepository(col)

        saved = await repo.save({"userId": "u1", "createdAt": datetime.now(timezone.utc)})
        self.assertEqual(saved["_id"], str(oid))

        self.assertIsNone(await repo.update("not-an-oid", {"a": 1}))
        updated = await repo.update(str(oid), {"finalEmotion": "HAPPY"})
        self.assertEqual(updated["_id"], str(oid))

        col.update_one.return_value = SimpleNamespace(matched_count=0)
        self.assertIsNone(await repo.update(str(oid), {"finalEmotion": "SAD"}))

        self.assertIsNone(await repo.get_by_id("bad-id"))
        self.assertEqual((await repo.get_by_id(str(oid)))["_id"], str(oid))
        self.assertEqual((await repo.get_by_target("t1", "POST"))["_id"], str(oid))

        self.assertEqual(len(await repo.get_user_recent_analyses("u1", 5)), 1)
        now = datetime.now(timezone.utc)
        self.assertEqual(len(await repo.get_by_user_since("u1", now)), 1)
        self.assertEqual(
            len(await repo.get_by_user_in_time_window("u1", EmotionTimeWindowEnum.LAST_7_DAYS, now)),
            1,
        )
        self.assertEqual(
            len(await repo.get_history("u1", now, now, cursor=now, limit=10)),
            1,
        )
        self.assertEqual(len(await repo.get_all_for_summary("u1", now, now)), 1)
        self.assertEqual(len(await repo.get_by_user_in_date_range("u1", now, now)), 1)
        self.assertEqual(
            await repo.count_by_user_in_time_window("u1", EmotionTimeWindowEnum.LAST_30_DAYS, now),
            4,
        )

    async def test_outbox_task_and_moderation_repositories(self) -> None:
        oid = ObjectId()
        col = MagicMock()
        col.insert_one = AsyncMock(return_value=SimpleNamespace(inserted_id=oid))
        col.find_one = AsyncMock(return_value={"_id": oid, "processed": True})
        col.update_one = AsyncMock(return_value=SimpleNamespace(matched_count=1))
        col.update_many = AsyncMock(return_value=SimpleNamespace(modified_count=2))
        col.find = MagicMock(return_value=_make_cursor([{"_id": oid, "processed": False}]))

        outbox_repo = OutboxRepository(col)
        self.assertEqual((await outbox_repo.save_outbox({"processed": False}))["_id"], str(oid))
        self.assertIsNone(await outbox_repo.get_outbox_by_id("bad"))
        self.assertEqual((await outbox_repo.get_outbox_by_id(str(oid)))["_id"], str(oid))
        self.assertEqual(len(await outbox_repo.get_pending_outboxes(10)), 1)
        self.assertIsNone(await outbox_repo.mark_outbox_as_processed("bad"))
        self.assertEqual((await outbox_repo.mark_outbox_as_processed(str(oid)))["_id"], str(oid))
        self.assertEqual(await outbox_repo.mark_many_processed(["bad"]), 0)
        self.assertEqual(await outbox_repo.mark_many_processed([str(oid), "bad"]), 2)

        col.update_one.return_value = SimpleNamespace(matched_count=0)
        self.assertIsNone(await outbox_repo.mark_outbox_as_processed(str(oid)))
        col.update_one.return_value = SimpleNamespace(matched_count=1)

        task_repo = TaskRepository(col)
        self.assertEqual((await task_repo.save_task({"status": "FAILED"}))["_id"], str(oid))
        self.assertIsNone(await task_repo.get_by_id("bad"))
        self.assertEqual((await task_repo.get_by_id(str(oid)))["_id"], str(oid))
        self.assertEqual((await task_repo.get_by_target("t1", TargetTypeEnum.POST))["_id"], str(oid))
        self.assertIsNone(await task_repo.update_task("bad", {"retryCount": 1}))
        self.assertEqual((await task_repo.update_task(str(oid), {"retryCount": 1}))["_id"], str(oid))
        self.assertEqual(len(await task_repo.find_failed_tasks(3)), 1)

        mod_repo = ModerationRepository(col)
        self.assertEqual((await mod_repo.save_moderation({"targetId": "t1"}))["_id"], str(oid))
        self.assertIsNone(await mod_repo.get_by_id("bad"))
        self.assertEqual((await mod_repo.get_by_id(str(oid)))["_id"], str(oid))
        self.assertEqual((await mod_repo.get_by_target("t1", TargetTypeEnum.POST))["_id"], str(oid))
        self.assertIsNone(await mod_repo.update_moderation("bad", {"status": "SAFE"}))
        self.assertEqual((await mod_repo.update_moderation(str(oid), {"status": "SAFE"}))["_id"], str(oid))
