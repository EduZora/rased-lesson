/**
 * «راصد الحصة» — Media & Text Import + Analysis Pipeline View
 * Supports real audio/video drag-and-drop, `.webm` audio-vs-video probing,
 * pasted transcripts, YouTube source links, provider-neutral assistant handoff,
 * and evidence-only local analysis when no external API key is available.
 */

import { formatDuration, normalizeLesson } from '../models/schema.js';
import { buildLocalTranscriptLesson } from '../services/localAnalysis.js';
import { EXTERNAL_ASSISTANTS, buildExternalAnalysisPrompt, normalizeExternalAnalysis } from '../services/providerBridge.js';
import { parseYouTubeUrl } from '../services/youtube.js';
import {
  ANALYSIS_MODEL,
  TRANSCRIBE_MODEL,
  analyzeMedia,
  transcribeMedia,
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

/** Waits briefly during local analysis and remains cancellable on view unmount. */
function abortableSleep(ms, signal) {
  if (signal?.aborted) {
    const error = new Error('تم إلغاء التحليل الأولي.');
    error.name = 'AbortError';
    return Promise.reject(error);
  }

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      const error = new Error('تم إلغاء التحليل الأولي.');
      error.name = 'AbortError';
      reject(error);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, Number(ms) || 0));
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createUniqueId(prefix = 'lesson') {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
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
    tab: 'file', // 'file' | 'text' | 'youtube'
    youtubeUrl: '',
    youtubeVideoId: '',
    mode: settings.transcriptionMode === 'verbatim' ? 'verbatim' : 'smart',
    translateToArabic: settings.translateToArabic !== false,
    titleHint: '',
    subjectHint: '',
    pastedText: '',
    annotatedTranscript: '',
    transcriptionNeedsReview: false,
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
        session.tab = 'text';
      }
    }
  }

  container.innerHTML = `
    <div class="view-container">
      <div class="hero-banner">
        <div class="hero-content">
          <div class="hero-eyebrow">${icon('upload', 15)}<span>استيراد الوسائط والتحليل الذكي</span></div>
          <h1 class="hero-title">ارفع ملفًا أو أضف رابط YouTube أو الصق نص الحصة</h1>
          <p class="hero-subtitle">
            ارفع ملف الحصة أو استخدم رابط فيديو، ثم اختر محرك التحليل. ويمكنك إنشاء تحليل أولي مجاني من التفريغ الفعلي دون أن يخترع التطبيق محتوى غير موجود.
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
            <button
              type="button"
              role="tab"
              id="import-tab-youtube"
              data-testid="import-tab-youtube"
              class="segmented-btn ${session.tab === 'youtube' ? 'is-active' : ''}"
              aria-selected="${session.tab === 'youtube' ? 'true' : 'false'}"
              aria-controls="import-panel-youtube"
              style="flex:1;"
            >
              ${icon('youtube', 16)}
              <span>YouTube</span>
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

          <!-- YouTube URL Panel -->
          <div id="import-panel-youtube" role="tabpanel" aria-labelledby="import-tab-youtube" class="stack ${session.tab === 'youtube' ? '' : 'hidden'}">
            <div class="field">
              <label class="field-label" for="import-youtube-url">رابط فيديو الحصة على YouTube</label>
              <input
                id="import-youtube-url"
                data-testid="import-youtube-url"
                class="input"
                type="url"
                dir="ltr"
                inputmode="url"
                autocomplete="url"
                placeholder="https://www.youtube.com/watch?v=..."
                value="${escapeHtml(session.youtubeUrl)}"
              />
              <span class="field-hint">يدعم روابط المشاهدة والروابط المختصرة و Shorts و Live.</span>
            </div>
            <div class="row-wrap">
              <button type="button" class="btn btn-primary" id="import-youtube-preview">
                ${icon('play-circle', 16)}
                <span>معاينة الفيديو</span>
              </button>
              <a class="btn btn-outline hidden" id="import-youtube-open" target="_blank" rel="noopener noreferrer">فتح الفيديو على YouTube</a>
            </div>
            <div id="import-youtube-player" class="stack-sm"></div>
            <div class="alert-banner alert-info">
              ${icon('info', 18)}
              <span>الرابط يعرض الفيديو ويحفظ مصدره في التقرير. لا نستخرج صوت أو ترجمة YouTube تلقائيًا في هذه النسخة؛ الصق التفريغ من الفيديو في تبويب «لصق نص جاهز» ثم اختر التحليل المجاني أو أحد المساعدات. لا نستخدم طرق سحب غير موثقة لمحتوى YouTube.</span>
            </div>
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
              ${session.transcriptionNeedsReview ? `
                <div class="alert-banner alert-warning" role="note">
                  ${icon('alert-triangle', 17)}
                  <span>اكتمل تفريغ الملف الصوتي، لكن النص قد يحتوي أخطاء في الكلمات والمصطلحات. صحّحه هنا؛ بعد ذلك اضغط «تحليل النص بعد المراجعة». لن يبدأ التحليل التربوي قبل اعتماد النص، وسيظل ملف الصوت الأصلي محفوظًا مع التقرير.</span>
                </div>
              ` : ''}
              ${session.selectedMedia?.sourceType === 'recording' && session.pastedText ? `
                <div class="alert-banner alert-warning" role="note">
                  ${icon('alert-triangle', 17)}
                  <span>هذا تفريغ أولي التقطه المتصفح أثناء التسجيل، وقد يخطئ في الكلمات أو المصطلحات. راجعه وصححه هنا قبل التحليل؛ ملف الصوت الأصلي محفوظ وسيظل مرتبطًا بالتقرير.</span>
                </div>
              ` : ''}
              <span class="field-hint">يُستخدم النص كما أدخلته؛ ويمكن للتحليل الأولي المجاني استخراج عبارات وأسئلة حرفية دون افتراض توقيتات أو نتائج غير موجودة.</span>
            </div>

            <section class="card card-muted stack-sm" aria-label="التحليل عبر مساعد خارجي">
              <div class="stack-sm">
                <h3 class="card-title">حلّل مجانًا عبر ChatGPT أو Gemini أو Claude</h3>
                <p class="field-hint">انسخ تعليمات التحليل الموحدة وافتح المساعد الذي تستخدمه. بعد أن يعيد JSON، الصقه هنا؛ وسيحوّل راصد الحصة النتيجة إلى بنيته الموحدة ويتحقق من أرقام البوصلة واقتباسات الدليل.</p>
                <p class="field-hint" style="color:var(--warning-ink);">تنبيه خصوصية: عند استخدام المساعد الخارجي سيُشارك نص الحصة معه مباشرةً من حسابك؛ احذف أسماء الطلبة وأي بيانات شخصية أو سرية قبل الإرسال.</p>
              </div>
              <div class="field">
                <label class="field-label" for="external-assistant-provider">اختر المساعد</label>
                <select id="external-assistant-provider" class="select">
                  <option value="chatgpt">ChatGPT</option>
                  <option value="gemini">Gemini</option>
                  <option value="claude">Claude</option>
                </select>
              </div>
              <div class="row-wrap">
                <button type="button" class="btn btn-secondary" id="external-assistant-open">
                  ${icon('external-link', 16)}
                  <span>نسخ الطلب وفتح المساعد</span>
                </button>
              </div>
              <textarea id="external-assistant-prompt" class="textarea hidden" readonly rows="8" aria-label="تعليمات التحليل الجاهزة للنسخ"></textarea>
              <div class="field">
                <label class="field-label" for="external-assistant-response">الصق نتيجة المساعد (JSON)</label>
                <textarea id="external-assistant-response" class="textarea" rows="7" dir="auto" placeholder="الصق هنا كائن JSON الذي أعاده ChatGPT أو Gemini أو Claude..."></textarea>
              </div>
              <div class="row-wrap">
                <button type="button" class="btn btn-primary" id="external-assistant-import">
                  ${icon('check-circle', 16)}
                  <span>اعتماد النتيجة في راصد الحصة</span>
                </button>
              </div>
              <div id="external-assistant-status" class="field-hint" role="status" aria-live="polite"></div>
            </section>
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
              <span>تحليل النص / تفريغ الصوت</span>
            </button>

            <button
              type="button"
              class="btn btn-secondary btn-lg"
              data-testid="import-demo-btn"
              id="import-demo-btn"
            >
              ${icon('play', 17)}
              <span>تحليل أولي مجاني من التفريغ</span>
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
                <strong style="font-size:0.85rem;">لا يلزم مفتاح لبدء التحليل من التفريغ</strong>
                <span style="font-size:0.8rem;">
                  استخدم التحليل المحلي الأولي أو لوحة ChatGPT / Gemini / Claude. المفتاح مطلوب فقط للتحليل المباشر عبر Gemini API؛ ويمكنك
                  <button type="button" class="btn-ghost" data-action="go-settings" style="border:0; padding:0; text-decoration:underline; color:var(--warning-ink); font-weight:700;">إضافته من الإعدادات</button>.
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
  const tabYouTubeBtn = container.querySelector('#import-tab-youtube');
  const panelFile = container.querySelector('#import-panel-file');
  const panelText = container.querySelector('#import-panel-text');
  const panelYouTube = container.querySelector('#import-panel-youtube');
  const youtubeInput = container.querySelector('#import-youtube-url');
  const youtubePreviewBtn = container.querySelector('#import-youtube-preview');
  const youtubePlayer = container.querySelector('#import-youtube-player');
  const youtubeOpenLink = container.querySelector('#import-youtube-open');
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
  const externalProvider = container.querySelector('#external-assistant-provider');
  const externalOpenBtn = container.querySelector('#external-assistant-open');
  const externalPrompt = container.querySelector('#external-assistant-prompt');
  const externalResponse = container.querySelector('#external-assistant-response');
  const externalImportBtn = container.querySelector('#external-assistant-import');
  const externalStatus = container.querySelector('#external-assistant-status');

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
    const isVideo = session.tab === 'file' && Boolean(session.selectedMedia?.isVideo);
    const isYouTube = session.tab === 'youtube';

    if (isYouTube) {
      if (modeField) modeField.classList.add('hidden');
      if (videoModeNote) videoModeNote.classList.add('hidden');
      pipelineCard.innerHTML = `
        <span class="field-label">مسار رابط YouTube</span>
        <div class="row-wrap"><span class="badge badge-info">1. معاينة الرابط</span><span class="text-subtle">←</span><span class="badge badge-lang-ar">2. إدخال التفريغ</span></div>
        <span class="field-hint">الصق نص الترجمة أو التفريغ في تبويب النص، ثم حلّله محليًا أو عبر ChatGPT أو Gemini أو Claude.</span>
      `;
      return;
    }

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
        <span class="field-label">مسار معالجة الصوت (مع مراجعة قبل التحليل)</span>
        <div class="row-wrap" style="gap:6px;">
          <span class="badge badge-lang-en">1. ${escapeHtml(TRANSCRIBE_MODEL)}</span>
          <span class="text-subtle">←</span>
          <span class="badge badge-info">2. مراجعة وتصحيح النص</span>
          <span class="text-subtle">←</span>
          <span class="badge badge-lang-ar">3. ${escapeHtml(ANALYSIS_MODEL)}</span>
        </div>
        <span class="field-hint">
          لا يصدر التقرير مباشرة بعد التفريغ: راجع الكلمات التي التقطها النموذج وصححها أولًا، ثم ابدأ التحليل من النص المعتمد. يُحذف الملف المؤقت بعد التفريغ ويظل الأصل محفوظًا محليًا.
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
    session.tab = ['file', 'text', 'youtube'].includes(nextTab) ? nextTab : 'file';
    const isFile = session.tab === 'file';
    const isText = session.tab === 'text';
    const isYouTube = session.tab === 'youtube';
    tabFileBtn?.classList.toggle('is-active', isFile);
    tabFileBtn?.setAttribute('aria-selected', isFile ? 'true' : 'false');
    tabFileBtn?.setAttribute('tabindex', isFile ? '0' : '-1');
    tabTextBtn?.classList.toggle('is-active', isText);
    tabTextBtn?.setAttribute('aria-selected', isText ? 'true' : 'false');
    tabTextBtn?.setAttribute('tabindex', isText ? '0' : '-1');
    tabYouTubeBtn?.classList.toggle('is-active', isYouTube);
    tabYouTubeBtn?.setAttribute('aria-selected', isYouTube ? 'true' : 'false');
    tabYouTubeBtn?.setAttribute('tabindex', isYouTube ? '0' : '-1');
    panelFile?.classList.toggle('hidden', !isFile);
    panelText?.classList.toggle('hidden', !isText);
    panelYouTube?.classList.toggle('hidden', !isYouTube);
    renderError('');
    updatePipelinePreview();
    updateAnalyzeButtonLabel();
  }

  function setMode(nextMode) {
    session.mode = nextMode === 'verbatim' ? 'verbatim' : 'smart';
    const isSmart = session.mode === 'smart';
    modeSmartBtn?.classList.toggle('is-active', isSmart);
    modeSmartBtn?.setAttribute('aria-pressed', isSmart ? 'true' : 'false');
    modeVerbatimBtn?.classList.toggle('is-active', !isSmart);
    modeVerbatimBtn?.setAttribute('aria-pressed', !isSmart ? 'true' : 'false');
  }

  function updateAnalyzeButtonLabel() {
    if (!analyzeBtn) return;
    const label = analyzeBtn.querySelector('span');
    if (!label) return;
    if (session.tab === 'file' && session.selectedMedia?.blob && !session.selectedMedia.isVideo) {
      label.textContent = 'تفريغ الصوت لمراجعته';
    } else if (session.tab === 'text' && session.selectedMedia?.blob && session.transcriptionNeedsReview) {
      label.textContent = 'تحليل النص بعد المراجعة';
    } else if (session.tab === 'text') {
      label.textContent = 'تحليل النص الآن';
    } else if (session.tab === 'file' && session.selectedMedia?.isVideo) {
      label.textContent = 'تحليل الفيديو الآن';
    } else {
      label.textContent = 'تحليل الحصة الآن';
    }
  }

  function setAnalyzing(active, label = '', ratio = 0) {
    session.isAnalyzing = active;
    if (progressCard) progressCard.classList.toggle('hidden', !active);
    if (analyzeBtn) analyzeBtn.disabled = active;
    if (demoBtn) demoBtn.disabled = active;
    if (cancelBtn) cancelBtn.disabled = !active;
    updateAnalyzeButtonLabel();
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
    session.youtubeUrl = '';
    session.youtubeVideoId = '';
    if (youtubeInput) youtubeInput.value = '';
    if (youtubePlayer) youtubePlayer.innerHTML = '';
    youtubeOpenLink?.classList.add('hidden');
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
    updateAnalyzeButtonLabel();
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
    if (youtubeInput && session.tab === 'youtube') {
      const parsed = parseYouTubeUrl(youtubeInput.value);
      session.youtubeUrl = parsed?.canonicalUrl || '';
      session.youtubeVideoId = parsed?.videoId || '';
    }
  }

  async function runRealAnalysis() {
    if (session.isAnalyzing) return;
    syncFormInputs();
    renderError('');

    if (session.tab === 'youtube') {
      renderError('رابط YouTube لا يرفع الصوت تلقائيًا إلى محرك التحليل. افتح تبويب «لصق نص جاهز»، والصق تفريغ الفيديو أولًا؛ سيظل الرابط محفوظًا كمصدر للحصة.');
      return;
    }

    const currentSettings = app.getState().settings || {};
    const apiKey = String(currentSettings.apiKey || '').trim();
    if (!apiKey) {
      renderError(
        'التحليل المباشر عبر Gemini يحتاج مفتاح API. يمكنك بدلًا من ذلك استخدام التحليل المحلي من التفريغ، أو نسخ الطلب إلى ChatGPT أو Gemini أو Claude من لوحة المساعد الخارجي.',
        { needsKey: false }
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
    setAnalyzing(true, 'جارٍ إرسال المصدر إلى محرك Gemini…', 0.08);

    try {
      let lesson;
      if (!isText && session.selectedMedia?.blob && !session.selectedMedia.isVideo) {
        const media = session.selectedMedia;
        const transcription = await transcribeMedia({
          apiKey,
          blob: media.blob,
          fileName: media.fileName,
          mimeType: media.mimeType,
          durationSeconds: media.durationSeconds,
          mode: session.mode,
          customVocabulary: currentSettings.customVocabulary || [],
          signal: controller.signal,
          onProgress: (msg, ratio) => {
            if (session.mounted) updateProgress(msg, ratio);
          },
        });
        if (!session.mounted) return;
        session.pastedText = transcription.rawTranscript;
        session.annotatedTranscript = transcription.annotatedTranscript;
        session.transcriptionNeedsReview = true;
        if (textArea) textArea.value = session.pastedText;
        updateWordCount();
        setAnalyzing(false);
        session.abortController = null;
        setTab('text');
        updateAnalyzeButtonLabel();
        app.showToast('اكتمل التفريغ فقط. راجع النص وصحح الأخطاء ثم ابدأ التحليل.', 'success');
        textArea?.focus();
        return;
      }

      if (isText) {
        lesson = await analyzeTranscriptText({
          apiKey,
          text: session.pastedText.trim(),
          timestampSource: session.annotatedTranscript,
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
      const sourceMedia = session.youtubeVideoId ? null : session.selectedMedia;
      lesson = normalizeLesson({
        ...lesson,
        sourceType: session.youtubeVideoId ? 'youtubeVideo' : (sourceMedia?.sourceType || lesson.sourceType),
        sourceUrl: session.youtubeUrl || lesson.sourceUrl || null,
        durationSeconds: sourceMedia?.durationSeconds || lesson.durationSeconds,
        mediaMimeType: sourceMedia?.mimeType || lesson.mediaMimeType,
        mediaFileName: sourceMedia?.fileName || lesson.mediaFileName,
        mediaFileSize: sourceMedia?.blob?.size ?? lesson.mediaFileSize,
      });
      const saved = await persistLessonWithOptionalMedia(lesson, sourceMedia);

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

    const isText = session.tab === 'text';
    const media = session.youtubeVideoId ? null : session.selectedMedia;
    const transcript = String(session.pastedText || '').trim();
    if (!transcript) {
      renderError(
        media
          ? 'لا يمكن للتطبيق تفريغ ملف الصوت/الفيديو محليًا بلا نموذج. لم نُنشئ نصًا بديلًا. الصق التفريغ الحقيقي أو استخدم خدمة تفريغ متاحة.'
          : 'الصق نص الحصة الفعلي أولًا حتى نبني تحليلًا أوليًا منه.'
      );
      if (isText) textArea?.focus();
      return;
    }

    const controller = new AbortController();
    session.abortController = controller;
    setAnalyzing(true, 'جارٍ تنظيم التفريغ واستخراج الشواهد الحرفية محليًا…', 0.2);

    try {
      await abortableSleep(40, controller.signal);
      if (!session.mounted) return;
      updateProgress('جارٍ استخراج الأسئلة والعبارات الصريحة من النص…', 0.55);
      const lesson = buildLocalTranscriptLesson({
        transcript,
        titleHint: session.titleHint,
        subjectHint: session.subjectHint,
        sourceType: session.youtubeVideoId ? 'youtubeVideo' : (media?.sourceType || 'pastedText'),
        sourceUrl: session.youtubeUrl || '',
        durationSeconds: media?.durationSeconds || 0,
        mediaFileName: media?.fileName || null,
        mediaFileSize: media?.blob?.size ?? null,
        mediaMimeType: media?.mimeType || null,
      });

      if (!session.mounted) return;
      updateProgress('جارٍ حفظ التحليل الأولي محليًا…', 0.92);
      const saved = await persistLessonWithOptionalMedia(lesson, media);
      if (!session.mounted) return;
      setAnalyzing(false);
      session.abortController = null;
      app.showToast('تم إنشاء تحليل أولي من التفريغ الفعلي فقط، دون توليد محتوى بديل.', 'success');
      app.navigate('detail', { id: saved.id });
    } catch (err) {
      if (!session.mounted) return;
      setAnalyzing(false);
      session.abortController = null;
      if (err?.name === 'AbortError') {
        app.showToast('تم إلغاء التحليل الأولي.', 'info');
        return;
      }
      renderError(err?.message || 'تعذّر إنشاء التحليل الأولي من التفريغ.');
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
      else {
        const tabs = ['file', 'text', 'youtube'];
        const current = Math.max(0, tabs.indexOf(session.tab));
        const step = event.key === 'ArrowLeft' ? 1 : -1;
        setTab(tabs[(current + step + tabs.length) % tabs.length]);
      }
      const focusTarget = session.tab === 'file' ? tabFileBtn : session.tab === 'text' ? tabTextBtn : tabYouTubeBtn;
      focusTarget?.focus();
    }
  };

  tabFileBtn?.addEventListener('click', () => setTab('file'));
  tabTextBtn?.addEventListener('click', () => setTab('text'));
  tabYouTubeBtn?.addEventListener('click', () => setTab('youtube'));
  tabFileBtn?.addEventListener('keydown', handleTabKeyDown);
  tabTextBtn?.addEventListener('keydown', handleTabKeyDown);
  tabYouTubeBtn?.addEventListener('keydown', handleTabKeyDown);

  youtubePreviewBtn?.addEventListener('click', () => {
    const parsed = parseYouTubeUrl(youtubeInput?.value || '');
    if (!parsed) {
      if (youtubePlayer) youtubePlayer.innerHTML = '<div class="alert-banner alert-error">الرابط غير صالح. استخدم رابط YouTube كاملًا أو رابط youtu.be صحيحًا.</div>';
      return;
    }
    session.youtubeUrl = parsed.canonicalUrl;
    session.youtubeVideoId = parsed.videoId;
    session.selectedMedia = null;
    if (fileInput) fileInput.value = '';
    renderFilePreview();
    if (youtubeInput) youtubeInput.value = parsed.canonicalUrl;
    if (youtubeOpenLink) {
      youtubeOpenLink.href = parsed.canonicalUrl;
      youtubeOpenLink.classList.remove('hidden');
    }
    if (youtubePlayer) {
      youtubePlayer.innerHTML = `
        <div class="card card-muted stack-sm">
          <div class="row-between"><strong>معاينة الفيديو</strong><span class="badge badge-info">YouTube</span></div>
          <div style="position:relative; width:100%; aspect-ratio:16/9; overflow:hidden; border-radius:var(--radius-md); background:#000;">
            <iframe src="${escapeHtml(parsed.embedUrl)}" title="معاينة فيديو الحصة على YouTube" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen style="position:absolute; inset:0; width:100%; height:100%; border:0;"></iframe>
          </div>
          <span class="field-hint">بعد المعاينة انتقل إلى تبويب «لصق نص جاهز» لإضافة التفريغ، وسيبقى رابط الفيديو مرتبطًا بالحصة.</span>
        </div>
      `;
    }
    updatePipelinePreview();
  });

  youtubeInput?.addEventListener('input', () => {
    const parsed = parseYouTubeUrl(youtubeInput.value);
    session.youtubeUrl = parsed?.canonicalUrl || '';
    session.youtubeVideoId = parsed?.videoId || '';
    if (!parsed) {
      if (youtubePlayer) youtubePlayer.innerHTML = '';
      youtubeOpenLink?.classList.add('hidden');
    }
  });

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
    updateAnalyzeButtonLabel();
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

  externalOpenBtn?.addEventListener('click', async () => {
    syncFormInputs();
    try {
      const key = externalProvider?.value || 'chatgpt';
      const assistant = EXTERNAL_ASSISTANTS[key] || EXTERNAL_ASSISTANTS.chatgpt;
      const prompt = buildExternalAnalysisPrompt({
        transcript: session.pastedText,
        titleHint: session.titleHint,
        subjectHint: session.subjectHint,
        youtubeUrl: session.youtubeUrl,
      });
      if (externalPrompt) {
        externalPrompt.value = prompt;
        externalPrompt.classList.remove('hidden');
      }
      window.open(assistant.url, '_blank', 'noopener,noreferrer');
      try {
        await navigator.clipboard.writeText(prompt);
        if (externalStatus) externalStatus.textContent = `نُسخت التعليمات الموحدة. الصقها في ${assistant.label}، ثم أعد JSON والصقه في الحقل أدناه.`;
        app.showToast(`تم نسخ تعليمات التحليل لفتح ${assistant.label}.`, 'success');
      } catch (_clipboardError) {
        externalPrompt?.focus();
        externalPrompt?.select();
        if (externalStatus) externalStatus.textContent = 'تعذّر النسخ التلقائي؛ تم إظهار التعليمات. انسخها يدويًا ثم الصقها في المساعد.';
      }
    } catch (err) {
      if (externalStatus) externalStatus.textContent = err?.message || 'أدخل التفريغ الفعلي أولًا.';
    }
  });

  externalImportBtn?.addEventListener('click', async () => {
    if (session.isAnalyzing) return;
    syncFormInputs();
    try {
      const providerKey = externalProvider?.value || 'chatgpt';
      const assistant = EXTERNAL_ASSISTANTS[providerKey] || EXTERNAL_ASSISTANTS.chatgpt;
      const lesson = normalizeExternalAnalysis({
        response: externalResponse?.value || '',
        transcript: session.pastedText,
        titleHint: session.titleHint,
        subjectHint: session.subjectHint,
        sourceType: session.youtubeVideoId ? 'youtubeVideo' : 'pastedText',
        sourceUrl: session.youtubeUrl || '',
        provider: assistant.label,
      });
      externalImportBtn.disabled = true;
      const sourceMedia = session.youtubeVideoId ? null : session.selectedMedia;
      lesson = normalizeLesson({
        ...lesson,
        sourceType: session.youtubeVideoId ? 'youtubeVideo' : (sourceMedia?.sourceType || lesson.sourceType),
        sourceUrl: session.youtubeUrl || lesson.sourceUrl || null,
        durationSeconds: sourceMedia?.durationSeconds || lesson.durationSeconds,
        mediaMimeType: sourceMedia?.mimeType || lesson.mediaMimeType,
        mediaFileName: sourceMedia?.fileName || lesson.mediaFileName,
        mediaFileSize: sourceMedia?.blob?.size ?? lesson.mediaFileSize,
      });
      const saved = await persistLessonWithOptionalMedia(lesson, sourceMedia);
      app.showToast(`تم اعتماد نتيجة ${assistant.label} بعد توحيدها والتحقق من الشواهد.`, 'success');
      app.navigate('detail', { id: saved.id });
    } catch (err) {
      if (externalStatus) externalStatus.textContent = err?.message || 'تعذّر اعتماد نتيجة المساعد.';
    } finally {
      if (externalImportBtn) externalImportBtn.disabled = false;
    }
  });

  // Initial render sync
  updateWordCount();
  renderFilePreview();
  updatePipelinePreview();
  updateAnalyzeButtonLabel();
}
