from __future__ import annotations

import json
import unittest
from unittest.mock import AsyncMock, patch

import httpx
from langchain_core.messages import AIMessage, ToolMessage

from app.core.settings import settings
from app.modules.chatbot.schemas import AssistantRespondRequest
from app.providers.openai_compatible_provider import (
    EMPTY_RESPONSE_ERROR,
    OpenAICompatibleProvider,
)
from app.providers.resilient_provider import ResilientLlmProvider

TOOLS = [{"type": "function", "function": {"name": "friends"}}]


class OpenAICompatibleProviderTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.request = AssistantRespondRequest(userId="u1", message="hello")

    def provider(self, handler, *, host="primary", retry=False):
        provider = OpenAICompatibleProvider(
            api_key=f"{host}-key",
            base_url=f"https://{host}.example/v1/",
            model=f"{host}-model",
            retry=retry,
        )
        provider._client = httpx.AsyncClient(
            transport=httpx.MockTransport(handler),
            headers={"Authorization": f"Bearer {provider.api_key}"},
        )
        self.addAsyncCleanup(provider.aclose)
        return provider

    async def test_generation_sends_tools_and_reads_usage(self):
        def handler(request):
            body = json.loads(request.content)
            self.assertEqual(
                str(request.url), "https://primary.example/v1/chat/completions"
            )
            self.assertEqual(request.headers["Authorization"], "Bearer primary-key")
            self.assertEqual(body["model"], "primary-model")
            self.assertEqual(body["tools"], TOOLS)
            return httpx.Response(
                200,
                json={
                    "model": "resolved-model",
                    "choices": [
                        {
                            "finish_reason": "tool_calls",
                            "message": {
                                "tool_calls": [
                                    {
                                        "id": "call-1",
                                        "function": {
                                            "name": "friends",
                                            "arguments": '{"page":1}',
                                        },
                                    }
                                ]
                            },
                        }
                    ],
                    "usage": {"prompt_tokens": 11, "completion_tokens": 4},
                },
            )

        generation = await self.provider(handler).generate(
            "hi", self.request, tools=TOOLS
        )
        self.assertEqual(generation.model, "resolved-model")
        self.assertEqual(generation.tool_calls[0].args, {"page": 1})
        self.assertEqual(generation.finish_reason, "tool_calls")
        self.assertEqual(generation.prompt_tokens, 11)
        self.assertEqual(generation.completion_tokens, 4)

    async def test_synthesis_preserves_tool_messages_and_json_mode(self):
        def handler(request):
            body = json.loads(request.content)
            self.assertEqual(body["response_format"], {"type": "json_object"})
            call = body["messages"][0]["tool_calls"][0]
            self.assertEqual(json.loads(call["function"]["arguments"]), {"page": 1})
            self.assertEqual(body["messages"][1]["tool_call_id"], call["id"])
            return httpx.Response(
                200,
                json={
                    "choices": [{"message": {"content": '{"count":0}'}}],
                },
            )

        messages = [
            AIMessage(
                content="",
                tool_calls=[{"id": "call-1", "name": "friends", "args": {"page": 1}}],
            ),
            ToolMessage(content="[]", tool_call_id="call-1"),
        ]
        result = await self.provider(handler).generate(
            messages, self.request, json_mode=True
        )
        self.assertEqual(json.loads(result.content), {"count": 0})

    async def test_stream_assembles_fragmented_tool_calls(self):
        events = [
            {
                "delta": {
                    "tool_calls": [
                        {
                            "index": 0,
                            "id": "call-1",
                            "function": {
                                "name": "friends",
                                "arguments": '{"page":',
                            },
                        }
                    ]
                }
            },
            {"delta": {"tool_calls": [{"index": 0, "function": {"arguments": "1}"}}]}},
            {"delta": {}, "finish_reason": "tool_calls"},
        ]
        content = "".join(
            f"data: {json.dumps({'choices': [event]})}\n\n" for event in events
        )
        provider = self.provider(lambda request: httpx.Response(200, text=content))
        chunks = [
            chunk async for chunk in provider.stream("hi", self.request, tools=TOOLS)
        ]
        self.assertEqual(len(chunks), 1)
        self.assertEqual(chunks[0].tool_calls[0].args, {"page": 1})

    async def test_empty_generation_retries_once(self):
        responses = iter(["", "hello"])
        provider = self.provider(
            lambda request: httpx.Response(
                200,
                json={
                    "choices": [{"message": {"content": next(responses)}}],
                },
            ),
            retry=True,
        )
        with patch("asyncio.sleep", new=AsyncMock()) as sleep:
            result = await provider.generate("hi", self.request)
        self.assertEqual(result.content, "hello")
        sleep.assert_awaited_once()

    async def test_empty_stream_raises(self):
        provider = self.provider(
            lambda request: httpx.Response(200, text="data: [DONE]\n\n")
        )
        with self.assertRaisesRegex(RuntimeError, EMPTY_RESPONSE_ERROR):
            _ = [chunk async for chunk in provider.stream("hi", self.request)]

    async def test_rate_limit_fails_over_with_fallback_configuration(self):
        primary = self.provider(lambda request: httpx.Response(429))

        def handler(request):
            self.assertEqual(request.url.host, "fallback.example")
            self.assertEqual(request.headers["Authorization"], "Bearer fallback-key")
            self.assertEqual(json.loads(request.content)["model"], "fallback-model")
            return httpx.Response(
                200,
                json={
                    "choices": [{"message": {"content": "fallback response"}}],
                },
            )

        provider = ResilientLlmProvider(
            primary=primary, fallback=self.provider(handler, host="fallback")
        )
        result = await provider.generate("hi", self.request, model="primary-override")
        self.assertEqual(result.model, "fallback-model")
        self.assertEqual(provider.circuit_state, "OPEN")

    async def test_fallback_disabled_returns_primary_error(self):
        primary = self.provider(lambda request: httpx.Response(429))
        with patch.object(settings, "LLM_FALLBACK_ENABLED", False):
            provider = ResilientLlmProvider(primary=primary)
        with self.assertRaises(httpx.HTTPStatusError):
            await provider.generate("hi", self.request)
