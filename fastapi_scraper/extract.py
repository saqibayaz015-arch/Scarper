"""Pure extraction, SPA detection, and deduplication utilities for LinkScope FastAPI."""

from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import parse_qs, unquote, urljoin, urlparse

try:
    from bs4 import BeautifulSoup  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover - stdlib fallback when running unit tests without bs4
    BeautifulSoup = None  # type: ignore[assignment]

EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,15}")
FULL_EMAIL_RE = re.compile(r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,15}$")
OBFUSCATED_EMAIL_RE = re.compile(
    r"([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\sat\s)\s*"
    r"([a-zA-Z0-9-]+(?:\s*(?:\[dot\]|\(dot\)|\.)\s*[a-zA-Z0-9-]+)+)",
    re.IGNORECASE,
)
PHONE_PATTERNS = [
    re.compile(
        r"(?<!\w)\+\d{1,3}[\s.-]?(?:\(\d{1,5}\)[\s.-]?)?\d{2,5}[\s.-]?\d{2,5}(?:[\s.-]?\d{2,5}){0,2}(?!\d)"
    ),
    re.compile(r"(?<!\w)\(\d{2,5}\)[\s.-]?\d{3,5}[\s.-]?\d{3,5}(?!\d)"),
    re.compile(r"(?<!\d)(?:0\d{2,4}|\d{3})[\s-]\d{3,4}[\s-]\d{4}(?!\d)"),
]
URL_RE = re.compile(r"https?://[^\s\"'<>)]+", re.IGNORECASE)

IGNORED_EMAIL_EXTS = frozenset(
    {
        "png",
        "jpg",
        "jpeg",
        "gif",
        "webp",
        "svg",
        "ico",
        "css",
        "js",
        "json",
        "woff",
        "woff2",
        "ttf",
        "eot",
        "mp4",
        "mp3",
        "pdf",
        "zip",
    }
)
IGNORED_EMAIL_DOMAINS = frozenset(
    {
        "sentry.io",
        "sentry.wixpress.com",
        "sentry-next.wixpress.com",
        "wixpress.com",
        "example.invalid",
        "schema.org",
        "w3.org",
        "googleapis.com",
    }
)
SKIP_SUBPAGE_EXT_RE = re.compile(
    r"\.(png|jpe?g|gif|webp|svg|pdf|zip|mp4|mp3|css|js|xml|json|ico|csv|docx?)$",
    re.IGNORECASE,
)

SUBPAGE_WEIGHTS: Tuple[Tuple[str, int], ...] = (
    ("contact-us", 12),
    ("contactus", 11),
    ("contact", 10),
    ("get-in-touch", 10),
    ("reach-us", 9),
    ("about-us", 9),
    ("impressum", 9),
    ("about", 8),
    ("imprint", 8),
    ("support", 7),
    ("locations", 7),
    ("offices", 7),
    ("location", 6),
    ("team", 5),
    ("help", 4),
    ("legal", 4),
    ("privacy", 3),
    ("terms", 3),
)
COMMON_CONTACT_PATHS: Tuple[str, ...] = ("/contact", "/contact-us", "/about", "/about-us")

SOCIAL_DOMAINS: Dict[str, Tuple[str, List[str], Set[str]]] = {
    "facebook": (
        "Facebook",
        ["facebook.com", "fb.com", "m.facebook.com", "fb.me"],
        {"sharer", "sharer.php", "share", "share.php", "dialog", "plugins", "tr", "login", "login.php", "policies", "privacy", "help", "settings", "events"},
    ),
    "instagram": (
        "Instagram",
        ["instagram.com", "instagr.am"],
        {"p", "reel", "reels", "stories", "explore", "accounts", "about", "legal"},
    ),
    "linkedin": (
        "LinkedIn",
        ["linkedin.com"],
        {"sharing", "sharearticle", "feed", "login", "signup", "legal", "jobs", "learning"},
    ),
    "x": (
        "X (Twitter)",
        ["x.com", "twitter.com"],
        {"intent", "share", "home", "login", "signup", "search", "explore", "hashtag", "i", "privacy", "tos"},
    ),
    "youtube": (
        "YouTube",
        ["youtube.com", "youtu.be"],
        {"watch", "embed", "shorts", "results", "feed", "account", "about", "t", "playlist"},
    ),
    "tiktok": (
        "TikTok",
        ["tiktok.com"],
        {"tag", "music", "explore", "login", "signup", "about", "legal", "upload"},
    ),
    "whatsapp": (
        "WhatsApp",
        ["wa.me", "api.whatsapp.com", "chat.whatsapp.com", "whatsapp.com"],
        {"send", "download", "legal", "privacy", "about"},
    ),
    "telegram": (
        "Telegram",
        ["t.me", "telegram.me", "telegram.org"],
        {"share", "joinchat", "addstickers", "login", "proxy"},
    ),
    "pinterest": (
        "Pinterest",
        ["pinterest.com", "pin.it"],
        {"pin", "search", "ideas", "login", "about", "business"},
    ),
    "github": (
        "GitHub",
        ["github.com"],
        {"features", "pricing", "enterprise", "explore", "topics", "login", "join", "about", "site"},
    ),
    "discord": (
        "Discord",
        ["discord.gg", "discord.com", "discordapp.com"],
        {"login", "register", "download", "safety", "terms", "privacy", "app"},
    ),
    "snapchat": (
        "Snapchat",
        ["snapchat.com"],
        {"scan", "download", "support", "privacy", "terms", "about"},
    ),
    "threads": (
        "Threads",
        ["threads.net", "threads.com"],
        {"login", "about", "privacy"},
    ),
}

EMAIL_JSON_KEYS = frozenset(
    {"email", "emails", "contactemail", "supportemail", "salesemail", "business_email", "businessemail"}
)
PHONE_JSON_KEYS = frozenset(
    {"telephone", "phone", "phones", "phonenumber", "contactnumber", "whatsapp", "mobile", "hotline", "supportphone"}
)
SOCIAL_JSON_KEYS = frozenset(
    {"sameas", "sociallinks", "socials", "facebook", "instagram", "linkedin", "twitter", "youtube", "tiktok", "telegram", "github", "discord", "threads"}
)
CHALLENGE_MARKERS = (
    "just a moment",
    "attention required",
    "checking your browser",
    "verify you are human",
    "enable javascript and cookies",
    "cf-browser-verification",
    "ddos protection by cloudflare",
    "access denied",
)
SPA_NOSCRIPT_MARKERS = (
    "enable javascript",
    "you need to enable javascript",
    "javascript is required",
    "please turn on javascript",
    "requires javascript",
)


def decode_cloudflare_email(hex_str: str) -> Optional[str]:
    """Decode Cloudflare's XOR-obfuscated data-cfemail hex string."""
    cleaned = hex_str.strip()
    if len(cleaned) < 4 or len(cleaned) % 2 != 0 or not re.fullmatch(r"[0-9a-fA-F]+", cleaned):
        return None
    key = int(cleaned[:2], 16)
    chars = [chr(int(cleaned[i : i + 2], 16) ^ key) for i in range(2, len(cleaned), 2)]
    out = "".join(chars)
    return out if "@" in out else None


def clean_email(raw: str) -> Optional[str]:
    text = unquote(raw.strip())
    text = re.sub(r"^mailto:", "", text, flags=re.IGNORECASE).split("?", 1)[0]
    text = text.strip(" <>()[],;:'\"`.").lower()
    if len(text) < 6 or len(text) > 254 or not FULL_EMAIL_RE.fullmatch(text):
        return None
    local, domain = text.split("@", 1)
    if not local or not domain or domain.startswith(".") or domain.endswith(".") or ".." in domain:
        return None
    if domain in IGNORED_EMAIL_DOMAINS or domain.endswith(".sentry.io"):
        return None
    ext = domain.rsplit(".", 1)[-1]
    if ext in IGNORED_EMAIL_EXTS:
        return None
    if re.match(r"^\d+x\.", domain) or re.fullmatch(r"[a-f0-9]{32}", local):
        return None
    return text


def _is_likely_date_or_noise(raw: str) -> bool:
    t = raw.strip()
    if re.fullmatch(r"\d{4}[-/.]\d{1,2}[-/.]\d{1,2}", t):
        return True
    if re.fullmatch(r"\d{1,2}[-/.]\d{1,2}[-/.]\d{4}", t):
        return True
    if re.fullmatch(r"\d+\.\d{2}", t):
        return True
    if re.fullmatch(r"\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}", t):
        return True
    return False


def normalize_phone(raw: str) -> Optional[str]:
    trimmed = raw.strip()
    if _is_likely_date_or_noise(trimmed):
        return None
    has_plus = trimmed.startswith("+") or trimmed.startswith("00")
    digits = re.sub(r"\D", "", trimmed)
    if trimmed.startswith("00") and digits.startswith("00"):
        digits = digits[2:]
    if len(digits) < 7 or len(digits) > 15:
        return None
    if len(set(digits)) == 1:
        return None
    if re.fullmatch(r"(19|20)\d{2}(19|20)\d{2}", digits):
        return None
    if not has_plus and len(digits) == 8 and re.fullmatch(r"(19|20)\d{6}", digits):
        return None
    return f"+{digits}" if has_plus else digits


def deduplicate_phones(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Keep longest normalized representation and drop shorter trailing-substring duplicates."""
    by_digits: Dict[str, Dict[str, Any]] = {}
    for item in items:
        norm = str(item.get("normalized") or "")
        key = norm.lstrip("+")
        if not key:
            continue
        existing = by_digits.get(key)
        if existing is None or (norm.startswith("+") and not str(existing.get("normalized", "")).startswith("+")):
            by_digits[key] = item

    sorted_items = sorted(by_digits.values(), key=lambda x: len(str(x["normalized"]).lstrip("+")), reverse=True)
    kept: List[Dict[str, Any]] = []
    kept_digits: List[str] = []
    for item in sorted_items:
        digits = str(item["normalized"]).lstrip("+")
        if any(len(prev) > len(digits) and prev.endswith(digits) for prev in kept_digits):
            continue
        kept.append(item)
        kept_digits.append(digits)
    return kept


def identify_social(url: str) -> Optional[Dict[str, str]]:
    parsed = urlparse(url)
    if parsed.scheme.lower() not in {"http", "https"}:
        return None
    host = (parsed.hostname or "").lower().removeprefix("www.")
    segments = [seg.strip() for seg in parsed.path.split("/") if seg.strip()]

    for key, (label, hosts, skips) in SOCIAL_DOMAINS.items():
        if not any(host == h or host.endswith(f".{h}") for h in hosts):
            continue
        if key == "whatsapp":
            phone = parse_qs(parsed.query).get("phone", [""])[0]
            if phone:
                digits = re.sub(r"\D", "", phone)
                if 7 <= len(digits) <= 15:
                    return {
                        "platform": key,
                        "platform_label": label,
                        "url": f"https://wa.me/{digits}",
                        "handle": f"+{digits}",
                    }
        if not segments:
            return None
        first = segments[0].lower()
        if first in skips or first in {"index.html", "home.php"}:
            return None

        handle = segments[0]
        if (
            (key == "linkedin" and first in {"company", "in", "school", "showcase"})
            or (key == "youtube" and first in {"channel", "c", "user"})
            or (key == "facebook" and first == "pages")
        ):
            if len(segments) < 2:
                return None
            handle = segments[1]

        if key == "whatsapp" and re.fullmatch(r"\+?\d{7,15}", handle):
            handle = f"+{handle.lstrip('+')}"

        canonical_base = f"{parsed.scheme.lower()}://{parsed.netloc}{parsed.path}".rstrip("/")
        if key == "facebook" and first == "profile.php":
            profile_id = parse_qs(parsed.query).get("id", [""])[0]
            if profile_id:
                canonical_base = f"{canonical_base}?id={profile_id}"
                handle = f"id:{profile_id}"

        formatted_handle = handle if handle.startswith(("@", "+", "id:")) else f"@{handle}"
        return {
            "platform": key,
            "platform_label": label,
            "url": canonical_base,
            "handle": formatted_handle,
        }
    return None


def _walk_structured_json(
    node: Any,
    emails: Set[str],
    phones: Set[str],
    same_as: Set[str],
    depth: int = 0,
    budget: Optional[List[int]] = None,
) -> None:
    if budget is None:
        budget = [4000]
    if depth > 10 or budget[0] <= 0 or node is None:
        return
    budget[0] -= 1

    if isinstance(node, list):
        for item in node:
            _walk_structured_json(item, emails, phones, same_as, depth + 1, budget)
        return

    if not isinstance(node, dict):
        return

    for key, value in node.items():
        lk = str(key).lower().replace("-", "")
        if lk in EMAIL_JSON_KEYS:
            if isinstance(value, str):
                cleaned = clean_email(value)
                if cleaned:
                    emails.add(cleaned)
            elif isinstance(value, list):
                for entry in value:
                    if isinstance(entry, str):
                        cleaned = clean_email(entry)
                        if cleaned:
                            emails.add(cleaned)
        elif lk in PHONE_JSON_KEYS:
            if isinstance(value, str) and normalize_phone(value):
                phones.add(value.strip())
            elif isinstance(value, list):
                for entry in value:
                    if isinstance(entry, str) and normalize_phone(entry):
                        phones.add(entry.strip())
        elif lk in SOCIAL_JSON_KEYS:
            if isinstance(value, str) and value.strip().startswith(("http://", "https://")):
                same_as.add(value.strip())
            elif isinstance(value, list):
                for entry in value:
                    if isinstance(entry, str) and entry.strip().startswith(("http://", "https://")):
                        same_as.add(entry.strip())
            elif isinstance(value, dict):
                _walk_structured_json(value, emails, phones, same_as, depth + 1, budget)
        elif isinstance(value, (dict, list)):
            _walk_structured_json(value, emails, phones, same_as, depth + 1, budget)


def detect_spa_shell(html: str, visible_text: str, title: str, link_count: int, status_code: int = 200) -> Dict[str, Any]:
    """Detect whether an HTTP response likely needs headless browser rendering."""
    reasons: List[str] = []
    lower_html = html.lower()
    lower_title = title.lower()
    lower_text = visible_text.strip().lower()
    text_len = len(lower_text)

    if status_code in {403, 406, 429, 503, 520, 521, 522, 525}:
        reasons.append(f"HTTP {status_code} response")

    if any(marker in lower_title or marker in lower_html[:8000] for marker in CHALLENGE_MARKERS):
        if text_len < 1200:
            reasons.append("Bot-challenge or JS verification page")

    if any(marker in lower_html for marker in SPA_NOSCRIPT_MARKERS) and text_len < 400:
        reasons.append("JavaScript-required noscript notice")

    if re.search(r'<div[^>]+id=["\'](?:root|app|__next|__nuxt)["\'][^>]*>\s*</div>', lower_html):
        if text_len < 250:
            reasons.append("Empty client-side app root container")

    script_count = lower_html.count("<script")
    if text_len < 180 and script_count >= 3 and link_count <= 2:
        reasons.append("Minimal HTML text with multiple scripts")

    if "meta http-equiv=\"refresh\"" in lower_html or "meta http-equiv='refresh'" in lower_html:
        reasons.append("Meta refresh redirect detected")

    return {"likely_spa": len(reasons) > 0, "reasons": reasons}


def extract_contacts_from_signals(
    *,
    page_url: str,
    base_host: str,
    title: str,
    description: str,
    visible_text: str,
    anchors: List[Dict[str, str]],
    cf_hex_values: List[str],
    attr_emails: List[str],
    attr_phones: List[str],
    json_blocks: List[str],
    context_label: str = "website",
    platform: Optional[str] = None,
) -> Dict[str, Any]:
    """Assemble deduplicated emails, phones, links, and socials from parsed DOM signals."""
    emails: Dict[str, Dict[str, Any]] = {}
    phones_raw: List[Dict[str, Any]] = []
    links: Dict[str, Dict[str, Any]] = {}
    socials: Dict[str, Dict[str, str]] = {}

    def add_email(raw: str, method: str) -> None:
        cleaned = clean_email(raw)
        if cleaned and cleaned not in emails:
            emails[cleaned] = {
                "value": cleaned,
                "source_url": page_url,
                "method": method,
                "context": context_label,
                "platform": platform,
            }

    def add_phone(raw: str, method: str) -> None:
        norm = normalize_phone(raw)
        if not norm:
            return
        phones_raw.append(
            {
                "raw": " ".join(raw.split()),
                "normalized": norm,
                "source_url": page_url,
                "method": method,
                "context": context_label,
                "platform": platform,
            }
        )

    for anchor in anchors:
        href = (anchor.get("href") or "").strip()
        if not href:
            continue
        lower_href = href.lower()
        if lower_href.startswith("mailto:"):
            add_email(href, "mailto")
            continue
        if lower_href.startswith("tel:"):
            add_phone(unquote(href[4:].split("?", 1)[0].split(";", 1)[0]), "tel")
            continue
        if lower_href.startswith(("#", "javascript:", "data:", "vbscript:", "blob:")):
            continue

        abs_url = (anchor.get("abs") or "").strip() or urljoin(page_url, href)
        if not abs_url.startswith(("http://", "https://")):
            continue

        social = identify_social(abs_url)
        if social:
            socials.setdefault(social["url"].lower(), {**social, "source_url": page_url})
            if social["platform"] == "whatsapp" and social["handle"].startswith("+"):
                add_phone(social["handle"], "whatsapp")

        parsed_link = urlparse(abs_url)._replace(fragment="")
        clean_link = parsed_link.geturl()
        host = (parsed_link.hostname or "").lower().removeprefix("www.")
        is_internal = host == base_host or host.endswith(f".{base_host}")
        if clean_link not in links and len(links) < 300:
            links[clean_link] = {
                "url": clean_link,
                "text": (anchor.get("text") or "").strip()[:120] or parsed_link.path or clean_link,
                "type": "internal" if is_internal else "external",
                "source_url": page_url,
            }

    for hex_val in cf_hex_values:
        decoded = decode_cloudflare_email(hex_val)
        if decoded:
            add_email(decoded, "obfuscated")

    for val in attr_emails:
        add_email(val, "meta")
    for val in attr_phones:
        add_phone(val, "meta")

    json_emails: Set[str] = set()
    json_phones: Set[str] = set()
    json_same_as: Set[str] = set()
    for block in json_blocks:
        if not block or len(block) > 500_000:
            continue
        try:
            parsed_json = json.loads(block)
        except Exception:
            continue
        _walk_structured_json(parsed_json, json_emails, json_phones, json_same_as)

    for em in json_emails:
        add_email(em, "json-ld")
    for ph in json_phones:
        add_phone(ph, "json-ld")
    for same_url in json_same_as:
        social = identify_social(same_url)
        if social:
            socials.setdefault(social["url"].lower(), {**social, "source_url": page_url})

    for match in EMAIL_RE.findall(visible_text):
        add_email(match, "text")
    for match in EMAIL_RE.findall(description):
        add_email(match, "meta")

    for local, dom in OBFUSCATED_EMAIL_RE.findall(visible_text):
        cleaned_dom = re.sub(r"\s*(?:\[dot\]|\(dot\))\s*", ".", dom, flags=re.IGNORECASE)
        cleaned_dom = re.sub(r"\s+", "", cleaned_dom)
        add_email(f"{local}@{cleaned_dom}", "obfuscated")

    for pat in PHONE_PATTERNS:
        for match in pat.findall(visible_text):
            add_phone(match, "text")
        for match in pat.findall(description):
            add_phone(match, "meta")

    # External URLs mentioned inside bio text for social profiles
    if context_label == "social" and description:
        for raw_u in URL_RE.findall(description):
            cleaned_u = raw_u.rstrip(".,;")
            parsed_u = urlparse(cleaned_u)._replace(fragment="")
            host = (parsed_u.hostname or "").lower().removeprefix("www.")
            if host and host != base_host and not host.endswith(f".{base_host}"):
                links.setdefault(
                    parsed_u.geturl(),
                    {"url": parsed_u.geturl(), "text": cleaned_u, "type": "external", "source_url": page_url},
                )

    return {
        "title": " ".join(title.split()).strip(),
        "description": " ".join(description.split()).strip(),
        "visible_text": visible_text,
        "emails": list(emails.values()),
        "phones": deduplicate_phones(phones_raw),
        "links": list(links.values()),
        "socials": list(socials.values()),
    }


def parse_html_once(
    html: str,
    page_url: str,
    base_host: str,
    context_label: str = "website",
    platform: Optional[str] = None,
    status_code: int = 200,
) -> Dict[str, Any]:
    """Single-pass HTML parser (BeautifulSoup with lxml or html.parser fallback)."""
    if BeautifulSoup is None:
        return _parse_html_regex_fallback(html, page_url, base_host, context_label, platform, status_code)

    try:
        soup = BeautifulSoup(html, "lxml")
    except Exception:
        soup = BeautifulSoup(html, "html.parser")

    title_el = soup.find("title")
    og_title = soup.find("meta", attrs={"property": "og:title"})
    title = (title_el.get_text(" ", strip=True) if title_el else "") or (
        str(og_title.get("content", "")) if og_title else ""
    )

    desc_el = (
        soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
        or soup.find("meta", attrs={"property": "og:description"})
        or soup.find("meta", attrs={"name": "twitter:description"})
    )
    description = str(desc_el.get("content", "")) if desc_el else ""

    anchors: List[Dict[str, str]] = []
    for a in soup.find_all("a", href=True):
        href = str(a.get("href") or "").strip()
        text = a.get_text(" ", strip=True) or str(a.get("aria-label") or "") or str(a.get("title") or "")
        anchors.append({"href": href, "abs": "", "text": text})

    cf_hex_values = [
        str(el.get("data-cfemail") or "")
        for el in soup.find_all(attrs={"data-cfemail": True})
    ]

    attr_emails: List[str] = []
    attr_phones: List[str] = []
    for attr_name in ("data-email", "data-mail", "data-contact-email"):
        for el in soup.find_all(attrs={attr_name: True}):
            attr_emails.append(str(el.get(attr_name) or ""))
    for el in soup.find_all(attrs={"itemprop": re.compile(r"^email$", re.I)}):
        attr_emails.append(str(el.get("content") or el.get_text(" ", strip=True)))
    for attr_name in ("data-phone", "data-tel", "data-whatsapp"):
        for el in soup.find_all(attrs={attr_name: True}):
            attr_phones.append(str(el.get(attr_name) or ""))
    for el in soup.find_all(attrs={"itemprop": re.compile(r"^telephone$", re.I)}):
        attr_phones.append(str(el.get("content") or el.get_text(" ", strip=True)))

    json_blocks: List[str] = []
    for script in soup.find_all("script", attrs={"type": re.compile(r"application/ld\+json", re.I)}):
        if script.string or script.text:
            json_blocks.append(script.string or script.text)
    for script_id in ("__NEXT_DATA__", "__NUXT_DATA__"):
        el = soup.find("script", attrs={"id": script_id})
        if el and (el.string or el.text):
            json_blocks.append(el.string or el.text)

    for tag in soup(["script", "style", "noscript", "svg", "template"]):
        tag.decompose()
    body = soup.find("body") or soup
    visible_text = body.get_text(" ", strip=True)

    extracted = extract_contacts_from_signals(
        page_url=page_url,
        base_host=base_host,
        title=title,
        description=description,
        visible_text=visible_text,
        anchors=anchors,
        cf_hex_values=cf_hex_values,
        attr_emails=attr_emails,
        attr_phones=attr_phones,
        json_blocks=json_blocks,
        context_label=context_label,
        platform=platform,
    )
    extracted["spa"] = detect_spa_shell(html, visible_text, extracted["title"], len(extracted["links"]), status_code)
    return extracted


def _parse_html_regex_fallback(
    html: str,
    page_url: str,
    base_host: str,
    context_label: str,
    platform: Optional[str],
    status_code: int,
) -> Dict[str, Any]:
    title_m = re.search(r"<title[^>]*>(.*?)</title>", html, re.IGNORECASE | re.DOTALL)
    title = title_m.group(1) if title_m else ""
    desc_m = re.search(
        r'<meta[^>]+(?:name|property)=["\'](?:description|og:description)["\'][^>]+content=["\']([^"\']*)["\']',
        html,
        re.IGNORECASE,
    )
    description = desc_m.group(1) if desc_m else ""
    anchors = [
        {"href": m.group(1), "abs": "", "text": re.sub(r"<[^>]+>", " ", m.group(2)).strip()}
        for m in re.finditer(r'<a[^>]+href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', html, re.IGNORECASE | re.DOTALL)
    ]
    cf_hex_values = re.findall(r'data-cfemail=["\']([0-9a-fA-F]+)["\']', html, re.IGNORECASE)
    json_blocks = re.findall(
        r'<script[^>]+(?:type=["\']application/ld\+json["\']|id=["\'](?:__NEXT_DATA__|__NUXT_DATA__)["\'])[^>]*>(.*?)</script>',
        html,
        re.IGNORECASE | re.DOTALL,
    )
    stripped = re.sub(r"<(script|style|noscript|svg|template)[^>]*>.*?</\1>", " ", html, flags=re.IGNORECASE | re.DOTALL)
    visible_text = re.sub(r"<[^>]+>", " ", stripped)
    extracted = extract_contacts_from_signals(
        page_url=page_url,
        base_host=base_host,
        title=title,
        description=description,
        visible_text=visible_text,
        anchors=anchors,
        cf_hex_values=cf_hex_values,
        attr_emails=[],
        attr_phones=[],
        json_blocks=json_blocks,
        context_label=context_label,
        platform=platform,
    )
    extracted["spa"] = detect_spa_shell(html, visible_text, extracted["title"], len(extracted["links"]), status_code)
    return extracted


def discover_contact_subpages(links: List[Dict[str, Any]], homepage_url: str, max_subpages: int) -> List[str]:
    if max_subpages <= 0:
        return []
    home_norm = homepage_url.rstrip("/").lower()
    seen: Set[str] = {home_norm}
    scored: List[Tuple[int, str]] = []

    for link in links:
        if link.get("type") != "internal":
            continue
        clean = str(link.get("url") or "").rstrip("/")
        low = clean.lower()
        if not clean or low in seen or SKIP_SUBPAGE_EXT_RE.search(low):
            continue
        path_part = urlparse(clean).path.lower()
        combined = f"{path_part} {str(link.get('text') or '').lower()}"
        score = 0
        for term, weight in SUBPAGE_WEIGHTS:
            if term in path_part:
                score += weight
            elif term in combined:
                score += weight // 2
        if score > 0:
            depth = len([seg for seg in path_part.split("/") if seg])
            if depth > 3:
                score -= 2
            seen.add(low)
            scored.append((score, clean))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [url for _, url in scored[:max_subpages]]


def build_common_contact_fallbacks(homepage_url: str, max_subpages: int) -> List[str]:
    if max_subpages <= 0:
        return []
    parsed = urlparse(homepage_url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    return [f"{origin}{path}" for path in COMMON_CONTACT_PATHS[:max_subpages]]


def build_summary(
    pages: List[Dict[str, Any]],
    emails: List[Dict[str, Any]],
    phones: List[Dict[str, Any]],
    links: List[Dict[str, Any]],
    socials: List[Dict[str, Any]],
) -> Dict[str, int]:
    website_emails = sum(1 for e in emails if e.get("context") == "website")
    website_phones = sum(1 for p in phones if p.get("context") == "website")
    internal_links = sum(1 for l in links if l.get("type") == "internal")
    socials_extracted = sum(1 for s in socials if s.get("status") == "extracted")
    socials_restricted = sum(1 for s in socials if s.get("status") == "restricted")
    return {
        "pages_crawled": len(pages),
        "total_emails": len(emails),
        "website_emails": website_emails,
        "social_emails": len(emails) - website_emails,
        "total_phones": len(phones),
        "website_phones": website_phones,
        "social_phones": len(phones) - website_phones,
        "internal_links": internal_links,
        "external_links": len(links) - internal_links,
        "social_profiles": len(socials),
        "socials_extracted": socials_extracted,
        "socials_restricted": socials_restricted,
    }
