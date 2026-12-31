import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../theme/app_theme.dart';

/// Displays an animated audio-level waveform bar visualizer driven by a
/// normalized amplitude [level] in `0.0..1.0`.
class WaveformVisualizer extends StatefulWidget {
  const WaveformVisualizer({
    super.key,
    required this.level,
    required this.isActive,
    this.isPaused = false,
    this.barCount = 28,
    this.height = 84,
  });

  final double level;
  final bool isActive;
  final bool isPaused;
  final int barCount;
  final double height;

  @override
  State<WaveformVisualizer> createState() => _WaveformVisualizerState();
}

class _WaveformVisualizerState extends State<WaveformVisualizer> {
  late List<double> _levels;
  int _tick = 0;

  @override
  void initState() {
    super.initState();
    _levels = List<double>.filled(_safeBarCount, 0.08);
    if (widget.isActive && !widget.isPaused) {
      _pushLevel(widget.level);
    }
  }

  int get _safeBarCount => widget.barCount < 1 ? 1 : widget.barCount;

  @override
  void didUpdateWidget(covariant WaveformVisualizer oldWidget) {
    super.didUpdateWidget(oldWidget);

    if (oldWidget.barCount != widget.barCount) {
      final count = _safeBarCount;
      final resized = List<double>.filled(count, 0.08);
      final copyCount = math.min(_levels.length, count);
      for (var i = 0; i < copyCount; i++) {
        resized[count - copyCount + i] = _levels[_levels.length - copyCount + i];
      }
      _levels = resized;
    }

    if (!widget.isActive) {
      _levels = _levels.map((v) => v * 0.45 < 0.08 ? 0.08 : v * 0.45).toList();
    } else if (!widget.isPaused) {
      _pushLevel(widget.level);
    }
  }

  void _pushLevel(double rawLevel) {
    final clamped = rawLevel.isNaN ? 0.0 : rawLevel.clamp(0.0, 1.0);
    _tick++;
    // Add subtle harmonic modulation so steady tones still feel alive.
    final ripple = 0.04 * math.sin(_tick * 0.85);
    final shaped = (math.pow(clamped, 0.82).toDouble() + ripple)
        .clamp(0.08, 1.0);

    final next = List<double>.from(_levels);
    next.removeAt(0);
    next.add(shaped);
    _levels = next;
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    final Color activeStart;
    final Color activeEnd;
    if (!widget.isActive) {
      final idle = colorScheme.outlineVariant;
      activeStart = idle;
      activeEnd = idle;
    } else if (widget.isPaused) {
      activeStart = AppTheme.accentAmber;
      activeEnd = colorScheme.tertiary;
    } else {
      activeStart = colorScheme.primary;
      activeEnd = isDark
          ? AppTheme.primaryTealLight
          : AppTheme.secondaryIndigo.withValues(alpha: 0.85);
    }

    return Semantics(
      label: widget.isActive
          ? (widget.isPaused
                ? 'مؤشر الصوت متوقف مؤقتاً'
                : 'مؤشر مستوى الصوت نشط')
          : 'مؤشر مستوى الصوت خامل',
      child: RepaintBoundary(
        child: SizedBox(
          height: widget.height,
          width: double.infinity,
          child: CustomPaint(
            painter: _WaveformPainter(
              levels: _levels,
              startColor: activeStart,
              endColor: activeEnd,
              trackColor: colorScheme.surfaceContainerHighest.withValues(
                alpha: isDark ? 0.35 : 0.65,
              ),
              isActive: widget.isActive,
              isPaused: widget.isPaused,
            ),
          ),
        ),
      ),
    );
  }
}

class _WaveformPainter extends CustomPainter {
  _WaveformPainter({
    required this.levels,
    required this.startColor,
    required this.endColor,
    required this.trackColor,
    required this.isActive,
    required this.isPaused,
  });

  final List<double> levels;
  final Color startColor;
  final Color endColor;
  final Color trackColor;
  final bool isActive;
  final bool isPaused;

  @override
  void paint(Canvas canvas, Size size) {
    if (levels.isEmpty || size.width <= 0 || size.height <= 0) return;

    final count = levels.length;
    final step = size.width / count;
    final barWidth = math.max(2.5, math.min(6.5, step * 0.56));
    final radius = Radius.circular(barWidth / 2);
    final centerY = size.height / 2;
    final maxBarHeight = size.height * 0.92;
    final minBarHeight = math.max(5.0, barWidth * 1.15);

    // Subtle baseline track for idle and paused states.
    final centerLinePaint = Paint()
      ..color = trackColor
      ..strokeWidth = 1.5
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(
      Offset(barWidth / 2, centerY),
      Offset(size.width - barWidth / 2, centerY),
      centerLinePaint,
    );

    final trackPaint = Paint()..color = trackColor.withValues(alpha: 0.45);

    for (var i = 0; i < count; i++) {
      final t = count == 1 ? 0.5 : i / (count - 1);
      final centerX = step * i + step / 2;
      // Gentle envelope tapers the edges so the waveform reads cleanly.
      final envelope = 0.55 + 0.45 * math.sin(t * math.pi);
      final normalized = isActive ? levels[i] : 0.14;
      final barHeight = math.max(
        minBarHeight,
        normalized * envelope * maxBarHeight,
      );

      final trackRect = RRect.fromRectAndRadius(
        Rect.fromCenter(
          center: Offset(centerX, centerY),
          width: barWidth,
          height: maxBarHeight * envelope * 0.85,
        ),
        radius,
      );
      canvas.drawRRect(trackRect, trackPaint);

      final barColor = Color.lerp(startColor, endColor, t) ?? startColor;
      final alpha = !isActive
          ? 0.55
          : (isPaused ? 0.65 : (0.45 + 0.55 * normalized));
      final barPaint = Paint()..color = barColor.withValues(alpha: alpha);

      final barRect = RRect.fromRectAndRadius(
        Rect.fromCenter(
          center: Offset(centerX, centerY),
          width: barWidth,
          height: barHeight,
        ),
        radius,
      );
      canvas.drawRRect(barRect, barPaint);
    }
  }

  @override
  bool shouldRepaint(covariant _WaveformPainter oldDelegate) {
    if (oldDelegate.isActive != isActive ||
        oldDelegate.isPaused != isPaused ||
        oldDelegate.startColor != startColor ||
        oldDelegate.endColor != endColor ||
        oldDelegate.trackColor != trackColor ||
        oldDelegate.levels.length != levels.length) {
      return true;
    }
    for (var i = 0; i < levels.length; i++) {
      if ((oldDelegate.levels[i] - levels[i]).abs() > 0.005) return true;
    }
    return false;
  }
}
