import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import 'app.dart';
import 'data/sample_lessons.dart';
import 'services/lesson_storage_service.dart';
import 'services/settings_service.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  try {
    await initializeDateFormatting('ar');
  } catch (_) {
    // Fallback gracefully if locale date symbols fail to initialize.
  }

  final settingsService = SettingsService();
  final storageService = LessonStorageService();

  final settings = await settingsService.loadSettings();
  final lessons = await storageService.seedSamplesIfEmpty(buildSampleLessons());

  runApp(
    RasedApp(
      initialSettings: settings,
      initialLessons: lessons,
      settingsService: settingsService,
      storageService: storageService,
    ),
  );
}
