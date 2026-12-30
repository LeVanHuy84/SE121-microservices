import unittest
from unittest.mock import AsyncMock, MagicMock

import httpx

from app.modules.chatbot.tools.http_client import GatewayHttpClient


def _make_response(status_code: int, payload, url: str = "http://gateway/api/v1/test") -> httpx.Response:
    request = httpx.Request("GET", url)
    return httpx.Response(status_code=status_code, json=payload, request=request)


class GatewayHttpClientTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.mock_async_client = AsyncMock()
        self.mock_async_client.is_closed = False
        self.client = GatewayHttpClient(
            base_url="http://gateway:4000",
            timeout_seconds=1.5,
            client=self.mock_async_client,
        )

    def test_base_url_appends_api_v1_and_builds_headers(self) -> None:
        self.assertEqual(self.client.base_url, "http://gateway:4000/api/v1")
        headers = self.client._build_headers(
            auth_token="Bearer my-secret-token",
            headers={"X-Custom": "1"},
        )
        self.assertEqual(headers["Authorization"], "Bearer my-secret-token")
        self.assertEqual(headers["X-Custom"], "1")
        self.assertIn("x-internal-key", headers)

    def test_unwrap_data_handles_envelope_plain_and_non_json(self) -> None:
        r1 = _make_response(200, {"success": True, "data": {"id": "1"}})
        self.assertEqual(self.client._unwrap_data(r1), {"id": "1"})

        r2 = _make_response(200, {"items": [1, 2]})
        self.assertEqual(self.client._unwrap_data(r2), {"items": [1, 2]})

        r3 = MagicMock()
        r3.json.side_effect = ValueError("not json")
        self.assertEqual(self.client._unwrap_data(r3), {"status": "ok"})

    async def test_get_success_and_error_branches(self) -> None:
        self.mock_async_client.get.return_value = _make_response(200, {"success": True, "data": {"ok": True}})
        self.assertEqual(await self.client.get("/ok"), {"ok": True})

        self.mock_async_client.get.side_effect = httpx.TimeoutException("timeout")
        self.assertEqual((await self.client.get("/t"))["_error"], "timeout")

        resp = httpx.Response(503, text="unavailable", request=httpx.Request("GET", "http://g/x"))
        self.mock_async_client.get.side_effect = httpx.HTTPStatusError("err", request=resp.request, response=resp)
        res = await self.client.get("/h")
        self.assertEqual(res["_error"], "http_503")
        self.assertEqual(res["status"], 503)

        self.mock_async_client.get.side_effect = httpx.ConnectError("conn fail")
        self.assertEqual((await self.client.get("/c"))["_error"], "connection_error")

        self.mock_async_client.get.side_effect = RuntimeError("boom")
        self.assertEqual((await self.client.get("/u"))["_error"], "unexpected_error")

    async def test_post_success_and_error_branches(self) -> None:
        self.mock_async_client.post.return_value = _make_response(200, {"success": True, "data": {"created": True}})
        self.assertEqual(await self.client.post("/items", json_body={"name": "a"}), {"created": True})

        self.mock_async_client.post.side_effect = httpx.TimeoutException("timeout")
        self.assertEqual((await self.client.post("/t"))["_error"], "timeout")

        resp = httpx.Response(400, text="bad", request=httpx.Request("POST", "http://g/x"))
        self.mock_async_client.post.side_effect = httpx.HTTPStatusError("err", request=resp.request, response=resp)
        self.assertEqual((await self.client.post("/h"))["_error"], "http_400")

        self.mock_async_client.post.side_effect = httpx.ConnectError("conn fail")
        self.assertEqual((await self.client.post("/c"))["_error"], "connection_error")

        self.mock_async_client.post.side_effect = RuntimeError("boom")
        self.assertEqual((await self.client.post("/u"))["_error"], "unexpected_error")

    async def test_patch_success_and_error_branches(self) -> None:
        self.mock_async_client.patch.return_value = _make_response(200, {"success": True, "data": {"updated": True}})
        self.assertEqual(await self.client.patch("/items/1", json_body={"name": "b"}), {"updated": True})

        self.mock_async_client.patch.side_effect = httpx.TimeoutException("timeout")
        self.assertEqual((await self.client.patch("/t"))["_error"], "timeout")

        resp = httpx.Response(404, text="missing", request=httpx.Request("PATCH", "http://g/x"))
        self.mock_async_client.patch.side_effect = httpx.HTTPStatusError("err", request=resp.request, response=resp)
        self.assertEqual((await self.client.patch("/h"))["_error"], "http_404")

        self.mock_async_client.patch.side_effect = httpx.ConnectError("conn fail")
        self.assertEqual((await self.client.patch("/c"))["_error"], "connection_error")

        self.mock_async_client.patch.side_effect = RuntimeError("boom")
        self.assertEqual((await self.client.patch("/u"))["_error"], "unexpected_error")

    async def test_close_only_closes_owned_client(self) -> None:
        await self.client.close()
        self.mock_async_client.aclose.assert_not_called()

        owned = GatewayHttpClient(base_url="http://gateway:4000/api/v1")
        owned._client = AsyncMock()
        owned._client.is_closed = False
        await owned.close()
        owned._client.aclose.assert_awaited_once()
