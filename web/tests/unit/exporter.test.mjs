import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildLessonJson,
  buildLessonText,
  buildLessonMarkdown,
  buildLessonSrt,
  buildLessonVtt,
  buildLessonCsv,
  buildPrintableReportHtml,
  sanitizeFilename,
} from '../../src/services/exporter.js';
import {
  validateMediaFile,
  detectCleanMimeType,
  stripMimeCodecs,
  isVideoMime,
  formatFileSize,
} from '../../src/services/mediaInfo.js';
import { normalizeLesson } from '../../src/models/schema.js';
import { highlightText } from '../../src/utils/dom.js';

function buildLargeSyntheticLesson() {
  const segments = Array.from({ length: 12 }, (_, idx) => {
    const n = idx + 1;
    const startMin = String(idx * 2).padStart(2, '0');
    const endMin = String(idx * 2 + 2).padStart(2, '0');
    return {
      id: `seg-${n}`,
      startTime: `${startMin}:00`,
      endTime: `${endMin}:00`,
      speaker: n % 2 === 0 ? 'طالب' : 'المعلم',
      sectionTitle: `القسم رقم ${n}`,
      detectedLanguage: 'mixed',
      arabicText: `محتوى المقطع العربي رقم ${n} مع اختبار العلامة المميزة SEG_AR_${n}.`,
      originalText: `Original English segment number ${n} marker SEG_EN_${n}.`,
    };
  });

  const keyTerms = Array.from({ length: 10 }, (_, idx) => {
    const n = idx + 1;
    return {
      term: `TERM_${n}`,
      arabicMeaning: `معنى المصطلح ${n}`,
      definition: `تعريف علمي كامل للمصطلح رقم ${n}, مع فاصلة "واقتباس".`,
    };
  });

  const strategies = Array.from({ length: 6 }, (_, idx) => {
    const n = idx + 1;
    return {
      name: `استراتيجية_${n}`,
      category: n % 2 === 0 ? 'التقويم التكويني' : 'التعلّم التعاوني',
      description: `وصف الاستراتيجية رقم ${n}.`,
      evidenceQuote: `دليل نصي مقتبس رقم ${n}`,
      timestamp: `${String(idx * 3).padStart(2, '0')}:30`,
      confidence: n % 3 === 0 ? 'low' : n % 2 === 0 ? 'medium' : 'high',
    };
  });

  return normalizeLesson({
    id: 'large-export-lesson',
    title: 'حصة اختبار التصدير الشامل بدون أي اقتطاع',
    createdAt: '2026-12-30T10:00:00.000Z',
    durationSeconds: 1440,
    sourceType: 'audioFile',
    detectedLanguage: 'mixed',
    tags: ['شامل', 'تصدير'],
    supervisorNotes: 'ملاحظة مشرف كاملة للاختبار.',
    checkedHomework: [0],
    checkedObjectives: [1],
    classification: {
      subject: 'العلوم',
      grade: 'الصف العاشر',
      topic: 'الطاقة المتجددة',
      detectedLanguage: 'mixed',
      objectives: ['هدف 1', 'هدف 2', 'هدف 3'],
      overallRating: 4.9,
      evaluationSummary: 'ملخص تقييم كامل.',
      strengths: ['نقطة قوة 1'],
      improvements: ['فرصة تحسين 1'],
    },
    summary: {
      executiveSummary: 'ملخص تنفيذي شامل.',
      keyPoints: ['نقطة رئيسية 1', 'نقطة رئيسية 2'],
      keyTerms,
      questionsAsked: ['سؤال صفي 1'],
      homeworkAndActions: ['واجب منزلي 1', 'واجب منزلي 2'],
    },
    segments,
    strategies,
  });
}

describe('Non-truncated exports across ALL formats', () => {
  const lesson = buildLargeSyntheticLesson();

  it('JSON export preserves 100% of 12 segments, 10 keyTerms, 6 strategies, and zero apiKey', () => {
    const withSecret = { ...lesson, apiKey: 'must-not-leak' };
    const jsonStr = buildLessonJson(withSecret);
    assert.equal(jsonStr.includes('must-not-leak'), false);
    assert.equal(jsonStr.includes('"apiKey"'), false);

    const parsed = JSON.parse(jsonStr);
    assert.equal(parsed.segments.length, 12);
    assert.equal(parsed.summary.keyTerms.length, 10);
    assert.equal(parsed.strategies.length, 6);
    assert.equal(parsed.isSample, false);
    assert.equal(parsed.originalFileName, parsed.mediaFileName);
    assert.ok(parsed.rawTranscript.includes('SEG_EN_1'));
    for (let i = 1; i <= 12; i += 1) {
      assert.ok(jsonStr.includes(`SEG_AR_${i}`));
      assert.ok(jsonStr.includes(`SEG_EN_${i}`));
    }
    for (let i = 1; i <= 10; i += 1) {
      assert.ok(jsonStr.includes(`TERM_${i}`));
    }

    const arOnlyParsed = JSON.parse(buildLessonJson(lesson, { includeOriginal: false }));
    assert.ok(arOnlyParsed.rawTranscript.includes('SEG_AR_1'));
    assert.equal(arOnlyParsed.rawTranscript.includes('SEG_EN_1'), false);
  });

  it('TXT and Markdown exports contain ALL 12 segments, 10 vocab terms, and 6 strategies', () => {
    const txt = buildLessonText(lesson);
    const md = buildLessonMarkdown(lesson);

    for (const out of [txt, md]) {
      for (let i = 1; i <= 12; i += 1) {
        assert.ok(out.includes(`SEG_AR_${i}`), `Missing segment ${i}`);
        assert.ok(out.includes(`SEG_EN_${i}`), `Missing original segment ${i}`);
      }
      for (let i = 1; i <= 10; i += 1) {
        assert.ok(out.includes(`TERM_${i}`), `Missing term ${i}`);
      }
      for (let i = 1; i <= 6; i += 1) {
        assert.ok(out.includes(`استراتيجية_${i}`), `Missing strategy ${i}`);
      }
    }
    // Check Markdown checkbox states
    assert.ok(md.includes('- [x] واجب منزلي 1'));
    assert.ok(md.includes('- [ ] واجب منزلي 2'));
    assert.ok(md.includes('- [x] هدف 2'));
  });

  it('respects selective section checkboxes', () => {
    const txt = buildLessonText(lesson, {
      includeOriginal: false,
      includeSummary: false,
      includeClassification: false,
      includeStrategies: false,
      includeNotes: false,
      includeTranscript: true,
    });
    assert.ok(txt.includes('SEG_AR_1'));
    assert.equal(txt.includes('SEG_EN_1'), false);
    assert.equal(txt.includes('TERM_1'), false);
    assert.equal(txt.includes('استراتيجية_1'), false);
    assert.equal(txt.includes('ملاحظة مشرف'), false);
  });

  it('SRT and VTT format timestamps accurately and include all 12 cues', () => {
    const srt = buildLessonSrt(lesson, { subtitleLang: 'ar' });
    const vtt = buildLessonVtt(lesson, { subtitleLang: 'en' });

    assert.ok(srt.includes('00:00:00,000 --> 00:02:00,000'));
    assert.ok(srt.includes('00:22:00,000 --> 00:24:00,000'));
    assert.equal(srt.includes('SEG_EN_1'), false);

    assert.ok(vtt.startsWith('WEBVTT\n\n'));
    assert.ok(vtt.includes('00:00:00.000 --> 00:02:00.000'));
    assert.ok(vtt.includes('00:22:00.000 --> 00:24:00.000'));
    assert.equal(vtt.includes('SEG_AR_1'), false);

    for (let i = 1; i <= 12; i += 1) {
      assert.ok(srt.includes(`SEG_AR_${i}`));
      assert.ok(vtt.includes(`SEG_EN_${i}`));
    }
  });

  it('CSV exports include UTF-8 BOM, RFC-4180 quoting, and all rows', () => {
    const vocabCsv = buildLessonCsv(lesson, 'vocabulary');
    assert.ok(vocabCsv.startsWith('\uFEFF'));
    assert.ok(vocabCsv.includes('""واقتباس""'));
    for (let i = 1; i <= 10; i += 1) {
      assert.ok(vocabCsv.includes(`TERM_${i}`));
    }

    const stratCsv = buildLessonCsv(lesson, 'strategies');
    assert.ok(stratCsv.startsWith('\uFEFF'));
    for (let i = 1; i <= 6; i += 1) {
      assert.ok(stratCsv.includes(`استراتيجية_${i}`));
    }

    const transCsv = buildLessonCsv(lesson, 'transcript');
    assert.ok(transCsv.startsWith('\uFEFF'));
    for (let i = 1; i <= 12; i += 1) {
      assert.ok(transCsv.includes(`SEG_AR_${i}`));
    }
  });

  it('buildPrintableReportHtml escapes XSS payloads and includes 100% of segments/vocab', () => {
    const xssLesson = {
      ...lesson,
      title: '<script>alert("xss")</script>',
      supervisorNotes: '<img src=x onerror="evil()">',
      summary: {
        ...lesson.summary,
        keyTerms: [
          ...lesson.summary.keyTerms,
          { term: '<b>term</b>', arabicMeaning: 'معنى', definition: 'وصف' },
        ],
      },
    };
    const html = buildPrintableReportHtml(xssLesson);
    assert.equal(html.includes('<script>'), false);
    assert.equal(html.includes('<img src=x'), false);
    assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
    assert.ok(html.includes('&lt;img src=x onerror=&quot;evil()&quot;&gt;'));
    assert.ok(html.includes('dir="rtl"'));
    for (let i = 1; i <= 12; i += 1) {
      assert.ok(html.includes(`SEG_AR_${i}`));
    }
    for (let i = 1; i <= 10; i += 1) {
      assert.ok(html.includes(`TERM_${i}`));
    }
  });

  it('sanitizeFilename preserves Arabic/Latin and strips unsafe characters', () => {
    assert.equal(sanitizeFilename('حصة العلوم: التمثيل الضوئي / 2026'), 'حصة-العلوم-التمثيل-الضوئي-2026');
    assert.equal(sanitizeFilename('***'), 'lesson-report');
  });
});

describe('mediaInfo validation & MIME detection', () => {
  it('strips codec parameters and normalizes audio/video MIME aliases', () => {
    assert.equal(stripMimeCodecs('audio/webm;codecs=opus'), 'audio/webm');
    assert.equal(stripMimeCodecs('video/webm;codecs=vp9,opus'), 'video/webm');
    assert.equal(stripMimeCodecs('audio/x-m4a'), 'audio/m4a');
    assert.equal(stripMimeCodecs('audio/webm\r\nX-Injected: 1'), 'audio/webm');
    assert.equal(stripMimeCodecs('audio/webm\nX-Injected: 1'), 'audio/webm');
    assert.equal(isVideoMime('video/mp4'), true);
    assert.equal(isVideoMime('audio/webm;codecs=opus'), false);
  });

  it('distinguishes audio-only .webm vs video .webm accurately', () => {
    assert.equal(
      detectCleanMimeType({ name: 'voice.webm', type: 'audio/webm;codecs=opus' }),
      'audio/webm'
    );
    assert.equal(
      detectCleanMimeType({ name: 'camera.webm', type: 'video/webm;codecs=vp8,opus' }),
      'video/webm'
    );
    assert.equal(
      detectCleanMimeType({ name: 'clip.webm', type: '' }, { type: 'video/webm' }),
      'video/webm'
    );
  });

  it('validates supported extensions, rejects empty, unsupported, and >2GB files', () => {
    assert.equal(validateMediaFile({ name: 'a.mp3', size: 1024, type: 'audio/mp3' }).ok, true);
    assert.equal(
      validateMediaFile({ name: 'b.mp4', size: 2048, type: 'video/mp4' }).isVideo,
      true
    );
    assert.equal(validateMediaFile({ name: 'malware.exe', size: 512, type: '' }).ok, false);
    assert.equal(validateMediaFile({ name: 'doc.pdf', size: 512, type: 'application/pdf' }).ok, false);
    assert.equal(validateMediaFile({ name: 'notes.txt', size: 512, type: 'text/plain' }).ok, false);
    assert.equal(validateMediaFile({ name: 'empty.mp3', size: 0, type: 'audio/mp3' }).ok, false);
    assert.equal(
      validateMediaFile({ name: 'huge.mp4', size: 3 * 1024 * 1024 * 1024, type: 'video/mp4' }).ok,
      false
    );
    assert.equal(formatFileSize(0), '0 بايت');
    assert.equal(formatFileSize(2048), '2.0 ك.ب');
  });
});

describe('CSV formula injection neutralization (all 3 CSV kinds)', () => {
  it('neutralizes =, +, -, @, tab, and CR triggers across vocabulary, strategies, and transcript CSVs while leaving plain numbers intact', () => {
    const formulaLesson = normalizeLesson({
      id: 'csv-formula-lesson',
      title: 'Formula safety test',
      summary: {
        keyTerms: [
          { term: "=cmd|'/C calc'!A0", arabicMeaning: '+1+1', definition: '-1+1' },
          { term: '@SUM(A1)', arabicMeaning: '\t=foo', definition: '\r@bar' },
          { term: '-42', arabicMeaning: '3.14', definition: '+7' },
        ],
      },
      strategies: [
        {
          name: "=cmd|'/C calc'!A0",
          category: '+1+1',
          timestamp: '00:10',
          confidence: 'high',
          description: '-1+1',
          evidenceQuote: '@SUM(A1)',
        },
        {
          name: '\t=foo',
          category: '\r@bar',
          timestamp: '00:20',
          confidence: 'medium',
          description: '-15.5',
          evidenceQuote: '+9',
        },
      ],
      segments: [
        {
          id: 'seg-1',
          startTime: '00:00',
          endTime: '00:10',
          speaker: '@SUM(A1)',
          sectionTitle: '+1+1',
          detectedLanguage: 'ar',
          arabicText: "=cmd|'/C calc'!A0",
          originalText: '-1+1',
        },
        {
          id: 'seg-2',
          startTime: '00:10',
          endTime: '00:20',
          speaker: '\t=foo',
          sectionTitle: '\r@bar',
          detectedLanguage: 'ar',
          arabicText: '-100',
          originalText: '+25.5',
        },
      ],
    });

    const vocabCsv = buildLessonCsv(formulaLesson, 'vocabulary');
    const stratCsv = buildLessonCsv(formulaLesson, 'strategies');
    const transCsv = buildLessonCsv(formulaLesson, 'transcript');

    for (const [label, csv] of [
      ['vocabulary', vocabCsv],
      ['strategies', stratCsv],
      ['transcript', transCsv],
    ]) {
      assert.ok(csv.includes("'=cmd|'/C calc'!A0"), `${label}: =cmd must be apostrophe-prefixed`);
      assert.ok(csv.includes("'+1+1"), `${label}: +1+1 must be apostrophe-prefixed`);
      assert.ok(csv.includes("'-1+1"), `${label}: -1+1 must be apostrophe-prefixed`);
      assert.ok(csv.includes("'@SUM(A1)"), `${label}: @SUM must be apostrophe-prefixed`);
      assert.ok(csv.includes("'=foo"), `${label}: tab-prefixed formula must be apostrophe-prefixed`);
      assert.ok(csv.includes("'@bar"), `${label}: CR-prefixed formula must be apostrophe-prefixed`);
      assert.equal(csv.includes(',=cmd|'), false, `${label}: raw =cmd must not appear`);
      assert.equal(csv.includes(',+1+1'), false, `${label}: raw +1+1 must not appear`);
      assert.equal(csv.includes(',-1+1'), false, `${label}: raw -1+1 must not appear`);
      assert.equal(csv.includes(',@SUM(A1)'), false, `${label}: raw @SUM must not appear`);
    }

    // Plain numeric literals remain unprefixed
    assert.ok(vocabCsv.includes('\r\n-42,3.14,+7\r\n'));
    assert.ok(stratCsv.includes(',-15.5,+9\r\n'));
    assert.ok(transCsv.includes(',-100,+25.5\r\n'));
  });
});

describe('highlightText HTML entity preservation & XSS safety', () => {
  it('escapes raw slices independently so searching "amp" inside "A & B" preserves &amp;', () => {
    assert.equal(highlightText('A & B', 'amp'), 'A &amp; B');
    assert.equal(
      highlightText('<script>alert(1)</script> foo', '<script>'),
      '<mark class="search-hit">&lt;script&gt;</mark>alert(1)&lt;/script&gt; foo'
    );
    assert.equal(
      highlightText('A & B lamp', 'amp'),
      'A &amp; B l<mark class="search-hit">amp</mark>'
    );
  });
});

