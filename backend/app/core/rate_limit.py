"""Rate limiting interface and in-process sliding-window limiter (NFR-SEC-10)."""

import threading
import time
from abc import ABC, abstractmethod
from collections import defaultdict, deque

from fastapi import Depends, Request

from app.core.config import Settings, get_settings
from app.core.exceptions import RateLimitError


class RateLimiter(ABC):
    """Abstract rate limiter interface so in-memory limiter can be swapped for Redis/proxy."""

    @abstractmethod
    def check_and_consume(self, key: str, *, limit: int, window_seconds: int) -> None:
        """Record an attempt for key or raise RateLimitError if limit exceeded."""

    @abstractmethod
    def reset(self) -> None:
        """Clear recorded attempts (primarily for testing)."""


class InMemorySlidingWindowRateLimiter(RateLimiter):
    """Thread-safe in-process sliding-window rate limiter.

    Note: In-process state is per worker process and is not shared across multiple
    API replicas (see backend/README.md). Production deployments use CMP-02 or Redis.
    """

    def __init__(self, clock=time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)

    def check_and_consume(self, key: str, *, limit: int, window_seconds: int) -> None:
        now = self._clock()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._buckets[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(1, int(bucket[0] + window_seconds - now) + 1)
                raise RateLimitError(retry_after=retry_after)
            bucket.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


_default_login_rate_limiter = InMemorySlidingWindowRateLimiter()


def get_login_rate_limiter() -> RateLimiter:
    """FastAPI dependency returning the configured login rate limiter."""
    return _default_login_rate_limiter


def extract_client_ip(request: Request) -> str:
    """The address of the client that connected.

    The X-Forwarded-For header is not read here: anyone can send it, so a client
    could name a new address on every attempt and never reach the limit. Behind a
    reverse proxy, uvicorn replaces the address with the forwarded one, but only for
    requests from a proxy listed in FORWARDED_ALLOW_IPS (.env.example)."""
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def enforce_login_rate_limit(
    request: Request,
    settings: Settings = Depends(get_settings),
    limiter: RateLimiter = Depends(get_login_rate_limiter),
) -> None:
    """Enforce NFR-SEC-10: max 10 login attempts per minute per client IP."""
    client_ip = extract_client_ip(request)
    limiter.check_and_consume(
        f"login:{client_ip}",
        limit=settings.login_rate_limit_requests,
        window_seconds=settings.login_rate_limit_window_seconds,
    )


def enforce_access_request_rate_limit(
    request: Request,
    settings: Settings = Depends(get_settings),
    limiter: RateLimiter = Depends(get_login_rate_limiter),
) -> None:
    """EP-01 is public like login, so it has the same limit per client IP
    (docs/ISSUES.md #23), counted separately from login attempts."""
    client_ip = extract_client_ip(request)
    limiter.check_and_consume(
        f"access-request:{client_ip}",
        limit=settings.login_rate_limit_requests,
        window_seconds=settings.login_rate_limit_window_seconds,
    )
