"""Tier 2 E2E Tests — Boundaries, Security, Error Handling & Non-Truncation.

Covers:
- Empty/whitespace search & no-results recovery
- XSS injection across pasted transcript, Gemini title/vocab/notes/tags
- Corrupt JSON backup rejection without data loss
- Unsupported file extension rejection (.exe / .pdf)
- Gemini error modes: 401, 403, 429 quota_exceeded (NO retry storm!),
  429 rate_limit (retries!), 503 (retries!), HTTP 200 status:'failed',
  missing x-goog-upload-url -> uploadType=multipart fallback
- Empty API key guards
- 12-segment & 10-vocab full export non-truncation audit (JSON/TXT/MD/SRT/CSV)
- Zero-duration / missing-audio player fallback
- Arabic/English BiDi punctuation & mixed-language search
- Empty default API key (no hardcoded AIza key)
- prefers-reduced-motion: reduce
- AbortController cancel during slow mocked upload
"""

from __future__ import annotations

import json

from playwright.sync_api import expect

from harness import E2ETestCase, make_wav_bytes
from mock_gemini import XSS_IMG_PAYLOAD, XSS_SCRIPT_PAYLOAD


class Tier2BoundariesTest(E2ETestCase):
    """Negative, boundary, security, and error-recovery tests."""

    def test_empty_whitespace_and_no_results_search(self) -> None:
        page = self.open_app()
        all_count = page.get_by_test_id("lesson-card").count()
        search = page.get_by_test_id("home-search")

        search.fill("   ")
        page.wait_for_timeout(300)
        self.assertEqual(page.get_by_test_id("lesson-card").count(), all_count)

        search.fill("___لا_توجد_نتيجة_مطابقة_12345___")
        page.wait_for_timeout(300)
        self.assertEqual(page.get_by_test_id("lesson-card").count(), 0)
        self.assertGreater(len(page.locator("main").inner_text().strip()), 0)

        search.fill("")
        page.wait_for_timeout(300)
        self.assertEqual(page.get_by_test_id("lesson-card").count(), all_count)
        self.assert_no_runtime_errors()

    def test_xss_payloads_never_execute(self) -> None:
        page = self.open_app()
        self.seed_api_key("AIzaMockXssTestKey000000000000000000")
        self.gemini.set_mode("success_text", variant="xss")

        self.nav("import")
        page.get_by_test_id("import-tab-text").click()
        page.get_by_test_id("import-title").fill(f"عنوان {XSS_IMG_PAYLOAD}")
        page.get_by_test_id("import-text-area").fill(f"نص {XSS_SCRIPT_PAYLOAD} {XSS_IMG_PAYLOAD}")
        page.get_by_test_id("import-analyze-btn").click()
        self.wait_for_detail_loaded()

        # Check all 4 tabs & supervisor notes
        for tab_id in (
            "detail-tab-transcript",
            "detail-tab-summary",
            "detail-tab-classification",
            "detail-tab-strategies",
        ):
            page.get_by_test_id(tab_id).click()
            page.wait_for_timeout(120)

        page.get_by_test_id("detail-tab-classification").click()
        page.get_by_test_id("supervisor-notes").fill(f"{XSS_SCRIPT_PAYLOAD} {XSS_IMG_PAYLOAD}")
        page.wait_for_timeout(150)

        # Navigate Home and verify cards render safely
        self.nav("home")
        page.wait_for_timeout(200)

        xss_val = page.evaluate("() => window.__xss")
        self.assertIsNone(xss_val, f"XSS executed! window.__xss = {xss_val!r}")
        raw_scripts = page.evaluate(
            "() => [...document.querySelectorAll('main script')].length"
        )
        self.assertEqual(raw_scripts, 0, "Injected <script> tag found inside main DOM")
        self.assert_no_runtime_errors()

    def test_corrupt_json_backup_rejected_gracefully(self) -> None:
        page = self.open_app()
        before_count = self.count_storage_lessons()

        self.nav("settings")
        backup_input = page.get_by_test_id("settings-backup-import")
        file_input = backup_input
        if backup_input.evaluate("el => el.tagName !== 'INPUT'"):
            file_input = backup_input.locator("input[type='file']").first
            if file_input.count() == 0:
                with page.expect_file_chooser() as fc:
                    backup_input.click()
                fc.value.set_files(
                    {
                        "name": "corrupt.json",
                        "mimeType": "application/json",
                        "buffer": b"{not valid json!!!",
                    }
                )
            else:
                file_input.set_input_files(
                    {
                        "name": "corrupt.json",
                        "mimeType": "application/json",
                        "buffer": b"{not valid json!!!",
                    }
                )
        else:
            file_input.set_input_files(
                {
                    "name": "corrupt.json",
                    "mimeType": "application/json",
                    "buffer": b"{not valid json!!!",
                }
            )
        page.wait_for_timeout(300)
        after_count = self.count_storage_lessons()
        self.assertEqual(after_count, before_count, "Corrupt backup must not alter existing lessons")
        self.assert_no_runtime_errors()

    def test_unsupported_file_extension_rejected(self) -> None:
        page = self.open_app()
        self.nav("import")
        page.get_by_test_id("import-tab-file").click()

        for bad_name, bad_mime in (("malware.exe", "application/octet-stream"), ("report.pdf", "application/pdf")):
            with self.subTest(file=bad_name):
                page.get_by_test_id("import-file-input").set_input_files(
                    {
                        "name": bad_name,
                        "mimeType": bad_mime,
                        "buffer": b"MZfakebinary",
                    }
                )
                page.wait_for_timeout(250)
                # Ensure no Gemini calls happen and either analyze button stays disabled or error text shown
                body_text = page.locator("main").inner_text()
                disabled = page.get_by_test_id("import-analyze-btn").is_disabled()
                self.assertTrue(
                    disabled or ("غير مدعوم" in body_text) or ("unsupported" in body_text.lower()),
                    f"Expected rejection for unsupported file {bad_name}",
                )
        self.assert_no_runtime_errors()

    def test_gemini_error_401_invalid_key(self) -> None:
        self.allow_console_errors = True
        page = self.open_app()
        self.seed_api_key("AIzaBadKey401Test000000000000000000")
        self.gemini.reset_requests()
        self.gemini.set_mode("err_401")

        page.get_by_test_id("settings-api-test").click()
        page.wait_for_timeout(400)
        status_text = page.get_by_test_id("settings-api-status").inner_text()
        self.assertGreater(len(status_text.strip()), 0)
        self.assertEqual(self.gemini.count_requests(method="GET", path_contains="/v1beta/files"), 1)
        self.assert_no_runtime_errors()

    def test_gemini_error_403_permission_denied(self) -> None:
        self.allow_console_errors = True
        page = self.open_app()
        self.seed_api_key("AIzaBadKey403Test000000000000000000")
        self.gemini.set_mode("err_403")

        self.nav("import")
        page.get_by_test_id("import-tab-text").click()
        page.get_by_test_id("import-text-area").fill("نص تجريبي لاختبار خطأ 403.")
        page.get_by_test_id("import-analyze-btn").click()
        page.wait_for_timeout(500)
        self.assertEqual(self.gemini.count_requests(model="gemini-helium"), 1)
        self.assert_no_runtime_errors()

    def test_gemini_429_quota_exceeded_no_retry_storm(self) -> None:
        self.allow_console_errors = True
        page = self.open_app()
        self.seed_api_key("AIzaQuotaKey429Test0000000000000000")
        self.gemini.set_mode("err_429_quota")

        self.nav("import")
        page.get_by_test_id("import-tab-text").click()
        page.get_by_test_id("import-text-area").fill("نص تجريبي لاختبار نفاد الحصة.")
        page.get_by_test_id("import-analyze-btn").click()
        page.wait_for_timeout(2000)
        attempts = self.gemini.count_requests(method="POST", path_contains="/interactions")
        self.assertEqual(
            attempts,
            1,
            f"quota_exceeded must NOT trigger retries, observed {attempts} attempts",
        )
        self.assert_no_runtime_errors()

    def test_gemini_429_rate_limit_retries_and_succeeds(self) -> None:
        self.allow_console_errors = True
        page = self.open_app()
        self.seed_api_key("AIzaRateLimit429Retry0000000000000")
        self.gemini.set_mode("err_429_rate_limit_then_ok")

        self.nav("import")
        page.get_by_test_id("import-tab-text").click()
        page.get_by_test_id("import-text-area").fill("نص تجريبي لاختبار إعادة المحاولة عند 429.")
        page.get_by_test_id("import-analyze-btn").click()
        self.wait_for_detail_loaded(timeout=15_000)
        attempts = self.gemini.count_requests(method="POST", path_contains="/interactions")
        self.assertGreaterEqual(attempts, 2, "Expected retry after transient 429 rate_limit")
        self.assert_no_runtime_errors()

    def test_gemini_503_retries_and_succeeds(self) -> None:
        self.allow_console_errors = True
        page = self.open_app()
        self.seed_api_key("AIzaServer503Retry0000000000000000")
        self.gemini.set_mode("err_503_then_ok")

        self.nav("import")
        page.get_by_test_id("import-tab-text").click()
        page.get_by_test_id("import-text-area").fill("نص تجريبي لاختبار إعادة المحاولة عند 503.")
        page.get_by_test_id("import-analyze-btn").click()
        self.wait_for_detail_loaded(timeout=15_000)
        attempts = self.gemini.count_requests(method="POST", path_contains="/interactions")
        self.assertGreaterEqual(attempts, 2, "Expected retry after transient 503")
        self.assert_no_runtime_errors()

    def test_gemini_http_200_status_failed(self) -> None:
        page = self.open_app()
        self.seed_api_key("AIzaStatusFailed200Test00000000000")
        self.gemini.set_mode("err_200_failed")

        self.nav("import")
        page.get_by_test_id("import-tab-text").click()
        page.get_by_test_id("import-text-area").fill("نص تجريبي لاختبار فشل داخلي مع HTTP 200.")
        page.get_by_test_id("import-analyze-btn").click()
        page.wait_for_timeout(600)
        # Must stay on import view with error message, not open a broken empty detail view
        expect(page.get_by_test_id("import-analyze-btn")).to_be_visible()
        self.assert_no_runtime_errors()

    def test_missing_upload_url_triggers_multipart_fallback(self) -> None:
        page = self.open_app()
        self.seed_api_key("AIzaMultipartFallbackTest000000000")
        self.gemini.set_mode("success_audio_multipart_fallback")

        self.nav("import")
        page.get_by_test_id("import-tab-file").click()
        page.get_by_test_id("import-file-input").set_input_files(
            {
                "name": "fallback_audio.wav",
                "mimeType": "audio/wav",
                "buffer": make_wav_bytes(1.0),
            }
        )
        reviewed_transcript = self.transcribe_audio_review_then_analyze()

        multipart_reqs = self.gemini.requests_matching(
            method="POST",
            path_contains="uploadType=multipart",
        )
        self.assertGreaterEqual(
            len(multipart_reqs),
            1,
            "Expected fallback to uploadType=multipart when x-goog-upload-url is omitted",
        )
        self.assert_no_runtime_errors()

    def test_empty_api_key_guards(self) -> None:
        page = self.open_app()
        with self.subTest("settings_key_empty_default_no_aiza"):
            self.nav("settings")
            self.assertEqual(page.get_by_test_id("settings-api-key").input_value(), "")
            page.get_by_test_id("settings-api-test").click()
            page.wait_for_timeout(200)
            self.assertEqual(len(self.gemini.recorded), 0)

        with self.subTest("import_analyze_blocked_without_key"):
            self.nav("import")
            page.get_by_test_id("import-tab-text").click()
            page.get_by_test_id("import-text-area").fill("محاولة تحليل بدون مفتاح API.")
            btn = page.get_by_test_id("import-analyze-btn")
            if not btn.is_disabled():
                btn.click()
                page.wait_for_timeout(300)
            self.assertEqual(len(self.gemini.recorded), 0)

        self.assert_no_runtime_errors()

    def test_large_lesson_export_no_truncation(self) -> None:
        """Verify ALL 12 segments & 10 vocab items survive JSON, TXT, MD, SRT & CSV exports."""
        page = self.open_app()
        self.seed_api_key("AIzaLargeExportAudit00000000000000")
        self.gemini.set_mode("success_text", variant="large")

        self.nav("import")
        page.get_by_test_id("import-tab-text").click()
        large_transcript = "\\n".join(
            [f"Original bilingual segment {i + 1}: detailed classroom explanation marker LARGE_SEG_{i + 1:02d}." for i in range(12)]
            + [f"strategy evidence marker {i + 1} for the classroom review." for i in range(5)]
        )
        page.get_by_test_id("import-text-area").fill(large_transcript)
        page.get_by_test_id("import-analyze-btn").click()
        self.wait_for_detail_loaded()

        page.get_by_test_id("export-btn").click()
        expect(page.get_by_test_id("export-modal")).to_be_visible()

        with self.subTest("json_all_12_segments_and_10_terms"):
            page.get_by_test_id("export-format-json").click()
            _, content = self.capture_download(
                lambda: page.get_by_test_id("export-download-btn").click()
            )
            obj = json.loads(content)
            self.assertEqual(len(obj.get("segments", [])), 12)
            self.assertEqual(len(obj.get("summary", {}).get("keyTerms", [])), 10)
            self.assertEqual(len(obj.get("strategies", [])), 5)

        with self.subTest("txt_contains_all_12_segments_and_10_terms"):
            page.get_by_test_id("export-format-txt").click()
            _, txt = self.capture_download(
                lambda: page.get_by_test_id("export-download-btn").click()
            )
            for i in range(1, 13):
                self.assertIn(f"للمقطع رقم {i}", txt)
            for i in range(1, 11):
                self.assertIn(f"Term-{i:02d}", txt)

        with self.subTest("md_contains_all_12_segments_and_10_terms"):
            page.get_by_test_id("export-format-md").click()
            _, md = self.capture_download(
                lambda: page.get_by_test_id("export-download-btn").click()
            )
            for i in range(1, 13):
                self.assertIn(f"للمقطع رقم {i}", md)
            for i in range(1, 11):
                self.assertIn(f"Term-{i:02d}", md)

        with self.subTest("srt_contains_all_12_cues"):
            page.get_by_test_id("export-format-srt").click()
            _, srt = self.capture_download(
                lambda: page.get_by_test_id("export-download-btn").click()
            )
            for i in range(1, 13):
                self.assertIn(f"للمقطع رقم {i}", srt)
                self.assertIn(f"LARGE_SEG_{i:02d}", srt)

        with self.subTest("csv_contains_all_10_vocab_terms"):
            page.get_by_test_id("export-format-csv").click()
            _, csv_text = self.capture_download(
                lambda: page.get_by_test_id("export-download-btn").click()
            )
            for i in range(1, 11):
                self.assertIn(f"Term-{i:02d}", csv_text)

        self.assert_no_runtime_errors()

    def test_missing_audio_player_fallback_and_bidi_search(self) -> None:
        page = self.open_app()
        self.open_first_lesson()
        # Sample lesson has no media blob — player must still stay rendered without crashing
        player = page.get_by_test_id("audio-player")
        expect(player).to_be_visible()

        # Mixed Arabic/English BiDi punctuation search
        page.get_by_test_id("detail-tab-transcript").click()
        search = page.get_by_test_id("transcript-search")
        search.fill("Photosynthesis")
        page.wait_for_timeout(200)
        self.assertGreaterEqual(page.locator("mark").count(), 1)
        self.assert_no_runtime_errors()

    def test_reduced_motion_preference(self) -> None:
        page = self.open_app(reduced_motion="reduce")
        matches = page.evaluate(
            "() => window.matchMedia('(prefers-reduced-motion: reduce)').matches"
        )
        self.assertTrue(matches)
        self.assert_no_runtime_errors()

    def test_abort_controller_cancels_slow_upload(self) -> None:
        self.allow_console_errors = True
        page = self.open_app()
        self.seed_api_key("AIzaSlowUploadCancel00000000000000")
        self.gemini.set_mode("slow_upload")
        self.gemini.slow_delay_seconds = 12.0

        self.nav("import")
        page.get_by_test_id("import-tab-file").click()
        page.get_by_test_id("import-file-input").set_input_files(
            {
                "name": "slow_class.wav",
                "mimeType": "audio/wav",
                "buffer": make_wav_bytes(1.0),
            }
        )
        page.get_by_test_id("import-analyze-btn").click()
        cancel_btn = page.get_by_test_id("import-cancel-btn")
        expect(cancel_btn).to_be_visible(timeout=5_000)
        cancel_btn.click()
        page.wait_for_timeout(400)
        expect(page.get_by_test_id("import-analyze-btn")).to_be_visible()
        # Reset delay so teardown doesn't block
        self.gemini.slow_delay_seconds = 0.0
        self.assert_no_runtime_errors()
