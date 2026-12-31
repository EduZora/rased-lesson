import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

import '../models/lesson.dart';

/// Persists lessons locally as JSON and manages owned audio/video media files.
///
/// Storage layout under the app documents directory:
/// - `<appDocs>/rased_lessons/lessons.json`
/// - `<appDocs>/rased_lessons/media/`
class LessonStorageService {
  LessonStorageService({Future<Directory> Function()? baseDirectoryProvider})
    : _baseDirectoryProvider =
          baseDirectoryProvider ?? getApplicationDocumentsDirectory;

  static const String rootFolderName = 'rased_lessons';
  static const String mediaFolderName = 'media';
  static const String lessonsFileName = 'lessons.json';

  final Future<Directory> Function() _baseDirectoryProvider;

  Future<Directory> getRootDirectory() async {
    final baseDir = await _baseDirectoryProvider();
    final rootDir = Directory(_joinPath(baseDir.path, rootFolderName));
    if (!await rootDir.exists()) {
      await rootDir.create(recursive: true);
    }
    return rootDir;
  }

  Future<Directory> getMediaDirectory() async {
    final rootDir = await getRootDirectory();
    final mediaDir = Directory(_joinPath(rootDir.path, mediaFolderName));
    if (!await mediaDir.exists()) {
      await mediaDir.create(recursive: true);
    }
    return mediaDir;
  }

  Future<File> _getLessonsFile() async {
    final rootDir = await getRootDirectory();
    return File(_joinPath(rootDir.path, lessonsFileName));
  }

  /// Loads all persisted lessons sorted newest-first.
  Future<List<Lesson>> loadLessons() async {
    final file = await _getLessonsFile();
    if (!await file.exists()) {
      return [];
    }

    try {
      final raw = await file.readAsString();
      if (raw.trim().isEmpty) {
        return [];
      }
      final decoded = jsonDecode(raw);
      if (decoded is! List) {
        return [];
      }

      final lessons = <Lesson>[];
      for (final item in decoded) {
        if (item is Map<String, dynamic>) {
          lessons.add(Lesson.fromJson(item));
        } else if (item is Map) {
          lessons.add(Lesson.fromJson(Map<String, dynamic>.from(item)));
        }
      }
      lessons.sort((a, b) => b.createdAt.compareTo(a.createdAt));
      return lessons;
    } on FormatException {
      return [];
    } on FileSystemException {
      return [];
    }
  }

  /// Writes all [lessons] atomically via a `.tmp` file then rename.
  Future<void> saveLessons(List<Lesson> lessons) async {
    final file = await _getLessonsFile();
    final tmpFile = File('${file.path}.tmp');
    final sorted = [...lessons]
      ..sort((a, b) => b.createdAt.compareTo(a.createdAt));
    final encoded = jsonEncode(
      sorted.map((lesson) => lesson.toJson()).toList(),
    );

    await tmpFile.writeAsString(encoded, flush: true);
    if (await file.exists()) {
      try {
        await tmpFile.rename(file.path);
      } on FileSystemException {
        await file.writeAsString(encoded, flush: true);
        if (await tmpFile.exists()) {
          await tmpFile.delete();
        }
      }
    } else {
      await tmpFile.rename(file.path);
    }
  }

  /// Inserts a new lesson or updates an existing lesson with the same ID.
  Future<List<Lesson>> upsertLesson(Lesson lesson) async {
    final lessons = await loadLessons();
    final index = lessons.indexWhere((item) => item.id == lesson.id);
    if (index >= 0) {
      lessons[index] = lesson;
    } else {
      lessons.insert(0, lesson);
    }
    await saveLessons(lessons);
    return lessons;
  }

  /// Deletes a lesson by [id] and removes its owned media file if stored
  /// inside the app's `rased_lessons` directory.
  Future<List<Lesson>> deleteLesson(String id) async {
    final lessons = await loadLessons();
    Lesson? removed;
    final remaining = <Lesson>[];
    for (final lesson in lessons) {
      if (lesson.id == id) {
        removed = lesson;
      } else {
        remaining.add(lesson);
      }
    }

    await saveLessons(remaining);

    final audioPath = removed?.audioFilePath;
    if (audioPath != null && audioPath.trim().isNotEmpty) {
      await _deleteOwnedMediaFile(audioPath);
    }
    return remaining;
  }

  /// Copies an external audio/video file into `<appDocs>/rased_lessons/media/`
  /// and returns the destination path.
  Future<String> saveMediaFile(String sourcePath, String lessonId) async {
    final source = File(sourcePath);
    if (!await source.exists()) {
      throw FileSystemException('ملف الوسائط غير موجود', sourcePath);
    }

    final mediaDir = await getMediaDirectory();
    final safeId = _sanitizeFilename(lessonId);
    final extension = _extension(sourcePath).toLowerCase();
    final destPath = _joinPath(
      mediaDir.path,
      '${safeId}_${DateTime.now().millisecondsSinceEpoch}$extension',
    );

    if (_normalizePath(source.absolute.path) ==
        _normalizePath(File(destPath).absolute.path)) {
      return destPath;
    }

    final copied = await source.copy(destPath);
    return copied.path;
  }

  /// Seeds [samples] only when the local store has never been populated or is empty.
  Future<List<Lesson>> seedSamplesIfEmpty(List<Lesson> samples) async {
    final existing = await loadLessons();
    if (existing.isNotEmpty) {
      return existing;
    }
    await saveLessons(samples);
    return loadLessons();
  }

  Future<void> _deleteOwnedMediaFile(String filePath) async {
    try {
      final rootDir = await getRootDirectory();
      final normalizedRoot = _normalizePath(rootDir.absolute.path);
      final normalizedTarget = _normalizePath(File(filePath).absolute.path);
      final sep = Platform.pathSeparator;
      final rootPrefix = normalizedRoot.endsWith(sep)
          ? normalizedRoot
          : '$normalizedRoot$sep';
      if (!normalizedTarget.startsWith(rootPrefix)) {
        return;
      }
      final file = File(normalizedTarget);
      if (await file.exists()) {
        await file.delete();
      }
    } catch (_) {
      // Ignore cleanup failures when deleting a lesson.
    }
  }

  String _sanitizeFilename(String value) {
    final cleaned = value.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '_');
    return cleaned.isEmpty ? 'lesson' : cleaned;
  }

  String _joinPath(String a, String b) {
    final sep = Platform.pathSeparator;
    final cleanA = a.endsWith(sep) ? a.substring(0, a.length - sep.length) : a;
    final cleanB = b.startsWith(sep) ? b.substring(sep.length) : b;
    return '$cleanA$sep$cleanB';
  }

  String _normalizePath(String value) {
    final segments = value.split(RegExp(r'[/\\]+'));
    final resolved = <String>[];
    final isAbs = value.startsWith('/') || value.startsWith(r'\');
    for (final segment in segments) {
      if (segment.isEmpty || segment == '.') continue;
      if (segment == '..') {
        if (resolved.isNotEmpty) resolved.removeLast();
        continue;
      }
      resolved.add(segment);
    }
    final joined = resolved.join(Platform.pathSeparator);
    return isAbs ? '${Platform.pathSeparator}$joined' : joined;
  }

  String _extension(String filePath) {
    final parts = filePath.split(RegExp(r'[/\\]+'));
    final base = parts.isEmpty ? filePath : parts.last;
    final dotIndex = base.lastIndexOf('.');
    if (dotIndex <= 0 || dotIndex == base.length - 1) return '';
    return base.substring(dotIndex);
  }
}
