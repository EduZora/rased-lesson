/**
 * «راصد الحصة» — Live Microphone Recording Studio View
 * Uses RecorderController (MediaRecorder + AnalyserNode 60fps waveform + optional
 * Web Speech API live draft captions) plus an explicit zero-mic demo simulation.
 */

import {
  createEmptyLesson,
  formatDuration,
} from '../models/schema.js';
import { RecorderController } from '../services/recorder.js';
import { formatFileSize } from '../services/mediaInfo.js';
import { escapeHtml, icon } from '../utils/dom.js';

const SIM_DURATION_SEC = 3;
const BAR_COUNT = 56;

let activeSession = null;

function createUniqueId(prefix = 'rec') {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Synthesizes a valid playable PCM WAV Blob (gentle soft classroom chime envelope)
 * for the explicit demo recording simulation when no mic is used.
 */
function buildDemoWavBlob(durationSec = SIM_DURATION_SEC) {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const safeDuration = Math.max(1, Math.min(10, Math.round(durationSec) || SIM_DURATION_SEC));
  const numSamples = sampleRate * safeDuration;
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    // Soft speech-like amplitude modulation with gentle harmonic tone
    const envelope = Math.min(1, t / 0.15) * Math.min(1, (safeDuration - t) / 0.25);
    const cadence = 0.45 + 0.55 * Math.pow(Math.sin(Math.PI * t * 1.4), 2);
    const wave =
      Math.sin(2 * Math.PI * 261.63 * t) * 0.14 +
      Math.sin(2 * Math.PI * 329.63 * t) * 0.08 +
      Math.sin(2 * Math.PI * 392.0 * t) * 0.05;
    const sample = Math.max(-1, Math.min(1, wave * envelope * cadence));
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function readThemePalette() {
  const styles = getComputedStyle(document.documentElement);
  const pick = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
  return {
    primary: pick('--primary', '#0F766E'),
    secondary: pick('--secondary', '#3730A3'),
    accent: pick('--accent', '#D97706'),
    muted: pick('--border-strong', '#CBD5E1'),
    surface: pick('--surface', '#FFFFFF'),
  };
}

function resizeCanvasForDpr(canvas) {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(240, Math.round(rect.width || canvas.clientWidth || 640));
  const height = Math.max(96, Math.round(rect.height || canvas.clientHeight || 112));
  const dpr = Math.min(2, Number(window.devicePixelRatio) || 1);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width, height };
}

function drawWaveformFrame(canvas, { phase, state, bars, isSim }) {
  const surface = resizeCanvasForDpr(canvas);
  if (!surface) return;
  const { ctx, width, height } = surface;
  const palette = readThemePalette();
  const midY = height / 2;
  const padX = 18;
  const drawWidth = Math.max(60, width - padX * 2);
  const slot = drawWidth / BAR_COUNT;
  const barWidth = Math.max(2.5, Math.min(6, slot * 0.54));

  ctx.clearRect(0, 0, width, height);

  // Subtle center reference line
  ctx.save();
  ctx.strokeStyle = palette.muted;
  ctx.globalAlpha = 0.4;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, midY);
  ctx.lineTo(width - padX, midY);
  ctx.stroke();
  ctx.restore();

  const grad = ctx.createLinearGradient(padX, 0, width - padX, 0);
  if (state === 'recording') {
    grad.addColorStop(0, isSim ? palette.accent : palette.primary);
    grad.addColorStop(0.5, palette.secondary);
    grad.addColorStop(1, isSim ? palette.accent : palette.primary);
  } else {
    grad.addColorStop(0, palette.muted);
    grad.addColorStop(0.5, palette.primary);
    grad.addColorStop(1, palette.muted);
  }

  ctx.fillStyle = grad;

  for (let i = 0; i < BAR_COUNT; i += 1) {
    const x = padX + i * slot + (slot - barWidth) / 2;
    const normPos = i / Math.max(1, BAR_COUNT - 1);
    const windowShape = Math.sin(normPos * Math.PI);

    let amp;
    if (state === 'recording') {
      const target = Math.max(0.06, Math.min(1, bars[i] || 0.08));
      amp = target * (0.45 + 0.55 * windowShape);
    } else if (state === 'paused') {
      amp = 0.08 + 0.04 * windowShape;
    } else {
      // Smooth idle baseline wave
      amp = (0.06 + 0.07 * Math.abs(Math.sin(phase * 1.4 + i * 0.28))) * (0.35 + 0.65 * windowShape);
    }

    const barHeight = Math.max(4, amp * (height - 26));
    const y = midY - barHeight / 2;
    const r = Math.min(barWidth / 2, barHeight / 2);

    ctx.beginPath();
    ctx.roundRect(x, y, barWidth, barHeight, r);
    ctx.fill();
  }
}

export function unmountRecordView() {
  if (!activeSession) return;
  const session = activeSession;
  activeSession = null;
  session.mounted = false;

  if (session.rafId != null) {
    cancelAnimationFrame(session.rafId);
    session.rafId = null;
  }
  if (session.timerId != null) {
    clearInterval(session.timerId);
    session.timerId = null;
  }
  if (session.simAutoStopId != null) {
    clearTimeout(session.simAutoStopId);
    session.simAutoStopId = null;
  }
  if (session.onResize) {
    window.removeEventListener('resize', session.onResize);
  }
  session.unsubs.forEach((fn) => {
    try {
      fn();
    } catch (_ignore) {
      // Ignore unsubscribe errors
    }
  });
  session.unsubs = [];

  try {
    if (session.recorder.getState() !== 'idle') {
      session.recorder.cancel();
    }
  } catch (_ignore) {
    // Ignore recorder cleanup errors
  }

  if (session.previewUrl) {
    try {
      URL.revokeObjectURL(session.previewUrl);
    } catch (_ignore) {
      // Ignore URL revoke errors
    }
    session.previewUrl = '';
  }
}

export function renderRecordView(container, app) {
  unmountRecordView();

  const settings = app.getState().settings || {};
  const speechSupported = Boolean(
    globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
  );
  const micSupported = RecorderController.isSupported();

  const session = {
    mounted: true,
    recorder: new RecorderController(),
    mode: settings.transcriptionMode === 'verbatim' ? 'verbatim' : 'smart',
    deviceId: '',
    enableCaptions: false,
    titleHint: '',
    subjectHint: '',
    draftCaption: '',
    isSimulating: false,
    simState: 'idle', // 'idle' | 'recording' | 'paused'
    simElapsedMs: 0,
    simSegmentStartMs: 0,
    simAutoStopId: null,
    errorMessage: '',
    result: null, // { blob, fileName, mimeType, cleanMimeType, durationSeconds, isDemo }
    savedDraftId: null,
    previewUrl: '',
    bars: new Float32Array(BAR_COUNT),
    targetBars: new Float32Array(BAR_COUNT),
    phase: 0,
    rafId: null,
    timerId: null,
    onResize: null,
    unsubs: [],
  };

  activeSession = session;

  const isActiveRecording = () =>
    session.isSimulating
      ? session.simState === 'recording' || session.simState === 'paused'
      : session.recorder.getState() === 'recording' || session.recorder.getState() === 'paused';

  const getVisualState = () => {
    if (session.isSimulating) return session.simState;
    return session.recorder.getState();
  };

  const getElapsedSeconds = () => {
    if (session.isSimulating) {
      let total = session.simElapsedMs;
      if (session.simState === 'recording' && session.simSegmentStartMs > 0) {
        total += Math.max(0, Date.now() - session.simSegmentStartMs);
      }
      return Math.floor(total / 1000);
    }
    return session.recorder.getElapsedSeconds();
  };

  container.innerHTML = `
    <div class="view-container">
      <div class="hero-banner">
        <div class="hero-content">
          <div class="hero-eyebrow">${icon('mic', 15)}<span>استوديو التسجيل المباشر</span></div>
          <h1 class="hero-title">سجّل الحصة مباشرة من الميكروفون</h1>
          <p class="hero-subtitle">
            التقط صوت المعلم بوضوح مع مؤشر موجة حيّ ومعاينة فورية قبل التحليل الذكي وتصنيف الاستراتيجيات.
          </p>
        </div>
        <div class="hero-actions">
          <button type="button" class="btn btn-outline" data-action="go-import">
            ${icon('upload', 18)}
            <span>استيراد ملف أو نص</span>
          </button>
        </div>
      </div>

      ${!micSupported ? `
        <div class="alert-banner alert-warning" role="alert">
          ${icon('alert', 20)}
          <div>
            <strong>الميكروفون غير مدعوم في هذا المتصفح.</strong>
            يمكنك استخدام وضع «تجربة تسجيل محاكى» أدناه أو استيراد ملف صوتي/فيديو مسجّل مسبقًا.
          </div>
        </div>
      ` : ''}

      <div id="rec-error-slot"></div>

      <div class="detail-split">
        <!-- Main Studio Panel -->
        <section class="rec-studio" aria-label="لوحة التحكم بالتسجيل المباشر">
          <div class="row-wrap" style="justify-content:center;">
            <span id="rec-status-badge" class="badge" role="status" aria-live="polite">
              ${icon('mic', 14)}
              <span id="rec-status-text">جاهز للتسجيل</span>
            </span>
            <span id="rec-mode-pill" class="badge badge-info hidden"></span>
          </div>

          <div class="rec-timer tabular-nums" data-testid="rec-timer" id="rec-timer">00:00</div>

          <canvas
            class="waveform-canvas"
            data-testid="rec-waveform"
            id="rec-waveform"
            aria-label="مؤشر الموجة الصوتية الحيّ"
          ></canvas>

          <div class="rec-controls">
            <button
              type="button"
              class="btn btn-primary btn-lg"
              data-testid="rec-start"
              id="rec-start-btn"
              ${!micSupported ? 'title="قد لا يدعم المتصفح التسجيل المباشر"' : ''}
            >
              ${icon('mic', 20)}
              <span>بدء التسجيل</span>
            </button>

            <button
              type="button"
              class="btn btn-outline btn-lg hidden"
              data-testid="rec-pause"
              id="rec-pause-btn"
            >
              ${icon('pause', 20)}
              <span id="rec-pause-label">إيقاف مؤقت</span>
            </button>

            <button
              type="button"
              class="btn btn-danger btn-lg hidden"
              data-testid="rec-stop"
              id="rec-stop-btn"
            >
              ${icon('stop', 20)}
              <span>إنهاء وحفظ</span>
            </button>

            <button
              type="button"
              class="btn btn-ghost btn-lg hidden"
              data-testid="rec-cancel"
              id="rec-cancel-btn"
            >
              ${icon('x', 18)}
              <span>إلغاء</span>
            </button>
          </div>

          <div class="row-wrap" style="justify-content:center; margin-top: 0.25rem;">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="rec-demo-simulate"
              id="rec-demo-btn"
            >
              ${icon('sparkles', 16)}
              <span>تجربة تسجيل محاكى (بدون ميكروفون / مفتاح)</span>
            </button>
          </div>

          <div id="rec-caption-box" class="card card-compact hidden" style="width:100%; max-width:720px; text-align:start;">
            <div class="row-between" style="margin-bottom:0.35rem;">
              <span class="badge badge-info">معاينة مسودة فورية قبل تحليل Gemini</span>
              <span class="field-hint">تعتمد على المتصفح</span>
            </div>
            <p id="rec-caption-text" class="text-muted" style="font-size:0.9rem; line-height:1.6;">
              جارٍ انتظار التقاط الكلام…
            </p>
          </div>
        </section>

        <!-- Studio Options & Hints Sidebar -->
        <aside class="card stack" aria-label="إعدادات التسجيل">
          <h2 class="section-title">${icon('settings', 18)}<span>إعدادات الحصة والتسجيل</span></h2>

          <div class="field">
            <label class="field-label" for="rec-title-input">عنوان الحصة (اختياري)</label>
            <input
              type="text"
              id="rec-title-input"
              class="input"
              placeholder="مثال: قانون أوم والدوائر الكهربائية"
              autocomplete="off"
            />
          </div>

          <div class="field">
            <label class="field-label" for="rec-subject-input">المادة الدراسية (اختياري)</label>
            <input
              type="text"
              id="rec-subject-input"
              class="input"
              placeholder="مثال: العلوم، الرياضيات، اللغة الإنجليزية"
              autocomplete="off"
            />
          </div>

          <div class="field">
            <span class="field-label">نمط التفريغ الصوتي</span>
            <div class="segmented-control" role="group" aria-label="نمط التفريغ">
              <button
                type="button"
                class="segmented-btn ${session.mode === 'smart' ? 'is-active' : ''}"
                data-testid="rec-mode-smart"
                aria-pressed="${session.mode === 'smart' ? 'true' : 'false'}"
              >
                ${icon('sparkles', 15)}
                <span>ذكي ومنظّم</span>
              </button>
              <button
                type="button"
                class="segmented-btn ${session.mode === 'verbatim' ? 'is-active' : ''}"
                data-testid="rec-mode-verbatim"
                aria-pressed="${session.mode === 'verbatim' ? 'true' : 'false'}"
              >
                ${icon('file-text', 15)}
                <span>حرفي كامل</span>
              </button>
            </div>
            <span class="field-hint">النمط الذكي يزيل التلعثم والحشو؛ الحرفي يضيف توقيتات أدق وتمييز متحدثين للمقاطع القصيرة.</span>
          </div>

          <div class="field">
            <div class="row-between">
              <label class="field-label" for="rec-device-select">جهاز الميكروفون</label>
              <button type="button" class="btn btn-ghost btn-sm" id="rec-refresh-devices" title="تحديث قائمة الميكروفونات">
                ${icon('refresh', 14)}
                <span>تحديث</span>
              </button>
            </div>
            <select id="rec-device-select" class="select">
              <option value="">الميكروفون الافتراضي للجهاز</option>
            </select>
          </div>

          <div class="settings-row" style="padding-block: 0.5rem; border-top: 1px solid var(--border); padding-top: 0.85rem;">
            <label class="switch" for="rec-captions-toggle">
              <input type="checkbox" id="rec-captions-toggle" ${!speechSupported ? 'disabled' : ''} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
              <span class="field-label" style="font-weight:500;">
                معاينة مسودة فورية قبل تحليل Gemini
              </span>
            </label>
            <span class="field-hint" style="width:100%;">
              ${speechSupported
                ? 'تستخدم واجهة Web Speech في المتصفح لعرض مسودة نصية سريعة أثناء التسجيل فقط.'
                : 'المتصفح الحالي لا يدعم Web Speech API — يعمل تحليل Gemini بدقة عالية بعد إيقاف التسجيل.'}
            </span>
          </div>

          <div class="alert-banner alert-info" style="padding: 0.85rem;">
            ${icon('shield', 18)}
            <span style="font-size: 0.82rem;">
              يُحفظ التسجيل محليًا داخل متصفحك (IndexedDB) ولا يُرفع إلا عند طلب التحليل.
            </span>
          </div>
        </aside>
      </div>

      <!-- Post-recording Preview Panel -->
      <section id="rec-result-panel" class="card stack hidden" aria-label="معاينة التسجيل المكتمل"></section>
    </div>
  `;

  const errorSlot = container.querySelector('#rec-error-slot');
  const statusBadge = container.querySelector('#rec-status-badge');
  const statusText = container.querySelector('#rec-status-text');
  const modePill = container.querySelector('#rec-mode-pill');
  const timerEl = container.querySelector('#rec-timer');
  const canvas = container.querySelector('#rec-waveform');
  const startBtn = container.querySelector('#rec-start-btn');
  const pauseBtn = container.querySelector('#rec-pause-btn');
  const stopBtn = container.querySelector('#rec-stop-btn');
  const cancelBtn = container.querySelector('#rec-cancel-btn');
  const demoBtn = container.querySelector('#rec-demo-btn');
  const captionBox = container.querySelector('#rec-caption-box');
  const captionText = container.querySelector('#rec-caption-text');
  const titleInput = container.querySelector('#rec-title-input');
  const subjectInput = container.querySelector('#rec-subject-input');
  const modeSmartBtn = container.querySelector('[data-testid="rec-mode-smart"]');
  const modeVerbatimBtn = container.querySelector('[data-testid="rec-mode-verbatim"]');
  const deviceSelect = container.querySelector('#rec-device-select');
  const refreshDevicesBtn = container.querySelector('#rec-refresh-devices');
  const captionsToggle = container.querySelector('#rec-captions-toggle');
  const resultPanel = container.querySelector('#rec-result-panel');

  function renderError(msg) {
    session.errorMessage = msg || '';
    if (!errorSlot) return;
    if (!msg) {
      errorSlot.innerHTML = '';
      return;
    }
    errorSlot.innerHTML = `
      <div class="alert-banner alert-error" role="alert">
        ${icon('alert', 20)}
        <div class="stack-sm" style="flex:1;">
          <strong>تعذّر إتمام العملية</strong>
          <span>${escapeHtml(msg)}</span>
        </div>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" id="rec-dismiss-err" aria-label="إغلاق التنبيه">
          ${icon('x', 16)}
        </button>
      </div>
    `;
    errorSlot.querySelector('#rec-dismiss-err')?.addEventListener('click', () => renderError(''));
  }

  function updateModeButtons() {
    const isSmart = session.mode === 'smart';
    modeSmartBtn?.classList.toggle('is-active', isSmart);
    modeSmartBtn?.setAttribute('aria-pressed', isSmart ? 'true' : 'false');
    modeVerbatimBtn?.classList.toggle('is-active', !isSmart);
    modeVerbatimBtn?.setAttribute('aria-pressed', !isSmart ? 'true' : 'false');
  }

  function updateTimerDisplay() {
    if (!timerEl) return;
    timerEl.textContent = formatDuration(getElapsedSeconds());
  }

  function updateControls() {
    const st = getVisualState();
    const recording = st === 'recording';
    const paused = st === 'paused';
    const active = recording || paused;

    startBtn?.classList.toggle('hidden', active);
    demoBtn?.classList.toggle('hidden', active);
    pauseBtn?.classList.toggle('hidden', !active);
    stopBtn?.classList.toggle('hidden', !active);
    cancelBtn?.classList.toggle('hidden', !active);

    if (pauseBtn) {
      const iconHtml = paused ? icon('play', 18) : icon('pause', 18);
      pauseBtn.innerHTML = `${iconHtml}<span id="rec-pause-label">${paused ? 'استئناف' : 'إيقاف مؤقت'}</span>`;
    }

    if (statusBadge) {
      if (recording) {
        statusBadge.className = 'badge badge-error';
        statusBadge.innerHTML = `<span class="rec-pulse" aria-hidden="true"></span><span id="rec-status-text">${session.isSimulating ? 'جارٍ محاكاة التسجيل…' : 'جارٍ التسجيل الآن…'}</span>`;
      } else if (paused) {
        statusBadge.className = 'badge badge-warning';
        statusBadge.innerHTML = `${icon('pause', 14)}<span id="rec-status-text">متوقف مؤقتًا</span>`;
      } else if (session.result) {
        statusBadge.className = 'badge badge-success';
        statusBadge.innerHTML = `${icon('check-circle', 14)}<span id="rec-status-text">اكتمل التسجيل — جاهز للمعاينة والتحليل</span>`;
      } else {
        statusBadge.className = 'badge';
        statusBadge.innerHTML = `${icon('mic', 14)}<span id="rec-status-text">جاهز للتسجيل</span>`;
      }
    }

    if (modePill) {
      if (active && session.isSimulating) {
        modePill.className = 'badge badge-mode-demo';
        modePill.textContent = 'وضع محاكاة بدون ميكروفون';
        modePill.classList.remove('hidden');
      } else {
        modePill.classList.add('hidden');
      }
    }

    if (captionBox) {
      captionBox.classList.toggle('hidden', !(active && (session.enableCaptions || session.isSimulating)));
    }

    // Lock device/caption selectors while recording
    if (deviceSelect) deviceSelect.disabled = active;
    if (captionsToggle) captionsToggle.disabled = active || !speechSupported;

    updateTimerDisplay();
  }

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

  function renderResultPanel() {
    if (!resultPanel) return;
    const res = session.result;
    if (!res) {
      resultPanel.classList.add('hidden');
      resultPanel.innerHTML = '';
      return;
    }

    revokePreviewUrl();
    session.previewUrl = URL.createObjectURL(res.blob);
    const hasApiKey = Boolean(String(app.getState().settings?.apiKey || '').trim());

    resultPanel.classList.remove('hidden');
    resultPanel.innerHTML = `
      <div class="row-between">
        <div class="row">
          <div class="kpi-icon is-success">${icon('music', 22)}</div>
          <div>
            <h2 class="card-title">تم حفظ التسجيل مؤقتًا للمراجعة</h2>
            <p class="field-hint">
              ${escapeHtml(res.fileName)} • المدة: <span class="tabular-nums">${escapeHtml(formatDuration(res.durationSeconds))}</span> • الحجم: <span class="tabular-nums">${escapeHtml(formatFileSize(res.blob.size))}</span>
              ${res.isDemo ? ' • <strong>تسجيل محاكى</strong>' : ''}
            </p>
          </div>
        </div>
        ${res.isDemo ? '<span class="badge badge-mode-demo">محاكاة تجريبية</span>' : '<span class="badge badge-success">جاهز للتحليل</span>'}
      </div>

      <audio controls preload="metadata" src="${escapeHtml(session.previewUrl)}" style="width:100%;" aria-label="معاينة التسجيل الصوتي"></audio>

      ${!hasApiKey ? `
        <div class="alert-banner alert-info" style="padding: 0.8rem 1rem;">
          ${icon('info', 18)}
          <span style="font-size:0.84rem;">
            لا يوجد مفتاح Gemini API محفوظ حاليًا. عند الضغط على «تحليل بالذكاء الاصطناعي» سيتم تحويلك لصفحة التحليل حيث يمكنك إضافة المفتاح أو تشغيل التحليل التجريبي فورًا.
          </span>
        </div>
      ` : ''}

      <div class="row-wrap" style="justify-content:flex-start;">
        <button type="button" class="btn btn-primary" data-testid="rec-analyze" id="rec-analyze-btn">
          ${icon('sparkles', 18)}
          <span>تحليل بالذكاء الاصطناعي</span>
        </button>

        <button type="button" class="btn btn-outline" data-testid="rec-save-draft" id="rec-save-draft-btn">
          ${icon('bookmark', 18)}
          <span>${session.savedDraftId ? 'تم الحفظ كمسودة (فتح الحصة)' : 'حفظ كمسودة محلية'}</span>
        </button>

        <button type="button" class="btn btn-ghost" id="rec-discard-btn">
          ${icon('trash', 17)}
          <span>حذف وإعادة التسجيل</span>
        </button>
      </div>
    `;

    resultPanel.querySelector('#rec-analyze-btn')?.addEventListener('click', () => {
      const payload = {
        blob: res.blob,
        fileName: res.fileName,
        mimeType: res.cleanMimeType,
        cleanMimeType: res.cleanMimeType,
        durationSeconds: res.durationSeconds,
        mode: session.mode,
        titleHint: session.titleHint.trim(),
        subjectHint: session.subjectHint.trim(),
        sourceType: 'recording',
        draftCaption: session.draftCaption.trim(),
        isDemo: Boolean(res.isDemo),
      };
      if (typeof app.startImportFromRecording === 'function') {
        app.startImportFromRecording(payload);
      } else {
        app.navigate('import');
      }
    });

    resultPanel.querySelector('#rec-save-draft-btn')?.addEventListener('click', async () => {
      if (session.savedDraftId) {
        app.navigate('detail', { id: session.savedDraftId });
        return;
      }
      const btn = resultPanel.querySelector('#rec-save-draft-btn');
      if (btn) btn.disabled = true;

      const mediaId = createUniqueId('media');
      const lessonId = createUniqueId('lesson');
      const nowIso = new Date().toISOString();
      const title =
        session.titleHint.trim() ||
        (res.isDemo ? 'مسودة تسجيل محاكى للحصة' : `تسجيل حصة — ${new Date().toLocaleDateString('ar')}`);

      try {
        await app.saveMediaBlob(mediaId, res.blob, {
          fileName: res.fileName,
          mimeType: res.cleanMimeType,
          size: res.blob.size,
          durationSeconds: res.durationSeconds,
          lessonId,
        });

        const draftLesson = createEmptyLesson({
          id: lessonId,
          title,
          createdAt: nowIso,
          updatedAt: nowIso,
          durationSeconds: res.durationSeconds,
          sourceType: 'recording',
          mediaId,
          mediaMimeType: res.cleanMimeType,
          mediaFileName: res.fileName,
          mediaFileSize: res.blob.size,
          transcriptionMode: session.mode,
          detectedLanguage: 'ar',
          tags: res.isDemo ? ['مسودة', 'محاكى'] : ['مسودة'],
          classification: {
            subject: session.subjectHint.trim() || 'عام',
            topic: title,
            detectedLanguage: 'ar',
          },
          summary: {
            executiveSummary: session.draftCaption.trim()
              ? `مسودة تسجيل صوتي محفوظة محليًا (مع مسودة معاينة أولية قبل تحليل Gemini).`
              : 'مسودة تسجيل صوتي محفوظة محليًا. يمكنك إعادة تشغيلها أو تحليلها لاحقًا باستخدام Gemini AI.',
          },
          segments: session.draftCaption.trim()
            ? [
                {
                  id: 'draft-seg-1',
                  startTime: '00:00',
                  endTime: formatDuration(res.durationSeconds),
                  speaker: 'المعلم',
                  sectionTitle: 'مسودة المعاينة الفورية',
                  detectedLanguage: 'ar',
                  arabicText: session.draftCaption.trim(),
                  originalText: session.draftCaption.trim(),
                  hasOriginalDifference: false,
                },
              ]
            : [],
        });

        try {
          await app.upsertLesson(draftLesson);
        } catch (err) {
          // Avoid orphaned Blob if lesson save fails
          await app.deleteMediaBlob(mediaId);
          throw err;
        }

        session.savedDraftId = lessonId;
        app.showToast('تم حفظ التسجيل كمسودة محلية بنجاح.', 'success');
        if (typeof app.refreshStorageEstimate === 'function') {
          app.refreshStorageEstimate();
        }
        renderResultPanel();
      } catch (err) {
        if (btn) btn.disabled = false;
        renderError(err?.message || 'تعذّر حفظ المسودة في التخزين المحلي.');
      }
    });

    resultPanel.querySelector('#rec-discard-btn')?.addEventListener('click', () => {
      revokePreviewUrl();
      session.result = null;
      session.savedDraftId = null;
      session.draftCaption = '';
      renderResultPanel();
      updateControls();
    });
  }

  async function loadMicrophones() {
    if (!deviceSelect) return;
    const prevValue = session.deviceId;
    const devices = await RecorderController.listMicrophones();
    if (!session.mounted) return;
    deviceSelect.innerHTML = `<option value="">الميكروفون الافتراضي للجهاز</option>`;
    devices.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label;
      if (d.deviceId === prevValue) opt.selected = true;
      deviceSelect.appendChild(opt);
    });
  }

  function clearSimTimers() {
    if (session.simAutoStopId != null) {
      clearTimeout(session.simAutoStopId);
      session.simAutoStopId = null;
    }
  }

  function finishDemoSimulation() {
    if (!session.isSimulating || !session.mounted) return;
    clearSimTimers();
    if (session.simState === 'recording' && session.simSegmentStartMs > 0) {
      session.simElapsedMs += Math.max(0, Date.now() - session.simSegmentStartMs);
      session.simSegmentStartMs = 0;
    }
    const elapsedSec = Math.max(1, Math.round(session.simElapsedMs / 1000));
    const wavBlob = buildDemoWavBlob(elapsedSec);
    session.isSimulating = false;
    session.simState = 'idle';
    session.simElapsedMs = 0;
    session.targetBars.fill(0);
    session.savedDraftId = null;
    session.result = {
      blob: wavBlob,
      fileName: `demo-lesson-${Date.now()}.wav`,
      mimeType: 'audio/wav',
      cleanMimeType: 'audio/wav',
      durationSeconds: elapsedSec,
      isDemo: true,
    };
    session.draftCaption =
      'مرحبًا بكم في درس اليوم حول قانون أوم. فكّروا أولًا: ماذا يحدث لشدة التيار عند مضاعفة المقاومة مع ثبات الجهد؟';
    if (captionText) captionText.textContent = session.draftCaption;
    updateControls();
    renderResultPanel();
    app.showToast('اكتمل التسجيل المحاكى — يمكنك سماعه أو الانتقال للتحليل.', 'success');
  }

  function startDemoSimulation() {
    if (isActiveRecording()) return;
    renderError('');
    revokePreviewUrl();
    session.result = null;
    session.savedDraftId = null;
    renderResultPanel();

    session.isSimulating = true;
    session.simState = 'recording';
    session.simElapsedMs = 0;
    session.simSegmentStartMs = Date.now();
    session.draftCaption = 'جارٍ محاكاة التقاط صوت الحصة…';
    if (captionText) captionText.textContent = session.draftCaption;
    updateControls();

    const scheduleAutoStop = (remainingMs) => {
      clearSimTimers();
      session.simAutoStopId = setTimeout(() => {
        if (session.isSimulating && session.simState === 'recording') {
          finishDemoSimulation();
        }
      }, Math.max(250, remainingMs));
    };

    scheduleAutoStop(SIM_DURATION_SEC * 1000);
  }

  // Subscribe to recorder events
  session.unsubs.push(
    session.recorder.onLevel((level, bins) => {
      if (!session.mounted || session.isSimulating) return;
      if (bins && bins.length > 0) {
        const step = Math.max(1, Math.floor(bins.length / BAR_COUNT));
        for (let i = 0; i < BAR_COUNT; i += 1) {
          const val = (bins[Math.min(bins.length - 1, i * step)] || 0) / 255;
          session.targetBars[i] = Math.min(1, Math.max(level * 0.4, val * 1.15));
        }
      } else {
        for (let i = 0; i < BAR_COUNT; i += 1) {
          session.targetBars[i] = level;
        }
      }
    }),
    session.recorder.onDraftCaption((payload) => {
      if (!session.mounted) return;
      session.draftCaption = payload?.text || '';
      if (captionText) {
        captionText.textContent = session.draftCaption || 'جارٍ انتظار التقاط الكلام…';
      }
    }),
    session.recorder.onStateChange(() => {
      if (!session.mounted) return;
      updateControls();
    })
  );

  // Waveform animation loop (60fps, DPR-scaled)
  const animate = () => {
    if (!session.mounted) return;
    session.phase += 0.04;
    const st = getVisualState();

    if (session.isSimulating && st === 'recording') {
      const elapsedSec = (session.simElapsedMs + Math.max(0, Date.now() - session.simSegmentStartMs)) / 1000;
      if (elapsedSec > 0.8 && captionText && !session.draftCaption.includes('قانون أوم')) {
        session.draftCaption = 'مرحبًا بكم في درس اليوم حول قانون أوم… فكّروا أولًا مع زميلكم المجاور.';
        captionText.textContent = session.draftCaption;
      }
      for (let i = 0; i < BAR_COUNT; i += 1) {
        const wave =
          0.35 +
          0.3 * Math.sin(session.phase * 2.2 + i * 0.32) +
          0.25 * Math.cos(session.phase * 1.3 - i * 0.19);
        session.targetBars[i] = Math.max(0.08, Math.min(0.95, wave));
      }
    }

    for (let i = 0; i < BAR_COUNT; i += 1) {
      const target = st === 'recording' ? session.targetBars[i] : 0.06;
      session.bars[i] += (target - session.bars[i]) * 0.22;
    }

    drawWaveformFrame(canvas, {
      phase: session.phase,
      state: st,
      bars: session.bars,
      isSim: session.isSimulating,
    });

    session.rafId = requestAnimationFrame(animate);
  };

  session.rafId = requestAnimationFrame(animate);
  session.timerId = setInterval(() => {
    if (!session.mounted) return;
    if (isActiveRecording()) {
      updateTimerDisplay();
    }
  }, 250);

  session.onResize = () => {
    if (!session.mounted) return;
    drawWaveformFrame(canvas, {
      phase: session.phase,
      state: getVisualState(),
      bars: session.bars,
      isSim: session.isSimulating,
    });
  };
  window.addEventListener('resize', session.onResize);

  // Wire UI controls
  container.querySelector('[data-action="go-import"]')?.addEventListener('click', () => {
    app.navigate('import');
  });

  titleInput?.addEventListener('input', () => {
    session.titleHint = titleInput.value;
  });
  subjectInput?.addEventListener('input', () => {
    session.subjectHint = subjectInput.value;
  });

  modeSmartBtn?.addEventListener('click', () => {
    session.mode = 'smart';
    updateModeButtons();
  });
  modeVerbatimBtn?.addEventListener('click', () => {
    session.mode = 'verbatim';
    updateModeButtons();
  });

  deviceSelect?.addEventListener('change', () => {
    session.deviceId = deviceSelect.value;
  });
  refreshDevicesBtn?.addEventListener('click', () => loadMicrophones());
  captionsToggle?.addEventListener('change', () => {
    session.enableCaptions = Boolean(captionsToggle.checked);
  });

  startBtn?.addEventListener('click', async () => {
    renderError('');
    revokePreviewUrl();
    session.result = null;
    session.savedDraftId = null;
    session.draftCaption = '';
    if (captionText) captionText.textContent = 'جارٍ انتظار التقاط الكلام…';
    renderResultPanel();

    try {
      await session.recorder.start({
        deviceId: session.deviceId,
        enableDraftCaptions: session.enableCaptions && speechSupported,
        lang: 'ar-SA',
      });
      // Refresh device labels once permission has been granted
      loadMicrophones();
      updateControls();
    } catch (err) {
      renderError(err?.message || 'تعذّر بدء التسجيل الصوتي من الميكروفون.');
      updateControls();
    }
  });

  pauseBtn?.addEventListener('click', () => {
    if (session.isSimulating) {
      if (session.simState === 'recording') {
        session.simElapsedMs += Math.max(0, Date.now() - session.simSegmentStartMs);
        session.simSegmentStartMs = 0;
        session.simState = 'paused';
        clearSimTimers();
      } else if (session.simState === 'paused') {
        session.simSegmentStartMs = Date.now();
        session.simState = 'recording';
        const remainingMs = Math.max(600, SIM_DURATION_SEC * 1000 - session.simElapsedMs);
        session.simAutoStopId = setTimeout(() => {
          if (session.isSimulating && session.simState === 'recording') {
            finishDemoSimulation();
          }
        }, remainingMs);
      }
      updateControls();
      return;
    }

    if (session.recorder.getState() === 'recording') {
      session.recorder.pause();
    } else if (session.recorder.getState() === 'paused') {
      session.recorder.resume();
    }
    updateControls();
  });

  stopBtn?.addEventListener('click', async () => {
    if (session.isSimulating) {
      finishDemoSimulation();
      return;
    }

    stopBtn.disabled = true;
    try {
      const rec = await session.recorder.stop();
      if (!session.mounted) return;
      if (!rec.blob || rec.blob.size === 0) {
        renderError('التسجيل الناتج فارغ. حاول التحدث لثوانٍ قليلة قبل إيقاف التسجيل.');
        updateControls();
        return;
      }
      const ext = rec.cleanMimeType.includes('mp4')
        ? 'm4a'
        : rec.cleanMimeType.includes('ogg')
          ? 'ogg'
          : 'webm';
      session.savedDraftId = null;
      session.result = {
        blob: rec.blob,
        fileName: `recording-${Date.now()}.${ext}`,
        mimeType: rec.mimeType,
        cleanMimeType: rec.cleanMimeType,
        durationSeconds: Math.max(1, rec.durationSeconds || 0),
        isDemo: false,
      };
      updateControls();
      renderResultPanel();
    } catch (err) {
      renderError(err?.message || 'حدث خطأ أثناء إنهاء التسجيل.');
      updateControls();
    } finally {
      if (stopBtn) stopBtn.disabled = false;
    }
  });

  cancelBtn?.addEventListener('click', () => {
    if (session.isSimulating) {
      clearSimTimers();
      session.isSimulating = false;
      session.simState = 'idle';
      session.simElapsedMs = 0;
      session.simSegmentStartMs = 0;
      session.draftCaption = '';
      session.targetBars.fill(0);
      updateControls();
      app.showToast('تم إلغاء المحاكاة.', 'info');
      return;
    }

    session.recorder.cancel();
    session.draftCaption = '';
    session.targetBars.fill(0);
    updateControls();
    app.showToast('تم إلغاء التسجيل.', 'info');
  });

  demoBtn?.addEventListener('click', () => {
    startDemoSimulation();
  });

  updateModeButtons();
  updateControls();
  loadMicrophones();
}
