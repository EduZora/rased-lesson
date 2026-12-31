/**
 * «راصد الحصة» — Complete Non-Truncated Multi-Format Exporter
 * Supports Flutter-compatible JSON, TXT, Markdown, SRT, VTT, CSV (UTF-8 BOM),
 * and XSS-safe Printable Arabic RTL HTML for PDF export via `window.print()`.
 *
 * GUARANTEE: Every export includes 100% of segments, key terms, objectives,
 * strategies, questions, and homework items with ZERO truncation.
 */

import {
  CONFIDENCE_LABELS,
  LANGUAGE_LABELS,
  SOURCE_TYPE_LABELS,
  formatDuration,
  normalizeLesson,
  parseTimestampToSeconds,
} from '../models/schema.js';
import { escapeHtml } from '../utils/dom.js';

const DEFAULT_OPTS = Object.freeze({
  includeOriginal: true,
  includeSummary: true,
  includeClassification: true,
  includeStrategies: true,
  includeTranscript: true,
  includeNotes: true,
});

function resolveOpts(opts = {}) {
  return {
    ...DEFAULT_OPTS,
    ...(opts && typeof opts === 'object' ? opts : {}),
  };
}

/**
 * Produces a filesystem-safe filename preserving Arabic and Latin letters/digits.
 */
export function sanitizeFilename(name, fallback = 'lesson-report') {
  const cleaned = String(name ?? '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-._]+|[-._]+$/g, '');
  if (!cleaned) return fallback;
  return cleaned.length > 80 ? cleaned.substring(0, 80).replace(/[-._]+$/g, '') : cleaned;
}

function formatDateAr(isoStr) {
  const ts = Date.parse(isoStr || '');
  if (Number.isNaN(ts)) return '';
  try {
    return new Intl.DateTimeFormat('ar', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(new Date(ts));
  } catch (_err) {
    return new Date(ts).toISOString().substring(0, 10);
  }
}

function formatSubtitleTime(seconds, separator = ',') {
  const safeMs = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
  const hours = Math.floor(safeMs / 3600000);
  const minutes = Math.floor((safeMs % 3600000) / 60000);
  const secs = Math.floor((safeMs % 60000) / 1000);
  const ms = safeMs % 1000;
  return (
    `${String(hours).padStart(2, '0')}:` +
    `${String(minutes).padStart(2, '0')}:` +
    `${String(secs).padStart(2, '0')}` +
    `${separator}${String(ms).padStart(3, '0')}`
  );
}

function resolveSegmentSubtitleText(segment, opts) {
  const mode =
    opts.subtitleLang || (opts.includeOriginal ? 'bilingual' : 'ar');
  const ar = String(segment.arabicText || '').trim();
  const orig = String(segment.originalText || '').trim();
  const speakerPrefix = segment.speaker ? `${segment.speaker}: ` : '';

  if (mode === 'en') {
    return `${speakerPrefix}${orig || ar}`.trim();
  }
  if (mode === 'ar') {
    return `${speakerPrefix}${ar || orig}`.trim();
  }
  // bilingual
  if (segment.hasOriginalDifference && orig && orig !== ar) {
    return `${speakerPrefix}${ar}\n${orig}`.trim();
  }
  return `${speakerPrefix}${ar || orig}`.trim();
}

const CSV_FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;
const PLAIN_NUMBER_RE = /^[-+]?\d+(?:\.\d+)?$/;

function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (CSV_FORMULA_TRIGGER_RE.test(str) && !PLAIN_NUMBER_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports Flutter-compatible Lesson JSON (never includes any API key).
 */
export function buildLessonJson(lesson, opts = {}) {
  const o = resolveOpts(opts);
  const safe = normalizeLesson(lesson);

  const payload = {
    id: safe.id,
    title: safe.title,
    createdAt: safe.createdAt,
    updatedAt: safe.updatedAt,
    durationSeconds: safe.durationSeconds,
    sourceType: safe.sourceType,
    mediaId: safe.mediaId,
    mediaMimeType: safe.mediaMimeType,
    mediaFileName: safe.mediaFileName,
    originalFileName: safe.mediaFileName,
    isSample: safe.sourceType === 'sample',
    mediaFileSize: safe.mediaFileSize,
    transcriptionMode: safe.transcriptionMode,
    detectedLanguage: safe.detectedLanguage,
    languageBreakdown: safe.languageBreakdown,
    tags: safe.tags,
  };

  if (o.includeNotes) {
    payload.supervisorNotes = safe.supervisorNotes;
  }

  payload.checkedHomework = safe.checkedHomework;
  payload.checkedObjectives = safe.checkedObjectives;

  if (o.includeClassification) {
    payload.classification = safe.classification;
  }

  if (o.includeSummary) {
    payload.summary = safe.summary;
  }

  if (o.includeTranscript) {
    payload.segments = safe.segments.map((seg) => ({
      id: seg.id,
      startTime: seg.startTime,
      endTime: seg.endTime,
      speaker: seg.speaker,
      sectionTitle: seg.sectionTitle,
      detectedLanguage: seg.detectedLanguage,
      arabicText: seg.arabicText,
      originalText: o.includeOriginal ? seg.originalText : seg.arabicText,
      hasOriginalDifference: o.includeOriginal ? seg.hasOriginalDifference : false,
    }));
    payload.rawTranscript = o.includeOriginal
      ? safe.rawTranscript ||
        safe.segments
          .map((seg) => seg.originalText || seg.arabicText)
          .filter(Boolean)
          .join('\n\n')
      : safe.segments
          .map((seg) => seg.arabicText)
          .filter(Boolean)
          .join('\n\n');
  }

  if (o.includeStrategies) {
    payload.strategies = safe.strategies;
  }

  return JSON.stringify(payload, null, 2);
}

/**
 * Exports organized Arabic RTL plain text report containing 100% of selected lesson data.
 */
export function buildLessonText(lesson, opts = {}) {
  const o = resolveOpts(opts);
  const safe = normalizeLesson(lesson);
  const cls = safe.classification;
  const sum = safe.summary;
  const lines = [];

  lines.push('══════════════════════════════════════════════');
  lines.push(`تقرير راصد الحصة — ${safe.title}`);
  lines.push('══════════════════════════════════════════════');
  lines.push(`التاريخ: ${formatDateAr(safe.createdAt) || safe.createdAt}`);
  lines.push(`المدة: ${formatDuration(safe.durationSeconds)}`);
  lines.push(`المصدر: ${SOURCE_TYPE_LABELS[safe.sourceType] || safe.sourceType}`);
  lines.push(`اللغة: ${LANGUAGE_LABELS[safe.detectedLanguage] || safe.detectedLanguage} (عربي ${safe.languageBreakdown.ar}% / إنجليزي ${safe.languageBreakdown.en}%)`);
  if (safe.tags.length > 0) {
    lines.push(`الوسوم: ${safe.tags.join('، ')}`);
  }

  if (o.includeClassification) {
    lines.push('');
    lines.push('── التصنيف والتقييم التربوي ──────────────────');
    if (cls.subject) lines.push(`المادة: ${cls.subject}`);
    if (cls.grade) lines.push(`الصف: ${cls.grade}`);
    if (cls.topic) lines.push(`الموضوع: ${cls.topic}`);
    lines.push(`التقييم العام: ${cls.overallRating == null ? 'لم يُحتسب' : `${cls.overallRating} / 5`}`);
    if (cls.evaluationSummary) {
      lines.push('');
      lines.push(`ملخص التقييم: ${cls.evaluationSummary}`);
    }
    if (cls.objectives.length > 0) {
      lines.push('');
      lines.push('الأهداف التعليمية:');
      cls.objectives.forEach((obj, idx) => {
        const mark = safe.checkedObjectives.includes(idx) ? '✓' : ' ';
        lines.push(`  [${mark}] ${idx + 1}. ${obj}`);
      });
    }
    if (cls.strengths.length > 0) {
      lines.push('');
      lines.push('نقاط القوة:');
      cls.strengths.forEach((item) => lines.push(`  + ${item}`));
    }
    if (cls.improvements.length > 0) {
      lines.push('');
      lines.push('فرص التحسين:');
      cls.improvements.forEach((item) => lines.push(`  - ${item}`));
    }
  }

  if (o.includeSummary) {
    lines.push('');
    lines.push('── الملخص المنظّم ────────────────────────────');
    if (sum.executiveSummary) {
      lines.push(sum.executiveSummary);
    }
    if (sum.keyPoints.length > 0) {
      lines.push('');
      lines.push('أهم النقاط:');
      sum.keyPoints.forEach((pt, idx) => lines.push(`  ${idx + 1}. ${pt}`));
    }
    if (sum.keyTerms.length > 0) {
      lines.push('');
      lines.push('المصطلحات والمفاهيم الأساسية:');
      sum.keyTerms.forEach((term, idx) => {
        const parts = [`${idx + 1}. ${term.term}`];
        if (term.arabicMeaning) parts.push(`(${term.arabicMeaning})`);
        if (term.definition) parts.push(`: ${term.definition}`);
        lines.push(`  ${parts.join(' ')}`);
      });
    }
    if (sum.questionsAsked.length > 0) {
      lines.push('');
      lines.push('الأسئلة المطروحة في الحصة:');
      sum.questionsAsked.forEach((q, idx) => lines.push(`  ${idx + 1}. ${q}`));
    }
    if (sum.homeworkAndActions.length > 0) {
      lines.push('');
      lines.push('الواجبات والمهام:');
      sum.homeworkAndActions.forEach((hw, idx) => {
        const mark = safe.checkedHomework.includes(idx) ? '✓' : ' ';
        lines.push(`  [${mark}] ${idx + 1}. ${hw}`);
      });
    }
  }

  if (o.includeStrategies && safe.strategies.length > 0) {
    lines.push('');
    lines.push('── استراتيجيات التعلّم النشط المرصودة ────────');
    safe.strategies.forEach((st, idx) => {
      const conf = CONFIDENCE_LABELS[st.confidence] || st.confidence;
      lines.push(`${idx + 1}. ${st.name} [${st.timestamp}] — ${st.category} (الثقة: ${conf})`);
      if (st.description) lines.push(`   الوصف: ${st.description}`);
      if (st.evidenceQuote) lines.push(`   الدليل النصي: «${st.evidenceQuote}»`);
    });
  }

  if (o.includeNotes && safe.supervisorNotes) {
    lines.push('');
    lines.push('── ملاحظات المشرف / المعلم ───────────────────');
    lines.push(safe.supervisorNotes);
  }

  if (o.includeTranscript && safe.segments.length > 0) {
    lines.push('');
    lines.push('── النص المفرّغ الكامل ───────────────────────');
    safe.segments.forEach((seg, idx) => {
      const heading = [`[${seg.startTime} - ${seg.endTime}]`];
      if (seg.sectionTitle) heading.push(seg.sectionTitle);
      if (seg.speaker) heading.push(`(${seg.speaker})`);
      lines.push(`${idx + 1}. ${heading.join(' ')}`);
      lines.push(`   ${seg.arabicText}`);
      if (o.includeOriginal && seg.hasOriginalDifference && seg.originalText) {
        lines.push(`   [الأصل]: ${seg.originalText}`);
      }
      lines.push('');
    });
  }

  lines.push('──────────────────────────────────────────────');
  lines.push('صادر من تطبيق «راصد الحصة» — تحليل محلي دون خادم خلفي');
  return lines.join('\n').trim();
}

/**
 * Exports clean Markdown report containing 100% of selected lesson data.
 */
export function buildLessonMarkdown(lesson, opts = {}) {
  const o = resolveOpts(opts);
  const safe = normalizeLesson(lesson);
  const cls = safe.classification;
  const sum = safe.summary;
  const lines = [];

  lines.push(`# ${safe.title}`);
  lines.push('');
  lines.push('| البند | التفاصيل |');
  lines.push('| --- | --- |');
  lines.push(`| التاريخ | ${formatDateAr(safe.createdAt) || safe.createdAt} |`);
  lines.push(`| المدة | ${formatDuration(safe.durationSeconds)} |`);
  lines.push(`| المصدر | ${SOURCE_TYPE_LABELS[safe.sourceType] || safe.sourceType} |`);
  if (safe.sourceUrl) lines.push(`| رابط المصدر | ${safe.sourceUrl} |`);
  lines.push(`| اللغة | ${LANGUAGE_LABELS[safe.detectedLanguage] || safe.detectedLanguage} (عربي ${safe.languageBreakdown.ar}% / إنجليزي ${safe.languageBreakdown.en}%) |`);
  if (o.includeClassification) {
    if (cls.subject) lines.push(`| المادة | ${cls.subject} |`);
    if (cls.grade) lines.push(`| الصف | ${cls.grade} |`);
    if (cls.topic) lines.push(`| الموضوع | ${cls.topic} |`);
    lines.push(`| التقييم العام | ${cls.overallRating == null ? 'لم يُحتسب' : `${cls.overallRating} / 5`} |`);
  }
  if (safe.tags.length > 0) {
    lines.push(`| الوسوم | ${safe.tags.join('، ')} |`);
  }

  if (o.includeSummary) {
    lines.push('');
    lines.push('## الملخص المنظّم');
    if (sum.executiveSummary) {
      lines.push('');
      lines.push(sum.executiveSummary);
    }
    if (sum.keyPoints.length > 0) {
      lines.push('');
      lines.push('### أهم النقاط');
      sum.keyPoints.forEach((pt, idx) => lines.push(`${idx + 1}. ${pt}`));
    }
    if (sum.keyTerms.length > 0) {
      lines.push('');
      lines.push('### المصطلحات الأساسية');
      lines.push('');
      lines.push('| المصطلح | المعنى بالعربية | التعريف |');
      lines.push('| --- | --- | --- |');
      sum.keyTerms.forEach((t) => {
        const term = String(t.term).replace(/\|/g, '\\|');
        const mean = String(t.arabicMeaning).replace(/\|/g, '\\|');
        const def = String(t.definition).replace(/\|/g, '\\|');
        lines.push(`| ${term} | ${mean} | ${def} |`);
      });
    }
    if (sum.questionsAsked.length > 0) {
      lines.push('');
      lines.push('### الأسئلة المطروحة');
      sum.questionsAsked.forEach((q) => lines.push(`- ${q}`));
    }
    if (sum.homeworkAndActions.length > 0) {
      lines.push('');
      lines.push('### الواجبات والمهام');
      sum.homeworkAndActions.forEach((hw, idx) => {
        const checked = safe.checkedHomework.includes(idx) ? 'x' : ' ';
        lines.push(`- [${checked}] ${hw}`);
      });
    }
  }

  if (o.includeClassification) {
    lines.push('');
    lines.push('## التصنيف والتقويم التربوي');
    if (cls.evaluationSummary) {
      lines.push('');
      lines.push(cls.evaluationSummary);
    }
    if (cls.objectives.length > 0) {
      lines.push('');
      lines.push('### الأهداف التعليمية');
      cls.objectives.forEach((obj, idx) => {
        const checked = safe.checkedObjectives.includes(idx) ? 'x' : ' ';
        lines.push(`- [${checked}] ${obj}`);
      });
    }
    if (cls.strengths.length > 0) {
      lines.push('');
      lines.push('### نقاط القوة');
      cls.strengths.forEach((item) => lines.push(`- ${item}`));
    }
    if (cls.improvements.length > 0) {
      lines.push('');
      lines.push('### فرص التحسين');
      cls.improvements.forEach((item) => lines.push(`- ${item}`));
    }
  }

  if (o.includeStrategies && safe.strategies.length > 0) {
    lines.push('');
    lines.push('## استراتيجيات التعلّم النشط');
    safe.strategies.forEach((st) => {
      const conf = CONFIDENCE_LABELS[st.confidence] || st.confidence;
      lines.push('');
      lines.push(`### ${st.name} (\`${st.timestamp}\`)`);
      lines.push(`- **التصنيف:** ${st.category}`);
      lines.push(`- **مستوى الثقة:** ${conf}`);
      if (st.description) lines.push(`- **الوصف:** ${st.description}`);
      if (st.evidenceQuote) {
        lines.push('');
        lines.push(`> «${st.evidenceQuote}»`);
      }
    });
  }

  if (o.includeNotes && safe.supervisorNotes) {
    lines.push('');
    lines.push('## ملاحظات المشرف / المعلم');
    lines.push('');
    lines.push(`> ${safe.supervisorNotes}`);
  }

  if (o.includeTranscript && safe.segments.length > 0) {
    lines.push('');
    lines.push('## النص المفرّغ الكامل');
    safe.segments.forEach((seg) => {
      const meta = [`\`${seg.startTime} - ${seg.endTime}\``];
      if (seg.sectionTitle) meta.push(seg.sectionTitle);
      if (seg.speaker) meta.push(`— ${seg.speaker}`);
      lines.push('');
      lines.push(`### ${meta.join(' ')}`);
      lines.push(seg.arabicText);
      if (o.includeOriginal && seg.hasOriginalDifference && seg.originalText) {
        lines.push('');
        lines.push(`> **Original:** ${seg.originalText}`);
      }
    });
  }

  return lines.join('\n').trim();
}

/**
 * Exports SubRip (`.srt`) subtitles with `HH:MM:SS,mmm` timestamps.
 */
export function buildLessonSrt(lesson, opts = {}) {
  const o = resolveOpts(opts);
  const safe = normalizeLesson(lesson);
  const segs = safe.segments;
  if (segs.length === 0) return '';

  const blocks = segs.map((seg, idx) => {
    const startSec = parseTimestampToSeconds(seg.startTime);
    let endSec = parseTimestampToSeconds(seg.endTime);
    if (endSec <= startSec) {
      const nextStart =
        idx + 1 < segs.length ? parseTimestampToSeconds(segs[idx + 1].startTime) : 0;
      endSec = nextStart > startSec ? nextStart : startSec + 5;
    }
    const text = resolveSegmentSubtitleText(seg, o);
    return (
      `${idx + 1}\n` +
      `${formatSubtitleTime(startSec, ',')} --> ${formatSubtitleTime(endSec, ',')}\n` +
      `${text}`
    );
  });

  return `${blocks.join('\n\n')}\n`;
}

/**
 * Exports WebVTT (`.vtt`) subtitles with `HH:MM:SS.mmm` timestamps.
 */
export function buildLessonVtt(lesson, opts = {}) {
  const o = resolveOpts(opts);
  const safe = normalizeLesson(lesson);
  const segs = safe.segments;
  const blocks = segs.map((seg, idx) => {
    const startSec = parseTimestampToSeconds(seg.startTime);
    let endSec = parseTimestampToSeconds(seg.endTime);
    if (endSec <= startSec) {
      const nextStart =
        idx + 1 < segs.length ? parseTimestampToSeconds(segs[idx + 1].startTime) : 0;
      endSec = nextStart > startSec ? nextStart : startSec + 5;
    }
    const text = resolveSegmentSubtitleText(seg, o);
    return (
      `${formatSubtitleTime(startSec, '.')} --> ${formatSubtitleTime(endSec, '.')}\n` +
      `${text}`
    );
  });

  if (blocks.length === 0) return 'WEBVTT\n';
  return `WEBVTT\n\n${blocks.join('\n\n')}\n`;
}

/**
 * Exports RFC-4180 CSV with UTF-8 BOM (`\uFEFF`) so Excel displays Arabic cleanly.
 * `kind`: `'vocabulary' | 'strategies' | 'transcript'`
 */
export function buildLessonCsv(lesson, kind = 'vocabulary') {
  const safe = normalizeLesson(lesson);
  const rows = [];

  if (kind === 'strategies') {
    rows.push(['الاستراتيجية', 'التصنيف', 'الطابع الزمني', 'مستوى الثقة', 'الوصف', 'اقتباس الدليل']);
    for (const st of safe.strategies) {
      rows.push([
        st.name,
        st.category,
        st.timestamp,
        CONFIDENCE_LABELS[st.confidence] || st.confidence,
        st.description,
        st.evidenceQuote,
      ]);
    }
  } else if (kind === 'transcript') {
    rows.push([
      'المعرّف',
      'وقت البداية',
      'وقت النهاية',
      'المتحدث',
      'القسم',
      'اللغة',
      'النص العربي',
      'النص الأصلي',
    ]);
    for (const seg of safe.segments) {
      rows.push([
        seg.id,
        seg.startTime,
        seg.endTime,
        seg.speaker,
        seg.sectionTitle,
        LANGUAGE_LABELS[seg.detectedLanguage] || seg.detectedLanguage,
        seg.arabicText,
        seg.originalText,
      ]);
    }
  } else {
    rows.push(['المصطلح', 'المعنى بالعربية', 'التعريف']);
    for (const term of safe.summary.keyTerms) {
      rows.push([term.term, term.arabicMeaning, term.definition]);
    }
  }

  const csvBody = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  return `\uFEFF${csvBody}\r\n`;
}

/**
 * Builds an XSS-safe printable Arabic RTL HTML report aligned with `css/print.css`
 * for `#print-mount` + `window.print()`.
 */
export function buildPrintableReportHtml(lesson, opts = {}) {
  const o = resolveOpts(opts);
  const safe = normalizeLesson(lesson);
  const cls = safe.classification;
  const sum = safe.summary;
  const sections = [];

  sections.push(`
    <header class="print-header">
      <div>
        <div class="print-brand">راصد الحصة — التقرير التربوي التفصيلي</div>
        <h1 class="print-title">${escapeHtml(safe.title)}</h1>
      </div>
      <div style="text-align: end; font-size: 9pt; color: #475569;">
        <div>${escapeHtml(formatDateAr(safe.createdAt) || safe.createdAt)}</div>
        <div>المدة: <span dir="ltr">${escapeHtml(formatDuration(safe.durationSeconds))}</span></div>
      </div>
    </header>
  `);

  sections.push(`
    <section class="print-meta-grid">
      <div class="print-meta-cell">
        <div class="print-meta-label">المادة الدراسية</div>
        <div class="print-meta-value">${escapeHtml(cls.subject || 'غير محدد')}</div>
      </div>
      <div class="print-meta-cell">
        <div class="print-meta-label">الصف الدراسي</div>
        <div class="print-meta-value">${escapeHtml(cls.grade || 'غير محدد')}</div>
      </div>
      <div class="print-meta-cell">
        <div class="print-meta-label">اللغة المكتشفة</div>
        <div class="print-meta-value">${escapeHtml(LANGUAGE_LABELS[safe.detectedLanguage] || safe.detectedLanguage)}</div>
      </div>
      <div class="print-meta-cell">
        <div class="print-meta-label">التقييم العام</div>
        <div class="print-meta-value" dir="ltr">${cls.overallRating == null ? "لم يُحتسب" : `${escapeHtml(cls.overallRating)} / 5`}</div>
      </div>
    </section>
  `);

  sections.push(`
    <section class="print-meta-grid">
      <div class="print-meta-cell">
        <div class="print-meta-label">المصدر</div>
        <div class="print-meta-value">${escapeHtml(SOURCE_TYPE_LABELS[safe.sourceType] || safe.sourceType)}</div>
      </div>
      <div class="print-meta-cell">
        <div class="print-meta-label">المقاطع المفرّغة</div>
        <div class="print-meta-value">${safe.segments.length}</div>
      </div>
      <div class="print-meta-cell">
        <div class="print-meta-label">الاستراتيجيات المرصودة</div>
        <div class="print-meta-value">${safe.strategies.length}</div>
      </div>
      <div class="print-meta-cell">
        <div class="print-meta-label">المصطلحات الأساسية</div>
        <div class="print-meta-value">${sum.keyTerms.length}</div>
      </div>
    </section>
  `);

  if (o.includeSummary) {
    const summaryParts = [];
    if (sum.executiveSummary) {
      summaryParts.push(`<div class="print-card"><p>${escapeHtml(sum.executiveSummary)}</p></div>`);
    }
    if (sum.keyPoints.length > 0) {
      summaryParts.push(`
        <div>
          <strong>أهم النقاط:</strong>
          <ul>${sum.keyPoints.map((pt) => `<li>${escapeHtml(pt)}</li>`).join('')}</ul>
        </div>
      `);
    }
    if (sum.keyTerms.length > 0) {
      summaryParts.push(`
        <table>
          <thead>
            <tr>
              <th>المصطلح</th>
              <th>المعنى بالعربية</th>
              <th>التعريف</th>
            </tr>
          </thead>
          <tbody>
            ${sum.keyTerms
              .map(
                (t) => `
              <tr>
                <td><strong>${escapeHtml(t.term)}</strong></td>
                <td>${escapeHtml(t.arabicMeaning)}</td>
                <td>${escapeHtml(t.definition)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      `);
    }
    if (sum.questionsAsked.length > 0) {
      summaryParts.push(`
        <div>
          <strong>الأسئلة المطروحة:</strong>
          <ul>${sum.questionsAsked.map((q) => `<li>${escapeHtml(q)}</li>`).join('')}</ul>
        </div>
      `);
    }
    if (sum.homeworkAndActions.length > 0) {
      summaryParts.push(`
        <div>
          <strong>الواجبات والمهام:</strong>
          <ul>
            ${sum.homeworkAndActions
              .map((hw, idx) => {
                const check = safe.checkedHomework.includes(idx) ? '☑' : '☐';
                return `<li>${check} ${escapeHtml(hw)}</li>`;
              })
              .join('')}
          </ul>
        </div>
      `);
    }
    if (summaryParts.length > 0) {
      sections.push(`
        <section class="print-section">
          <h2 class="print-section-title">الملخص المنظّم</h2>
          ${summaryParts.join('')}
        </section>
      `);
    }
  }

  if (o.includeClassification) {
    const clsParts = [];
    if (cls.topic) {
      clsParts.push(`<p><strong>الموضوع:</strong> ${escapeHtml(cls.topic)}</p>`);
    }
    if (cls.evaluationSummary) {
      clsParts.push(`<div class="print-card"><p>${escapeHtml(cls.evaluationSummary)}</p></div>`);
    }
    if (cls.objectives.length > 0) {
      clsParts.push(`
        <div>
          <strong>الأهداف التعليمية:</strong>
          <ul>
            ${cls.objectives
              .map((obj, idx) => {
                const check = safe.checkedObjectives.includes(idx) ? '☑' : '☐';
                return `<li>${check} ${escapeHtml(obj)}</li>`;
              })
              .join('')}
          </ul>
        </div>
      `);
    }
    if (cls.strengths.length > 0) {
      clsParts.push(`
        <div>
          <strong>نقاط القوة:</strong>
          <ul>${cls.strengths.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
        </div>
      `);
    }
    if (cls.improvements.length > 0) {
      clsParts.push(`
        <div>
          <strong>فرص التحسين:</strong>
          <ul>${cls.improvements.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
        </div>
      `);
    }
    if (clsParts.length > 0) {
      sections.push(`
        <section class="print-section">
          <h2 class="print-section-title">التصنيف والتقويم التربوي</h2>
          ${clsParts.join('')}
        </section>
      `);
    }
  }

  if (o.includeStrategies && safe.strategies.length > 0) {
    sections.push(`
      <section class="print-section">
        <h2 class="print-section-title">استراتيجيات التعلّم النشط المرصودة (${safe.strategies.length})</h2>
        ${safe.strategies
          .map(
            (st) => `
          <div class="print-strategy">
            <div>
              <strong>${escapeHtml(st.name)}</strong>
              — ${escapeHtml(st.category)}
              (<span dir="ltr">${escapeHtml(st.timestamp)}</span> | الثقة: ${escapeHtml(CONFIDENCE_LABELS[st.confidence] || st.confidence)})
            </div>
            ${st.description ? `<div>${escapeHtml(st.description)}</div>` : ''}
            ${st.evidenceQuote ? `<div class="print-quote">«${escapeHtml(st.evidenceQuote)}»</div>` : ''}
          </div>`
          )
          .join('')}
      </section>
    `);
  }

  if (o.includeNotes && safe.supervisorNotes) {
    sections.push(`
      <section class="print-section">
        <h2 class="print-section-title">ملاحظات المشرف / المعلم</h2>
        <div class="print-card"><p>${escapeHtml(safe.supervisorNotes)}</p></div>
      </section>
    `);
  }

  if (o.includeTranscript && safe.segments.length > 0) {
    sections.push(`
      <section class="print-section">
        <h2 class="print-section-title">النص المفرّغ الكامل (${safe.segments.length})</h2>
        ${safe.segments
          .map(
            (seg) => `
          <div class="print-segment">
            <div style="font-size: 9pt; color: #475569; margin-block-end: 3pt;">
              <strong dir="ltr">[${escapeHtml(seg.startTime)} - ${escapeHtml(seg.endTime)}]</strong>
              ${seg.sectionTitle ? ` · ${escapeHtml(seg.sectionTitle)}` : ''}
              ${seg.speaker ? ` · ${escapeHtml(seg.speaker)}` : ''}
            </div>
            <div>${escapeHtml(seg.arabicText)}</div>
            ${
              o.includeOriginal && seg.hasOriginalDifference && seg.originalText
                ? `<div class="print-original">${escapeHtml(seg.originalText)}</div>`
                : ''
            }
          </div>`
          )
          .join('')}
      </section>
    `);
  }

  sections.push(`
    <footer class="print-footer">
      صادر من تطبيق «راصد الحصة» — تحليل محلي آمن على الجهاز بدون خادم خلفي
    </footer>
  `);

  return `<article class="print-report" dir="rtl" lang="ar">${sections.join('\n')}</article>`;
}

/**
 * Triggers a browser download for text or binary content.
 */
export function downloadBlob(content, filename, mimeType = 'text/plain;charset=utf-8') {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const blob =
    content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || 'rased-export.txt';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch (_ignore) {
      // Ignore revoke error
    }
  }, 1500);
  return true;
}

/**
 * Copies text to clipboard with `<textarea>` fallback for restricted browser contexts.
 */
export async function copyTextToClipboard(text) {
  const value = String(text ?? '');
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch (_ignore) {
      // Fallback below
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.insetInlineStart = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return Boolean(ok);
  } catch (_ignore) {
    return false;
  }
}
