"""Security, SSRF protection, rate limiting, and API key checks for LinkScope FastAPI."""

from __future__ import annotations

import asyncio
import hmac
import ipaddress
import re
import time
from collections import OrderedDict
from typing import Dict, List, Optional, Tuple
from urllib.parse import urlparse

BLOCKED_HOSTNAMES = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "ip6-localhost",
        "ip6-loopback",
        "metadata.google.internal",
        "metadata",
    }
)

BLOCKED_SUFFIXES = (".local", ".internal", ".localhost", ".home.arpa")
CGNAT_NETWORK = ipaddress.ip_network("100.64.0.0/10")
DNS_CACHE_TTL_SECONDS = 60.0
DNS_CACHE_MAX = 500

_dns_cache: OrderedDict[str, Tuple[float, List[str]]] = OrderedDict()


class UnsafeUrlError(ValueError):
    """Raised when a URL points to a disallowed scheme, port, or restricted network target."""


def is_private_or_reserved_ip(ip_str: str) -> bool:
    """Return True if an IPv4/IPv6 string (including IPv4-mapped IPv6 or CGNAT) is non-public."""
    cleaned = ip_str.split("%", 1)[0].strip().strip("[]")
    try:
        addr = ipaddress.ip_address(cleaned)
    except ValueError:
        return True

    if isinstance(addr, ipaddress.IPv6Address):
        if addr.ipv4_mapped is not None:
            return is_private_or_reserved_ip(str(addr.ipv4_mapped))
        if addr.sixtofour is not None:
            return is_private_or_reserved_ip(str(addr.sixtofour))
        if addr.teredo is not None:
            return True
        return not addr.is_global

    if addr in CGNAT_NETWORK:
        return True

    return not addr.is_global or (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def normalize_public_url(raw_url: str, *, allow_bare_domain: bool = True) -> str:
    """Synchronously validate URL syntax, scheme, credentials, port, and static host/IP rules."""
    candidate = raw_url.strip()
    if not candidate:
        raise UnsafeUrlError("Please provide a website URL.")
    if allow_bare_domain and not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", candidate):
        candidate = f"https://{candidate}"

    parsed = urlparse(candidate)
    if parsed.scheme.lower() not in {"http", "https"}:
        raise UnsafeUrlError("Only http:// and https:// URLs are allowed.")
    if parsed.username or parsed.password:
        raise UnsafeUrlError("URLs containing credentials are not allowed.")

    try:
        port = parsed.port
    except ValueError as exc:
        raise UnsafeUrlError("Invalid port number in URL.") from exc

    if port is not None and port not in {80, 443}:
        raise UnsafeUrlError("Only standard web ports (80 and 443) are allowed.")

    raw_host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not raw_host or raw_host in BLOCKED_HOSTNAMES or raw_host.endswith(BLOCKED_SUFFIXES):
        raise UnsafeUrlError("Local or private hostnames cannot be scraped.")

    # Direct IP literal check (supports IPv4 and IPv6; urlparse strips brackets from hostname)
    try:
        ipaddress.ip_address(raw_host)
    except ValueError:
        if "." not in raw_host:
            raise UnsafeUrlError("Local or single-label hostnames cannot be scraped.")
    else:
        if is_private_or_reserved_ip(raw_host):
            raise UnsafeUrlError("Private, loopback, or reserved IP addresses cannot be scraped.")

    return parsed._replace(scheme=parsed.scheme.lower(), fragment="").geturl()


def _get_cached_dns(host: str) -> Optional[List[str]]:
    entry = _dns_cache.get(host)
    if entry is None:
        return None
    expires_at, addresses = entry
    if expires_at <= time.monotonic():
        _dns_cache.pop(host, None)
        return None
    _dns_cache.move_to_end(host)
    return addresses


def _set_cached_dns(host: str, addresses: List[str]) -> None:
    if len(_dns_cache) >= DNS_CACHE_MAX:
        _dns_cache.popitem(last=False)
    _dns_cache[host] = (time.monotonic() + DNS_CACHE_TTL_SECONDS, addresses)


async def validate_public_url(raw_url: str, *, allow_bare_domain: bool = True) -> str:
    """Validate URL format and verify via cached async DNS lookup that all resolved IPs are public."""
    normalized = normalize_public_url(raw_url, allow_bare_domain=allow_bare_domain)
    host = (urlparse(normalized).hostname or "").strip().lower().rstrip(".")

    try:
        ipaddress.ip_address(host)
        return normalized
    except ValueError:
        pass

    addresses = _get_cached_dns(host)
    if addresses is None:
        loop = asyncio.get_running_loop()
        try:
            infos = await asyncio.wait_for(
                loop.getaddrinfo(host, None, type=0),
                timeout=4.0,
            )
        except Exception as exc:
            raise UnsafeUrlError(f"Could not resolve domain '{host}'.") from exc

        seen: List[str] = []
        for info in infos:
            ip_val = info[4][0]
            if ip_val not in seen:
                seen.append(ip_val)
        if not seen:
            raise UnsafeUrlError(f"No DNS records found for '{host}'.")
        addresses = seen
        _set_cached_dns(host, addresses)

    for ip_val in addresses:
        if is_private_or_reserved_ip(ip_val):
            raise UnsafeUrlError(f"Target '{host}' resolves to a restricted IP address.")

    return normalized


class SlidingWindowRateLimiter:
    """Bounded in-memory sliding-window rate limiter keyed by route bucket and client IP."""

    def __init__(self, max_buckets: int = 2000) -> None:
        self._max_buckets = max_buckets
        self._buckets: Dict[str, List[float]] = {}

    def check(self, key: str, max_requests: int, window_seconds: float) -> Tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - window_seconds

        if len(self._buckets) >= self._max_buckets:
            stale_keys = [
                k for k, stamps in self._buckets.items() if not stamps or stamps[-1] <= cutoff
            ]
            for k in stale_keys:
                self._buckets.pop(k, None)

        stamps = [t for t in self._buckets.get(key, []) if t > cutoff]
        if len(stamps) >= max_requests:
            oldest = stamps[0]
            retry_after = max(1, int((oldest + window_seconds - now) + 0.999))
            self._buckets[key] = stamps
            return False, retry_after

        stamps.append(now)
        self._buckets[key] = stamps
        return True, 0


MIN_ROTATION_KEY_LENGTH = 32


def verify_api_key(
    expected: Optional[str], provided: Optional[str], next_key: Optional[str] = None
) -> bool:
    """
    Constant-time API key comparison; fail closed when no key is configured.

    ``next_key`` is accepted alongside ``expected`` only while a key rotation is
    in progress. It is ignored unless a primary key exists and it is at least
    MIN_ROTATION_KEY_LENGTH characters long.
    """
    if not expected:
        return False
    if not provided:
        return False
    supplied = provided.encode("utf-8")
    matches = hmac.compare_digest(expected.encode("utf-8"), supplied)
    if next_key and len(next_key) >= MIN_ROTATION_KEY_LENGTH:
        matches |= hmac.compare_digest(next_key.encode("utf-8"), supplied)
    return matches
