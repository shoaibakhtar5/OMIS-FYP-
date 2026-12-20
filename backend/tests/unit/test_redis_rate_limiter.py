"""The Redis login limiter (NFR-SEC-10, NFR-SCL-01, docs/ISSUES.md #12).

These tests need a Redis server: set TEST_REDIS_URL, for example
redis://localhost:6379/15 (database 15, so the job queue in database 0 is not
touched). Without it they are skipped. Each test clears the limiter's keys.
"""

import os

import pytest
import redis

from app.core.config import Settings
from app.core.exceptions import RateLimitError
from app.core.rate_limit import (
    InMemorySlidingWindowRateLimiter,
    RedisSlidingWindowRateLimiter,
    get_login_rate_limiter,
    redis_client,
)

TEST_REDIS_URL = os.environ.get("TEST_REDIS_URL")
needs_redis = pytest.mark.skipif(not TEST_REDIS_URL, reason="TEST_REDIS_URL is not set")


class Clock:
    def __init__(self, now: float = 1_000_000.0) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now


@pytest.fixture()
def client():
    client = redis.Redis.from_url(TEST_REDIS_URL)
    RedisSlidingWindowRateLimiter(client).reset()
    yield client
    RedisSlidingWindowRateLimiter(client).reset()


@needs_redis
def test_blocks_after_the_limit_and_says_when_to_retry(client):
    clock = Clock()
    limiter = RedisSlidingWindowRateLimiter(client, clock=clock)
    for _ in range(3):
        limiter.check_and_consume("login:1.2.3.4", limit=3, window_seconds=60)

    clock.now += 20
    with pytest.raises(RateLimitError) as refused:
        limiter.check_and_consume("login:1.2.3.4", limit=3, window_seconds=60)

    # The first attempt leaves the window in 40 s.
    assert refused.value.headers["Retry-After"] == "41"
    limiter.check_and_consume("login:5.6.7.8", limit=3, window_seconds=60)  # other client


@needs_redis
def test_two_api_processes_share_the_count(client):
    clock = Clock()
    first = RedisSlidingWindowRateLimiter(client, clock=clock)
    second = RedisSlidingWindowRateLimiter(client, clock=clock)
    first.check_and_consume("login:1.2.3.4", limit=2, window_seconds=60)
    second.check_and_consume("login:1.2.3.4", limit=2, window_seconds=60)

    with pytest.raises(RateLimitError):
        first.check_and_consume("login:1.2.3.4", limit=2, window_seconds=60)
    # In memory, each process would have counted only its own attempt.


@needs_redis
def test_a_refused_attempt_does_not_count_and_the_window_slides(client):
    clock = Clock()
    limiter = RedisSlidingWindowRateLimiter(client, clock=clock)
    limiter.check_and_consume("login:ip", limit=1, window_seconds=60)
    for _ in range(5):
        with pytest.raises(RateLimitError):
            limiter.check_and_consume("login:ip", limit=1, window_seconds=60)

    assert client.zcard(RedisSlidingWindowRateLimiter.PREFIX + "login:ip") == 1
    clock.now += 61
    limiter.check_and_consume("login:ip", limit=1, window_seconds=60)  # allowed again


def test_when_redis_is_down_sign_in_still_works(caplog):
    """Nothing listens on port 1: the attempt is allowed and a warning is logged."""
    limiter = RedisSlidingWindowRateLimiter(redis_client("redis://127.0.0.1:1/0"))

    for _ in range(3):
        limiter.check_and_consume("login:ip", limit=1, window_seconds=60)

    assert "Redis is unavailable" in caplog.text


def test_the_setting_chooses_the_limiter():
    memory = get_login_rate_limiter(Settings(_env_file=None))
    shared = get_login_rate_limiter(
        Settings(_env_file=None, login_rate_limit_backend="redis", redis_url="redis://cache:6379/0")
    )

    assert isinstance(memory, InMemorySlidingWindowRateLimiter)
    assert isinstance(shared, RedisSlidingWindowRateLimiter)
