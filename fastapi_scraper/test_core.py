"""Stdlib unit tests for FastAPI scraper pure security and extraction modules."""

from __future__ import annotations

import unittest

from extract import (
    clean_email,
    decode_cloudflare_email,
    deduplicate_phones,
    detect_spa_shell,
    discover_contact_subpages,
    identify_social,
    normalize_phone,
    parse_html_once,
)
from security import (
    SlidingWindowRateLimiter,
    UnsafeUrlError,
    is_private_or_reserved_ip,
    normalize_public_url,
    verify_api_key,
)


class SecurityTests(unittest.TestCase):
    def test_private_ip_detection(self) -> None:
        for blocked in ("127.0.0.1", "10.0.0.1", "172.16.5.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "::ffff:127.0.0.1", "fc00::1"):
            self.assertTrue(is_private_or_reserved_ip(blocked), blocked)
        for public in ("93.184.216.34", "8.8.8.8", "1.1.1.1"):
            self.assertFalse(is_private_or_reserved_ip(public), public)

    def test_normalize_public_url(self) -> None:
        self.assertEqual(normalize_public_url("example.com"), "https://example.com")
        self.assertEqual(normalize_public_url("https://acme.org/contact#top"), "https://acme.org/contact")
        for bad in (
            "",
            "file:///etc/passwd",
            "http://localhost:3000",
            "http://localhost./",
            "http://[::1]/",
            "http://127.0.0.1",
            "http://user:pass@example.com",
            "https://example.com:8443",
            "http://metadata.google.internal",
        ):
            with self.assertRaises(UnsafeUrlError, msg=bad):
                normalize_public_url(bad)

    def test_rate_limiter_and_api_key(self) -> None:
        rl = SlidingWindowRateLimiter()
        self.assertEqual(rl.check("k", 2, 60)[0], True)
        self.assertEqual(rl.check("k", 2, 60)[0], True)
        allowed, retry = rl.check("k", 2, 60)
        self.assertFalse(allowed)
        self.assertGreaterEqual(retry, 1)

        self.assertFalse(verify_api_key(None, None))
        self.assertFalse(verify_api_key(None, "provided-but-unconfigured"))
        self.assertFalse(verify_api_key("secret-123", None))
        self.assertFalse(verify_api_key("secret-123", "wrong"))
        self.assertTrue(verify_api_key("secret-123", "secret-123"))

    def test_api_key_rotation_overlap(self) -> None:
        new_key = "n" * 32
        self.assertTrue(verify_api_key("old-key", "old-key", new_key))
        self.assertTrue(verify_api_key("old-key", new_key, new_key))
        self.assertFalse(verify_api_key("old-key", "wrong", new_key))
        self.assertFalse(verify_api_key("old-key", None, new_key))
        # A short replacement is ignored, and it never works without a primary key.
        self.assertFalse(verify_api_key("old-key", "short", "short"))
        self.assertFalse(verify_api_key(None, new_key, new_key))


class ExtractionTests(unittest.TestCase):
    def test_email_and_cf_decode(self) -> None:
        key = 0x2A
        target = "hello@acme.com"
        encoded = f"{key:02x}" + "".join(f"{ord(c) ^ key:02x}" for c in target)
        self.assertEqual(decode_cloudflare_email(encoded), target)
        self.assertEqual(clean_email("mailto:Sales@Acme.com?subject=Hi"), "sales@acme.com")
        self.assertIsNone(clean_email("banner@2x.png"))
        self.assertIsNone(clean_email("err@sentry.io"))

    def test_phone_dedup_and_social_snapchat(self) -> None:
        self.assertEqual(normalize_phone("+92 300 1234567"), "+923001234567")
        self.assertIsNone(normalize_phone("2026-12-19"))
        deduped = deduplicate_phones(
            [
                {"normalized": "5125550199", "raw": "512-555-0199"},
                {"normalized": "+15125550199", "raw": "+1 512-555-0199"},
            ]
        )
        self.assertEqual(len(deduped), 1)
        self.assertEqual(deduped[0]["normalized"], "+15125550199")

        snap = identify_social("https://www.snapchat.com/add-brand")
        self.assertIsNotNone(snap)
        assert snap is not None
        self.assertEqual(snap["platform"], "snapchat")

    def test_next_data_and_spa_detection(self) -> None:
        spa_html = (
            '<html><head><title>App</title></head><body>'
            '<div id="root"></div><noscript>You need to enable JavaScript to run this app.</noscript>'
            '<script src="/a.js"></script><script src="/b.js"></script><script src="/c.js"></script>'
            '<script id="__NEXT_DATA__" type="application/json">'
            '{"props":{"pageProps":{"supportEmail":"team@spa.example","phone":"+1 415 555 0101"}}}'
            "</script></body></html>"
        )
        parsed = parse_html_once(spa_html, "https://spa.example/", "spa.example")
        self.assertTrue(parsed["spa"]["likely_spa"])
        self.assertEqual([e["value"] for e in parsed["emails"]], ["team@spa.example"])
        self.assertEqual([p["normalized"] for p in parsed["phones"]], ["+14155550101"])

        spa_status = detect_spa_shell("<html><title>Just a moment...</title><body>Wait</body></html>", "Wait", "Just a moment...", 0, 403)
        self.assertTrue(spa_status["likely_spa"])

        subpages = discover_contact_subpages(
            [
                {"url": "https://spa.example/blog", "text": "Blog", "type": "internal"},
                {"url": "https://spa.example/contact-us", "text": "Contact Us", "type": "internal"},
            ],
            "https://spa.example/",
            2,
        )
        self.assertEqual(subpages, ["https://spa.example/contact-us"])


if __name__ == "__main__":
    unittest.main()
