"""Tier 3 E2E Tests — Pairwise Cross-Feature Integration Flows.

Verifies multi-feature state propagation, IndexedDB persistence across reload,
Gemini header/pipeline contracts, non-destructive sample restoration, and
data-safety invariants (never exporting API keys).
"""

from __future__ import annotations

from playwright.sync_api import expect

from harness import E2ETestCase, assert_no_forbidden_headers, make_wav_bytes


class Tier3CrossFeatureTest(E2ETestCase):
    """Pairwise integration flows spanning multiple views and services."""

    def test_demo_record_edit_all_metadata_and_persist_reload(self) -> None:
        """Record demo simulation -> check homework & objectives -> rate 5 -> notes -> reload."""
        page = self.open_app()
        self.create_demo_lesson_from_recorder()
        lesson_title = page.get_by_test_id("detail-title").inner_text().strip()

        # Check homework
        page.get_by_test_id("detail-tab-summary").click()
        hw = page.get_by_test_id("homework-item").first
        hw_cb = hw.locator("input[type='checkbox']")
        if hw_cb.count() > 0:
            hw_cb.check()
        else:
            hw.click()

        # Check objective, rate 5 stars, write supervisor note
        page.get_by_test_id("detail-tab-classification").click()
        obj = page.get_by_test_id("objective-item").first
        obj_cb = obj.locator("input[type='checkbox']")
        if obj_cb.count() > 0:
            obj_cb.check()
        else:
            obj.click()

        page.get_by_test_id("rating-star-5").click()
        unique_note = "ملاحظة تحقق من الحفظ الدائم في IndexedDB 9981."
        page.get_by_test_id("supervisor-notes").fill(unique_note)
        page.wait_for_timeout(400)

        # Reload and reopen lesson
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector("[data-testid='nav-home']")
        self.nav("home")
        page.get_by_test_id("lesson-card").filter(has_text=lesson_title[:16]).first.click()
        self.wait_for_detail_loaded()

        # Verify homework persisted
        page.get_by_test_id("detail-tab-summary").click()
        hw_after = page.get_by_test_id("homework-item").first.locator("input[type='checkbox']")
        if hw_after.count() > 0:
            self.assertTrue(hw_after.is_checked(), "Checked homework did not persist across reload")

        # Verify objective & supervisor notes persisted
        page.get_by_test_id("detail-tab-classification").click()
        obj_after = page.get_by_test_id("objective-item").first.locator("input[type='checkbox']")
        if obj_after.count() > 0:
            self.assertTrue(obj_after.is_checked(), "Checked objective did not persist across reload")
        self.assertIn(unique_note, page.get_by_test_id("supervisor-notes").input_value())

        self.assert_no_runtime_errors()

    def test_audio_import_pipeline_updates_home_and_insights(self) -> None:
        """Import audio -> verify CORS headers, 2-stage flow, vocab, DELETE cleanup, Home & Insights."""
        page = self.open_app()
        initial_home = self.count_storage_lessons()
        self.seed_api_key("AIzaTier3AudioPipeline0000000000000")

        # Add custom vocabulary
        page.get_by_test_id("settings-vocab-input").fill("Chloroplast")
        page.get_by_test_id("settings-vocab-add").click()

        self.gemini.reset_requests()
        self.gemini.set_mode("success_audio_resumable")

        self.nav("import")
        page.get_by_test_id("import-tab-file").click()
        page.get_by_test_id("import-file-input").set_input_files(
            {
                "name": "science_session.webm",
                "mimeType": "audio/webm",
                "buffer": make_wav_bytes(1.0),
            }
        )
        page.get_by_test_id("import-analyze-btn").click()
        self.wait_for_detail_loaded()

        # Verify strict Gemini contract
        assert_no_forbidden_headers(self.gemini.recorded)
        t_reqs = self.gemini.requests_matching(model="gemini-transcribe-1")
        h_reqs = self.gemini.requests_matching(model="gemini-helium")
        del_reqs = self.gemini.requests_matching(method="DELETE", path_contains="/v1beta/files/")
        self.assertEqual(len(t_reqs), 1)
        self.assertIn("/v1beta/interactions", t_reqs[0].url)
        self.assertIn("Chloroplast", t_reqs[0].post_data)
        self.assertEqual(len(h_reqs), 1)
        self.assertIn("/v1/interactions", h_reqs[0].url)
        self.assertGreaterEqual(len(del_reqs), 1)

        # Home & Insights counts incremented
        self.assertEqual(self.count_storage_lessons(), initial_home + 1)
        self.nav("insights")
        insights_num = int("".join(ch for ch in page.get_by_test_id("insights-total-lessons").inner_text() if ch.isdigit()) or "0")
        self.assertEqual(insights_num, initial_home + 1)
        self.assert_no_runtime_errors()

    def test_dark_theme_persists_and_exports_never_leak_api_key(self) -> None:
        """Dark mode -> reload -> Insights & Detail -> export JSON/backup never contains apiKey."""
        page = self.open_app()
        secret_key = "AIzaNeverLeakThisKeyInExports99999"
        self.seed_api_key(secret_key, remember=True)
        page.get_by_test_id("settings-theme-dark").click()
        self.assertEqual(page.locator("html").get_attribute("data-theme"), "dark")

        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector("[data-testid='nav-home']")
        self.assertEqual(page.locator("html").get_attribute("data-theme"), "dark")

        self.nav("insights")
        expect(page.get_by_test_id("insights-strategy-chart")).to_be_visible()
        self.save_screenshot("tier3_dark_insights")

        self.open_first_lesson()
        page.get_by_test_id("export-btn").click()
        page.get_by_test_id("export-format-json").click()
        _, lesson_json = self.capture_download(
            lambda: page.get_by_test_id("export-download-btn").click()
        )
        self.assertNotIn(secret_key, lesson_json)
        self.assertNotIn("apiKey", lesson_json)

        with self.subTest("dark_mode_pdf_preview_high_contrast_light_sheet"):
            page.get_by_test_id("export-format-pdf").click()
            report = page.get_by_test_id("export-preview").locator(".print-report")
            expect(report).to_be_visible()
            contrast_info = report.evaluate(
                """
                (el) => {
                  const parseRgba = (s) => {
                    const m = (s || '').match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
                    if (!m) return null;
                    return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
                  };
                  const luminance = ({ r, g, b }) => {
                    const f = (v) => {
                      const c = v / 255;
                      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
                    };
                    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
                  };
                  const cs = getComputedStyle(el);
                  const fg = parseRgba(cs.color);
                  let bg = null;
                  let cur = el;
                  while (cur && cur.nodeType === 1) {
                    const c = parseRgba(getComputedStyle(cur).backgroundColor);
                    if (c && c.a > 0.85) { bg = c; break; }
                    cur = cur.parentElement;
                  }
                  const fgLum = fg ? luminance(fg) : null;
                  const bgLum = bg ? luminance(bg) : null;
                  const ratio = (fgLum !== null && bgLum !== null)
                    ? (Math.max(fgLum, bgLum) + 0.05) / (Math.min(fgLum, bgLum) + 0.05)
                    : 0;
                  return {
                    whiteSpace: cs.whiteSpace,
                    bgLum,
                    fgLum,
                    ratio,
                    fgColor: cs.color,
                    bgColor: bg ? `rgb(${bg.r}, ${bg.g}, ${bg.b})` : null,
                  };
                }
                """
            )
            self.assertNotEqual(
                contrast_info["whiteSpace"],
                "pre-wrap",
                f"PDF preview .print-report must not inherit white-space: pre-wrap: {contrast_info}",
            )
            self.assertIsNotNone(contrast_info["bgLum"], f"Could not resolve PDF sheet background: {contrast_info}")
            self.assertGreater(
                contrast_info["bgLum"],
                0.7,
                f"Dark-mode PDF preview should render inside a light paper sheet: {contrast_info}",
            )
            self.assertGreaterEqual(
                contrast_info["ratio"],
                4.5,
                f"PDF preview text contrast ratio below WCAG AA (4.5): {contrast_info}",
            )

        page.get_by_test_id("export-close-btn").click()

        self.nav("settings")
        _, backup_json = self.capture_download(
            lambda: page.get_by_test_id("settings-backup-export").click()
        )
        self.assertNotIn(secret_key, backup_json)
        self.assertNotIn('"apiKey"', backup_json)
        self.assert_no_runtime_errors()

    def test_transcript_search_and_strategy_timestamp_jump(self) -> None:
        """Search transcript -> toggle EN original -> jump from Strategy card timestamp."""
        page = self.open_app()
        self.open_first_lesson()

        page.get_by_test_id("detail-tab-transcript").click()
        page.get_by_test_id("toggle-original").click()
        page.get_by_test_id("transcript-search").fill("___NON_MATCHING_TERM___")
        page.wait_for_timeout(200)

        page.get_by_test_id("detail-tab-strategies").click()
        card = page.get_by_test_id("strategy-card").first
        jump_btn = card.locator("button:has-text(':'), [data-timestamp], button:has-text('انتقال')").first
        expect(jump_btn).to_be_visible()
        jump_btn.click()

        # Must return to transcript tab and show target content even though search had text
        expect(page.get_by_test_id("transcript-search")).to_be_visible()
        self.assertGreater(len(page.locator("main").inner_text().strip()), 50)
        self.assert_no_runtime_errors()

    def test_rename_export_delete_and_persist_removal(self) -> None:
        """Rename lesson -> export MD/TXT/SRT -> delete w/ confirm -> reload confirms deletion."""
        page = self.open_app()
        start_count = self.count_storage_lessons()
        self.open_first_lesson()

        # Rename
        new_title = "درس محذوف لاحقًا للتدقيق 771"
        page.get_by_test_id("rename-lesson-btn").click()
        title_input = page.locator("#edit-lesson-title-input")
        expect(title_input).to_be_visible()
        title_input.fill(new_title)
        page.locator("[role='dialog'] button[type='submit']").first.click()
        expect(title_input).to_be_hidden()
        self.assertIn(new_title, page.get_by_test_id("detail-title").inner_text())

        # Export MD, TXT, SRT containing renamed title where applicable
        page.get_by_test_id("export-btn").click()
        page.get_by_test_id("export-format-md").click()
        _, md = self.capture_download(lambda: page.get_by_test_id("export-download-btn").click())
        self.assertIn(new_title, md)

        page.get_by_test_id("export-format-txt").click()
        _, txt = self.capture_download(lambda: page.get_by_test_id("export-download-btn").click())
        self.assertIn(new_title, txt)

        page.get_by_test_id("export-format-srt").click()
        _, srt = self.capture_download(lambda: page.get_by_test_id("export-download-btn").click())
        self.assertIn("-->", srt)
        page.get_by_test_id("export-close-btn").click()

        # Delete & verify persists across reload
        page.get_by_test_id("delete-lesson-btn").click()
        self.confirm_dialog_accept()
        page.wait_for_timeout(300)
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector("[data-testid='nav-home']")
        self.assertEqual(self.count_storage_lessons(), start_count - 1)
        self.assertNotIn(new_title, page.locator("main").inner_text())
        self.assert_no_runtime_errors()

    def test_restore_samples_is_non_destructive(self) -> None:
        """Editing a sample lesson and restoring samples must NOT overwrite the user edit."""
        page = self.open_app()
        self.open_first_lesson()
        edited_note = "تعديل مستخدم يجب ألا يُمسح عند الاستعادة 4412"
        page.get_by_test_id("detail-tab-classification").click()
        page.get_by_test_id("supervisor-notes").fill(edited_note)
        page.wait_for_timeout(300)

        self.nav("settings")
        page.get_by_test_id("settings-restore-samples").click()
        page.wait_for_timeout(300)

        self.open_first_lesson()
        page.get_by_test_id("detail-tab-classification").click()
        self.assertIn(edited_note, page.get_by_test_id("supervisor-notes").input_value())
        self.assert_no_runtime_errors()
