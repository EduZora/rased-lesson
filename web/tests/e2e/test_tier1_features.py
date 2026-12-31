"""Tier 1 E2E Tests — Isolated Happy-Path Coverage for Features F1–F17.

Each test targets the public UI contract (``data-testid``, routes, ARIA roles,
storage behavior, and mocked Gemini REST calls) defined in ``PROJECT.md``.
"""

from __future__ import annotations

import json
import re

from playwright.sync_api import expect

from harness import E2ETestCase, make_mp4_bytes, make_wav_bytes


class Tier1FeaturesTest(E2ETestCase):
    """Isolated feature verification across all 17 features (F1–F17)."""

    # ------------------------------------------------------------------ F1
    def test_f01_brand_shell_tajawal_and_theme(self) -> None:
        """F1: RTL Arabic shell, bundled Tajawal font, zero external CDNs, themes."""
        page = self.open_app(color_scheme="light")

        with self.subTest("rtl_and_arabic_lang"):
            self.assertEqual(page.locator("html").get_attribute("dir"), "rtl")
            lang = (page.locator("html").get_attribute("lang") or "").lower()
            self.assertTrue(lang.startswith("ar"), f"Expected Arabic lang, got {lang!r}")

        with self.subTest("tajawal_font_loaded"):
            loaded_families = page.evaluate(
                """
                async () => {
                  await document.fonts.ready;
                  return [...document.fonts]
                    .filter(f => f.status === 'loaded')
                    .map(f => f.family.replace(/['"]/g, ''));
                }
                """
            )
            self.assertTrue(
                any("tajawal" in fam.lower() for fam in loaded_families),
                f"Tajawal font not loaded. Loaded fonts: {loaded_families}",
            )

        with self.subTest("zero_external_cdns"):
            self.assertEqual(
                self.external_requests,
                [],
                f"External CDN requests forbidden: {self.external_requests}",
            )
            html_content = page.content()
            self.assertNotIn("gstatic.com/antigravity", html_content)

        with self.subTest("theme_light_dark_toggle"):
            toggle = page.get_by_test_id("theme-toggle")
            expect(toggle).to_be_visible()
            before_theme = page.locator("html").get_attribute("data-theme") or "light"
            toggle.click()
            after_theme = page.locator("html").get_attribute("data-theme") or ""
            self.assertNotEqual(after_theme, before_theme)
            self.assertIn(after_theme, ("light", "dark"))

        with self.subTest("theme_system_mode_setting"):
            self.nav("settings")
            page.get_by_test_id("settings-theme-system").click()
            resolved = page.locator("html").get_attribute("data-theme") or ""
            self.assertIn(resolved, ("light", "dark"))

        self.save_screenshot("tier1_f01_shell")
        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F2
    def test_f02_responsive_rtl_layout(self) -> None:
        """F2: Desktop, tablet, and mobile responsive viewports & nav switching."""
        viewports = [
            ("desktop", {"width": 1280, "height": 800}),
            ("tablet", {"width": 820, "height": 1180}),
            ("mobile", {"width": 390, "height": 844}),
        ]
        page = self.open_app(viewport=viewports[0][1])

        for label, vp in viewports:
            with self.subTest(viewport=label):
                page.set_viewport_size(vp)
                page.wait_for_timeout(120)
                overflow = page.evaluate(
                    "() => document.documentElement.scrollWidth - window.innerWidth"
                )
                self.assertLessEqual(
                    overflow,
                    2,
                    f"Horizontal overflow at {label} ({vp}): {overflow}px",
                )
                for nav_id in ("nav-home", "nav-record", "nav-import", "nav-insights", "nav-settings"):
                    expect(page.get_by_test_id(nav_id).first).to_be_visible()
                self.save_screenshot(f"tier1_f02_{label}")

        with self.subTest("route_switching_desktop"):
            page.set_viewport_size({"width": 1280, "height": 800})
            self.nav("record")
            expect(page.get_by_test_id("rec-start")).to_be_visible()
            self.nav("import")
            expect(page.get_by_test_id("import-tab-file")).to_be_visible()
            self.nav("insights")
            expect(page.get_by_test_id("insights-total-lessons")).to_be_visible()
            self.nav("settings")
            expect(page.get_by_test_id("settings-api-key")).to_be_visible()
            self.nav("home")
            expect(page.get_by_test_id("home-search")).to_be_visible()

        with self.subTest("no_fake_phone_chrome"):
            body_text = page.content()
            self.assertNotIn("dynamic-island", body_text.lower())

        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F3
    def test_f03_home_library_dashboard(self) -> None:
        """F3: KPIs, search, language filter, sort select, lesson cards, CTAs."""
        page = self.open_app()

        with self.subTest("kpis_visible_and_numeric"):
            for tid in ("kpi-lessons", "kpi-minutes", "kpi-strategies"):
                el = page.get_by_test_id(tid)
                expect(el).to_be_visible()
                self.assertRegex(el.inner_text(), r"\d+")

        with self.subTest("sample_cards_loaded"):
            cards = page.get_by_test_id("lesson-card")
            self.assertGreaterEqual(cards.count(), 2)

        with self.subTest("language_filters"):
            all_count = page.get_by_test_id("lesson-card").count()
            page.get_by_test_id("filter-lang-ar").click()
            ar_count = page.get_by_test_id("lesson-card").count()
            self.assertLessEqual(ar_count, all_count)
            page.get_by_test_id("filter-lang-mixed").click()
            mixed_count = page.get_by_test_id("lesson-card").count()
            self.assertLessEqual(mixed_count, all_count)
            page.get_by_test_id("filter-lang-all").click()
            self.assertEqual(page.get_by_test_id("lesson-card").count(), all_count)

        with self.subTest("search_filters_cards"):
            search = page.get_by_test_id("home-search")
            search.fill("التمثيل")
            page.wait_for_timeout(300)
            self.assertGreaterEqual(page.get_by_test_id("lesson-card").count(), 1)
            search.fill("")
            page.wait_for_timeout(300)

        with self.subTest("sort_select_changes_or_keeps_valid_order"):
            sort_sel = page.get_by_test_id("sort-select")
            expect(sort_sel).to_be_visible()
            options = sort_sel.locator("option").count()
            self.assertGreaterEqual(options, 2)
            sort_sel.select_option(index=1)
            page.wait_for_timeout(120)
            self.assertGreaterEqual(page.get_by_test_id("lesson-card").count(), 2)

        with self.subTest("quick_capture_ctas"):
            expect(page.get_by_test_id("cta-record")).to_be_visible()
            expect(page.get_by_test_id("cta-import")).to_be_visible()

        self.save_screenshot("tier1_f03_home")
        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F4
    def test_f04_live_recording_studio(self) -> None:
        """F4: Live recorder start/pause/resume/stop, waveform canvas, modes & demo."""
        page = self.open_app()
        self.nav("record")

        with self.subTest("initial_controls_and_modes"):
            expect(page.get_by_test_id("rec-start")).to_be_visible()
            expect(page.get_by_test_id("rec-waveform")).to_be_visible()
            expect(page.get_by_test_id("rec-timer")).to_be_visible()
            expect(page.get_by_test_id("rec-mode-smart")).to_be_visible()
            expect(page.get_by_test_id("rec-mode-verbatim")).to_be_visible()

        with self.subTest("mode_toggle"):
            page.get_by_test_id("rec-mode-verbatim").click()
            page.get_by_test_id("rec-mode-smart").click()

        with self.subTest("start_pause_resume_stop_with_fake_mic"):
            page.get_by_test_id("rec-start").click()
            page.wait_for_timeout(1200)
            timer_text = page.get_by_test_id("rec-timer").inner_text()
            self.assertRegex(timer_text, r"\d{2}:\d{2}")

            pause_btn = page.get_by_test_id("rec-pause")
            expect(pause_btn).to_be_visible()
            pause_btn.click()
            page.wait_for_timeout(200)
            # Resume
            pause_btn.click()
            page.wait_for_timeout(250)

            page.get_by_test_id("rec-stop").click()
            page.wait_for_timeout(300)
            expect(page.get_by_test_id("rec-analyze")).to_be_visible()

        with self.subTest("waveform_canvas_dimensions"):
            box = page.get_by_test_id("rec-waveform").bounding_box()
            self.assertIsNotNone(box)
            assert box is not None
            self.assertGreater(box["width"], 100)
            self.assertGreater(box["height"], 40)

        with self.subTest("simulation_is_not_mistaken_for_a_real_recording"):
            page.get_by_test_id("rec-demo-simulate").click()
            expect(page.locator("#view-root .badge-mode-demo", has_text="محاكاة تجريبية")).to_be_visible(timeout=12_000)
            analyze_btn = page.get_by_test_id("rec-analyze")
            expect(analyze_btn).to_be_visible(timeout=12_000)
            self.assertTrue(analyze_btn.is_disabled())
            self.assertEqual(page.get_by_test_id("rec-save-draft").is_disabled(), True)

        self.save_screenshot("tier1_f04_record")
        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F5
    def test_f05_media_and_text_import_ui(self) -> None:
        """F5: File/text import tabs, dropzone, file picker, hints & paste textarea."""
        page = self.open_app()
        self.nav("import")

        with self.subTest("tabs_and_dropzone_visible"):
            expect(page.get_by_test_id("import-tab-file")).to_be_visible()
            expect(page.get_by_test_id("import-tab-text")).to_be_visible()
            expect(page.get_by_test_id("import-tab-youtube")).to_be_visible()
            expect(page.get_by_test_id("import-dropzone")).to_be_visible()

        with self.subTest("attach_audio_file"):
            wav_data = make_wav_bytes(1.0)
            page.get_by_test_id("import-file-input").set_input_files(
                {
                    "name": "sample_class.wav",
                    "mimeType": "audio/wav",
                    "buffer": wav_data,
                }
            )
            page.wait_for_timeout(250)
            self.assertIn("sample_class", page.content())

        with self.subTest("metadata_hints"):
            page.get_by_test_id("import-title").fill("حصة العلوم التجريبية")
            page.get_by_test_id("import-subject").fill("العلوم")
            self.assertEqual(page.get_by_test_id("import-title").input_value(), "حصة العلوم التجريبية")

        with self.subTest("switch_to_text_paste_tab"):
            page.get_by_test_id("import-tab-text").click()
            area = page.get_by_test_id("import-text-area")
            expect(area).to_be_visible()
            area.fill("صباح الخير يا طلاب، اليوم نتعلم عن دورة الماء في الطبيعة.")
            self.assertIn("دورة الماء", area.input_value())

        with self.subTest("demo_button_available"):
            expect(page.get_by_test_id("import-demo-btn")).to_be_visible()

        self.save_screenshot("tier1_f05_import")
        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F6
    def test_f06_gemini_pipeline_and_demo_mode(self) -> None:
        """F6: Test key, 2-stage audio, direct video, text paste, demo & custom vocab."""
        page = self.open_app()
        self.seed_api_key("AIzaMockKeyForTier1F06Testing000000000")

        with self.subTest("add_custom_vocab_and_test_key"):
            vocab_in = page.get_by_test_id("settings-vocab-input")
            vocab_in.fill("Photosynthesis")
            page.get_by_test_id("settings-vocab-add").click()
            self.gemini.set_mode("test_key_ok")
            page.get_by_test_id("settings-api-test").click()
            status = page.get_by_test_id("settings-api-status")
            expect(status).to_be_visible()
            page.wait_for_timeout(400)
            self.assertGreaterEqual(
                self.gemini.count_requests(method="GET", path_contains="/v1beta/files"),
                1,
            )

        with self.subTest("audio_two_stage_resumable_pipeline"):
            self.gemini.reset_requests()
            self.gemini.set_mode("success_audio_resumable")
            self.nav("import")
            page.get_by_test_id("import-tab-file").click()
            page.get_by_test_id("import-file-input").set_input_files(
                {
                    "name": "bio_lesson.wav",
                    "mimeType": "audio/wav",
                    "buffer": make_wav_bytes(1.0),
                }
            )
            page.get_by_test_id("import-analyze-btn").click()

            # Step 1: transcription only. No pedagogical report is created until the user reviews the text.
            transcript_area = page.get_by_test_id("import-text-area")
            expect(transcript_area).to_be_visible(timeout=12_000)
            transcript_area.wait_for(state="visible")
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\\\"import-text-area\\\"]')?.value?.length > 20",
                timeout=12_000,
            )
            transcribe_reqs = self.gemini.requests_matching(model="gemini-transcribe-1")
            helium_reqs = self.gemini.requests_matching(model="gemini-helium")
            delete_reqs = self.gemini.requests_matching(method="DELETE", path_contains="/v1beta/files/")
            self.assertEqual(len(transcribe_reqs), 1, "Expected one transcription call")
            self.assertIn("/v1beta/interactions", transcribe_reqs[0].url)
            self.assertIn("Photosynthesis", transcribe_reqs[0].post_data)
            self.assertEqual(len(helium_reqs), 0, "Analysis must wait for transcript review")
            self.assertGreaterEqual(len(delete_reqs), 1, "Temporary transcription upload must be deleted")

            # Step 2: correct the actual transcript, then explicitly start lesson analysis.
            reviewed_transcript = (
                "النص المعتمد بعد المراجعة: فكّروا فرديًا لمدة دقيقة ثم ناقشوا مع زميلكم. "
                "ما وظيفة البلاستيدات الخضراء في عملية التمثيل الضوئي؟"
            )
            transcript_area.fill(reviewed_transcript)
            page.get_by_test_id("import-analyze-btn").click()
            self.wait_for_detail_loaded()
            helium_reqs = self.gemini.requests_matching(model="gemini-helium")
            self.assertEqual(len(helium_reqs), 1, "Expected one analysis call after review")
            self.assertIn("النص المعتمد بعد مراجعة المستخدم", helium_reqs[0].post_data)
            self.assertIn(reviewed_transcript, helium_reqs[0].post_data)
            self.assertEqual(self.gemini.count_requests(model="gemini-transcribe-1"), 1)

        with self.subTest("video_direct_pipeline_skips_transcribe"):
            self.gemini.reset_requests()
            self.gemini.set_mode("success_video_direct")
            self.nav("import")
            page.get_by_test_id("import-tab-file").click()
            page.get_by_test_id("import-file-input").set_input_files(
                {
                    "name": "circuits.mp4",
                    "mimeType": "video/mp4",
                    "buffer": make_mp4_bytes(),
                }
            )
            page.get_by_test_id("import-analyze-btn").click()
            self.wait_for_detail_loaded()

            self.assertEqual(self.gemini.count_requests(model="gemini-transcribe-1"), 0)
            vid_reqs = self.gemini.requests_matching(model="gemini-helium")
            self.assertEqual(len(vid_reqs), 1)
            self.assertIn("/v1beta/interactions", vid_reqs[0].url)
            self.assertIn('"auto"', vid_reqs[0].post_data)

        with self.subTest("text_paste_pipeline"):
            self.gemini.reset_requests()
            self.gemini.set_mode("success_text")
            self.nav("import")
            page.get_by_test_id("import-tab-text").click()
            page.get_by_test_id("import-text-area").fill("اليوم نراجع معادلة التمثيل الضوئي والبلاستيدات.")
            page.get_by_test_id("import-analyze-btn").click()
            self.wait_for_detail_loaded()
            helium_reqs = self.gemini.requests_matching(model="gemini-helium")
            self.assertEqual(len(helium_reqs), 1)
            self.assertIn("/v1/interactions", helium_reqs[0].url)

        with self.subTest("YouTube_link_preview_and_provider_handoff"):
            self.nav("import")
            page.get_by_test_id("import-tab-youtube").click()
            page.get_by_test_id("import-youtube-url").fill("https://youtu.be/abcdefghijk")
            page.locator("#import-youtube-preview").click()
            expect(page.locator("#import-youtube-player iframe")).to_be_visible()
            page.get_by_test_id("import-tab-text").click()
            transcript = "فكّر بمفردك في السؤال، ثم زاوج زميلك، وبعد ذلك شارك الفكرة مع الجميع."
            page.get_by_test_id("import-text-area").fill(transcript)
            expect(page.locator("#external-assistant-provider")).to_be_visible()
            expect(page.locator("#external-assistant-open")).to_be_visible()
            page.locator("#external-assistant-open").click()
            self.assertIn("#001", page.locator("#external-assistant-prompt").input_value())

        with self.subTest("local_analysis_uses_only_supplied_transcript"):
            self.gemini.reset_requests()
            self.nav("home")
            self.nav("import")
            page.get_by_test_id("import-tab-text").click()
            transcript = "فكّر بمفردك في السؤال، ثم زاوج زميلك، وبعد ذلك شارك الفكرة مع الجميع."
            page.get_by_test_id("import-text-area").fill(transcript)
            page.get_by_test_id("import-demo-btn").click()
            self.wait_for_detail_loaded()
            self.assertEqual(len(self.gemini.recorded), 0)
            page.get_by_test_id("detail-tab-transcript").click()
            self.assertIn(transcript, page.locator("#detail-panel-transcript").inner_text())

        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F7
    def test_f07_detail_tab_transcript(self) -> None:
        """F7: Transcript tab AR/EN toggle, search, highlight, metadata & copy action."""
        page = self.open_app()
        self.open_first_lesson()
        page.get_by_test_id("detail-tab-transcript").click()

        with self.subTest("default_arabic_text_visible"):
            panel_text = page.locator("main, [role='tabpanel']").first.inner_text()
            self.assertRegex(panel_text, r"[\u0600-\u06FF]{5,}")

        with self.subTest("speaker_or_section_metadata_visible"):
            panel_text = page.locator("main, [role='tabpanel']").first.inner_text()
            self.assertRegex(panel_text, r"\d{2}:\d{2}")

        with self.subTest("ar_en_original_toggle"):
            toggle = page.get_by_test_id("toggle-original")
            expect(toggle).to_be_visible()
            toggle.click()
            page.wait_for_timeout(150)
            self.assertTrue(
                bool(re.search(r"[A-Za-z]{4,}", page.locator("main, [role='tabpanel']").first.inner_text())),
                "Expected original English text after toggling original view",
            )
            toggle.click()

        with self.subTest("transcript_search_and_highlight"):
            search = page.get_by_test_id("transcript-search")
            expect(search).to_be_visible()
            search.fill("البلاستيدات")
            page.wait_for_timeout(250)
            marks = page.locator("mark").count()
            self.assertGreaterEqual(marks, 1, "Expected highlighted <mark> matches")
            search.fill("")

        with self.subTest("copy_button_exists"):
            copy_btns = page.locator("button:has-text('نسخ')")
            self.assertGreaterEqual(copy_btns.count(), 1)

        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F8
    def test_f08_synced_audio_player_and_speed(self) -> None:
        """F8: Sample no-media fallback + real attached-media player controls, speed & markers."""
        page = self.open_app()
        self.open_first_lesson()

        with self.subTest("sample_lesson_graceful_no_media_fallback"):
            player = page.get_by_test_id("audio-player")
            expect(player).to_be_visible()
            self.assertIn("لا يوجد ملف وسائط مرفق", player.inner_text())
            self.assertEqual(page.get_by_test_id("player-speed").count(), 0)

        # Attach an actual audio blob to a transcript-only local lesson (no API key).
        self.nav("import")
        page.get_by_test_id("import-tab-file").click()
        page.get_by_test_id("import-file-input").set_input_files(
            {
                "name": "local-player-test.wav",
                "mimeType": "audio/wav",
                "buffer": make_wav_bytes(1.2),
            }
        )
        page.get_by_test_id("import-tab-text").click()
        page.get_by_test_id("import-text-area").fill(
            "شرح المعلم انتقال الماء عبر الغشاء. ما وظيفة الغشاء؟ ناقشوا الإجابة مع زملائكم."
        )
        page.get_by_test_id("import-demo-btn").click()
        self.wait_for_detail_loaded()

        with self.subTest("player_and_speed_visible"):
            expect(page.get_by_test_id("audio-player")).to_be_visible()
            expect(page.get_by_test_id("player-speed")).to_be_visible()

        with self.subTest("player_has_interactive_controls"):
            player = page.get_by_test_id("audio-player")
            self.assertGreaterEqual(player.locator("button, input[type='range'], select, [role='slider']").count(), 1)

        with self.subTest("speed_options_and_change"):
            speed = page.get_by_test_id("player-speed")
            options_text = speed.inner_text()
            self.assertIn("1", options_text)
            if speed.evaluate("el => el.tagName === 'SELECT'"):
                speed.select_option("1.5")
                self.assertEqual(speed.input_value(), "1.5")
                playback_rate = page.locator("#detail-media-el").evaluate("el => el.playbackRate")
                self.assertAlmostEqual(float(playback_rate), 1.5, places=2)
            else:
                speed.click()

        with self.subTest("local_analysis_does_not_invent_timestamps"):
            page.get_by_test_id("detail-tab-transcript").click()
            ts_match = page.locator("button:has-text('00:00'), button:has-text('02:30'), button:has-text('05:45'), [data-timestamp]")
            self.assertEqual(
                ts_match.count(), 0,
                "The no-key transcript-only path must not invent word timestamps."
            )

        with self.subTest("duration_displayed_in_player"):
            self.assertRegex(page.get_by_test_id("audio-player").inner_text(), r"\d{2}:\d{2}")

        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F9
    def test_f09_detail_tab_summary_flashcards_homework(self) -> None:
        """F9: Summary executive text, key points, terms, flashcards & homework."""
        page = self.open_app()
        self.open_first_lesson()
        page.get_by_test_id("detail-tab-summary").click()

        with self.subTest("summary_content_present"):
            panel_text = page.locator("main").inner_text()
            self.assertGreater(len(panel_text.strip()), 80)

        with self.subTest("key_points_or_list_items_rendered"):
            self.assertGreaterEqual(page.locator("main li, main .key-point, main [data-testid='homework-item']").count(), 2)

        with self.subTest("key_terms_vocabulary_present"):
            panel_text = page.locator("main").inner_text()
            self.assertTrue(
                bool(re.search(r"المصطلحات|Photosynthesis|المفردات|التمثيل", panel_text)),
                "Expected key terms section in Summary tab",
            )

        with self.subTest("flashcard_toggle_mode"):
            fc_toggle = page.get_by_test_id("flashcard-toggle")
            expect(fc_toggle).to_be_visible()
            fc_toggle.click()
            page.wait_for_timeout(150)
            fc_toggle.click()

        with self.subTest("homework_items_toggle"):
            hw_items = page.get_by_test_id("homework-item")
            self.assertGreaterEqual(hw_items.count(), 1)
            first_hw = hw_items.first
            checkbox = first_hw.locator("input[type='checkbox']")
            if checkbox.count() > 0:
                was = checkbox.is_checked()
                checkbox.click()
                self.assertNotEqual(checkbox.is_checked(), was)
            else:
                first_hw.click()

        self.save_screenshot("tier1_f09_summary")
        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F10
    def test_f10_detail_tab_classification_and_notes(self) -> None:
        """F10: Classification metadata, language bar, objectives, rating & notes."""
        page = self.open_app()
        self.open_first_lesson()
        page.get_by_test_id("detail-tab-classification").click()

        with self.subTest("language_and_metadata_visible"):
            panel_text = page.locator("main").inner_text()
            self.assertRegex(panel_text, r"الصف|المادة|العلوم|اللغة")

        with self.subTest("strengths_and_improvements_visible"):
            panel_text = page.locator("main").inner_text()
            self.assertTrue(
                ("القوة" in panel_text) or ("التحسين" in panel_text) or ("مقترحات" in panel_text),
                "Expected strengths/improvements section in Classification tab",
            )

        with self.subTest("objectives_interactive"):
            objs = page.get_by_test_id("objective-item")
            self.assertGreaterEqual(objs.count(), 1)
            cb = objs.first.locator("input[type='checkbox']")
            if cb.count() > 0:
                was = cb.is_checked()
                cb.click()
                self.assertNotEqual(cb.is_checked(), was)
            else:
                objs.first.click()

        with self.subTest("rating_stars_1_to_5"):
            for i in range(1, 6):
                expect(page.get_by_test_id(f"rating-star-{i}")).to_be_visible()
            page.get_by_test_id("rating-star-5").click()

        with self.subTest("supervisor_notes_editable"):
            notes = page.get_by_test_id("supervisor-notes")
            expect(notes).to_be_visible()
            notes.fill("ملاحظة إشرافية: تفاعل ممتاز من الطلبة.")
            self.assertIn("تفاعل ممتاز", notes.input_value())

        self.save_screenshot("tier1_f10_classification")
        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F11
    def test_f11_detail_tab_strategies_chart_and_jump(self) -> None:
        """F11: Strategies SVG donut chart, cards, evidence, confidence & jump."""
        page = self.open_app()
        self.open_first_lesson()
        page.get_by_test_id("detail-tab-strategies").click()

        with self.subTest("donut_chart_rendered"):
            donut = page.get_by_test_id("strategy-donut")
            expect(donut).to_be_visible()
            self.assertGreaterEqual(donut.locator("svg, path, circle").count(), 1)

        with self.subTest("strategy_cards_present"):
            cards = page.get_by_test_id("strategy-card")
            self.assertGreaterEqual(cards.count(), 1)

        with self.subTest("strategy_card_has_timestamp"):
            self.assertRegex(page.get_by_test_id("strategy-card").first.inner_text(), r"\d{2}:\d{2}")

        with self.subTest("strategy_card_has_evidence_or_description"):
            self.assertGreater(len(page.get_by_test_id("strategy-card").first.inner_text().strip()), 20)

        with self.subTest("jump_to_transcript_timestamp"):
            first_card = page.get_by_test_id("strategy-card").first
            jump_btn = first_card.locator("button:has-text(':'), [data-timestamp], button:has-text('انتقال')").first
            expect(jump_btn).to_be_visible()
            jump_btn.click()
            expect(page.get_by_test_id("transcript-search")).to_be_visible()

        self.save_screenshot("tier1_f11_strategies")
        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F12
    def test_f12_export_modal_all_formats(self) -> None:
        """F12: Export modal supports JSON, TXT, MD, SRT, VTT, CSV, PDF & copy."""
        page = self.open_app()
        self.open_first_lesson()
        page.get_by_test_id("export-btn").click()
        modal = page.get_by_test_id("export-modal")
        expect(modal).to_be_visible()

        expected_formats = [
            ("export-format-json", lambda c: isinstance(json.loads(c), dict)),
            ("export-format-txt", lambda c: len(c.strip()) > 40),
            ("export-format-md", lambda c: "#" in c and len(c.strip()) > 40),
            ("export-format-srt", lambda c: "-->" in c),
            ("export-format-csv", lambda c: "," in c and "\n" in c),
        ]
        for testid, validator in expected_formats:
            with self.subTest(format=testid):
                page.get_by_test_id(testid).click()
                preview = page.get_by_test_id("export-preview")
                expect(preview).to_be_visible()
                dl, content = self.capture_download(
                    lambda: page.get_by_test_id("export-download-btn").click()
                )
                self.assertTrue(dl.suggested_filename)
                self.assertTrue(validator(content), f"Invalid export content for {testid}: {content[:120]!r}")

        with self.subTest("vtt_option_if_present"):
            vtt_btn = modal.locator("[data-testid='export-format-vtt'], button:has-text('VTT')")
            if vtt_btn.count() > 0:
                vtt_btn.first.click()
                _, vtt_content = self.capture_download(
                    lambda: page.get_by_test_id("export-download-btn").click()
                )
                self.assertIn("WEBVTT", vtt_content)

        with self.subTest("pdf_print_triggers_window_print"):
            page.get_by_test_id("export-format-pdf").click()
            page.get_by_test_id("export-download-btn").click()
            page.wait_for_timeout(200)
            printed = page.evaluate("() => window.__printCalled || 0")
            self.assertGreaterEqual(printed, 1, "Expected window.print() call for PDF report")

        with self.subTest("copy_and_close_modal"):
            page.get_by_test_id("export-format-txt").click()
            expect(page.get_by_test_id("export-copy-btn")).to_be_visible()
            page.get_by_test_id("export-copy-btn").click()
            page.get_by_test_id("export-close-btn").click()
            expect(modal).to_be_hidden()

        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F13
    def test_f13_storage_persistence_backup_and_restore(self) -> None:
        """F13: IndexedDB reload persistence, backup export/import & storage info."""
        page = self.open_app()

        with self.subTest("storage_info_visible"):
            self.nav("settings")
            info = page.get_by_test_id("settings-storage-info")
            expect(info).to_be_visible()
            self.assertGreater(len(info.inner_text().strip()), 5)

        with self.subTest("backup_export_has_no_api_key"):
            self.seed_api_key("AIzaSecretShouldNeverBeExported0000")
            _, backup_text = self.capture_download(
                lambda: page.get_by_test_id("settings-backup-export").click()
            )
            self.assertNotIn("AIzaSecretShouldNeverBeExported0000", backup_text)
            data = json.loads(backup_text)
            self.assertIsInstance(data, dict)
            self.assertTrue("lessons" in data)

        with self.subTest("create_demo_and_persist_after_reload"):
            before = self.count_storage_lessons()
            self.nav("import")
            page.get_by_test_id("import-tab-text").click()
            page.get_by_test_id("import-text-area").fill(
                "يطرح المعلم سؤالاً عن انتقال الماء، ثم يطلب من الطلاب كتابة تفسيرهم ومناقشته."
            )
            page.get_by_test_id("import-demo-btn").click()
            self.wait_for_detail_loaded()
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("[data-testid='nav-home']")
            after = self.count_storage_lessons()
            self.assertEqual(after, before + 1)

        with self.subTest("restore_samples_button"):
            self.nav("settings")
            expect(page.get_by_test_id("settings-restore-samples")).to_be_visible()
            page.get_by_test_id("settings-restore-samples").click()
            page.wait_for_timeout(200)

        with self.subTest("backup_import_control_present"):
            expect(page.get_by_test_id("settings-backup-import")).to_be_visible()

        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F14
    def test_f14_lesson_crud_rename_tag_and_delete(self) -> None:
        """F14: Rename lesson, persist title on Home, tags & delete with confirmation."""
        page = self.open_app()
        initial_count = self.count_storage_lessons()
        self.open_first_lesson()

        with self.subTest("rename_and_delete_controls_visible"):
            expect(page.get_by_test_id("rename-lesson-btn")).to_be_visible()
            expect(page.get_by_test_id("delete-lesson-btn")).to_be_visible()

        with self.subTest("switch_lesson_via_detail_switcher"):
            switcher = page.locator("#detail-lesson-switcher")
            expect(switcher).to_be_visible()
            self.assertGreaterEqual(switcher.locator("option").count(), 2)
            original_val = switcher.input_value()
            original_title = page.get_by_test_id("detail-title").inner_text().strip()
            other_option = switcher.evaluate(
                """
                (sel) => {
                  const opt = [...sel.options].find(o => o.value !== sel.value);
                  return opt ? { value: opt.value, label: opt.textContent.trim() } : null;
                }
                """
            )
            self.assertIsNotNone(other_option, "Expected a second lesson option in #detail-lesson-switcher")
            assert other_option is not None
            switcher.select_option(value=other_option["value"])
            expect(page.get_by_test_id("detail-title")).not_to_have_text(original_title)
            self.assertEqual(
                page.get_by_test_id("detail-title").inner_text().strip(),
                other_option["label"],
            )
            # Switch back to the original lesson for the remaining CRUD subTests
            page.locator("#detail-lesson-switcher").select_option(value=original_val)
            expect(page.get_by_test_id("detail-title")).to_have_text(original_title)

        with self.subTest("rename_lesson"):
            page.get_by_test_id("rename-lesson-btn").click()
            title_input = page.locator("#edit-lesson-title-input")
            expect(title_input).to_be_visible()
            title_input.fill("عنوان معدّل اختباريًا")
            page.locator("[role='dialog'] button[type='submit']").first.click()
            expect(title_input).to_be_hidden()
            self.assertIn("عنوان معدّل اختباريًا", page.get_by_test_id("detail-title").inner_text())

        with self.subTest("renamed_title_visible_on_home"):
            self.nav("home")
            self.assertIn("عنوان معدّل اختباريًا", page.locator("main").inner_text())

        with self.subTest("tags_or_metadata_editable_in_classification"):
            page.get_by_test_id("lesson-card").filter(has_text="عنوان معدّل اختباريًا").first.click()
            self.wait_for_detail_loaded()
            page.get_by_test_id("detail-tab-classification").click()
            expect(page.get_by_test_id("supervisor-notes")).to_be_visible()

        with self.subTest("mobile_360_long_url_tag_no_overflow"):
            long_url_tag = "https://example.edu/very-long-unbreakable-resource-path/lesson-2026-id-1234567890abcdef"
            page.get_by_test_id("rename-lesson-btn").click()
            tag_input = page.locator("#edit-lesson-tag-input")
            expect(tag_input).to_be_visible()
            tag_input.fill(long_url_tag)
            page.locator("#edit-lesson-tag-add").click()
            page.locator("[role='dialog'] button[type='submit']").first.click()
            expect(tag_input).to_be_hidden()
            page.set_viewport_size({"width": 360, "height": 640})
            page.wait_for_timeout(150)
            detail_overflow = page.evaluate(
                "() => document.documentElement.scrollWidth - window.innerWidth"
            )
            self.assertLessEqual(
                detail_overflow,
                1,
                f"Horizontal overflow on Detail (360x640) with long URL tag: {detail_overflow}px",
            )
            self.nav("home")
            page.wait_for_timeout(150)
            home_overflow = page.evaluate(
                "() => document.documentElement.scrollWidth - window.innerWidth"
            )
            self.assertLessEqual(
                home_overflow,
                1,
                f"Horizontal overflow on Home (360x640) with long URL tag: {home_overflow}px",
            )
            page.set_viewport_size({"width": 1280, "height": 800})
            page.get_by_test_id("lesson-card").filter(has_text="عنوان معدّل اختباريًا").first.click()
            self.wait_for_detail_loaded()

        with self.subTest("delete_lesson_with_confirmation"):
            page.get_by_test_id("delete-lesson-btn").click()
            self.confirm_dialog_accept()
            page.wait_for_timeout(300)
            after_count = self.count_storage_lessons()
            self.assertEqual(after_count, initial_count - 1)

        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F15
    def test_f15_settings_and_privacy_controls(self) -> None:
        """F15: Empty default key, verify-before-save gate, remember toggle, clear, theme modes & vocab."""
        page = self.open_app()
        previous_console_policy = self.allow_console_errors
        self.allow_console_errors = True  # Expected 401 from the invalid-key test.
        self.nav("settings")

        with self.subTest("api_key_empty_by_default"):
            self.assertEqual(page.get_by_test_id("settings-api-key").input_value(), "")

        with self.subTest("invalid_key_is_not_saved"):
            key_input = page.get_by_test_id("settings-api-key")
            invalid_key = "AIzaDefinitelyInvalidKey000000000000"
            self.allow_console_errors = True  # The expected mock 401 is surfaced by Chromium as a resource error.
            self.gemini.set_mode("err_401")
            key_input.fill(invalid_key)
            page.get_by_test_id("settings-api-test").click()
            expect(page.get_by_test_id("settings-api-status")).to_contain_text(
                "لم يتم حفظ", timeout=12_000
            )
            stored = page.evaluate(
                "() => ({session: sessionStorage.getItem('rased_api_key_session'), "
                "local: JSON.parse(localStorage.getItem('rased_settings_v1') || '{}').apiKey || ''})"
            )
            self.assertNotIn(invalid_key, str(stored))

        with self.subTest("valid_key_is_tested_then_saved_and_cleared"):
            valid_key = "AIzaValidAfterMockGeminiTest000000000"
            self.gemini.set_mode("test_key_ok")
            key_input.fill(valid_key)
            page.get_by_test_id("settings-api-test").click()
            expect(page.get_by_test_id("settings-api-status")).to_contain_text(
                "نجح الاختبار وتم حفظ المفتاح", timeout=12_000
            )
            stored = page.evaluate(
                "() => sessionStorage.getItem('rased_api_key_session')"
            )
            self.assertEqual(stored, valid_key)

            # Typing a new candidate clears the old success message and does not replace the accepted key.
            untested_candidate = "AIzaNotTestedCandidate00000000000000"
            key_input.fill(untested_candidate)
            expect(page.get_by_test_id("settings-api-status")).to_contain_text(
                "غير مختبر", timeout=3_000
            )
            still_saved = page.evaluate(
                "() => sessionStorage.getItem('rased_api_key_session')"
            )
            self.assertEqual(still_saved, valid_key)
            self.assertNotEqual(still_saved, untested_candidate)

            page.get_by_test_id("settings-api-clear").click()
            page.wait_for_timeout(150)
            self.assertEqual(key_input.input_value(), "")

        with self.subTest("remember_toggle_interactive"):
            rem = page.get_by_test_id("settings-api-remember")
            expect(rem).to_be_visible()
            if rem.evaluate("el => el.type === 'checkbox'"):
                was = rem.is_checked()
                rem.click()
                self.assertNotEqual(rem.is_checked(), was)
                rem.click()

        with self.subTest("theme_radios_light_dark_system"):
            page.get_by_test_id("settings-theme-dark").click()
            self.assertEqual(page.locator("html").get_attribute("data-theme"), "dark")
            page.get_by_test_id("settings-theme-light").click()
            self.assertEqual(page.locator("html").get_attribute("data-theme"), "light")
            page.get_by_test_id("settings-theme-system").click()
            self.assertIn(page.locator("html").get_attribute("data-theme"), ("light", "dark"))

        with self.subTest("custom_vocab_add"):
            page.get_by_test_id("settings-vocab-input").fill("Chlorophyll")
            page.get_by_test_id("settings-vocab-add").click()
            self.assertIn("Chlorophyll", page.locator("main").inner_text())

        self.save_screenshot("tier1_f15_settings")
        self.assert_no_runtime_errors()
        self.allow_console_errors = previous_console_policy

    # ------------------------------------------------------------------ F16
    def test_f16_insights_dashboard(self) -> None:
        """F16: Cross-lesson KPIs, strategy/subject/language charts."""
        page = self.open_app()
        self.nav("insights")

        for tid in (
            "insights-total-lessons",
            "insights-strategy-chart",
            "insights-subject-chart",
            "insights-language-chart",
        ):
            with self.subTest(widget=tid):
                el = page.get_by_test_id(tid)
                expect(el).to_be_visible()

        with self.subTest("total_matches_positive_integer"):
            txt = page.get_by_test_id("insights-total-lessons").inner_text()
            self.assertRegex(txt, r"[1-9]\d*")

        self.save_screenshot("tier1_f16_insights")
        self.assert_no_runtime_errors()

    # ------------------------------------------------------------------ F17
    def test_f17_pwa_and_accessibility_basics(self) -> None:
        """F17: Manifest, SW file, ARIA roles, Esc closes modal, focus visibility."""
        page = self.open_app()

        with self.subTest("manifest_linked_and_valid"):
            manifest_href = page.locator("link[rel='manifest']").get_attribute("href")
            self.assertTrue(manifest_href, "Missing <link rel='manifest'>")
            resp = page.request.get(f"{self.server.base_url}/{manifest_href.lstrip('./')}")
            self.assertEqual(resp.status, 200)
            manifest = resp.json()
            self.assertEqual(manifest.get("dir"), "rtl")
            self.assertEqual(manifest.get("lang"), "ar")

        with self.subTest("sw_js_served"):
            resp = page.request.get(f"{self.server.base_url}/sw.js")
            self.assertEqual(resp.status, 200)

        with self.subTest("tablist_and_tab_aria_roles"):
            self.open_first_lesson()
            self.assertGreaterEqual(page.locator("[role='tablist']").count(), 1)
            self.assertGreaterEqual(page.locator("[role='tab']").count(), 4)

        with self.subTest("dialog_role_and_escape_key"):
            page.get_by_test_id("export-btn").click()
            modal = page.get_by_test_id("export-modal")
            expect(modal).to_be_visible()
            self.assertEqual(modal.get_attribute("role"), "dialog")
            page.keyboard.press("Escape")
            expect(modal).to_be_hidden()

        with self.subTest("keyboard_shortcut_and_focus_visible"):
            page.keyboard.press("Tab")
            active_tag = page.evaluate("() => document.activeElement ? document.activeElement.tagName : ''")
            self.assertTrue(active_tag and active_tag != "BODY")

        self.assert_no_runtime_errors()
