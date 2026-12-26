from __future__ import annotations

import asyncio
import logging
import time
from typing import Any, AsyncIterator, Optional, Sequence

import httpx

from app.core.settings import settings
from app.modules.chatbot.schemas import AssistantRespondRequest
from app.providers.base import LlmChunk, LlmGeneration, LlmProvider
from app.providers.openai_compatible_provider import (
    OpenAICompatibleProvider,
    is_transient_error,
)

logger = logging.getLogger("uvicorn.error")

STREAM_TRUNCATION_NOTICE = (
    "\n\n*(Kết nối gián đoạn tạm thời — bạn nhắn tiếp để mình hỗ trợ nhé.)*"
)


class CircuitOpenSkippedError(RuntimeError):
    """Raised when a low-priority background job is skipped due to open circuit."""


def _is_rate_limit_error(exc: Exception) -> bool:
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code == 429
    name = type(exc).__name__.lower()
    msg = str(exc).lower()
    return "ratelimit" in name or "429" in msg or "rate limit" in msg


def _is_non_outage_client_error(exc: Exception) -> bool:
    """HTTP 400 errors (e.g. upstream safety/content-policy refusal on a single adversarial prompt)
    are per-request rejections, not provider outages, so they must not trip the circuit breaker."""
    return isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 400


class ResilientLlmProvider:
    """Protect the primary endpoint with a circuit breaker and optional fallback."""

    supports_chat_messages: bool = True

    def __init__(
        self,
        primary: LlmProvider | None = None,
        fallback: OpenAICompatibleProvider | None = None,
        failure_threshold: int | None = None,
        cooldown_seconds: float | None = None,
    ) -> None:
        if (
            fallback is None
            and settings.LLM_FALLBACK_ENABLED
            and settings.LLM_FALLBACK_API_KEY
            and settings.LLM_FALLBACK_BASE_URL
            and settings.LLM_FALLBACK_MODEL_NAME
        ):
            fallback = OpenAICompatibleProvider(
                api_key=settings.LLM_FALLBACK_API_KEY,
                base_url=settings.LLM_FALLBACK_BASE_URL,
                model=settings.LLM_FALLBACK_MODEL_NAME,
            )
        self.fallback = fallback
        self.primary: LlmProvider = (
            primary
            if primary is not None
            else OpenAICompatibleProvider(
                api_key=settings.LLM_API_KEY,
                base_url=settings.LLM_BASE_URL,
                model=settings.LLM_MODEL_NAME,
                retry=fallback is None,
            )
        )
        self.failure_threshold = (
            failure_threshold
            if failure_threshold is not None
            else settings.LLM_CIRCUIT_BREAKER_FAILURE_THRESHOLD
        )
        self.cooldown_seconds = (
            cooldown_seconds
            if cooldown_seconds is not None
            else settings.LLM_CIRCUIT_BREAKER_COOLDOWN_SECONDS
        )
        self._state: str = "CLOSED"
        self._consecutive_failures: int = 0
        self._first_failure_at: float = 0.0
        self._opened_until: float = 0.0
        self._probe_lock = asyncio.Lock()
        self._probe_in_flight: bool = False

    @property
    def circuit_state(self) -> str:
        if self._state == "OPEN" and time.monotonic() >= self._opened_until:
            self._state = "HALF_OPEN"
        return self._state

    def _record_success(self) -> None:
        self._state = "CLOSED"
        self._consecutive_failures = 0
        self._first_failure_at = 0.0
        self._opened_until = 0.0

    def _record_failure(self, exc: Exception) -> None:
        if _is_non_outage_client_error(exc):
            return
        now = time.monotonic()
        if _is_rate_limit_error(exc) or self._state == "HALF_OPEN":
            self._state = "OPEN"
            cooldown = (
                min(self.cooldown_seconds, 15.0)
                if _is_rate_limit_error(exc)
                else self.cooldown_seconds
            )
            self._opened_until = now + cooldown
            self._consecutive_failures = self.failure_threshold
            logger.warning(
                "[ResilientLLM] Circuit breaker tripped to OPEN for %.1fs (%s)",
                cooldown,
                exc,
            )
            return

        if now - self._first_failure_at > 60.0:
            self._consecutive_failures = 0
            self._first_failure_at = now
        if self._consecutive_failures == 0:
            self._first_failure_at = now
        self._consecutive_failures += 1

        if self._consecutive_failures >= self.failure_threshold:
            self._state = "OPEN"
            self._opened_until = now + self.cooldown_seconds
            logger.warning(
                "[ResilientLLM] Circuit breaker tripped to OPEN after %d failures (%s)",
                self._consecutive_failures,
                exc,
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
        state = self.circuit_state

        if not allow_paid_fallback and state != "CLOSED":
            raise CircuitOpenSkippedError(
                f"Background generation skipped while circuit is {state}"
            )

        if state == "OPEN":
            if allow_paid_fallback and self.fallback is not None:
                return await self.fallback.generate(
                    prompt, request, tools=tools, model=None, json_mode=json_mode
                )
            raise CircuitOpenSkippedError("Primary LLM circuit breaker is OPEN")

        if state == "HALF_OPEN":
            async with self._probe_lock:
                if self._probe_in_flight:
                    if allow_paid_fallback and self.fallback is not None:
                        return await self.fallback.generate(
                            prompt,
                            request,
                            tools=tools,
                            model=None,
                            json_mode=json_mode,
                        )
                    raise CircuitOpenSkippedError(
                        "Primary LLM circuit breaker probe already in flight"
                    )
                self._probe_in_flight = True
            try:
                res = await self.primary.generate(
                    prompt, request, tools=tools, model=model, json_mode=json_mode
                )
                self._record_success()
                return res
            except Exception as exc:
                if not is_transient_error(exc):
                    raise
                if allow_paid_fallback:
                    self._record_failure(exc)
                if allow_paid_fallback and self.fallback is not None:
                    return await self.fallback.generate(
                        prompt, request, tools=tools, model=None, json_mode=json_mode
                    )
                raise
            finally:
                self._probe_in_flight = False

        # CLOSED state
        try:
            res = await self.primary.generate(
                prompt, request, tools=tools, model=model, json_mode=json_mode
            )
            self._record_success()
            return res
        except Exception as exc:
            if not is_transient_error(exc):
                raise
            self._record_failure(exc)
            if allow_paid_fallback and self.fallback is not None:
                return await self.fallback.generate(
                    prompt, request, tools=tools, model=None, json_mode=json_mode
                )
            raise

    async def stream(
        self,
        prompt: str | Sequence[Any],
        request: AssistantRespondRequest,
        tools: Optional[list[dict[str, Any]]] = None,
        model: Optional[str] = None,
        json_mode: bool = False,
    ) -> AsyncIterator[LlmChunk]:
        state = self.circuit_state

        if state == "OPEN":
            if self.fallback is not None:
                async for chunk in self.fallback.stream(
                    prompt, request, tools=tools, model=None, json_mode=json_mode
                ):
                    yield chunk
                return
            raise CircuitOpenSkippedError("Primary LLM circuit breaker is OPEN")

        acquired_probe = False
        if state == "HALF_OPEN":
            async with self._probe_lock:
                if self._probe_in_flight:
                    if self.fallback is not None:
                        async for chunk in self.fallback.stream(
                            prompt,
                            request,
                            tools=tools,
                            model=None,
                            json_mode=json_mode,
                        ):
                            yield chunk
                        return
                    raise CircuitOpenSkippedError(
                        "Primary LLM circuit breaker probe already in flight"
                    )
                self._probe_in_flight = True
                acquired_probe = True

        last_chunk: LlmChunk | None = None
        try:
            async for chunk in self.primary.stream(
                prompt, request, tools=tools, model=model, json_mode=json_mode
            ):
                last_chunk = chunk
                yield chunk
            self._record_success()
        except Exception as exc:
            transient = is_transient_error(exc)
            if transient:
                self._record_failure(exc)
            if last_chunk is None:
                if not transient:
                    raise
                if self.fallback is not None:
                    async for f_chunk in self.fallback.stream(
                        prompt, request, tools=tools, model=None, json_mode=json_mode
                    ):
                        yield f_chunk
                    return
                raise
            yield LlmChunk(
                content=STREAM_TRUNCATION_NOTICE,
                model=last_chunk.model,
                provider=last_chunk.provider,
            )
        finally:
            if acquired_probe:
                self._probe_in_flight = False


resilient_llm_provider = ResilientLlmProvider()


def get_default_llm_provider() -> LlmProvider:
    if settings.CHATBOT_LLM_STUB_MODE:
        from app.providers.stub_provider import StubLlmProvider

        return StubLlmProvider()
    if settings.LLM_FALLBACK_ENABLED:
        return resilient_llm_provider
    return resilient_llm_provider.primary


async def close_llm_providers() -> None:
    for adapter in (resilient_llm_provider.primary, resilient_llm_provider.fallback):
        if isinstance(adapter, OpenAICompatibleProvider):
            await adapter.aclose()
