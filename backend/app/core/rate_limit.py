"""Rate limiting (NFR-SEC-10): an interface and two sliding-window limiters.

- InMemorySlidingWindowRateLimiter keeps the attempts in this process.
- RedisSlidingWindowRateLimiter keeps them in Redis, so every API process counts the
  same attempts (NFR-SCL-01, docs/ISSUES.md #12).

LOGIN_RATE_LIMIT_BACKEND chooses one ("memory" or "redis").
"""

import logging
import threading
import time
import uuid
from abc import ABC, abstractmethod
from collections import defaultdict, deque
from functools import lru_cache

import redis
from fastapi import Depends, Request
from redis.backoff import NoBackoff
from redis.retry import Retry

from app.core.config import Settings, get_settings
from app.core.exceptions import RateLimitError

logger = logging.getLogger(__name__)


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


class RedisSlidingWindowRateLimiter(RateLimiter):
    """The same sliding window, kept in Redis: one sorted set per key, holding the
    time of each attempt.

    One transaction removes the attempts older than the window, adds this one and
    counts them. Over the limit, this attempt is taken out again (a refused attempt
    does not count, as in memory) and RateLimitError is raised.

    If Redis cannot be reached, the attempt is allowed and a warning is logged:
    people can still sign in, and the account lockout (FR-UM-04) still applies.
    """

    PREFIX = "omis:rate-limit:"

    def __init__(self, client: redis.Redis, clock=time.time) -> None:
        self._redis = client
        self._clock = clock  # wall-clock time: the same in every API process

    def check_and_consume(self, key: str, *, limit: int, window_seconds: int) -> None:
        name = self.PREFIX + key
        now = self._clock()
        attempt = f"{now}:{uuid.uuid4().hex}"
        try:
            pipe = self._redis.pipeline(transaction=True)
            pipe.zremrangebyscore(name, "-inf", now - window_seconds)
            pipe.zadd(name, {attempt: now})
            pipe.zcard(name)
            pipe.zrange(name, 0, 0, withscores=True)
            pipe.expire(name, window_seconds)
            _removed, _added, count, oldest, _expire = pipe.execute()
            if count <= limit:
                return
            self._redis.zrem(name, attempt)
        except redis.RedisError as exc:
            logger.warning("Rate limit not checked, Redis is unavailable: %r", exc)
            return
        first = oldest[0][1] if oldest else now
        raise RateLimitError(retry_after=max(1, int(first + window_seconds - now) + 1))

    def reset(self) -> None:
        for name in self._redis.scan_iter(match=self.PREFIX + "*"):
            self._redis.delete(name)


_default_login_rate_limiter = InMemorySlidingWindowRateLimiter()


def redis_client(url: str) -> redis.Redis:
    """A login must not wait for Redis: short timeouts and no retries."""
    return redis.Redis.from_url(
        url, socket_timeout=0.5, socket_connect_timeout=0.5, retry=Retry(NoBackoff(), 0)
    )


@lru_cache
def _redis_limiter(url: str) -> RedisSlidingWindowRateLimiter:
    return RedisSlidingWindowRateLimiter(redis_client(url))


def get_login_rate_limiter(settings: Settings = Depends(get_settings)) -> RateLimiter:
    """FastAPI dependency returning the configured login rate limiter."""
    if settings.login_rate_limit_backend == "redis":
        return _redis_limiter(settings.redis_url)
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
