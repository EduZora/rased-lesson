"""Playwright E2E test harness for «راصد الحصة» Web App / PWA.

Provides:
- Ephemeral ``ThreadingHTTPServer`` with exact MIME types for ES modules,
  web manifests, Tajawal TTF fonts, and SVG assets.
- Headless Chromium launch configured with fake microphone/media streams.
- Fresh isolated ``BrowserContext`` per test (clean IndexedDB/localStorage/sessionStorage).
- Per-test ``console`` error and ``pageerror`` tracking.
- Outbound network guard (verifies zero external CDNs in offline mode).
- ``assert_no_forbidden_headers`` checking Gemini requests for ``api-revision``,
  manual ``content-length``, and deprecated models (``gemini-2.5/2.0/1.5``).
- Optional screenshot saving (configured via ``--screenshots-dir``).
"""

from __future__ import annotations

import functools
import http.server
import io
import math
import mimetypes
import os
import re
import socketserver
import struct
import threading
import unittest
import wave
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

from playwright.sync_api import (
    Browser,
    BrowserContext,
    Download,
    Page,
    Playwright,
    expect,
    sync_playwright,
)

from mock_gemini import (
    GEMINI_HOST,
    GeminiMockController,
    RecordedRequest,
    find_deprecated_models,
    find_forbidden_headers,
)

DEFAULT_WEB_DIR = Path("/home/antigravity/rased_web")

EXTRA_MIME_TYPES = {
    ".js": "application/javascript",
    ".mjs": "application/javascript",
    ".css": "text/css",
    ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".ttf": "font/ttf",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".wasm": "application/wasm",
}


class _QuietStaticHandler(http.server.SimpleHTTPRequestHandler):
    """Static file handler with explicit MIME types and silent logging."""

    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **EXTRA_MIME_TYPES}

    def guess_type(self, path: str) -> str:
        ext = Path(path).suffix.lower()
        if ext in EXTRA_MIME_TYPES:
            return EXTRA_MIME_TYPES[ext]
        guessed = mimetypes.guess_type(path)[0]
        return guessed or "application/octet-stream"

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return


class _ReusableThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class StaticWebServer:
    """Serve a directory on ``127.0.0.1:<ephemeral_port>`` in a background thread."""

    def __init__(self, directory: str | Path):
        self.directory = Path(directory).resolve()
        self._httpd: _ReusableThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None
        self.port: int = 0

    @property
    def base_url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def start(self) -> "StaticWebServer":
        handler = functools.partial(_QuietStaticHandler, directory=str(self.directory))
        self._httpd = _ReusableThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.port = int(self._httpd.server_address[1])
        self._thread = threading.Thread(
            target=self._httpd.serve_forever,
            name="rased-e2e-http",
            daemon=True,
        )
        self._thread.start()
        return self

    def stop(self) -> None:
        if self._httpd is not None:
            self._httpd.shutdown()
            self._httpd.server_close()
            self._httpd = None
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None

    def __enter__(self) -> "StaticWebServer":
        return self.start()

    def __exit__(self, *_: Any) -> None:
        self.stop()


def make_wav_bytes(duration_sec: float = 1.0, sample_rate: int = 8000) -> bytes:
    """Generate a valid minimal PCM WAV byte buffer (sine tone)."""
    buf = io.BytesIO()
    n_samples = max(1, int(sample_rate * duration_sec))
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(n_samples):
            val = int(12000 * math.sin(2.0 * math.pi * 440.0 * i / sample_rate))
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def make_mp4_bytes() -> bytes:
    """Generate a minimal MP4 ftyp header payload suitable for file-type validation."""
    # ISO BMFF ftyp box: size (24) + 'ftyp' + major_brand 'isom' + minor_version + compatible brands
    return (
        b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2mp41"
        b"\x00\x00\x00\x08free"
        + b"\x00" * 1024
    )


def assert_no_forbidden_headers(recorded_requests: list[RecordedRequest]) -> None:
    """Assert no Gemini request sends ``api-revision``, manual ``content-length``, or deprecated models."""
    header_violations = find_forbidden_headers(recorded_requests)
    model_violations = find_deprecated_models(recorded_requests)
    problems = header_violations + model_violations
    if problems:
        raise AssertionError("Gemini contract violations detected:\n- " + "\n- ".join(problems))


def wait_for_app_ready(page: Page, timeout: int = 10_000) -> None:
    """Wait until the RTL Arabic app shell has mounted and Fonts API settles."""
    page.wait_for_selector("html[dir='rtl']", timeout=timeout)
    page.wait_for_selector("[data-testid='nav-home']", timeout=timeout)
    page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")


def is_benign_console_error(text: str) -> bool:
    """Ignore strictly benign HTTP-localhost service worker warnings."""
    lower = text.lower()
    if "service worker" in lower and ("localhost" in lower or "127.0.0.1" in lower):
        return True
    return False


# Optional runtime hooks set by run_e2e.py
def get_configured_web_dir() -> Path:
    return Path(os.environ.get("RASED_E2E_BASE_DIR", str(DEFAULT_WEB_DIR))).resolve()


def get_configured_screenshots_dir() -> Path | None:
    raw = os.environ.get("RASED_E2E_SCREENSHOTS_DIR", "").strip()
    return Path(raw).resolve() if raw else None


class E2ETestCase(unittest.TestCase):
    """Base unittest class sharing one HTTP server + Chromium browser per test class."""

    server: StaticWebServer
    playwright: Playwright
    browser: Browser

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        web_dir = get_configured_web_dir()
        if not web_dir.is_dir():
            raise RuntimeError(f"Web directory does not exist: {web_dir}")
        cls.server = StaticWebServer(web_dir).start()
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(
            headless=True,
            args=[
                "--use-fake-ui-for-media-stream",
                "--use-fake-device-for-media-stream",
                "--no-sandbox",
                "--disable-dev-shm-usage",
            ],
        )

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            if getattr(cls, "browser", None):
                cls.browser.close()
        finally:
            try:
                if getattr(cls, "playwright", None):
                    cls.playwright.stop()
            finally:
                if getattr(cls, "server", None):
                    cls.server.stop()
        super().tearDownClass()

    def setUp(self) -> None:
        super().setUp()
        self.context: BrowserContext | None = None
        self.page: Page | None = None
        self.gemini = GeminiMockController()
        self.console_errors: list[str] = []
        self.page_errors: list[str] = []
        self.external_requests: list[str] = []
        self.allow_console_errors = False
        self.allow_external_requests = False

    def tearDown(self) -> None:
        try:
            if self.context is not None:
                self.context.close()
        finally:
            super().tearDown()

    def open_app(
        self,
        *,
        viewport: dict[str, int] | None = None,
        color_scheme: str = "light",
        reduced_motion: str = "no-preference",
        route: str = "",
        install_gemini_mock: bool = True,
        stub_print: bool = True,
    ) -> Page:
        """Create a fresh isolated BrowserContext + Page and load the web app."""
        if self.context is not None:
            self.context.close()
        self.console_errors.clear()
        self.page_errors.clear()
        self.external_requests.clear()

        vp = viewport or {"width": 1280, "height": 800}
        self.context = self.browser.new_context(
            viewport=vp,
            color_scheme=color_scheme,
            reduced_motion=reduced_motion,
            accept_downloads=True,
            permissions=["microphone"],
            locale="ar",
        )
        # Flag any manual Content-Length attempted via window.fetch in browser JS.
        self.context.add_init_script(
            """
            (() => {
              const origFetch = window.fetch;
              window.__manualContentLengthHeaders = [];
              window.fetch = function(input, init) {
                try {
                  const url = typeof input === 'string' ? input : (input && input.url) || '';
                  if (url.includes('generativelanguage.googleapis.com') && init && init.headers) {
                    const h = init.headers;
                    const hasCL = (h instanceof Headers)
                      ? h.has('content-length')
                      : Object.keys(h).some(k => k.toLowerCase() === 'content-length');
                    if (hasCL) {
                      window.__manualContentLengthHeaders.push(url);
                    }
                  }
                } catch (_) {}
                return origFetch.apply(this, arguments);
              };
            })();
            """
        )
        if stub_print:
            self.context.add_init_script(
                """
                (() => {
                  window.__printCalled = 0;
                  window.print = () => { window.__printCalled += 1; };
                })();
                """
            )

        page = self.context.new_page()
        self.page = page

        if install_gemini_mock:
            self.gemini.install(page)

        page.on(
            "console",
            lambda msg: self._on_console(msg),
        )
        page.on(
            "pageerror",
            lambda exc: self.page_errors.append(str(exc)),
        )
        page.on(
            "request",
            lambda req: self._on_request(req),
        )

        target_url = f"{self.server.base_url}/{route}"
        page.goto(target_url, wait_until="domcontentloaded")
        wait_for_app_ready(page)
        return page

    def _on_console(self, msg: Any) -> None:
        if msg.type == "error":
            text = msg.text
            if not is_benign_console_error(text):
                self.console_errors.append(text)

    def _on_request(self, req: Any) -> None:
        url = req.url
        if url.startswith(("data:", "blob:", "about:")):
            return
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
        if host in ("127.0.0.1", "localhost", GEMINI_HOST, "youtube-nocookie.com", "www.youtube-nocookie.com"):
            return
        self.external_requests.append(url)

    def assert_no_runtime_errors(self) -> None:
        """Fail if unexpected JS pageerrors, console errors, or forbidden Gemini headers occurred."""
        assert self.page is not None
        if self.page_errors:
            self.fail("Uncaught pageerror(s):\n- " + "\n- ".join(self.page_errors))
        if not self.allow_console_errors and self.console_errors:
            self.fail("Console error(s):\n- " + "\n- ".join(self.console_errors))
        if not self.allow_external_requests and self.external_requests:
            self.fail(
                "Unexpected external network request(s):\n- "
                + "\n- ".join(self.external_requests)
            )
        manual_cl = self.page.evaluate("() => window.__manualContentLengthHeaders || []")
        if manual_cl:
            self.fail(
                "App attempted to set forbidden manual Content-Length header on:\n- "
                + "\n- ".join(manual_cl)
            )
        assert_no_forbidden_headers(self.gemini.recorded)

    def save_screenshot(self, name: str) -> Path | None:
        """Save screenshot when ``--screenshots-dir`` is provided."""
        ss_dir = get_configured_screenshots_dir()
        if ss_dir is None or self.page is None:
            return None
        ss_dir.mkdir(parents=True, exist_ok=True)
        safe = re.sub(r"[^a-zA-Z0-9._-]+", "_", name)
        out = ss_dir / f"{safe}.png"
        self.page.screenshot(path=str(out), full_page=True)
        return out

    def nav(self, target: str) -> None:
        """Click one of the primary navigation testids."""
        assert self.page is not None
        self.page.get_by_test_id(f"nav-{target}").first.click()

    def seed_api_key(self, key: str = "AIzaMockTestKeyOnly0000000000000000000", remember: bool = True) -> None:
        """Configure API key via the Settings UI (opaque-box)."""
        assert self.page is not None
        self.nav("settings")
        key_input = self.page.get_by_test_id("settings-api-key")
        expect(key_input).to_be_visible()
        key_input.fill(key)
        remember_toggle = self.page.get_by_test_id("settings-api-remember")
        if remember_toggle.count() > 0:
            is_checked = remember_toggle.is_checked()
            if is_checked != remember:
                remember_toggle.click()
        self.gemini.set_mode("test_key_ok")
        self.page.get_by_test_id("settings-api-test").click()
        expect(self.page.get_by_test_id("settings-api-status")).to_contain_text(
            "نجح الاختبار", timeout=12_000
        )

    def open_first_lesson(self) -> None:
        """Navigate Home and click the first rendered lesson card."""
        assert self.page is not None
        self.nav("home")
        cards = self.page.get_by_test_id("lesson-card")
        expect(cards.first).to_be_visible()
        cards.first.click()
        expect(self.page.get_by_test_id("detail-title")).to_be_visible()

    def capture_download(self, action: Callable[[], None]) -> tuple[Download, str]:
        """Execute an action triggering a file download and return ``(download, utf8_text)``."""
        assert self.page is not None
        with self.page.expect_download(timeout=10_000) as dl_info:
            action()
        download = dl_info.value
        path = download.path()
        content = Path(path).read_text(encoding="utf-8") if path else ""
        return download, content

    def confirm_dialog_accept(self) -> None:
        """Accept either an in-app accessible confirm dialog or wait gracefully."""
        assert self.page is not None
        dialog = self.page.locator("[role='alertdialog'], [role='dialog']")
        if dialog.count() > 0 and dialog.last.is_visible():
            confirm_btn = dialog.last.locator(
                "[data-testid='confirm-accept'], button.btn-danger, button:has-text('حذف'), button:has-text('تأكيد'), button:has-text('نعم')"
            ).first
            if confirm_btn.count() > 0:
                confirm_btn.click()
                return
        # Fallback if a native button is named differently
        self.page.keyboard.press("Enter")

    def wait_for_detail_loaded(self, timeout: int = 12_000) -> None:
        assert self.page is not None
        try:
            expect(self.page.get_by_test_id("detail-title")).to_be_visible(timeout=timeout)
            expect(self.page.get_by_test_id("detail-tab-transcript")).to_be_visible(timeout=timeout)
        except AssertionError as exc:
            import_error = ""
            slot = self.page.locator("#import-error-slot")
            if slot.count() > 0:
                try:
                    import_error = slot.inner_text(timeout=500)
                except Exception:
                    import_error = ""
            raise AssertionError(
                f"Lesson detail did not open. Import status/error: {import_error or 'not displayed'}"
            ) from exc

    def transcribe_audio_review_then_analyze(self, timeout: int = 15_000) -> str:
        """Run the two-stage audio path: transcribe, review the text, then analyze."""
        assert self.page is not None
        self.page.get_by_test_id("import-analyze-btn").click()
        transcript_area = self.page.get_by_test_id("import-text-area")
        expect(transcript_area).to_be_visible(timeout=timeout)
        self.page.wait_for_function(
            "() => (document.querySelector('[data-testid=\\\"import-text-area\\\"]')?.value || '').trim().length > 20",
            timeout=timeout,
        )
        transcript = transcript_area.input_value().strip()
        if len(transcript) < 20:
            raise AssertionError("Audio transcription returned no reviewable text.")
        # The test explicitly re-enters the reviewed source before starting analysis.
        transcript_area.fill(transcript)
        self.page.get_by_test_id("import-analyze-btn").click()
        self.wait_for_detail_loaded(timeout=timeout)
        return transcript

    def create_demo_lesson_from_recorder(self, timeout: int = 12_000) -> None:
        """Create a local-only report from a known literal transcript (no synthetic audio)."""
        assert self.page is not None
        self.nav("import")
        self.page.get_by_test_id("import-tab-text").click()
        self.page.get_by_test_id("import-text-area").fill(
            "فكّر بمفردك في السؤال، ثم زاوج زميلك، وبعد ذلك شارك الفكرة مع الجميع. ما الذي تعلمته؟"
        )
        self.page.get_by_test_id("import-demo-btn").click()
        self.wait_for_detail_loaded(timeout=timeout)

    def count_storage_lessons(self) -> int:
        assert self.page is not None
        self.nav("home")
        return self.page.get_by_test_id("lesson-card").count()

    def wait_for_text(self, text: str, timeout: int = 8_000) -> None:
        assert self.page is not None
        expect(self.page.get_by_text(text).first).to_be_visible(timeout=timeout)
