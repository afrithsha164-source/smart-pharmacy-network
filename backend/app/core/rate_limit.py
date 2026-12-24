"""Lightweight sliding-window rate limiter for public and auth endpoints."""

from __future__ import annotations

from collections import defaultdict, deque
import time

from fastapi import HTTPException, Request, status

from app.config import get_settings

_REQUEST_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


def rate_limit(scope: str, max_requests: int = 30, window_seconds: int = 60):
    """FastAPI dependency enforcing a per-IP sliding-window rate limit."""

    def _limiter(request: Request) -> None:
        settings = get_settings()
        if not getattr(settings, "RATE_LIMIT_ENABLED", True):
            return

        client_ip = request.client.host if request.client else "unknown"
        key = f"{scope}:{client_ip}"
        now = time.monotonic()
        bucket = _REQUEST_BUCKETS[key]

        while bucket and (now - bucket[0]) > window_seconds:
            bucket.popleft()

        if len(bucket) >= max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please slow down and try again shortly.",
            )
        bucket.append(now)

    return _limiter
