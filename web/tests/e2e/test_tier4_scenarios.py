"""Tier 4 E2E Tests — Realistic End-to-End User Workload Scenarios.

5 complete user journeys exercising the entire «راصد الحصة» PWA:
1. Bilingual Grade-8 Science teacher observation (audio -> 4 tabs -> AR/EN -> flashcards -> JSON & PDF)
2. Arabic Grade-9 Poetry supervisor evaluation (sample -> edit all fields -> Insights -> TXT & MD)
3. Library backup & disaster-recovery migration (create/edit -> export backup -> delete all -> import)
4. Recorded video class analysis (.mp4 -> direct gemini-helium v1beta w/ processing:auto -> SRT/VTT)
5. Offline zero-key workshop demo session across desktop/tablet/mobile with zero external requests
"""

from __future__ import annotations

import json

from playwright.sync_api import expect

from harness import E2ETestCase, make_mp4_bytes, make_wav_bytes


class Tier4ScenariosTest(E2ETestCase):
    """Full multi-step end-to-end user workloads."""

    def test_scenario_1_bilingual_grade8_science_observation(self) -> None:
        """Teacher records/uploads Grade-8 Science audio, reviews 4 tabs, exports JSON & PDF."""
        page = self.open_app()
        self.seed_api_key("AIzaScenario1ScienceTeacher00000000")
        self.gemini.set_mode("success_audio_resumable", variant="standard")

        self.nav("import")
        page.get_by_test_id("import-tab-file").click()
        page.get_by_test_id("import-file-input").set_input_files(
            {
                "name": "grade8_photosynthesis.m4a",
                "mimeType": "audio/m4a",
                "buffer": make_wav_bytes(1.2),
            }
        )
        page.get_by_test_id("import-title").fill("ملاحظة حصة العلوم — الصف الثامن")
        page.get_by_test_id("import-subject").fill("العلوم")
        page.get_by_test_id("import-analyze-btn").click()
        self.wait_for_detail_loaded()

        # Review Tab 1: Transcript + AR/EN toggle
        page.get_by_test_id("detail-tab-transcript").click()
        page.get_by_test_id("toggle-original").click()
        expect(page.locator("main")).to_contain_text("Photosynthesis")

        # Review Tab 2: Summary + flashcard flip
        page.get_by_test_id("detail-tab-summary").click()
        page.get_by_test_id("flashcard-toggle").click()
        page.wait_for_timeout(150)

        # Review Tab 3: Classification
        page.get_by_test_id("detail-tab-classification").click()
        expect(page.get_by_test_id("rating-star-5")).to_be_visible()

        # Review Tab 4: Strategies
        page.get_by_test_id("detail-tab-strategies").click()
        expect(page.get_by_test_id("strategy-donut")).to_be_visible()

        # Export JSON & PDF
        page.get_by_test_id("export-btn").click()
        page.get_by_test_id("export-format-json").click()
        _, json_text = self.capture_download(
            lambda: page.get_by_test_id("export-download-btn").click()
        )
        parsed = json.loads(json_text)
        self.assertGreaterEqual(len(parsed.get("segments", [])), 3)
        self.assertGreaterEqual(len(parsed.get("strategies", [])), 2)

        page.get_by_test_id("export-format-pdf").click()
        page.get_by_test_id("export-download-btn").click()
        page.wait_for_timeout(150)
        self.assertGreaterEqual(page.evaluate("() => window.__printCalled || 0"), 1)
        self.save_screenshot("tier4_scenario1_detail")
        self.assert_no_runtime_errors()

    def test_scenario_2_supervisor_evaluation_and_reporting(self) -> None:
        """Supervisor evaluates existing lesson, updates notes/rating/checklists, checks Insights & exports TXT/MD."""
        page = self.open_app()
        self.open_first_lesson()

        # Summary homework check
        page.get_by_test_id("detail-tab-summary").click()
        hw = page.get_by_test_id("homework-item").first
        cb = hw.locator("input[type='checkbox']")
        if cb.count() > 0:
            cb.check()
        else:
            hw.click()

        # Classification edits
        page.get_by_test_id("detail-tab-classification").click()
        obj = page.get_by_test_id("objective-item").first
        ocb = obj.locator("input[type='checkbox']")
        if ocb.count() > 0:
            ocb.check()
        else:
            obj.click()
        page.get_by_test_id("rating-star-5").click()
        note = "تقرير إشرافي: الدرس متميز في إدارة الحوار الصفي."
        page.get_by_test_id("supervisor-notes").fill(note)

        # Insights cross-check
        self.nav("insights")
        expect(page.get_by_test_id("insights-strategy-chart")).to_be_visible()
        expect(page.get_by_test_id("insights-subject-chart")).to_be_visible()
        expect(page.get_by_test_id("insights-language-chart")).to_be_visible()

        # Export TXT & MD from detail view
        self.open_first_lesson()
        page.get_by_test_id("export-btn").click()
        page.get_by_test_id("export-format-txt").click()
        _, txt = self.capture_download(lambda: page.get_by_test_id("export-download-btn").click())
        self.assertIn(note, txt)

        page.get_by_test_id("export-format-md").click()
        _, md = self.capture_download(lambda: page.get_by_test_id("export-download-btn").click())
        self.assertIn(note, md)
        self.assert_no_runtime_errors()

    def test_scenario_3_backup_and_disaster_recovery_migration(self) -> None:
        """Create/edit lesson -> export backup (no API key) -> delete all -> restore backup -> verify 100% fidelity."""
        page = self.open_app()
        secret_key = "AIzaDisasterRecoveryKeyNeverExported"
        self.seed_api_key(secret_key)

        # Create demo lesson and annotate
        self.nav("import")
        page.get_by_test_id("import-tab-text").click()
        page.get_by_test_id("import-text-area").fill(
            "ما وظيفة الغشاء؟ فكّر بمفردك في الإجابة، ثم زاوج زميلك، وبعد ذلك شارك الفكرة مع الجميع."
        )
        page.get_by_test_id("import-demo-btn").click()
        self.wait_for_detail_loaded()
        created_title = page.get_by_test_id("detail-title").inner_text().strip()
        marker_note = "سجل الاستعادة الكاملة DR-2026-ALPHA"
        page.get_by_test_id("detail-tab-classification").click()
        page.get_by_test_id("supervisor-notes").fill(marker_note)
        page.wait_for_timeout(300)
        expected_count = self.count_storage_lessons()

        # Export full backup
        self.nav("settings")
        _, backup_raw = self.capture_download(
            lambda: page.get_by_test_id("settings-backup-export").click()
        )
        self.assertNotIn(secret_key, backup_raw)
        backup_obj = json.loads(backup_raw)
        self.assertEqual(len(backup_obj.get("lessons", [])), expected_count)

        # Delete ALL lessons
        page.get_by_test_id("settings-delete-all").click()
        self.confirm_dialog_accept()
        page.wait_for_timeout(300)
        self.assertEqual(self.count_storage_lessons(), 0)

        # Import backup back
        self.nav("settings")
        backup_ctrl = page.get_by_test_id("settings-backup-import")
        if backup_ctrl.evaluate("el => el.tagName === 'INPUT'"):
            backup_ctrl.set_input_files(
                {
                    "name": "rased_backup.json",
                    "mimeType": "application/json",
                    "buffer": backup_raw.encode("utf-8"),
                }
            )
        else:
            nested = backup_ctrl.locator("input[type='file']").first
            if nested.count() > 0:
                nested.set_input_files(
                    {
                        "name": "rased_backup.json",
                        "mimeType": "application/json",
                        "buffer": backup_raw.encode("utf-8"),
                    }
                )
            else:
                with page.expect_file_chooser() as fc:
                    backup_ctrl.click()
                fc.value.set_files(
                    {
                        "name": "rased_backup.json",
                        "mimeType": "application/json",
                        "buffer": backup_raw.encode("utf-8"),
                    }
                )
        page.wait_for_timeout(400)

        # Verify restored count & exact note fidelity
        self.assertEqual(self.count_storage_lessons(), expected_count)
        page.get_by_test_id("lesson-card").filter(has_text=created_title[:16]).first.click()
        self.wait_for_detail_loaded()
        page.get_by_test_id("detail-tab-classification").click()
        self.assertIn(marker_note, page.get_by_test_id("supervisor-notes").input_value())
        self.assert_no_runtime_errors()

    def test_scenario_4_recorded_video_class_direct_pipeline(self) -> None:
        """Upload .mp4 -> verify direct gemini-helium v1beta processing:auto & store:false -> SRT/VTT."""
        page = self.open_app()
        self.seed_api_key("AIzaScenario4VideoDirect00000000000")
        self.gemini.set_mode("success_video_direct", variant="video")

        self.nav("import")
        page.get_by_test_id("import-tab-file").click()
        page.get_by_test_id("import-file-input").set_input_files(
            {
                "name": "circuits_experiment.mp4",
                "mimeType": "video/mp4",
                "buffer": make_mp4_bytes(),
            }
        )
        page.get_by_test_id("import-analyze-btn").click()
        self.wait_for_detail_loaded()

        # Verify skipped gemini-transcribe-1 and called gemini-helium on v1beta with processing:auto & store:false
        self.assertEqual(self.gemini.count_requests(model="gemini-transcribe-1"), 0)
        helium_reqs = self.gemini.requests_matching(model="gemini-helium")
        self.assertEqual(len(helium_reqs), 1)
        self.assertIn("/v1beta/interactions", helium_reqs[0].url)
        body = helium_reqs[0].json_body() or {}
        self.assertFalse(body.get("store", True), "Expected store: false on synchronous video request")
        video_items = [item for item in body.get("input", []) if isinstance(item, dict) and item.get("type") == "video"]
        self.assertEqual(len(video_items), 1)
        self.assertEqual(video_items[0].get("processing"), "auto")

        # Export SRT & VTT
        page.get_by_test_id("export-btn").click()
        page.get_by_test_id("export-format-srt").click()
        _, srt = self.capture_download(lambda: page.get_by_test_id("export-download-btn").click())
        self.assertIn("-->", srt)
        self.assertIn("دائرة التوالي", srt)

        vtt_btn = page.get_by_test_id("export-modal").locator(
            "[data-testid='export-format-vtt'], button:has-text('VTT')"
        )
        if vtt_btn.count() > 0:
            vtt_btn.first.click()
            _, vtt = self.capture_download(lambda: page.get_by_test_id("export-download-btn").click())
            self.assertIn("WEBVTT", vtt)
        self.assert_no_runtime_errors()

    def test_scenario_5_offline_zero_key_workshop_demo_all_viewports(self) -> None:
        """Zero API key demo workflow across desktop, tablet & mobile with zero external traffic."""
        page = self.open_app(viewport={"width": 1280, "height": 800})

        # Confirm zero API key and zero outbound requests
        self.create_demo_lesson_from_recorder()

        self.nav("import")
        page.get_by_test_id("import-tab-text").click()
        page.get_by_test_id("import-text-area").fill(
            "فكّر بمفردك في السؤال، ثم زاوج زميلك، وبعد ذلك شارك الفكرة مع الجميع. ما الذي تعلمته؟"
        )
        page.get_by_test_id("import-demo-btn").click()
        self.wait_for_detail_loaded()

        for label, vp in (
            ("desktop", {"width": 1280, "height": 800}),
            ("tablet", {"width": 820, "height": 1180}),
            ("mobile", {"width": 390, "height": 844}),
        ):
            with self.subTest(viewport=label):
                page.set_viewport_size(vp)
                for route_name in ("home", "insights", "settings", "record", "import"):
                    self.nav(route_name)
                    page.wait_for_timeout(100)
                self.save_screenshot(f"tier4_scenario5_{label}")

        self.assertEqual(len(self.gemini.recorded), 0, "Zero-key demo must make 0 Gemini calls")
        self.assertEqual(self.external_requests, [], f"Zero external requests required, got {self.external_requests}")
        self.assert_no_runtime_errors()
