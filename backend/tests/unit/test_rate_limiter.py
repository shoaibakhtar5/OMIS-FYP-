"""Unit tests for the in-memory sliding-window rate limiter (NFR-SEC-10)."""


import pytest

from app.core.exceptions import RateLimitError
from app.core.rate_limit import InMemorySlidingWindowRateLimiter


@pytest.fixture()
def limiter():
    return InMemorySlidingWindowRateLimiter()


def test_allows_requests_up_to_limit(limiter):
    """Should allow exactly `limit` requests without raising."""
    for _ in range(5):
        limiter.check_and_consume("test-key", limit=5, window_seconds=60)


def test_blocks_at_limit_plus_one(limiter):
    """The 6th request in the same window must raise RateLimitError."""
    for _ in range(5):
        limiter.check_and_consume("test-key", limit=5, window_seconds=60)
    with pytest.raises(RateLimitError):
        limiter.check_and_consume("test-key", limit=5, window_seconds=60)


def test_different_keys_are_independent(limiter):
    """Rate limits are keyed – one key's limit does not affect another."""
    for _ in range(5):
        limiter.check_and_consume("key-a", limit=5, window_seconds=60)
    # key-b is fresh, should be allowed
    limiter.check_and_consume("key-b", limit=5, window_seconds=60)


def test_window_slides_allow_again():
    """After the window elapses, requests should be allowed again."""
    # Use a very short window and a fake monotonic clock
    times = [0.0]

    def fake_clock():
        return times[0]

    limiter = InMemorySlidingWindowRateLimiter(clock=fake_clock)
    for _ in range(3):
        limiter.check_and_consume("key", limit=3, window_seconds=1)

    # Blocked now
    with pytest.raises(RateLimitError):
        limiter.check_and_consume("key", limit=3, window_seconds=1)

    # Advance clock by 2 seconds (beyond the 1-second window)
    times[0] = 2.0
    # Should be allowed again because all old timestamps are now outside the window
    limiter.check_and_consume("key", limit=3, window_seconds=1)


def test_reset_clears_all_buckets(limiter):
    """reset() should allow all keys to start fresh."""
    for _ in range(5):
        limiter.check_and_consume("test-key", limit=5, window_seconds=60)
    with pytest.raises(RateLimitError):
        limiter.check_and_consume("test-key", limit=5, window_seconds=60)

    limiter.reset()
    # After reset, the same key should be allowed again
    limiter.check_and_consume("test-key", limit=5, window_seconds=60)


def test_rate_limit_error_has_retry_after(limiter):
    """RateLimitError must carry a positive retry_after value."""
    for _ in range(5):
        limiter.check_and_consume("key", limit=5, window_seconds=60)
    with pytest.raises(RateLimitError) as exc_info:
        limiter.check_and_consume("key", limit=5, window_seconds=60)
    assert int(exc_info.value.headers["Retry-After"]) > 0
