from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any, AsyncIterator, Optional, Sequence

import httpx
from app.core.settings import settings
from app.modules.chatbot.schemas import AssistantRespondRequest
from app.providers.base import LlmChunk, LlmGeneration, ToolCallInfo

logger = logging.getLogger("uvicorn.error")

EMPTY_RESPONSE_ERROR = "LLM returned an empty response"


def is_transient_error(exc: Exception) -> bool:
    if isinstance(exc, httpx.HTTPStatusError):
        status = exc.response.status_code
        return status in (408, 429) or 500 <= status < 600
    if isinstance(exc, httpx.TransportError):
        return True
    msg = str(exc).lower()
    transient_indicators = (
        "429",
        "rate limit",
        "503",
        "timeout",
        "connection error",
        "connection dropped",
        "service unavailable",
        EMPTY_RESPONSE_ERROR.lower(),
    )
    return any(ind in msg for ind in transient_indicators)


def _extract_retry_after(exc: Exception, default: float = 0.5) -> float:
    response = getattr(exc, "response", None)
    if response is not None:
        headers = getattr(response, "headers", None)
        if headers and hasattr(headers, "get"):
            retry_header = headers.get("retry-after")
            if retry_header is not None:
                try:
                    return max(0.5, min(float(retry_header), 10.0))
                except (ValueError, TypeError):
                    pass
    msg = str(exc)
    match = re.search(r"try again in (\d+(?:\.\d+)?)s", msg, re.IGNORECASE)
    if match:
        try:
            return max(0.5, min(float(match.group(1)), 10.0))
        except (ValueError, TypeError):
            pass
    return default


def _tool_call_payload(call: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": call["id"],
        "type": "function",
        "function": {"name": call["name"], "arguments": json.dumps(call["args"])},
    }


def _to_messages(prompt: str | Sequence[Any]) -> list[dict[str, Any]]:
    if isinstance(prompt, str):
        return [
            {
                "role": "system",
                "content": (
                    "Tuân thủ hệ thống trong prompt. "
                    "Chỉ dùng thông tin trong prompt/context, không bịa dữ liệu."
                ),
            },
            {"role": "user", "content": prompt},
        ]

    messages = []
    for item in prompt:
        if isinstance(item, dict):
            messages.append(item)
            continue
        role = {"human": "user", "ai": "assistant"}.get(item.type, item.type)
        message = {"role": role, "content": item.content}
        if role == "assistant" and getattr(item, "tool_calls", None):
            message["tool_calls"] = [
                _tool_call_payload(call) for call in item.tool_calls
            ]
        if role == "tool":
            message["tool_call_id"] = item.tool_call_id
        messages.append(message)
    return messages


def _flatten_tool_messages(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Converts assistant tool_calls + tool result messages into plain user context for providers (e.g., Gemini 3.x) that reject tool_calls without thought_signature."""
    flattened: list[dict[str, Any]] = []
    tool_outputs: list[str] = []
    for msg in messages:
        role = msg.get("role")
        if role == "assistant" and msg.get("tool_calls"):
            text = (msg.get("content") or "").strip()
            if text:
                flattened.append({"role": "assistant", "content": text})
            continue
        if role == "tool":
            content = (msg.get("content") or "").strip()
            if content:
                tool_outputs.append(content)
            continue
        flattened.append(msg)
    if tool_outputs:
        joined = "\n\n".join(tool_outputs)
        flattened.append(
            {
                "role": "user",
                "content": (
                    "[KẾT QUẢ TỪ CÔNG CỤ HỆ THỐNG]\n"
                    f"{joined}\n\n"
                    "Hãy tổng hợp thông tin trên và trả lời câu hỏi của người dùng "
                    "một cách tự nhiên, chính xác bằng tiếng Việt."
                ),
            }
        )
    return flattened


def _parse_tool_calls(calls: Sequence[dict[str, Any]]) -> tuple[ToolCallInfo, ...]:
    parsed = []
    for call in calls:
        function = call["function"]
        arguments = json.loads(function.get("arguments") or "{}")
        if not isinstance(arguments, dict):
            raise ValueError("LLM tool arguments must be a JSON object")
        parsed.append(ToolCallInfo(call["id"], function["name"], arguments))
    return tuple(parsed)


class OpenAICompatibleProvider:
    supports_chat_messages = True
    provider_name = "openai-compatible"

    def __init__(self, *, api_key: str, base_url: str, model: str, retry: bool = False):
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.model = model
        self._retry = retry
        self._omit_temperature = False
        self._client: httpx.AsyncClient | None = None

    def _get_client(self) -> httpx.AsyncClient:
        if not (self.api_key and self.base_url and self.model):
            raise RuntimeError(
                "LLM API key, base URL and model name must be configured"
            )
        if self._client is None or self._client.is_closed:
            read_timeout_s = max(settings.CHATBOT_LLM_TIMEOUT_MS, 1) / 1000.0
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(
                    connect=3.0,
                    read=read_timeout_s,
                    write=5.0,
                    pool=3.0,
                ),
                headers={"Authorization": f"Bearer {self.api_key}"},
            )
        return self._client

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    def _build_payload(
        self,
        prompt: str | Sequence[Any],
        request: AssistantRespondRequest,
        *,
        resolved_model: str,
        stream: bool,
        json_mode: bool,
        tools: list[dict[str, Any]] | None,
    ) -> dict[str, Any]:
        conversation = request.intent in ("mental_health", "emotion") or not (
            request.intent or request.contexts
        )
        payload: dict[str, Any] = {
            "model": resolved_model,
            "messages": _to_messages(prompt),
            "max_tokens": 1024,
            "stream": stream,
        }
        if not self._omit_temperature:
            payload["temperature"] = 0.2 if conversation else 0.05
        if tools:
            payload["tools"] = tools
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        return payload

    async def _post_chat_completions(self, payload: dict[str, Any]) -> httpx.Response:
        # Use UTF-8 JSON (ensure_ascii=False) so Vietnamese text isn't bloated 2x by \uXXXX escapes
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        return await self._get_client().post(
            f"{self.base_url}/chat/completions",
            content=body,
            headers={"Content-Type": "application/json"},
        )

    async def generate(
        self,
        prompt: str | Sequence[Any],
        request: AssistantRespondRequest,
        tools: Optional[list[dict[str, Any]]] = None,
        model: Optional[str] = None,
        json_mode: bool = False,
        allow_paid_fallback: bool = True,
    ) -> LlmGeneration:
        del allow_paid_fallback
        resolved_model = model or self.model
        payload = self._build_payload(
            prompt,
            request,
            resolved_model=resolved_model,
            stream=False,
            json_mode=json_mode,
            tools=tools,
        )
        for attempt in range(2):
            try:
                response = await self._post_chat_completions(payload)
                if (
                    response.status_code == 400
                    and "temperature" in payload
                    and "temperature" in response.text.lower()
                ):
                    self._omit_temperature = True
                    payload.pop("temperature", None)
                    response = await self._post_chat_completions(payload)
                if response.status_code == 400 and any(
                    m.get("role") == "tool" for m in payload.get("messages", [])
                ):
                    logger.warning(
                        "Tool synthesis 400 from %s (%s); retrying with flattened tool results",
                        self.base_url,
                        response.text[:300],
                    )
                    payload = {
                        **payload,
                        "messages": _flatten_tool_messages(payload["messages"]),
                    }
                    payload.pop("tools", None)
                    response = await self._post_chat_completions(payload)
                if response.status_code >= 400:
                    logger.warning(
                        "LLM HTTP %s from %s: %s",
                        response.status_code,
                        self.base_url,
                        response.text[:400],
                    )
                response.raise_for_status()
                data = response.json()
                choices = data.get("choices") or []
                choice = choices[0] if choices else {}
                message = choice.get("message") or {}
                content = (message.get("content") or "").strip()
                calls = _parse_tool_calls(message.get("tool_calls") or [])
                if not content and not calls:
                    raise RuntimeError(EMPTY_RESPONSE_ERROR)
                usage = data.get("usage") or {}
                return LlmGeneration(
                    content=content,
                    model=data.get("model") or resolved_model,
                    provider=self.provider_name,
                    tool_calls=calls,
                    finish_reason=choice.get("finish_reason"),
                    prompt_tokens=usage.get("prompt_tokens") or 0,
                    completion_tokens=usage.get("completion_tokens") or 0,
                )
            except Exception as exc:
                if attempt or not self._retry or not is_transient_error(exc):
                    raise
                await asyncio.sleep(_extract_retry_after(exc))
        raise RuntimeError("LLM retry limit exceeded")

    async def stream(
        self,
        prompt: str | Sequence[Any],
        request: AssistantRespondRequest,
        tools: Optional[list[dict[str, Any]]] = None,
        model: Optional[str] = None,
        json_mode: bool = False,
    ) -> AsyncIterator[LlmChunk]:
        resolved_model = model or self.model
        payload = self._build_payload(
            prompt,
            request,
            resolved_model=resolved_model,
            stream=True,
            json_mode=json_mode,
            tools=tools,
        )
        for attempt in range(2):
            emitted = False
            try:
                async for chunk in self._stream_response(payload, resolved_model):
                    emitted = True
                    yield chunk
                if not emitted:
                    raise RuntimeError(EMPTY_RESPONSE_ERROR)
                return
            except Exception as exc:
                if emitted or attempt or not self._retry or not is_transient_error(exc):
                    raise
                await asyncio.sleep(_extract_retry_after(exc))

    async def _stream_response(
        self, payload: dict[str, Any], model: str
    ) -> AsyncIterator[LlmChunk]:
        calls: dict[int, dict[str, Any]] = {}
        completed = False
        async with self._get_client().stream(
            "POST", f"{self.base_url}/chat/completions", json=payload
        ) as response:
            if response.status_code == 400 and any(
                m.get("role") == "tool" for m in payload.get("messages", [])
            ):
                err_body = (await response.aread()).decode("utf-8", errors="ignore")
                logger.warning(
                    "Stream tool synthesis 400 from %s (%s); retrying with flattened tool results",
                    self.base_url,
                    err_body[:300],
                )
                flattened_payload = {
                    **payload,
                    "messages": _flatten_tool_messages(payload["messages"]),
                }
                flattened_payload.pop("tools", None)
                async for chunk in self._stream_response(flattened_payload, model):
                    yield chunk
                return
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                raw = line[5:].strip()
                if raw == "[DONE]":
                    completed = True
                    break
                event = json.loads(raw)
                if event.get("error"):
                    raise RuntimeError("LLM service unavailable during streaming")
                model = event.get("model") or model
                choices = event.get("choices") or []
                if not choices:
                    continue
                completed = completed or bool(choices[0].get("finish_reason"))
                delta = choices[0].get("delta") or {}
                if content := delta.get("content"):
                    yield LlmChunk(content, model, self.provider_name)
                for part in delta.get("tool_calls") or []:
                    part_index = part.get("index")
                    if part_index is None:
                        part_id = part.get("id")
                        if part_id:
                            matched = next(
                                (idx for idx, c in calls.items() if c.get("id") == part_id),
                                None,
                            )
                            part_index = matched if matched is not None else len(calls)
                        else:
                            part_index = max(calls) if calls else 0
                    call = calls.setdefault(
                        part_index,
                        {"id": "", "function": {"name": "", "arguments": ""}},
                    )
                    if part.get("id"):
                        call["id"] = part["id"]
                    function = part.get("function") or {}
                    for field in ("name", "arguments"):
                        call["function"][field] += function.get(field) or ""
        if not completed:
            raise httpx.RemoteProtocolError("LLM stream ended before completion")
        if calls:
            yield LlmChunk(
                "",
                model,
                self.provider_name,
                _parse_tool_calls([calls[index] for index in sorted(calls)]),
            )
