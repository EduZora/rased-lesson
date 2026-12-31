import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';

import '../models/lesson.dart';

/// Metadata for a user-selected audio or video media file.
class PickedMediaFile {
  const PickedMediaFile({
    required this.path,
    required this.name,
    required this.sizeBytes,
    required this.mimeType,
    required this.isVideo,
  });

  final String path;
  final String name;
  final int sizeBytes;
  final String mimeType;
  final bool isVideo;
}

/// Handles importing audio and video lesson recordings via `file_picker` 13.x.
class FileImportService {
  static const List<String> supportedExtensions = [
    'mp3',
    'm4a',
    'wav',
    'aac',
    'ogg',
    'flac',
    'opus',
    'webm',
    'mp4',
    'mov',
    'm4v',
    'avi',
    '3gp',
  ];

  /// Opens the native file picker filtered to supported audio/video formats.
  /// Returns `null` if the user cancels the picker.
  Future<PickedMediaFile?> pickAudioOrVideo() async {
    final PlatformFile? picked = await FilePicker.pickFile(
      dialogTitle: 'اختر ملف صوتي أو فيديو للحصة',
      type: FileType.custom,
      allowedExtensions: supportedExtensions,
    );
    if (picked == null) {
      return null;
    }

    String? resolvedPath = picked.path;
    int? sizeBytes = picked.lengthSync();

    if (resolvedPath == null || resolvedPath.isEmpty) {
      resolvedPath = await _materializeToTempFile(picked);
      final tempFile = File(resolvedPath);
      sizeBytes = await tempFile.length();
    } else {
      sizeBytes ??= await picked.length();
      if (sizeBytes == null) {
        final file = File(resolvedPath);
        if (await file.exists()) {
          sizeBytes = await file.length();
        }
      }
    }

    final mimeType = detectMimeType(
      picked.name.isNotEmpty ? picked.name : resolvedPath,
    );

    return PickedMediaFile(
      path: resolvedPath,
      name: picked.name.isNotEmpty ? picked.name : _basename(resolvedPath),
      sizeBytes: sizeBytes ?? 0,
      mimeType: mimeType,
      isVideo: isVideoMime(mimeType),
    );
  }

  /// Detects a Gemini-compatible MIME type from a filename or path.
  static String detectMimeType(String path) {
    final ext = _extension(path).replaceFirst('.', '').trim().toLowerCase();
    switch (ext) {
      case 'mp3':
        return 'audio/mp3';
      case 'm4a':
        return 'audio/m4a';
      case 'wav':
        return 'audio/wav';
      case 'aac':
        return 'audio/aac';
      case 'ogg':
        return 'audio/ogg';
      case 'flac':
        return 'audio/flac';
      case 'opus':
        return 'audio/opus';
      case 'webm':
        return 'video/webm';
      case 'mp4':
      case 'm4v':
        return 'video/mp4';
      case 'mov':
        return 'video/mov';
      case 'avi':
        return 'video/avi';
      case '3gp':
        return 'video/3gpp';
      default:
        return 'audio/m4a';
    }
  }

  /// Returns whether [mimeType] represents a video stream.
  static bool isVideoMime(String mimeType) {
    return mimeType.trim().toLowerCase().startsWith('video/');
  }

  static const Uuid _uuid = Uuid();

  /// Parses a JSON string representing a single lesson object, a Web backup
  /// envelope (`{ "lessons": [...] }`), or a JSON array of lessons.
  static List<Lesson> parseLessonsJsonString(String jsonContent) {
    final trimmed = jsonContent.trim();
    if (trimmed.isEmpty) {
      throw const FormatException('ملف JSON فارغ ولا يحتوي على بيانات حصص.');
    }

    final Object? decoded;
    try {
      decoded = jsonDecode(trimmed);
    } on FormatException {
      throw const FormatException('تعذّر قراءة ملف JSON؛ تأكد من صحة التنسيق.');
    }

    final rawList = <Map<String, dynamic>>[];
    if (decoded is List) {
      for (final item in decoded) {
        if (item is Map) {
          rawList.add(Map<String, dynamic>.from(item));
        }
      }
    } else if (decoded is Map) {
      final map = Map<String, dynamic>.from(decoded);
      final lessonsField = map['lessons'];
      if (lessonsField is List) {
        for (final item in lessonsField) {
          if (item is Map) {
            rawList.add(Map<String, dynamic>.from(item));
          }
        }
      } else if (map.containsKey('title') ||
          map.containsKey('segments') ||
          map.containsKey('classification')) {
        rawList.add(map);
      } else {
        throw const FormatException(
          'بنية ملف JSON غير متوافقة مع بيانات حصص «راصد الحصة».',
        );
      }
    } else {
      throw const FormatException(
        'يجب أن يحتوي ملف JSON على كائن حصة أو قائمة حصص صالحة.',
      );
    }

    if (rawList.isEmpty) {
      throw const FormatException('لا توجد حصص صالحة داخل ملف JSON.');
    }

    return rawList.map((entry) {
      final lesson = Lesson.fromJson(entry);
      if (lesson.id.trim().isEmpty) {
        return lesson.copyWith(id: _uuid.v4());
      }
      return lesson;
    }).toList();
  }

  /// Opens the native file picker for a `.json` lesson or Web backup envelope.
  /// Returns `null` if the user cancels the picker.
  Future<List<Lesson>?> pickAndParseLessonsJson() async {
    final PlatformFile? picked = await FilePicker.pickFile(
      dialogTitle: 'اختر ملف حصة أو نسخة احتياطية JSON',
      type: FileType.custom,
      allowedExtensions: const ['json'],
    );
    if (picked == null) {
      return null;
    }

    String content;
    final resolvedPath = picked.path;
    if (resolvedPath != null && resolvedPath.isNotEmpty) {
      content = await File(resolvedPath).readAsString();
    } else {
      final bytes = <int>[];
      await for (final chunk in picked.readAsByteStream()) {
        bytes.addAll(chunk);
      }
      content = utf8.decode(bytes, allowMalformed: true);
    }

    return parseLessonsJsonString(content);
  }

  Future<String> _materializeToTempFile(PlatformFile picked) async {
    final tempDir = await getTemporaryDirectory();
    final safeName = picked.name
        .replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_')
        .replaceAll(RegExp(r'_+'), '_');
    final fileName = safeName.isEmpty
        ? 'imported_${DateTime.now().millisecondsSinceEpoch}'
        : '${DateTime.now().millisecondsSinceEpoch}_$safeName';
    final target = File('${tempDir.path}${Platform.pathSeparator}$fileName');

    final sink = target.openWrite();
    try {
      await for (final chunk in picked.readAsByteStream()) {
        sink.add(chunk);
      }
      await sink.flush();
    } finally {
      await sink.close();
    }
    return target.path;
  }

  static String _basename(String filePath) {
    final parts = filePath.split(RegExp(r'[/\\]+'));
    for (var i = parts.length - 1; i >= 0; i--) {
      if (parts[i].isNotEmpty) return parts[i];
    }
    return filePath;
  }

  static String _extension(String filePath) {
    final base = _basename(filePath);
    final dotIndex = base.lastIndexOf('.');
    if (dotIndex <= 0 || dotIndex == base.length - 1) return '';
    return base.substring(dotIndex);
  }
}
