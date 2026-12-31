import 'package:material_ui/material_ui.dart';

import 'data/sample_lessons.dart';
import 'models/app_settings.dart';
import 'models/lesson.dart';
import 'screens/home_screen.dart';
import 'screens/import_screen.dart';
import 'screens/record_screen.dart';
import 'screens/settings_screen.dart';
import 'services/audio_recorder_service.dart';
import 'services/file_import_service.dart';
import 'services/gemini_service.dart';
import 'services/lesson_storage_service.dart';
import 'services/settings_service.dart';
import 'theme/app_theme.dart';

class RasedApp extends StatefulWidget {
  const RasedApp({
    super.key,
    required this.initialSettings,
    required this.initialLessons,
    required this.settingsService,
    required this.storageService,
    this.audioRecorderService,
    this.fileImportService,
    this.geminiService,
  });

  final AppSettings initialSettings;
  final List<Lesson> initialLessons;
  final SettingsService settingsService;
  final LessonStorageService storageService;
  final AudioRecorderService? audioRecorderService;
  final FileImportService? fileImportService;
  final GeminiService? geminiService;

  @override
  State<RasedApp> createState() => _RasedAppState();
}

class _RasedAppState extends State<RasedApp> {
  late AppSettings _settings;
  late List<Lesson> _lessons;
  late final GeminiService _geminiService;
  late final bool _ownsGeminiService;
  late final FileImportService _fileImportService;

  @override
  void initState() {
    super.initState();
    _settings = widget.initialSettings;
    _lessons = _sortedLessons(widget.initialLessons);
    _ownsGeminiService = widget.geminiService == null;
    _geminiService = widget.geminiService ?? GeminiService();
    _fileImportService = widget.fileImportService ?? FileImportService();
  }

  @override
  void dispose() {
    if (_ownsGeminiService) {
      _geminiService.close();
    }
    super.dispose();
  }

  List<Lesson> _sortedLessons(List<Lesson> items) {
    final copy = [...items];
    copy.sort((a, b) => b.createdAt.compareTo(a.createdAt));
    return copy;
  }

  Future<void> _handleLessonCreated(Lesson lesson) async {
    final updated = await widget.storageService.upsertLesson(lesson);
    if (!mounted) return;
    setState(() => _lessons = _sortedLessons(updated));
  }

  Future<void> _handleLessonUpdated(Lesson lesson) async {
    final updated = await widget.storageService.upsertLesson(lesson);
    if (!mounted) return;
    setState(() => _lessons = _sortedLessons(updated));
  }

  Future<void> _handleLessonDeleted(String id) async {
    final updated = await widget.storageService.deleteLesson(id);
    if (!mounted) return;
    setState(() => _lessons = _sortedLessons(updated));
  }

  Future<void> _handleRefreshLessons() async {
    final loaded = await widget.storageService.loadLessons();
    if (!mounted) return;
    setState(() => _lessons = _sortedLessons(loaded));
  }

  Future<void> _handleSettingsChanged(AppSettings updated) async {
    // Persist first so a secure-storage failure cannot leave an unsaved key in memory.
    await widget.settingsService.saveSettings(updated);
    if (!mounted) return;
    setState(() => _settings = updated);
  }

  Future<int> _handleRestoreSamples() async {
    final samples = buildSampleLessons();
    final existingIds = _lessons.map((l) => l.id).toSet();
    final merged = [..._lessons];
    var added = 0;

    for (final sample in samples) {
      if (!existingIds.contains(sample.id)) {
        merged.add(sample);
        added++;
      } else {
        final idx = merged.indexWhere((item) => item.id == sample.id);
        if (idx >= 0) {
          merged[idx] = sample;
        }
      }
    }

    final sorted = _sortedLessons(merged);
    await widget.storageService.saveLessons(sorted);
    if (!mounted) return added;
    setState(() => _lessons = sorted);
    return added;
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'راصد الحصة',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: _settings.darkMode ? ThemeMode.dark : ThemeMode.light,
      locale: const Locale('ar'),
      supportedLocales: const [
        Locale('ar'),
        Locale('en'),
      ],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      builder: (context, child) {
        return Directionality(
          textDirection: TextDirection.rtl,
          child: child ?? const SizedBox.shrink(),
        );
      },
      home: MainShell(
        lessons: _lessons,
        settings: _settings,
        storageService: widget.storageService,
        geminiService: _geminiService,
        fileImportService: _fileImportService,
        audioRecorderService: widget.audioRecorderService,
        onLessonCreated: _handleLessonCreated,
        onLessonUpdated: _handleLessonUpdated,
        onLessonDeleted: _handleLessonDeleted,
        onRefreshLessons: _handleRefreshLessons,
        onSettingsChanged: _handleSettingsChanged,
        onRestoreSamples: _handleRestoreSamples,
      ),
    );
  }
}

class MainShell extends StatefulWidget {
  const MainShell({
    super.key,
    required this.lessons,
    required this.settings,
    required this.storageService,
    required this.geminiService,
    required this.fileImportService,
    this.audioRecorderService,
    required this.onLessonCreated,
    required this.onLessonUpdated,
    required this.onLessonDeleted,
    required this.onRefreshLessons,
    required this.onSettingsChanged,
    required this.onRestoreSamples,
  });

  final List<Lesson> lessons;
  final AppSettings settings;
  final LessonStorageService storageService;
  final GeminiService geminiService;
  final FileImportService fileImportService;
  final AudioRecorderService? audioRecorderService;
  final Future<void> Function(Lesson lesson) onLessonCreated;
  final Future<void> Function(Lesson lesson) onLessonUpdated;
  final Future<void> Function(String id) onLessonDeleted;
  final Future<void> Function() onRefreshLessons;
  final Future<void> Function(AppSettings settings) onSettingsChanged;
  final Future<int> Function() onRestoreSamples;

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  int _currentIndex = 0;

  void _navigateToTab(int index) {
    if (index < 0 || index > 3) return;
    if (_currentIndex == index) return;
    setState(() => _currentIndex = index);
  }

  void _navigateToSettings() => _navigateToTab(3);

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final pages = <Widget>[
      HomeScreen(
        lessons: widget.lessons,
        settings: widget.settings,
        onLessonUpdated: widget.onLessonUpdated,
        onLessonDeleted: widget.onLessonDeleted,
        onRefresh: widget.onRefreshLessons,
        onRestoreSamples: widget.onRestoreSamples,
        onNavigateToTab: _navigateToTab,
      ),
      RecordScreen(
        settings: widget.settings,
        geminiService: widget.geminiService,
        recorderService: widget.audioRecorderService,
        onLessonCreated: widget.onLessonCreated,
        onLessonUpdated: widget.onLessonUpdated,
        onLessonDeleted: widget.onLessonDeleted,
        onNavigateToSettings: _navigateToSettings,
      ),
      ImportScreen(
        settings: widget.settings,
        storageService: widget.storageService,
        fileImportService: widget.fileImportService,
        geminiService: widget.geminiService,
        onLessonCreated: widget.onLessonCreated,
        onLessonUpdated: widget.onLessonUpdated,
        onLessonDeleted: widget.onLessonDeleted,
        onNavigateToSettings: _navigateToSettings,
      ),
      SettingsScreen(
        settings: widget.settings,
        geminiService: widget.geminiService,
        onSettingsChanged: widget.onSettingsChanged,
        onRestoreSamples: widget.onRestoreSamples,
      ),
    ];

    return Scaffold(
      body: IndexedStack(
        index: _currentIndex,
        children: pages,
      ),
      bottomNavigationBar: Container(
        decoration: BoxDecoration(
          border: Border(
            top: BorderSide(
              color: theme.colorScheme.outlineVariant,
              width: 1,
            ),
          ),
        ),
        child: NavigationBar(
          selectedIndex: _currentIndex,
          onDestinationSelected: _navigateToTab,
          destinations: const [
            NavigationDestination(
              icon: Icon(Icons.home_outlined),
              selectedIcon: Icon(Icons.home_rounded),
              label: 'الرئيسية',
            ),
            NavigationDestination(
              icon: Icon(Icons.mic_none_rounded),
              selectedIcon: Icon(Icons.mic_rounded),
              label: 'تسجيل',
            ),
            NavigationDestination(
              icon: Icon(Icons.upload_file_outlined),
              selectedIcon: Icon(Icons.upload_file_rounded),
              label: 'استيراد',
            ),
            NavigationDestination(
              icon: Icon(Icons.settings_outlined),
              selectedIcon: Icon(Icons.settings_rounded),
              label: 'الإعدادات',
            ),
          ],
        ),
      ),
    );
  }
}
