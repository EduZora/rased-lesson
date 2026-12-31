import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rased_lesson/app.dart';
import 'package:rased_lesson/data/sample_lessons.dart';
import 'package:rased_lesson/models/app_settings.dart';
import 'package:rased_lesson/models/lesson.dart';
import 'package:rased_lesson/screens/home_screen.dart';
import 'package:rased_lesson/screens/lesson_detail_screen.dart';
import 'package:rased_lesson/services/lesson_storage_service.dart';
import 'package:rased_lesson/services/settings_service.dart';
import 'package:rased_lesson/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  late Directory tempDir;
  late LessonStorageService storageService;
  late SettingsService settingsService;
  late List<Lesson> sampleLessons;

  setUp(() async {
    TestWidgetsFlutterBinding.ensureInitialized();
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    tempDir = await Directory.systemTemp.createTemp('rased_widget_test_');
    storageService = LessonStorageService(
      baseDirectoryProvider: () async => tempDir,
    );
    settingsService = SettingsService(preferences: prefs);
    sampleLessons = buildSampleLessons();
  });

  tearDown(() async {
    if (await tempDir.exists()) {
      await tempDir.delete(recursive: true);
    }
  });

  Widget wrapRtl(Widget child) {
    return MaterialApp(
      theme: AppTheme.lightTheme,
      locale: const Locale('ar'),
      supportedLocales: const [Locale('ar'), Locale('en')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      builder: (context, widget) => Directionality(
        textDirection: TextDirection.rtl,
        child: widget ?? const SizedBox.shrink(),
      ),
      home: child,
    );
  }

  testWidgets('RasedApp boots in Arabic RTL with sample lessons and navigates all 4 tabs', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(430, 1200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      RasedApp(
        initialSettings: const AppSettings(),
        initialLessons: sampleLessons,
        settingsService: settingsService,
        storageService: storageService,
      ),
    );
    await tester.pumpAndSettle();

    // Verify RTL directionality and both sample lessons are visible on Home.
    final directionality = tester.widget<Directionality>(
      find.byType(Directionality).first,
    );
    expect(directionality.textDirection, TextDirection.rtl);
    expect(find.text('راصد الحصة'), findsOneWidget);
    expect(
      find.text('التمثيل الضوئي والطاقة الخلوية — Photosynthesis'),
      findsOneWidget,
    );
    expect(
      find.text('تحليل النص الشعري — قصيدة في حب الوطن'),
      findsOneWidget,
    );

    // Navigate to Record tab (تسجيل)
    await tester.tap(
      find.descendant(
        of: find.byType(NavigationBar),
        matching: find.text('تسجيل'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('جاهز'), findsOneWidget);

    // Navigate to Import tab (استيراد)
    await tester.tap(
      find.descendant(
        of: find.byType(NavigationBar),
        matching: find.text('استيراد'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('لصق نص مباشرة'), findsOneWidget);

    // Navigate to Settings tab (الإعدادات)
    await tester.tap(
      find.descendant(
        of: find.byType(NavigationBar),
        matching: find.text('الإعدادات'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('اختبار المفتاح وحفظه'), findsOneWidget);
    expect(find.text('حفظ المفتاح'), findsNothing);
    expect(find.text('اختبار الاتصال'), findsNothing);
    final settingsList = find.byType(ListView).last;
    await tester.drag(settingsList, const Offset(0, -600));
    await tester.pumpAndSettle();
    await tester.drag(settingsList, const Offset(0, -600));
    await tester.pumpAndSettle();
    expect(find.text('استعادة الحصص التجريبية'), findsOneWidget);

    // Return to Home tab (الرئيسية)
    await tester.tap(
      find.descendant(
        of: find.byType(NavigationBar),
        matching: find.text('الرئيسية'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('سجل الحصص'), findsOneWidget);
  });

  testWidgets('HomeScreen filters lessons by search query and language chips', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(430, 1200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      wrapRtl(
        HomeScreen(
          lessons: sampleLessons,
          settings: const AppSettings(),
          onLessonUpdated: (_) async {},
          onLessonDeleted: (_) async {},
          onRefresh: () async {},
          onRestoreSamples: () async => 0,
          onNavigateToTab: (_) {},
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Both lessons visible initially.
    expect(
      find.text('التمثيل الضوئي والطاقة الخلوية — Photosynthesis'),
      findsOneWidget,
    );
    expect(
      find.text('تحليل النص الشعري — قصيدة في حب الوطن'),
      findsOneWidget,
    );

    // Filter by 'عربي' chip
    final arabicChip = find.descendant(
      of: find.byType(ChoiceChip),
      matching: find.text('عربي'),
    );
    await tester.ensureVisible(arabicChip);
    await tester.pumpAndSettle();
    await tester.tap(arabicChip);
    await tester.pumpAndSettle();
    expect(
      find.text('تحليل النص الشعري — قصيدة في حب الوطن'),
      findsOneWidget,
    );
    expect(
      find.text('التمثيل الضوئي والطاقة الخلوية — Photosynthesis'),
      findsNothing,
    );

    // Filter by 'ثنائي اللغة' chip (scroll horizontally in RTL chip strip)
    final bilingualChip = find.descendant(
      of: find.byType(ChoiceChip),
      matching: find.text('ثنائي اللغة'),
    );
    await tester.ensureVisible(bilingualChip);
    await tester.pumpAndSettle();
    await tester.tap(bilingualChip);
    await tester.pumpAndSettle();
    expect(
      find.text('التمثيل الضوئي والطاقة الخلوية — Photosynthesis'),
      findsOneWidget,
    );
    expect(
      find.text('تحليل النص الشعري — قصيدة في حب الوطن'),
      findsNothing,
    );

    // Reset to 'الكل' then search
    final allChip = find.descendant(
      of: find.byType(ChoiceChip),
      matching: find.text('الكل'),
    );
    await tester.ensureVisible(allChip);
    await tester.pumpAndSettle();
    await tester.tap(allChip);
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField), 'القصيدة');
    await tester.pumpAndSettle();
    expect(
      find.text('تحليل النص الشعري — قصيدة في حب الوطن'),
      findsOneWidget,
    );
    expect(
      find.text('التمثيل الضوئي والطاقة الخلوية — Photosynthesis'),
      findsNothing,
    );
  });

  testWidgets(
    'LessonDetailScreen switches all 4 tabs, toggles original text, and jumps from timestamp',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(430, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final scienceLesson = sampleLessons.first;
      final englishOriginal = scienceLesson.segments.first.originalText;

      await tester.pumpWidget(
        wrapRtl(
          LessonDetailScreen(
            lesson: scienceLesson,
            defaultShowOriginal: true,
            onLessonUpdated: (_) async {},
            onLessonDeleted: (_) async {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Tab 1: النص المفرّغ — original English text is shown initially.
      expect(find.text('إظهار النص الأصلي'), findsOneWidget);
      expect(find.text(englishOriginal), findsOneWidget);

      // Toggle original text OFF -> English text disappears.
      final originalSwitch = find.byType(Switch);
      expect(originalSwitch, findsOneWidget);
      await tester.tap(originalSwitch);
      await tester.pumpAndSettle();
      expect(find.text(englishOriginal), findsNothing);

      // Toggle original text ON -> English text reappears.
      await tester.tap(originalSwitch);
      await tester.pumpAndSettle();
      expect(find.text(englishOriginal), findsOneWidget);

      // Tab 2: الملخص المنظم
      await tester.tap(find.widgetWithText(Tab, 'الملخص المنظم'));
      await tester.pumpAndSettle();
      expect(find.text('الملخص التنفيذي'), findsOneWidget);
      await tester.drag(find.byType(ListView).first, const Offset(0, -600));
      await tester.pumpAndSettle();
      expect(find.text('Chloroplast'), findsOneWidget);

      // Tab 3: تصنيف الحصة
      await tester.tap(find.widgetWithText(Tab, 'تصنيف الحصة'));
      await tester.pumpAndSettle();
      expect(find.text('العلوم'), findsWidgets);
      expect(find.text('الصف الثامن'), findsOneWidget);

      // Tab 4: الاستراتيجيات
      await tester.tap(find.widgetWithText(Tab, 'الاستراتيجيات'));
      await tester.pumpAndSettle();
      expect(find.text('فكّر-زاوج-شارك'), findsOneWidget);

      // Clicking a timestamp jumps back to the Transcript tab.
      final jumpButton = find.text('الانتقال إلى المقطع').first;
      await tester.ensureVisible(jumpButton);
      await tester.pumpAndSettle();
      await tester.tap(jumpButton);
      await tester.pump(const Duration(milliseconds: 500));
      await tester.pumpAndSettle();

      expect(find.text('إظهار النص الأصلي'), findsOneWidget);
    },
  );
}
