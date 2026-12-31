import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:record/record.dart';

/// Wraps [AudioRecorder] (`record` 7.x) for local AAC/M4A voice recording
/// with normalized dBFS amplitude updates suitable for waveform rendering.
class AudioRecorderService {
  AudioRecorderService({
    AudioRecorder? recorder,
    Future<Directory> Function()? baseDirectoryProvider,
  }) : _recorder = recorder ?? AudioRecorder(),
       _baseDirectoryProvider =
           baseDirectoryProvider ?? getApplicationDocumentsDirectory {
    _stateSubscription = _recorder.onStateChanged().listen((state) {
      switch (state) {
        case RecordState.record:
          _isRecording = true;
          _isPaused = false;
        case RecordState.pause:
          _isRecording = true;
          _isPaused = true;
        case RecordState.stop:
          _isRecording = false;
          _isPaused = false;
      }
    }, onError: (_) {});
  }

  static const double _minDb = -60.0;
  static const double _maxDb = 0.0;

  final AudioRecorder _recorder;
  final Future<Directory> Function() _baseDirectoryProvider;
  final StreamController<double> _levelController =
      StreamController<double>.broadcast();

  StreamSubscription<RecordState>? _stateSubscription;
  StreamSubscription<Amplitude>? _amplitudeSubscription;
  String? _currentPath;
  bool _isRecording = false;
  bool _isPaused = false;
  bool _isDisposed = false;

  /// Stream of normalized microphone levels in `[0.0, 1.0]`.
  Stream<double> get normalizedLevelStream => _levelController.stream;

  /// Whether a recording session is currently active (including while paused).
  bool get isRecording => _isRecording;

  /// Whether the active recording session is currently paused.
  bool get isPaused => _isPaused;

  /// Output path of the active or most recent recording.
  String? get currentRecordingPath => _currentPath;

  /// Requests microphone permission using `permission_handler`, falling back to
  /// `record`'s permission check when needed.
  Future<bool> requestPermission() async {
    try {
      final status = await Permission.microphone.request();
      if (status.isGranted || status.isLimited || status.isProvisional) {
        return true;
      }
      if (status.isPermanentlyDenied || status.isRestricted) {
        return false;
      }
    } on MissingPluginException {
      // Fall through to recorder plugin check.
    } catch (_) {
      // Fall through to recorder plugin check.
    }

    try {
      return await _recorder.hasPermission(request: true);
    } catch (_) {
      return false;
    }
  }

  /// Starts recording clean mono AAC/M4A audio into
  /// `<appDocs>/rased_lessons/media/rec_<timestamp>.m4a`.
  Future<String> startRecording() async {
    final granted = await requestPermission();
    if (!granted) {
      throw StateError(
        'لم يتم منح إذن الميكروفون. يرجى السماح بالوصول إلى الميكروفون من الإعدادات.',
      );
    }

    final mediaDir = await _ensureMediaDirectory();
    final outputPath =
        '${mediaDir.path}${Platform.pathSeparator}rec_${DateTime.now().millisecondsSinceEpoch}.m4a';

    const config = RecordConfig(
      encoder: AudioEncoder.aacLc,
      bitRate: 96000,
      sampleRate: 44100,
      numChannels: 1,
      autoGain: true,
      echoCancel: true,
    );

    await _recorder.start(config, path: outputPath);
    _currentPath = outputPath;
    _isRecording = true;
    _isPaused = false;
    _startAmplitudeListening();
    return outputPath;
  }

  /// Pauses the active recording session.
  Future<void> pauseRecording() async {
    if (!_isRecording || _isPaused) return;
    await _recorder.pause();
    _isPaused = true;
    if (!_levelController.isClosed) {
      _levelController.add(0.0);
    }
  }

  /// Resumes a paused recording session.
  Future<void> resumeRecording() async {
    if (!_isRecording || !_isPaused) return;
    await _recorder.resume();
    _isPaused = false;
  }

  /// Stops recording and returns the saved `.m4a` file path.
  Future<String?> stopRecording() async {
    await _stopAmplitudeListening();
    final stoppedPath = await _recorder.stop();
    final resolvedPath = stoppedPath ?? _currentPath;
    _isRecording = false;
    _isPaused = false;
    if (!_levelController.isClosed) {
      _levelController.add(0.0);
    }
    return resolvedPath;
  }

  /// Cancels the active recording and discards the file.
  Future<void> cancelRecording() async {
    await _stopAmplitudeListening();
    try {
      await _recorder.cancel();
    } finally {
      final path = _currentPath;
      _currentPath = null;
      _isRecording = false;
      _isPaused = false;
      if (!_levelController.isClosed) {
        _levelController.add(0.0);
      }
      if (path != null) {
        try {
          final file = File(path);
          if (await file.exists()) {
            await file.delete();
          }
        } catch (_) {
          // Ignore delete errors on cancel.
        }
      }
    }
  }

  /// Releases recorder resources and closes streams.
  Future<void> dispose() async {
    if (_isDisposed) return;
    _isDisposed = true;
    await _stopAmplitudeListening();
    await _stateSubscription?.cancel();
    _stateSubscription = null;
    await _levelController.close();
    await _recorder.dispose();
  }

  void _startAmplitudeListening() {
    _amplitudeSubscription?.cancel();
    _amplitudeSubscription = _recorder
        .onAmplitudeChanged(const Duration(milliseconds: 120))
        .listen((amplitude) {
          if (_isPaused || _levelController.isClosed) return;
          final normalized = _normalizeDb(amplitude.current);
          _levelController.add(normalized);
        }, onError: (_) {});
  }

  Future<void> _stopAmplitudeListening() async {
    await _amplitudeSubscription?.cancel();
    _amplitudeSubscription = null;
  }

  double _normalizeDb(double db) {
    if (!db.isFinite) return 0.0;
    return ((db - _minDb) / (_maxDb - _minDb)).clamp(0.0, 1.0);
  }

  Future<Directory> _ensureMediaDirectory() async {
    final baseDir = await _baseDirectoryProvider();
    final mediaDir = Directory(
      '${baseDir.path}${Platform.pathSeparator}rased_lessons${Platform.pathSeparator}media',
    );
    if (!await mediaDir.exists()) {
      await mediaDir.create(recursive: true);
    }
    return mediaDir;
  }
}
