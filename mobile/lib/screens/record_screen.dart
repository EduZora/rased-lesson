import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:rased_lesson/screens/lesson_detail_screen.dart';
import 'package:rased_lesson/widgets/analysis_progress_card.dart';
import 'package:rased_lesson/widgets/waveform_visualizer.dart';

import '../models/app_settings.dart';
import '../models/enums.dart';
import '../models/lesson.dart';
import '../services/audio_recorder_service.dart';
import '../services/gemini_service.dart';
import '../theme/app_theme.dart';

enum _RecordPhase { idle, recording, paused, completed, analyzing }

class RecordScreen extends StatefulWidget {
  const RecordScreen({
    super.key,
    required this.settings,
    required this.geminiService,
    this.recorderService,
    required this.onLessonCreated,
    required this.onLessonUpdated,
    required this.onLessonDeleted,
    required this.onNavigateToSettings,
  });

  final AppSettings settings;
  final GeminiService geminiService;
  final AudioRecorderService? recorderService;
  final Future<void> Function(Lesson lesson) onLessonCreated;
  final Future<void> Function(Lesson lesson) onLessonUpdated;
  final Future<void> Function(String id) onLessonDeleted;
  final VoidCallback onNavigateToSettings;

  @override
  State<RecordScreen> createState() => _RecordScreenState();
}

class _RecordScreenState extends State<RecordScreen> {
  late final AudioRecorderService _recorder;
  late final bool _ownsRecorder;
  final TextEditingController _titleController = TextEditingController();
  final TextEditingController _subjectController = TextEditingController();

  StreamSubscription<double>? _levelSub;
  Timer? _elapsedTimer;

  _RecordPhase _phase = _RecordPhase.idle;
  double _currentLevel = 0.0;
  int _elapsedSeconds = 0;
  String? _recordedPath;
  int? _recordedSizeBytes;
  TranscriptionMode? _modeOverride;

  String? _recorderError;
  String _analysisStage = '';
  double _analysisProgress = 0.0;
  String? _analysisError;

  TranscriptionMode get _effectiveMode =>
      _modeOverride ?? widget.settings.transcriptionMode;

  @override
  void initState() {
    super.initState();
    _ownsRecorder = widget.recorderService == null;
    _recorder = widget.recorderService ?? AudioRecorderService();
    _levelSub = _recorder.normalizedLevelStream.listen((level) {
      if (!mounted) return;
      if (_phase == _RecordPhase.recording) {
        setState(() => _currentLevel = level);
      }
    });
  }

  @override
  void dispose() {
    _elapsedTimer?.cancel();
    _levelSub?.cancel();
    _titleController.dispose();
    _subjectController.dispose();
    if (_ownsRecorder) {
      unawaited(_recorder.dispose());
    }
    super.dispose();
  }

  void _startTimer() {
    _elapsedTimer?.cancel();
    _elapsedTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      if (_phase == _RecordPhase.recording) {
        setState(() => _elapsedSeconds++);
      }
    });
  }

  void _stopTimer() {
    _elapsedTimer?.cancel();
    _elapsedTimer = null;
  }

  String _formatDuration(int totalSeconds) {
    final safe = totalSeconds < 0 ? 0 : totalSeconds;
    final hours = safe ~/ 3600;
    final minutes = (safe % 3600) ~/ 60;
    final seconds = safe % 60;
    final mm = minutes.toString().padLeft(2, '0');
    final ss = seconds.toString().padLeft(2, '0');
    if (hours > 0) {
      return '${hours.toString().padLeft(2, '0')}:$mm:$ss';
    }
    return '$mm:$ss';
  }

  String _formatFileSize(int? bytes) {
    if (bytes == null || bytes <= 0) return '—';
    if (bytes < 1024 * 1024) {
      return '${(bytes / 1024).toStringAsFixed(0)} كيلوبايت';
    }
    return '${(bytes / (1024 * 1024)).toStringAsFixed(2)} ميجابايت';
  }

  String? _buildTitleHint() {
    final title = _titleController.text.trim();
    final subject = _subjectController.text.trim();
    if (title.isNotEmpty) return title;
    if (subject.isNotEmpty) return 'حصة $subject';
    return null;
  }

  Future<void> _startRecording() async {
    setState(() {
      _recorderError = null;
      _analysisError = null;
    });
    try {
      final path = await _recorder.startRecording();
      if (!mounted) return;
      setState(() {
        _phase = _RecordPhase.recording;
        _elapsedSeconds = 0;
        _currentLevel = 0.0;
        _recordedPath = path;
        _recordedSizeBytes = null;
      });
      _startTimer();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _recorderError = e.toString().replaceFirst('Bad state: ', '');
      });
    }
  }

  Future<void> _pauseRecording() async {
    try {
      await _recorder.pauseRecording();
      if (!mounted) return;
      setState(() {
        _phase = _RecordPhase.paused;
        _currentLevel = 0.0;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _recorderError = 'تعذر إيقاف التسجيل مؤقتاً.');
    }
  }

  Future<void> _resumeRecording() async {
    try {
      await _recorder.resumeRecording();
      if (!mounted) return;
      setState(() {
        _phase = _RecordPhase.recording;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _recorderError = 'تعذر استئناف التسجيل.');
    }
  }

  Future<void> _stopRecording() async {
    _stopTimer();
    try {
      final path = await _recorder.stopRecording();
      int? sizeBytes;
      if (path != null) {
        final file = File(path);
        if (await file.exists()) {
          sizeBytes = await file.length();
        }
      }
      if (!mounted) return;
      setState(() {
        _phase = path != null ? _RecordPhase.completed : _RecordPhase.idle;
        _recordedPath = path;
        _recordedSizeBytes = sizeBytes;
        _currentLevel = 0.0;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _phase = _RecordPhase.idle;
        _currentLevel = 0.0;
        _recorderError = 'حدث خطأ أثناء إنهاء وحفظ التسجيل.';
      });
    }
  }

  Future<void> _cancelRecording() async {
    final shouldCancel = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('إلغاء التسجيل'),
        content: const Text('سيتم حذف هذا التسجيل المؤقت. هل أنت متأكد؟'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('متابعة التسجيل'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
              foregroundColor: Theme.of(context).colorScheme.onError,
            ),
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('إلغاء وحذف'),
          ),
        ],
      ),
    );
    if (shouldCancel != true) return;

    _stopTimer();
    try {
      await _recorder.cancelRecording();
    } catch (_) {}
    if (!mounted) return;
    setState(() {
      _phase = _RecordPhase.idle;
      _elapsedSeconds = 0;
      _currentLevel = 0.0;
      _recordedPath = null;
      _recordedSizeBytes = null;
      _recorderError = null;
      _analysisError = null;
    });
  }

  Future<void> _discardAndRecordNew() async {
    final path = _recordedPath;
    if (path != null) {
      try {
        final file = File(path);
        if (await file.exists()) {
          await file.delete();
        }
      } catch (_) {}
    }
    if (!mounted) return;
    setState(() {
      _phase = _RecordPhase.idle;
      _elapsedSeconds = 0;
      _currentLevel = 0.0;
      _recordedPath = null;
      _recordedSizeBytes = null;
      _analysisError = null;
      _recorderError = null;
    });
  }

  Future<void> _showMissingApiKeyDialog() async {
    final goToSettings = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('مفتاح Gemini API مطلوب'),
        content: const Text(
          'تم حفظ تسجيلك محلياً بنجاح. لبدء التفريغ والترجمة ورصد الاستراتيجيات بالذكاء الاصطناعي، يرجى إضافة مفتاح Gemini API في صفحة الإعدادات.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('لاحقاً'),
          ),
          FilledButton.icon(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            icon: const Icon(Icons.settings_rounded),
            label: const Text('الذهاب للإعدادات'),
          ),
        ],
      ),
    );
    if (goToSettings == true) {
      widget.onNavigateToSettings();
    }
  }

  Future<void> _analyzeRecording() async {
    final path = _recordedPath;
    if (path == null || path.isEmpty) return;

    if (!widget.settings.hasApiKey) {
      await _showMissingApiKeyDialog();
      return;
    }

    setState(() {
      _phase = _RecordPhase.analyzing;
      _analysisStage = 'جارٍ تجهيز الملف الصوتي...';
      _analysisProgress = 0.05;
      _analysisError = null;
    });

    try {
      final lesson = await widget.geminiService.analyzeMediaFile(
        apiKey: widget.settings.apiKey,
        filePath: path,
        mimeType: 'audio/m4a',
        title: _buildTitleHint(),
        sourceType: AudioSourceType.recording,
        durationSeconds: _elapsedSeconds > 0 ? _elapsedSeconds : null,
        transcriptionMode: _effectiveMode,
        translateToArabic: widget.settings.translateToArabic,
        customVocabulary: widget.settings.customVocabulary,
        onProgress: (stage, progress) {
          if (!mounted) return;
          setState(() {
            _analysisStage = stage;
            _analysisProgress = progress;
          });
        },
      );

      final subjectHint = _subjectController.text.trim();
      final finalLesson = (subjectHint.isNotEmpty &&
              lesson.classification.subject.trim().isEmpty)
          ? lesson.copyWith(
              classification: lesson.classification.copyWith(
                subject: subjectHint,
              ),
            )
          : lesson;

      await widget.onLessonCreated(finalLesson);
      if (!mounted) return;

      setState(() {
        _phase = _RecordPhase.idle;
        _elapsedSeconds = 0;
        _currentLevel = 0.0;
        _recordedPath = null;
        _recordedSizeBytes = null;
        _titleController.clear();
        _subjectController.clear();
      });

      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => LessonDetailScreen(
            lesson: finalLesson,
            defaultShowOriginal: widget.settings.showOriginalByDefault,
            onLessonUpdated: widget.onLessonUpdated,
            onLessonDeleted: widget.onLessonDeleted,
          ),
        ),
      );
    } on GeminiApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _analysisError = e.messageAr;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _analysisError = 'حدث خطأ غير متوقع أثناء تحليل التسجيل. يرجى المحاولة مجدداً.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isAnalyzing = _phase == _RecordPhase.analyzing;

    return Scaffold(
      appBar: AppBar(
        title: const Text('تسجيل حصة جديدة'),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _buildHintsCard(theme, enabled: !isAnalyzing),
              const SizedBox(height: 14),
              _buildRecorderStudioCard(theme),
              const SizedBox(height: 14),
              _buildOptionsCard(theme, enabled: !isAnalyzing),
              if (_recorderError != null) ...[
                const SizedBox(height: 12),
                _buildErrorBanner(theme, _recorderError!),
              ],
              if (_phase == _RecordPhase.completed) ...[
                const SizedBox(height: 14),
                _buildCompletedCard(theme),
              ],
              if (_phase == _RecordPhase.analyzing) ...[
                const SizedBox(height: 14),
                AnalysisProgressCard(
                  stageLabel: _analysisStage,
                  progress: _analysisProgress,
                  errorMessage: _analysisError,
                  onRetry: _analysisError != null ? _analyzeRecording : null,
                ),
                if (_analysisError != null) ...[
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: () {
                      setState(() {
                        _phase = _RecordPhase.completed;
                        _analysisError = null;
                      });
                    },
                    icon: const Icon(Icons.arrow_back_rounded),
                    label: const Text('العودة إلى التسجيل المحفوظ'),
                  ),
                ],
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildHintsCard(ThemeData theme, {required bool enabled}) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  Icons.edit_note_rounded,
                  size: 20,
                  color: theme.colorScheme.primary,
                ),
                const SizedBox(width: 6),
                Text(
                  'معلومات الحصة (اختيارية)',
                  style: theme.textTheme.titleSmall,
                ),
              ],
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _titleController,
              enabled: enabled,
              decoration: const InputDecoration(
                labelText: 'عنوان الحصة',
                hintText: 'مثال: التمثيل الضوئي والطاقة الخلوية',
                prefixIcon: Icon(Icons.title_rounded),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _subjectController,
              enabled: enabled,
              decoration: const InputDecoration(
                labelText: 'المادة أو الصف',
                hintText: 'مثال: علوم — الصف الثامن',
                prefixIcon: Icon(Icons.school_outlined),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildRecorderStudioCard(ThemeData theme) {
    final (badgeLabel, badgeColor) = switch (_phase) {
      _RecordPhase.idle => ('جاهز', theme.colorScheme.onSurfaceVariant),
      _RecordPhase.recording => ('جاري التسجيل', const Color(0xFFDC2626)),
      _RecordPhase.paused => ('متوقف مؤقتاً', AppTheme.accentAmber),
      _RecordPhase.completed => ('مكتمل', AppTheme.primaryTeal),
      _RecordPhase.analyzing => ('قيد التحليل', AppTheme.secondaryIndigo),
    };

    return Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 22, 18, 20),
        child: Column(
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              decoration: BoxDecoration(
                color: badgeColor.withValues(alpha: 0.13),
                borderRadius: BorderRadius.circular(24),
                border: Border.all(
                  color: badgeColor.withValues(alpha: 0.3),
                ),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: badgeColor,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 7),
                  Text(
                    badgeLabel,
                    style: theme.textTheme.labelLarge?.copyWith(
                      color: badgeColor,
                      fontSize: 13,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            Text(
              _formatDuration(_elapsedSeconds),
              style: theme.textTheme.headlineLarge?.copyWith(
                fontSize: 52,
                fontWeight: FontWeight.w700,
                letterSpacing: 1.5,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
            const SizedBox(height: 14),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: theme.colorScheme.surfaceContainerLow,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: theme.colorScheme.outlineVariant),
              ),
              child: WaveformVisualizer(
                level: _currentLevel,
                isActive: _phase == _RecordPhase.recording,
                isPaused: _phase == _RecordPhase.paused,
                barCount: 28,
                height: 84,
              ),
            ),
            const SizedBox(height: 20),
            _buildControls(theme),
          ],
        ),
      ),
    );
  }

  Widget _buildControls(ThemeData theme) {
    switch (_phase) {
      case _RecordPhase.idle:
        return Column(
          children: [
            SizedBox(
              width: 82,
              height: 82,
              child: FilledButton(
                onPressed: _startRecording,
                style: FilledButton.styleFrom(
                  shape: const CircleBorder(),
                  padding: EdgeInsets.zero,
                  backgroundColor: AppTheme.primaryTeal,
                  foregroundColor: Colors.white,
                ),
                child: const Icon(Icons.mic_rounded, size: 38),
              ),
            ),
            const SizedBox(height: 10),
            Text(
              'اضغط لبدء تسجيل الحصة (AAC / M4A)',
              style: theme.textTheme.bodySmall,
            ),
          ],
        );

      case _RecordPhase.recording:
      case _RecordPhase.paused:
        final isPaused = _phase == _RecordPhase.paused;
        return Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Column(
              children: [
                IconButton.outlined(
                  onPressed: _cancelRecording,
                  iconSize: 26,
                  style: IconButton.styleFrom(
                    minimumSize: const Size(54, 54),
                    foregroundColor: theme.colorScheme.error,
                    side: BorderSide(
                      color: theme.colorScheme.error.withValues(alpha: 0.45),
                    ),
                  ),
                  icon: const Icon(Icons.delete_outline_rounded),
                ),
                const SizedBox(height: 6),
                Text('إلغاء', style: theme.textTheme.labelSmall),
              ],
            ),
            const SizedBox(width: 22),
            Column(
              children: [
                SizedBox(
                  width: 78,
                  height: 78,
                  child: FilledButton(
                    onPressed: isPaused ? _resumeRecording : _pauseRecording,
                    style: FilledButton.styleFrom(
                      shape: const CircleBorder(),
                      padding: EdgeInsets.zero,
                      backgroundColor: isPaused
                          ? AppTheme.primaryTeal
                          : AppTheme.accentAmber,
                      foregroundColor: Colors.white,
                    ),
                    child: Icon(
                      isPaused ? Icons.play_arrow_rounded : Icons.pause_rounded,
                      size: 38,
                    ),
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  isPaused ? 'استئناف' : 'إيقاف مؤقت',
                  style: theme.textTheme.labelSmall,
                ),
              ],
            ),
            const SizedBox(width: 22),
            Column(
              children: [
                IconButton.filled(
                  onPressed: _stopRecording,
                  iconSize: 28,
                  style: IconButton.styleFrom(
                    minimumSize: const Size(54, 54),
                    backgroundColor: const Color(0xFFDC2626),
                    foregroundColor: Colors.white,
                  ),
                  icon: const Icon(Icons.stop_rounded),
                ),
                const SizedBox(height: 6),
                Text('إنهاء', style: theme.textTheme.labelSmall),
              ],
            ),
          ],
        );

      case _RecordPhase.completed:
        return OutlinedButton.icon(
          onPressed: _discardAndRecordNew,
          icon: const Icon(Icons.replay_rounded),
          label: const Text('تسجيل مقطع جديد'),
        );

      case _RecordPhase.analyzing:
        return Text(
          'يرجى إبقاء الشاشة مفتوحة حتى يكتمل التحليل...',
          style: theme.textTheme.bodySmall,
        );
    }
  }

  Widget _buildOptionsCard(ThemeData theme, {required bool enabled}) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('إعدادات التفريغ لهذا التسجيل', style: theme.textTheme.titleSmall),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                ChoiceChip(
                  label: const Text('تفريغ ذكي ومنظّم'),
                  selected: _effectiveMode == TranscriptionMode.smart,
                  onSelected: enabled
                      ? (_) => setState(
                            () => _modeOverride = TranscriptionMode.smart,
                          )
                      : null,
                  showCheckmark: false,
                ),
                ChoiceChip(
                  label: const Text('تفريغ حرفي كامل'),
                  selected: _effectiveMode == TranscriptionMode.verbatim,
                  onSelected: enabled
                      ? (_) => setState(
                            () => _modeOverride = TranscriptionMode.verbatim,
                          )
                      : null,
                  showCheckmark: false,
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Icon(
                  Icons.translate_rounded,
                  size: 18,
                  color: theme.colorScheme.secondary,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    widget.settings.translateToArabic
                        ? 'الترجمة التلقائية للعربية مفعّلة للحصص الإنجليزية وثنائية اللغة.'
                        : 'الترجمة التلقائية للعربية متوقفة حالياً (يمكنك تفعيلها من الإعدادات).',
                    style: theme.textTheme.bodySmall,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildCompletedCard(ThemeData theme) {
    final fileName = (_recordedPath ?? '').split(RegExp(r'[/\\]+')).last;
    return Card(
      color: theme.colorScheme.surface,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    color: theme.colorScheme.primaryContainer,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Icon(
                    Icons.audio_file_rounded,
                    color: theme.colorScheme.onPrimaryContainer,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'التسجيل جاهز للتحليل',
                        style: theme.textTheme.titleMedium,
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'المدة: ${_formatDuration(_elapsedSeconds)} • الحجم: ${_formatFileSize(_recordedSizeBytes)}',
                        style: theme.textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (fileName.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                fileName,
                textDirection: TextDirection.ltr,
                textAlign: TextAlign.end,
                style: theme.textTheme.labelSmall,
              ),
            ],
            if (!widget.settings.hasApiKey) ...[
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: theme.brightness == Brightness.dark
                      ? const Color(0xFF3B2806)
                      : const Color(0xFFFEF3C7),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.info_outline_rounded,
                      size: 18,
                      color: AppTheme.accentAmber,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'أضف مفتاح Gemini API أولاً لتشغيل التحليل الذكي.',
                        style: theme.textTheme.bodySmall,
                      ),
                    ),
                    TextButton(
                      onPressed: widget.onNavigateToSettings,
                      child: const Text('الإعدادات'),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 14),
            FilledButton.icon(
              onPressed: _analyzeRecording,
              icon: const Icon(Icons.auto_awesome_rounded),
              label: const Text('تحليل الحصة بـ Gemini AI'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildErrorBanner(ThemeData theme, String message) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: theme.colorScheme.errorContainer,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Icon(
            Icons.error_outline_rounded,
            color: theme.colorScheme.onErrorContainer,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              message,
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onErrorContainer,
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
