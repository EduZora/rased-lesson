/**
 * «راصد الحصة» — Media & Text Import + Analysis Pipeline View
 * Supports real audio/video drag-and-drop, `.webm` audio-vs-video probing,
 * pasted transcript text, CORS-safe Gemini analysis with AbortController cancel,
 * and an explicit zero-key demo analysis sandbox.
 */

import {
  computeLanguageBreakdown,
  formatDuration,
  normalizeLesson,
} from '../models/schema.js';
import {
  ANALYSIS_MODEL,
  TRANSCRIBE_MODEL,
  analyzeMedia,
  analyzeTranscriptText,
} from '../services/geminiClient.js';
import {
  formatFileSize,
  inspectMediaMetadata,
  isVideoMime,
  validateMediaFile,
} from '../services/mediaInfo.js';
import { escapeHtml, icon } from '../utils/dom.js';

let activeSession = null;

function createUniqueId(prefix = 'lesson') {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function detectTextLanguage(text) {
  const sample = String(text || '');
  const arCount = (sample.match(/[\u0600-\u06FF]/g) || []).length;
  const enCount = (sample.match(/[A-Za-z]/g) || []).length;
  if (arCount === 0 && enCount > 0) return 'en';
  if (enCount === 0) return 'ar';
  const ratio = arCount / Math.max(1, arCount + enCount);
  if (ratio > 0.78) return 'ar';
  if (ratio < 0.22) return 'en';
  return 'mixed';
}

function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function extractDemoEnglishTerms(text) {
  const stopWords = new Set([
    'that', 'this', 'with', 'from', 'they', 'them', 'then', 'when', 'what',
    'where', 'which', 'their', 'there', 'about', 'into', 'your', 'will',
    'have', 'been', 'were', 'also', 'more', 'some', 'such', 'only', 'just',
    'like', 'very', 'than', 'each', 'many', 'most', 'make', 'made', 'well',
    'today', 'lesson', 'class', 'students', 'teacher', 'please', 'should',
    'would', 'could', 'after', 'before', 'using', 'because',
  ]);
  const words = String(text || '').match(/[A-Za-z]{4,}/g) || [];
  const seen = new Set();
  const picked = [];
  for (const w of words) {
    const key = w.toLowerCase();
    if (stopWords.has(key) || seen.has(key)) continue;
    seen.add(key);
    picked.push(w);
    if (picked.length >= 4) break;
  }
  return picked;
}

function buildDemoArabicTranslation(chunk) {
  const glossary = [
    ['welcome to today\'s lesson', 'أهلًا بكم في درس اليوم'],
    ['good morning everyone', 'صباح الخير جميعًا'],
    ['photosynthesis', 'التمثيل الضوئي'],
    ['chloroplast', 'البلاستيدة الخضراء'],
    ['chlorophyll', 'الكلوروفيل'],
    ['voltage', 'الجهد الكهربائي'],
    ['current', 'شدة التيار'],
    ['resistance', 'المقاومة الكهربائية'],
    ['circuit', 'الدائرة الكهربائية'],
    ['energy', 'الطاقة'],
    ['glucose', 'الجلوكوز'],
    ['oxygen', 'الأكسجين'],
    ['carbon dioxide', 'ثاني أكسيد الكربون'],
    ['water', 'الماء'],
    ['light', 'الضوء'],
    ['plant', 'النبات'],
    ['cell', 'الخلية'],
    ['student', 'الطالب'],
    ['students', 'الطلاب'],
    ['teacher', 'المعلم'],
    ['homework', 'الواجب المنزلي'],
    ['question', 'سؤال'],
    ['discuss', 'ناقش'],
    ['think', 'فكّر'],
    ['group', 'مجموعة'],
    ['example', 'مثال'],
  ];

  const foundTerms = [];
  const lower = String(chunk || '').toLowerCase();
  for (const [en, ar] of glossary) {
    if (lower.includes(en) && !foundTerms.some((t) => t.ar === ar)) {
      foundTerms.push({ en, ar });
    }
  }

  const keyTokens = foundTerms.length > 0
    ? foundTerms.slice(0, 4).map((t) => `${t.ar} (${t.en})`).join('، ')
    : extractDemoEnglishTerms(chunk).join('، ');

  if (keyTokens) {
    return `[ترجمة تجريبية] يتناول هذا المقطع شرح الأفكار الأساسية المرتبطة بـ: ${keyTokens}. أضف مفتاح Gemini API في الإعدادات للحصول على ترجمة عربية دقيقة وكاملة للنص الأصلي المعروض أدناه.`;
  }
  return '[ترجمة تجريبية] مقطع تعليمي باللغة الإنجليزية — فعّل مفتاح Gemini API في الإعدادات للحصول على الترجمة العربية الفصحى الكاملة مع إبقاء النص الأصلي أدناه.';
}

function buildDemoLesson({
  titleHint,
  subjectHint,
  mode,
  tab,
  pastedText,
  selectedMedia,
  translateToArabic = true,
}) {
  const nowIso = new Date().toISOString();
  const isText = tab === 'text';
  const isVideo = !isText && Boolean(selectedMedia?.isVideo);
  const sourceType = isText
    ? 'pastedText'
    : selectedMedia?.sourceType === 'recording'
      ? 'recording'
      : isVideo
        ? 'videoFile'
        : 'audioFile';

  const durationSeconds = isText
    ? Math.max(120, Math.round((String(pastedText || '').split(/\s+/).filter(Boolean).length / 130) * 60))
    : Math.max(180, selectedMedia?.durationSeconds || 540);

  const cleanText = String(pastedText || '').trim();
  const rawTitle = String(titleHint || '').trim();
  const rawSubject = String(subjectHint || '').trim();

  const resolvedSubject = rawSubject || (isVideo ? 'العلوم' : 'الفيزياء والعلوم');
  const resolvedTitle =
    rawTitle ||
    (isText && cleanText
      ? `تحليل نص: ${cleanText.split(/\s+/).slice(0, 6).join(' ')}`
      : selectedMedia?.fileName
        ? selectedMedia.fileName.replace(/\.[^.]+$/, '')
        : 'حصة تجريبية — قانون أوم واستراتيجيات التعلّم النشط');

  let segments;
  if (isText && cleanText) {
    const paragraphs = cleanText
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
    const chunks = paragraphs.length > 0 ? paragraphs.slice(0, 8) : [cleanText];
    const segStep = Math.max(30, Math.floor(durationSeconds / chunks.length));
    segments = chunks.map((chunk, idx) => {
      const lang = detectTextLanguage(chunk);
      const shouldTranslatePreview =
        translateToArabic !== false && (lang === 'en' || lang === 'mixed');
      const arabicPreview = shouldTranslatePreview
        ? buildDemoArabicTranslation(chunk)
        : chunk;
      return {
        id: `demo-seg-${idx + 1}`,
        startTime: formatDuration(idx * segStep),
        endTime: formatDuration(Math.min(durationSeconds, (idx + 1) * segStep)),
        speaker: idx % 3 === 1 ? 'طالب' : 'المعلم',
        sectionTitle:
          idx === 0
            ? 'التمهيد وبداية النص'
            : idx === chunks.length - 1
              ? 'الخاتمة والتقويم'
              : `المحور ${idx + 1}`,
        detectedLanguage: lang,
        arabicText: arabicPreview,
        originalText: chunk,
        hasOriginalDifference: shouldTranslatePreview && arabicPreview !== chunk,
      };
    });
  } else {
    segments = [
      {
        id: 'demo-seg-1',
        startTime: '00:00',
        endTime: '02:30',
        speaker: 'المعلم',
        sectionTitle: 'التهيئة وإثارة الدافعية',
        detectedLanguage: 'mixed',
        arabicText:
          'أهلًا بكم في درس اليوم. قبل أن نكتب القانون على السبورة، تخيّلوا مصباحًا كهربائيًا متصلًا ببطارية: ماذا سيحدث لإضاءته إذا أضفنا مقاومة أكبر في الدائرة؟ فكّروا فرديًا لدقيقة ثم ناقشوا زميلكم المجاور.',
        originalText:
          "Welcome to today's lesson. Before we write the law on the board, imagine a light bulb connected to a battery: what happens to its brightness if we add a larger resistor to the circuit? Think individually for a minute then discuss with your neighbor.",
        hasOriginalDifference: true,
      },
      {
        id: 'demo-seg-2',
        startTime: '02:30',
        endTime: '05:45',
        speaker: 'المعلم',
        sectionTitle: 'شرح قانون أوم (Ohm’s Law)',
        detectedLanguage: 'mixed',
        arabicText:
          'ممتاز! العلاقة بين الجهد الكهربائي (Voltage) وشدة التيار (Current) والمقاومة (Resistance) تُعرَف بقانون أوم: V = I × R. عندما تثبت المقاومة فإن زيادة الجهد تزيد التيار طرديًا.',
        originalText:
          "Excellent! The relationship between voltage, current, and resistance is known as Ohm's Law: V = I * R. When resistance stays constant, increasing voltage increases current proportionally.",
        hasOriginalDifference: true,
      },
      {
        id: 'demo-seg-3',
        startTime: '05:45',
        endTime: formatDuration(durationSeconds),
        speaker: 'المعلم',
        sectionTitle: 'التطبيق والغلق بتذكرة خروج',
        detectedLanguage: 'ar',
        arabicText:
          'الآن في مجموعات ثنائية احسبوا شدة التيار في دائرة جهدها 12 فولت ومقاومتها 4 أوم. وفي الختام اكتبوا على تذكرة الخروج مثالًا واحدًا لتطبيق قانون أوم في حياتكم اليومية.',
        originalText:
          'الآن في مجموعات ثنائية احسبوا شدة التيار في دائرة جهدها 12 فولت ومقاومتها 4 أوم. وفي الختام اكتبوا على تذكرة الخروج مثالًا واحدًا لتطبيق قانون أوم في حياتكم اليومية.',
        hasOriginalDifference: false,
      },
    ];
  }

  const detectedLang = isText && cleanText ? detectTextLanguage(cleanText) : 'mixed';
  const breakdown = computeLanguageBreakdown(segments);
  const firstEvidence = segments[0]?.arabicText?.slice(0, 120) || '';
  const lastEvidence = segments[segments.length - 1]?.arabicText?.slice(0, 120) || firstEvidence;

  const extractedEnglishTerms =
    isText && cleanText && (detectedLang === 'en' || detectedLang === 'mixed')
      ? extractDemoEnglishTerms(cleanText).map((word) => ({
          term: word,
          arabicMeaning: `مصطلح من النص (${word})`,
          definition: 'مستخرج تلقائيًا في الوضع التجريبي؛ أضف مفتاح Gemini API للحصول على التعريف والترجمة الدقيقة.',
        }))
      : [];

  const demoKeyTerms =
    extractedEnglishTerms.length > 0
      ? extractedEnglishTerms
      : [
          {
            term: 'Voltage',
            arabicMeaning: 'الجهد الكهربائي',
            definition: 'فرق الطاقة الكهربائية لكل وحدة شحنة بين نقطتين في الدائرة.',
          },
          {
            term: 'Current',
            arabicMeaning: 'شدة التيار',
            definition: 'معدل تدفق الشحنات الكهربائية خلال موصل في الثانية الواحدة.',
          },
          {
            term: 'Resistance',
            arabicMeaning: 'المقاومة الكهربائية',
            definition: 'ممانعة الموصل لمرور التيار الكهربائي وتُقاس بوحدة الأوم.',
          },
        ];

  return normalizeLesson({
    id: createUniqueId('demo'),
    title: resolvedTitle,
    createdAt: nowIso,
    updatedAt: nowIso,
    durationSeconds,
    sourceType,
    mediaId: null,
    mediaMimeType: selectedMedia?.mimeType || null,
    mediaFileName: selectedMedia?.fileName || null,
    mediaFileSize: selectedMedia?.blob?.size ?? null,
    transcriptionMode: mode,
    detectedLanguage: detectedLang,
    languageBreakdown: breakdown,
    tags: ['تحليل تجريبي', resolvedSubject],
    supervisorNotes: '',
    checkedHomework: [],
    checkedObjectives: [],
    classification: {
      subject: resolvedSubject,
      grade: 'الصف التاسع',
      topic: resolvedTitle,
      detectedLanguage: detectedLang,
      objectives: [
        'استيعاب المفاهيم الأساسية الواردة في الدرس وربطها بأمثلة حياتية.',
        'توظيف التعلّم التعاوني لحل مسألة تطبيقية بخطوات واضحة.',
        'التحقق من الفهم الفردي عبر سؤال غلق وتذكرة خروج.',
      ],
      overallRating: 4.5,
      evaluationSummary:
        'تقرير تجريبي (تم إنشاؤه محليًا دون استدعاء Gemini API) يوضح بنية التحليل الكاملة لموقع «راصد الحصة» بما في ذلك الملخص والمصطلحات واستراتيجيات التعلّم النشط.',
      strengths: [
        'تهيئة تفاعلية تربط المعرفة السابقة بموقف حياتي واقعي.',
        'تنظيم المفاهيم الأساسية وتدعيمها بمصطلحات واضحة.',
      ],
      improvements: [
        'إدراج مفتاح Gemini API في صفحة الإعدادات للحصول على تحليل حقيقي متعمّق للنص أو التسجيل الفعلي.',
      ],
    },
    summary: {
      executiveSummary: isText && cleanText
        ? `تم إنشاء هذا الملخص في الوضع التجريبي اعتمادًا على النص المدخل الذي يضم نحو ${cleanText.split(/\s+/).filter(Boolean).length} كلمة. للحصول على تحليل ذكي كامل للفقرات والمصطلحات، أضف مفتاح Gemini API في الإعدادات.`
        : 'تناولت الحصة التجريبية شرح قانون أوم والعلاقة بين الجهد والتيار والمقاومة، مع تفعيل النقاش الثنائي والتطبيق الحسابي المباشر وبطاقة خروج تقويمية.',
      keyPoints: [
        'بدأ الدرس بسؤال تمهيدي يحفّز التفكير الفردي والمناقشة مع الزميل.',
        'رُبطت المفاهيم النظرية بمعادلة تطبيقية وتدريب جماعي سريع.',
        'اختُتم الدرس بتذكرة خروج لرصد استيعاب الطلبة الفردي.',
      ],
      keyTerms: demoKeyTerms,
      questionsAsked: [
        'ماذا سيحدث لإضاءة المصباح إذا أضفنا مقاومة أكبر في الدائرة؟',
        'كم تبلغ شدة التيار في دائرة جهدها 12 فولت ومقاومتها 4 أوم؟',
      ],
      homeworkAndActions: [
        'حل مسألتين تطبيقيتين على قانون أوم في دفتر التدريبات.',
        'تدوين مثال من المنزل يوضح العلاقة بين الجهد والمقاومة.',
      ],
    },
    segments,
    strategies: [
      {
        name: 'فكّر-زاوج-شارك',
        category: 'التعلّم التعاوني',
        description: 'إتاحة وقت للتفكير الفردي ومناقشة الفكرة مع الزميل قبل المشاركة الصفية.',
        evidenceQuote: firstEvidence,
        timestamp: segments[0]?.startTime || '00:00',
        confidence: 'high',
      },
      {
        name: 'تذكرة الخروج',
        category: 'التقويم التكويني',
        description: 'قياس الفهم الفردي في ختام الحصة عبر سؤال أو مثال تطبيقي مختصر.',
        evidenceQuote: lastEvidence,
        timestamp: segments[segments.length - 1]?.startTime || '00:00',
        confidence: 'medium',
      },
    ],
  });
}

export function unmountImportView() {
  if (!activeSession) return;
  const session = activeSession;
  activeSession = null;
  session.mounted = false;

  if (session.abortController) {
    try {
      session.abortController.abort();
    } catch (_ignore) {
      // Ignore abort errors
    }
    session.abortController = null;
  }

  if (session.previewUrl) {
    try {
      URL.revokeObjectURL(session.previewUrl);
    } catch (_ignore) {
      // Ignore revoke errors
    }
    session.previewUrl = '';
  }
}

export function renderImportView(container, app) {
  unmountImportView();

  const state = app.getState();
  const settings = state.settings || {};

  const session = {
    mounted: true,
    tab: 'file', // 'file' | 'text'
    mode: settings.transcriptionMode === 'verbatim' ? 'verbatim' : 'smart',
    translateToArabic: settings.translateToArabic !== false,
    titleHint: '',
    subjectHint: '',
    pastedText: '',
    selectedMedia: null, // { blob, fileName, mimeType, durationSeconds, isVideo, sourceType }
    previewUrl: '',
    isAnalyzing: false,
    abortController: null,
    progressLabel: '',
    progressPct: 0,
    errorMessage: '',
    errorNeedsKey: false,
  };

  activeSession = session;

  // Consume pending recording passed from recordView.js
  if (typeof app.consumePendingImport === 'function') {
    const pending = app.consumePendingImport();
    if (pending && pending.blob) {
      const cleanMime = pending.cleanMimeType || pending.mimeType || pending.blob.type || 'audio/webm';
      session.tab = 'file';
      session.selectedMedia = {
        blob: pending.blob,
        fileName: pending.fileName || 'recording.webm',
        mimeType: cleanMime,
        durationSeconds: Math.max(0, Math.round(Number(pending.durationSeconds) || 0)),
        isVideo: isVideoMime(cleanMime),
        sourceType: pending.sourceType || 'recording',
        isDemo: Boolean(pending.isDemo),
      };
      if (pending.mode === 'verbatim' || pending.mode === 'smart') {
        session.mode = pending.mode;
      }
      if (pending.titleHint) session.titleHint = pending.titleHint;
      if (pending.subjectHint) session.subjectHint = pending.subjectHint;
      if (pending.draftCaption && !session.pastedText) {
        session.pastedText = pending.draftCaption;
      }
    }
  }

  container.innerHTML = `
    <div class="view-container">
      <div class="hero-banner">
        <div class="hero-content">
          <div class="hero-eyebrow">${icon('upload', 15)}<span>استيراد الوسائط والتحليل الذكي</span></div>
          <h1 class="hero-title">ارفع صوتًا أو فيديو أو الصق نص الحصة</h1>
          <p class="hero-subtitle">
            تحليل تربوي شامل باللغة العربية عبر واجهة Gemini الآمنة للمتصفح مع دعم كامل للغة الإنجليزية والخلط اللغوي.
          </p>
        </div>
        <div class="hero-actions">
          <button type="button" class="btn btn-outline" data-action="go-record">
            ${icon('mic', 18)}
            <span>تسجيل مباشر</span>
          </button>
        </div>
      </div>

      <div id="import-error-slot"></div>

      <div class="detail-split">
        <!-- Main Import Panel -->
        <section class="card stack" aria-label="إدخال مصدر الحصة">
          <div class="segmented-control" role="tablist" aria-label="نوع مصدر الحصة" style="width:100%;">
            <button
              type="button"
              role="tab"
              id="import-tab-file"
              data-testid="import-tab-file"
              class="segmented-btn ${session.tab === 'file' ? 'is-active' : ''}"
              aria-selected="${session.tab === 'file' ? 'true' : 'false'}"
              aria-controls="import-panel-file"
              style="flex:1;"
            >
              ${icon('upload', 16)}
              <span>ملف صوت أو فيديو</span>
            </button>
            <button
              type="button"
              role="tab"
              id="import-tab-text"
              data-testid="import-tab-text"
              class="segmented-btn ${session.tab === 'text' ? 'is-active' : ''}"
              aria-selected="${session.tab === 'text' ? 'true' : 'false'}"
              aria-controls="import-panel-text"
              style="flex:1;"
            >
              ${icon('file-text', 16)}
              <span>لصق نص جاهز</span>
            </button>
          </div>

          <!-- File Panel -->
          <div id="import-panel-file" role="tabpanel" aria-labelledby="import-tab-file" class="stack ${session.tab === 'file' ? '' : 'hidden'}">
            <label
              class="dropzone"
              data-testid="import-dropzone"
              id="import-dropzone"
              for="import-file-input"
            >
              <input
                type="file"
                id="import-file-input"
                data-testid="import-file-input"
                class="sr-only"
                accept="audio/*,video/*,.mp3,.m4a,.wav,.aac,.ogg,.flac,.opus,.webm,.mp4,.mov,.m4v,.avi,.3gp"
              />
              <span class="dropzone-icon">${icon('upload', 26)}</span>
              <div class="stack-sm" style="align-items:center;">
                <strong style="font-size:1.02rem;">اسحب الملف وأفلته هنا أو انقر للاختيار</strong>
                <span class="field-hint">
                  الصيغ المدعومة: MP3, M4A, WAV, AAC, OGG, FLAC, OPUS, WebM, MP4, MOV, M4V, AVI, 3GP
                </span>
              </div>
            </label>

            <div id="import-file-preview"></div>
          </div>

          <!-- Text Panel -->
          <div id="import-panel-text" role="tabpanel" aria-labelledby="import-tab-text" class="stack ${session.tab === 'text' ? '' : 'hidden'}">
            <div class="field">
              <div class="row-between">
                <label class="field-label" for="import-text-area">الصق تفريغ الحصة النصي</label>
                <span id="import-text-count" class="field-hint tabular-nums">0 كلمة</span>
              </div>
              <textarea
                id="import-text-area"
                data-testid="import-text-area"
                class="textarea"
                style="min-height: 220px;"
                placeholder="الصق هنا نص الحصة باللغة العربية أو الإنجليزية أو كليهما معًا..."
              >${escapeHtml(session.pastedText)}</textarea>
              <span class="field-hint">سيتم تقسيم النص زمنيًا، وترجمة المقاطع الإنجليزية إن فعّلت الترجمة، واستخراج الملخص والاستراتيجيات.</span>
            </div>
          </div>

          <!-- Progress Card -->
          <div
            id="import-progress-card"
            data-testid="analysis-progress"
            class="progress-card hidden"
            role="status"
            aria-live="polite"
          >
            <div class="row-between">
              <div class="row">
                ${icon('sparkles', 18, 'text-primary')}
                <strong id="import-progress-label">جارٍ التجهيز…</strong>
              </div>
              <span id="import-progress-pct" class="badge badge-info tabular-nums">0%</span>
            </div>
            <div class="progress-track">
              <div id="import-progress-fill" class="progress-fill" style="width:0%;"></div>
            </div>
            <div class="row-between">
              <span class="field-hint">يمكنك إلغاء التحليل في أي لحظة دون التأثير على مكتبتك المحلية.</span>
              <button
                type="button"
                class="btn btn-danger-soft btn-sm"
                data-testid="import-cancel-btn"
                id="import-cancel-btn"
              >
                ${icon('x', 15)}
                <span>إلغاء التحليل</span>
              </button>
            </div>
          </div>

          <!-- Primary Actions -->
          <div class="row-wrap" style="padding-top: 0.25rem;">
            <button
              type="button"
              class="btn btn-primary btn-lg"
              data-testid="import-analyze-btn"
              id="import-analyze-btn"
            >
              ${icon('sparkles', 18)}
              <span>تحليل الحصة الآن</span>
            </button>

            <button
              type="button"
              class="btn btn-secondary btn-lg"
              data-testid="import-demo-btn"
              id="import-demo-btn"
            >
              ${icon('play', 17)}
              <span>تشغيل تحليل تجريبي (بدون مفتاح)</span>
            </button>
          </div>
        </section>

        <!-- Metadata & Pipeline Inspector Sidebar -->
        <aside class="card stack" aria-label="بيانات الحصة ومسار التحليل">
          <h2 class="section-title">${icon('layers', 18)}<span>بيانات إضافية ومسار المعالجة</span></h2>

          <div class="field">
            <label class="field-label" for="import-title">عنوان الحصة (اختياري)</label>
            <input
              type="text"
              id="import-title"
              data-testid="import-title"
              class="input"
              value="${escapeHtml(session.titleHint)}"
              placeholder="يُستخرج تلقائيًا إن تُرك فارغًا"
              autocomplete="off"
            />
          </div>

          <div class="field">
            <label class="field-label" for="import-subject">المادة الدراسية (اختياري)</label>
            <input
              type="text"
              id="import-subject"
              data-testid="import-subject"
              class="input"
              value="${escapeHtml(session.subjectHint)}"
              placeholder="مثال: العلوم، اللغة العربية، الرياضيات"
              autocomplete="off"
            />
          </div>

          <div id="import-mode-field" class="field">
            <span class="field-label">نمط التفريغ الصوتي</span>
            <div class="segmented-control" role="group" aria-label="نمط التفريغ الصوتي">
              <button
                type="button"
                class="segmented-btn ${session.mode === 'smart' ? 'is-active' : ''}"
                id="import-mode-smart"
                aria-pressed="${session.mode === 'smart' ? 'true' : 'false'}"
              >
                <span>ذكي ومنظّم</span>
              </button>
              <button
                type="button"
                class="segmented-btn ${session.mode === 'verbatim' ? 'is-active' : ''}"
                id="import-mode-verbatim"
                aria-pressed="${session.mode === 'verbatim' ? 'true' : 'false'}"
              >
                <span>حرفي كامل</span>
              </button>
            </div>
          </div>

          <div id="import-video-mode-note" class="alert-banner alert-info hidden" style="padding:0.8rem;">
            ${icon('video', 18)}
            <span style="font-size:0.82rem;">
              يُحلَّل الفيديو مباشرةً عبر <strong>${escapeHtml(ANALYSIS_MODEL)}</strong> للاستفادة من الصورة والصوت معًا، لذا لا يُستخدم خيار التفريغ الصوتي المنفصل.
            </span>
          </div>

          <div class="settings-row" style="border-top: 1px solid var(--border); padding-top: 0.85rem;">
            <label class="switch" for="import-translate-toggle">
              <input
                type="checkbox"
                id="import-translate-toggle"
                ${session.translateToArabic ? 'checked' : ''}
              />
              <span class="switch-track"><span class="switch-thumb"></span></span>
              <span class="field-label" style="font-weight:500;">ترجمة المقاطع الإنجليزية للعربية</span>
            </label>
          </div>

          <!-- Accurate Pipeline Preview -->
          <div class="card card-muted card-compact stack-sm" id="import-pipeline-card" aria-label="معاينة مسار التحليل"></div>

          ${!String(settings.apiKey || '').trim() ? `
            <div class="alert-banner alert-warning" style="padding:0.85rem;">
              ${icon('key', 18)}
              <div class="stack-sm" style="gap:4px;">
                <strong style="font-size:0.85rem;">لم يُحفظ مفتاح Gemini API بعد</strong>
                <span style="font-size:0.8rem;">
                  يمكنك تجربة زر «تشغيل تحليل تجريبي» الآن أو
                  <button type="button" class="btn-ghost" data-action="go-settings" style="border:0; padding:0; text-decoration:underline; color:var(--warning-ink); font-weight:700;">إضافة المفتاح من الإعدادات</button>.
                </span>
              </div>
            </div>
          ` : ''}
        </aside>
      </div>
    </div>
  `;

  const errorSlot = container.querySelector('#import-error-slot');
  const tabFileBtn = container.querySelector('#import-tab-file');
  const tabTextBtn = container.querySelector('#import-tab-text');
  const panelFile = container.querySelector('#import-panel-file');
  const panelText = container.querySelector('#import-panel-text');
  const dropzone = container.querySelector('#import-dropzone');
  const fileInput = container.querySelector('#import-file-input');
  const filePreview = container.querySelector('#import-file-preview');
  const textArea = container.querySelector('#import-text-area');
  const textCount = container.querySelector('#import-text-count');
  const titleInput = container.querySelector('#import-title');
  const subjectInput = container.querySelector('#import-subject');
  const modeField = container.querySelector('#import-mode-field');
  const modeSmartBtn = container.querySelector('#import-mode-smart');
  const modeVerbatimBtn = container.querySelector('#import-mode-verbatim');
  const videoModeNote = container.querySelector('#import-video-mode-note');
  const translateToggle = container.querySelector('#import-translate-toggle');
  const pipelineCard = container.querySelector('#import-pipeline-card');
  const progressCard = container.querySelector('#import-progress-card');
  const progressLabel = container.querySelector('#import-progress-label');
  const progressPct = container.querySelector('#import-progress-pct');
  const progressFill = container.querySelector('#import-progress-fill');
  const cancelBtn = container.querySelector('#import-cancel-btn');
  const analyzeBtn = container.querySelector('#import-analyze-btn');
  const demoBtn = container.querySelector('#import-demo-btn');

  function revokePreviewUrl() {
    if (session.previewUrl) {
      try {
        URL.revokeObjectURL(session.previewUrl);
      } catch (_ignore) {
        // Ignore
      }
      session.previewUrl = '';
    }
  }

  function renderError(message, { needsKey = false, allowRetry = false } = {}) {
    session.errorMessage = message || '';
    session.errorNeedsKey = needsKey;
    if (!errorSlot) return;
    if (!message) {
      errorSlot.innerHTML = '';
      return;
    }

    errorSlot.innerHTML = `
      <div class="alert-banner alert-error" role="alert">
        ${icon('alert', 20)}
        <div class="stack-sm" style="flex:1;">
          <strong>تعذّر إتمام التحليل</strong>
          <span>${escapeHtml(message)}</span>
          <div class="row-wrap" style="margin-top:4px;">
            ${needsKey ? `
              <button type="button" class="btn btn-outline btn-sm" id="import-err-settings">
                ${icon('key', 15)}
                <span>الذهاب إلى الإعدادات</span>
              </button>
            ` : ''}
            ${allowRetry ? `
              <button type="button" class="btn btn-primary btn-sm" id="import-err-retry">
                ${icon('refresh', 15)}
                <span>إعادة المحاولة</span>
              </button>
            ` : ''}
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" id="import-err-dismiss" aria-label="إغلاق التنبيه">
          ${icon('x', 16)}
        </button>
      </div>
    `;

    errorSlot.querySelector('#import-err-settings')?.addEventListener('click', () => {
      app.navigate('settings');
    });
    errorSlot.querySelector('#import-err-retry')?.addEventListener('click', () => {
      runRealAnalysis();
    });
    errorSlot.querySelector('#import-err-dismiss')?.addEventListener('click', () => {
      renderError('');
    });
  }

  function updateWordCount() {
    if (!textCount) return;
    const words = String(session.pastedText || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    textCount.textContent = `${words} كلمة`;
  }

  function updatePipelinePreview() {
    if (!pipelineCard) return;
    const isText = session.tab === 'text';
    const isVideo = !isText && Boolean(session.selectedMedia?.isVideo);

    // Toggle smart/verbatim mode selector visibility accurately
    if (modeField) modeField.classList.toggle('hidden', isVideo || isText);
    if (videoModeNote) videoModeNote.classList.toggle('hidden', !isVideo);

    if (isVideo) {
      pipelineCard.innerHTML = `
        <span class="field-label">مسار معالجة الفيديو (مباشر)</span>
        <div class="row-wrap" style="gap:6px;">
          <span class="badge badge-info">1. رفع الملف</span>
          <span class="text-subtle">←</span>
          <span class="badge badge-lang-ar">2. ${escapeHtml(ANALYSIS_MODEL)}</span>
        </div>
        <span class="field-hint">
          يُرسل الفيديو مباشرةً إلى <span class="ltr">${escapeHtml(ANALYSIS_MODEL)}</span> مع <span class="ltr">processing: "auto"</span> لتحليل الصوت والمشهد البصري معًا دون تمرير منفصل.
        </span>
      `;
    } else if (isText) {
      pipelineCard.innerHTML = `
        <span class="field-label">مسار معالجة النص (مباشر)</span>
        <div class="row-wrap" style="gap:6px;">
          <span class="badge badge-lang-ar">${escapeHtml(ANALYSIS_MODEL)}</span>
        </div>
        <span class="field-hint">
          يُرسل النص المفرّغ مباشرةً للترجمة والتلخيص والتصنيف ورصد الاستراتيجيات عبر المسار <code dir="ltr" class="ltr tabular-nums">v1/interactions</code>
        </span>
      `;
    } else {
      pipelineCard.innerHTML = `
        <span class="field-label">مسار معالجة الصوت (مرحلتان)</span>
        <div class="row-wrap" style="gap:6px;">
          <span class="badge badge-lang-en">1. ${escapeHtml(TRANSCRIBE_MODEL)}</span>
          <span class="text-subtle">←</span>
          <span class="badge badge-lang-ar">2. ${escapeHtml(ANALYSIS_MODEL)}</span>
        </div>
        <span class="field-hint">
          المرحلة الأولى للتفريغ الصوتي الدقيق (<span class="ltr">v1beta</span>)، والمرحلة الثانية للتحليل التربوي والملخص والاستراتيجيات (<span class="ltr">v1</span>).
        </span>
      `;
    }
  }

  function renderFilePreview() {
    if (!filePreview) return;
    const media = session.selectedMedia;
    if (!media) {
      revokePreviewUrl();
      filePreview.innerHTML = '';
      updatePipelinePreview();
      return;
    }

    revokePreviewUrl();
    session.previewUrl = URL.createObjectURL(media.blob);

    const mediaTag = media.isVideo
      ? `<video controls preload="metadata" src="${escapeHtml(session.previewUrl)}" style="width:100%; max-height:260px; border-radius:var(--radius-md); background:#000;"></video>`
      : `<audio controls preload="metadata" src="${escapeHtml(session.previewUrl)}" style="width:100%;"></audio>`;

    const typeBadge = media.isVideo
      ? `<span class="badge badge-info">${icon('video', 13)}<span>فيديو</span></span>`
      : media.sourceType === 'recording'
        ? `<span class="badge badge-success">${icon('mic', 13)}<span>تسجيل مباشر</span></span>`
        : `<span class="badge badge-lang-ar">${icon('music', 13)}<span>صوت</span></span>`;

    filePreview.innerHTML = `
      <div class="card card-muted card-compact stack-sm">
        <div class="row-between">
          <div class="row" style="min-width:0;">
            ${typeBadge}
            <strong class="truncate" style="font-size:0.9rem;">${escapeHtml(media.fileName)}</strong>
          </div>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" id="import-clear-file" aria-label="إزالة الملف">
            ${icon('x', 16)}
          </button>
        </div>
        <div class="row-wrap field-hint tabular-nums">
          <span>النوع: <span class="ltr">${escapeHtml(media.mimeType)}</span></span>
          <span>•</span>
          <span>الحجم: ${escapeHtml(formatFileSize(media.blob.size))}</span>
          ${media.durationSeconds > 0 ? `<span>•</span><span>المدة: ${escapeHtml(formatDuration(media.durationSeconds))}</span>` : ''}
          ${media.isDemo ? '<span class="badge badge-mode-demo">تسجيل محاكى</span>' : ''}
        </div>
        ${mediaTag}
      </div>
    `;

    filePreview.querySelector('#import-clear-file')?.addEventListener('click', () => {
      session.selectedMedia = null;
      if (fileInput) fileInput.value = '';
      renderFilePreview();
    });

    updatePipelinePreview();
  }

  function setTab(nextTab) {
    session.tab = nextTab === 'text' ? 'text' : 'file';
    const isFile = session.tab === 'file';
    tabFileBtn?.classList.toggle('is-active', isFile);
    tabFileBtn?.setAttribute('aria-selected', isFile ? 'true' : 'false');
    tabFileBtn?.setAttribute('tabindex', isFile ? '0' : '-1');
    tabTextBtn?.classList.toggle('is-active', !isFile);
    tabTextBtn?.setAttribute('aria-selected', !isFile ? 'true' : 'false');
    tabTextBtn?.setAttribute('tabindex', !isFile ? '0' : '-1');
    panelFile?.classList.toggle('hidden', !isFile);
    panelText?.classList.toggle('hidden', isFile);
    renderError('');
    updatePipelinePreview();
  }

  function setMode(nextMode) {
    session.mode = nextMode === 'verbatim' ? 'verbatim' : 'smart';
    const isSmart = session.mode === 'smart';
    modeSmartBtn?.classList.toggle('is-active', isSmart);
    modeSmartBtn?.setAttribute('aria-pressed', isSmart ? 'true' : 'false');
    modeVerbatimBtn?.classList.toggle('is-active', !isSmart);
    modeVerbatimBtn?.setAttribute('aria-pressed', !isSmart ? 'true' : 'false');
  }

  function setAnalyzing(active, label = '', ratio = 0) {
    session.isAnalyzing = active;
    if (progressCard) progressCard.classList.toggle('hidden', !active);
    if (analyzeBtn) analyzeBtn.disabled = active;
    if (demoBtn) demoBtn.disabled = active;
    if (cancelBtn) cancelBtn.disabled = !active;
    if (active) {
      updateProgress(label || 'جارٍ التجهيز…', ratio);
    }
  }

  function updateProgress(label, ratio) {
    const pct = Math.max(0, Math.min(100, Math.round((Number(ratio) || 0) * 100)));
    session.progressLabel = label;
    session.progressPct = pct;
    if (progressLabel) progressLabel.textContent = label;
    if (progressPct) progressPct.textContent = `${pct}%`;
    if (progressFill) progressFill.style.width = `${pct}%`;
  }

  async function handleSelectedFile(file) {
    if (!file) return;
    renderError('');
    const check = validateMediaFile(file);
    if (!check.ok) {
      session.selectedMedia = null;
      if (fileInput) fileInput.value = '';
      renderFilePreview();
      renderError(check.error);
      return;
    }

    // Show immediate preview metadata while probing duration/frame dimensions
    session.selectedMedia = {
      blob: file,
      fileName: file.name || 'lesson-media',
      mimeType: check.mimeType,
      durationSeconds: 0,
      isVideo: check.isVideo,
      sourceType: check.isVideo ? 'videoFile' : 'audioFile',
      isDemo: false,
    };
    renderFilePreview();

    const meta = await inspectMediaMetadata(file, { fallbackMime: check.mimeType });
    if (!session.mounted || session.selectedMedia?.blob !== file) return;

    session.selectedMedia = {
      ...session.selectedMedia,
      durationSeconds: meta.durationSeconds,
      mimeType: meta.mimeType || check.mimeType,
      isVideo: meta.isVideo,
      sourceType: meta.isVideo ? 'videoFile' : 'audioFile',
    };
    renderFilePreview();
  }

  async function persistLessonWithOptionalMedia(lesson, media) {
    let savedMediaId = null;
    if (media?.blob) {
      savedMediaId = createUniqueId('media');
      await app.saveMediaBlob(savedMediaId, media.blob, {
        fileName: media.fileName,
        mimeType: media.mimeType,
        size: media.blob.size,
        durationSeconds: media.durationSeconds,
        lessonId: lesson.id,
      });
    }

    const finalLesson = normalizeLesson({
      ...lesson,
      mediaId: savedMediaId,
      mediaMimeType: media?.mimeType || lesson.mediaMimeType || null,
      mediaFileName: media?.fileName || lesson.mediaFileName || null,
      mediaFileSize: media?.blob?.size ?? lesson.mediaFileSize ?? null,
    });

    try {
      await app.upsertLesson(finalLesson);
    } catch (err) {
      if (savedMediaId) {
        await app.deleteMediaBlob(savedMediaId);
      }
      throw err;
    }

    if (typeof app.refreshStorageEstimate === 'function') {
      app.refreshStorageEstimate();
    }
    return finalLesson;
  }

  function syncFormInputs() {
    if (textArea) session.pastedText = textArea.value;
    if (titleInput) session.titleHint = titleInput.value;
    if (subjectInput) session.subjectHint = subjectInput.value;
  }

  async function runRealAnalysis() {
    if (session.isAnalyzing) return;
    syncFormInputs();
    renderError('');

    const currentSettings = app.getState().settings || {};
    const apiKey = String(currentSettings.apiKey || '').trim();
    if (!apiKey) {
      renderError(
        'لا يوجد مفتاح Gemini API محفوظ. أدخل مفتاحك في صفحة الإعدادات أو جرّب «تشغيل تحليل تجريبي (بدون مفتاح)».',
        { needsKey: true }
      );
      return;
    }

    const isText = session.tab === 'text';
    if (isText) {
      const text = String(session.pastedText || '').trim();
      if (!text) {
        renderError('يرجى لصق نص الحصة أولًا قبل بدء التحليل.');
        textArea?.focus();
        return;
      }
    } else if (!session.selectedMedia?.blob) {
      renderError('يرجى اختيار ملف صوتي أو مرئي (أو الانتقال لتبويب لصق النص) قبل بدء التحليل.');
      return;
    }

    const controller = new AbortController();
    session.abortController = controller;
    setAnalyzing(true, 'جارٍ الاتصال بـ Gemini…', 0.08);

    try {
      let lesson;
      if (isText) {
        lesson = await analyzeTranscriptText({
          apiKey,
          text: session.pastedText.trim(),
          translateToArabic: session.translateToArabic,
          customVocabulary: currentSettings.customVocabulary || [],
          titleHint: session.titleHint.trim(),
          subjectHint: session.subjectHint.trim(),
          signal: controller.signal,
          onProgress: (msg, ratio) => {
            if (session.mounted) updateProgress(msg, ratio);
          },
        });
      } else {
        const media = session.selectedMedia;
        lesson = await analyzeMedia({
          apiKey,
          blob: media.blob,
          fileName: media.fileName,
          mimeType: media.mimeType,
          durationSeconds: media.durationSeconds,
          mode: session.mode,
          translateToArabic: session.translateToArabic,
          customVocabulary: currentSettings.customVocabulary || [],
          titleHint: session.titleHint.trim(),
          subjectHint: session.subjectHint.trim(),
          sourceType: media.sourceType,
          signal: controller.signal,
          onProgress: (msg, ratio) => {
            if (session.mounted) updateProgress(msg, ratio);
          },
        });
      }

      if (!session.mounted) return;
      updateProgress('جارٍ حفظ الحصة محليًا…', 0.98);
      const saved = await persistLessonWithOptionalMedia(
        lesson,
        isText ? null : session.selectedMedia
      );

      if (!session.mounted) return;
      setAnalyzing(false);
      session.abortController = null;
      app.showToast('اكتمل تحليل الحصة وحفظها بنجاح.', 'success');
      app.navigate('detail', { id: saved.id });
    } catch (err) {
      if (!session.mounted) return;
      setAnalyzing(false);
      session.abortController = null;
      if (err?.code === 'aborted' || err?.name === 'AbortError') {
        app.showToast('تم إلغاء عملية التحليل.', 'info');
        return;
      }
      const needsKey =
        err?.code === 'missing_api_key' ||
        err?.code === 'unauthorized' ||
        err?.statusCode === 401;
      renderError(
        err?.message || 'حدث خطأ أثناء تحليل الحصة عبر Gemini API.',
        { needsKey, allowRetry: !needsKey }
      );
    }
  }

  async function runDemoAnalysis() {
    if (session.isAnalyzing) return;
    syncFormInputs();
    renderError('');

    const controller = new AbortController();
    session.abortController = controller;
    setAnalyzing(true, 'جارٍ تحضير البيانات للتحليل التجريبي…', 0.18);

    try {
      await abortableSleep(320, controller.signal);
      if (!session.mounted) return;
      updateProgress(
        session.tab === 'file' && session.selectedMedia?.isVideo
          ? `جارٍ محاكاة تحليل الفيديو عبر ${ANALYSIS_MODEL}…`
          : 'جارٍ محاكاة التفريغ واستخراج الملخص…',
        0.58
      );
      await abortableSleep(380, controller.signal);
      if (!session.mounted) return;
      updateProgress('جارٍ رصد استراتيجيات التعلّم النشط…', 0.88);
      await abortableSleep(300, controller.signal);
      if (!session.mounted) return;

      const demoLesson = buildDemoLesson({
        titleHint: session.titleHint,
        subjectHint: session.subjectHint,
        mode: session.mode,
        tab: session.tab,
        pastedText: session.pastedText,
        selectedMedia: session.selectedMedia,
        translateToArabic: session.translateToArabic,
      });

      const saved = await persistLessonWithOptionalMedia(
        demoLesson,
        session.tab === 'file' ? session.selectedMedia : null
      );

      if (!session.mounted) return;
      setAnalyzing(false);
      session.abortController = null;
      app.showToast('تم إنشاء التقرير التجريبي وحفظه محليًا.', 'success');
      app.navigate('detail', { id: saved.id });
    } catch (err) {
      if (!session.mounted) return;
      setAnalyzing(false);
      session.abortController = null;
      if (err?.name === 'AbortError') {
        app.showToast('تم إلغاء التحليل التجريبي.', 'info');
      } else {
        renderError(err?.message || 'تعذّر حفظ الحصة التجريبية.');
      }
    }
  }

  // Event bindings
  container.querySelector('[data-action="go-record"]')?.addEventListener('click', () => {
    app.navigate('record');
  });
  container.querySelector('[data-action="go-settings"]')?.addEventListener('click', () => {
    app.navigate('settings');
  });

  const handleTabKeyDown = (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      if (event.key === 'Home') setTab('file');
      else if (event.key === 'End') setTab('text');
      else setTab(session.tab === 'file' ? 'text' : 'file');
      const focusTarget = session.tab === 'file' ? tabFileBtn : tabTextBtn;
      focusTarget?.focus();
    }
  };

  tabFileBtn?.addEventListener('click', () => setTab('file'));
  tabTextBtn?.addEventListener('click', () => setTab('text'));
  tabFileBtn?.addEventListener('keydown', handleTabKeyDown);
  tabTextBtn?.addEventListener('keydown', handleTabKeyDown);

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) handleSelectedFile(file);
  });

  if (dropzone) {
    let dragDepth = 0;
    const prevent = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    dropzone.addEventListener('dragenter', (e) => {
      prevent(e);
      dragDepth += 1;
      dropzone.classList.add('is-dragover');
    });
    dropzone.addEventListener('dragover', (e) => {
      prevent(e);
      dropzone.classList.add('is-dragover');
    });
    dropzone.addEventListener('dragleave', (e) => {
      prevent(e);
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropzone.classList.remove('is-dragover');
    });
    dropzone.addEventListener('drop', (e) => {
      prevent(e);
      dragDepth = 0;
      dropzone.classList.remove('is-dragover');
      const droppedFile = e.dataTransfer?.files?.[0];
      if (droppedFile) handleSelectedFile(droppedFile);
    });
  }

  textArea?.addEventListener('input', () => {
    session.pastedText = textArea.value;
    updateWordCount();
  });

  titleInput?.addEventListener('input', () => {
    session.titleHint = titleInput.value;
  });
  subjectInput?.addEventListener('input', () => {
    session.subjectHint = subjectInput.value;
  });

  modeSmartBtn?.addEventListener('click', () => setMode('smart'));
  modeVerbatimBtn?.addEventListener('click', () => setMode('verbatim'));

  translateToggle?.addEventListener('change', () => {
    session.translateToArabic = Boolean(translateToggle.checked);
  });

  cancelBtn?.addEventListener('click', () => {
    if (session.abortController) {
      session.abortController.abort();
    }
  });

  analyzeBtn?.addEventListener('click', () => runRealAnalysis());
  demoBtn?.addEventListener('click', () => runDemoAnalysis());

  // Initial render sync
  updateWordCount();
  renderFilePreview();
  updatePipelinePreview();
}
