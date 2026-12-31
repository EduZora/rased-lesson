/**
 * «راصد الحصة» — Settings, BYOK Gemini API Key, Defaults, Vocabulary, Theme & Backup View
 */

import { formatArabicCount, validateBackupEnvelope } from '../models/schema.js';
import { testApiKey } from '../services/geminiClient.js';
import { formatFileSize } from '../services/mediaInfo.js';
import { cleanupOrphanedMedia } from '../services/storage.js';
import { escapeHtml, icon } from '../utils/dom.js';

const LESSON_FORMS = Object.freeze({
  zero: 'لا توجد حصص',
  one: 'حصة واحدة',
  two: 'حصتان',
  few: 'حصص',
  many: 'حصة',
});

const MEDIA_FORMS = Object.freeze({
  zero: 'بلا ملفات وسائط',
  one: 'ملف وسائط واحد',
  two: 'ملفا وسائط',
  few: 'ملفات وسائط',
  many: 'ملف وسائط',
});

function renderVocabChipsHtml(vocabList) {
  if (!Array.isArray(vocabList) || vocabList.length === 0) {
    return '<p class="text-subtle" style="font-size: var(--text-xs);">لم تُضَف مصطلحات مخصصة بعد. تساعد هذه القائمة Gemini في كتابة الأسماء والمصطلحات العلمية بدقة.</p>';
  }
  return vocabList
    .map(
      (term, idx) => `
      <span class="tag-pill" style="padding: 0.3rem 0.65rem; font-size: var(--text-xs);">
        <span>${escapeHtml(term)}</span>
        <button
          type="button"
          class="tag-pill-remove"
          data-vocab-remove="${idx}"
          aria-label="إزالة مصطلح ${escapeHtml(term)}"
          title="إزالة"
        >
          ${icon('x', 13)}
        </button>
      </span>
    `
    )
    .join('');
}

function formatStorageMeter(estimate) {
  const used = Number(estimate?.usedBytes) || 0;
  const quota = Number(estimate?.quotaBytes) || 0;
  const lessons = Number(estimate?.lessonCount) || 0;
  const media = Number(estimate?.mediaCount) || 0;
  const mediaBytes = Number(estimate?.mediaBytes) || 0;
  const pct = quota > 0 ? Math.min(100, Math.max(used > 0 ? 1 : 0, (used / quota) * 100)) : 0;

  const usageLine =
    quota > 0
      ? `${formatFileSize(used)} من أصل ${formatFileSize(quota)} (${pct.toFixed(1)}%)`
      : `${formatFileSize(used)} مستخدم محلياً`;

  return {
    pct,
    usageLine,
    detailLine: `${formatArabicCount(lessons, LESSON_FORMS)} · ${formatArabicCount(media, MEDIA_FORMS)}${mediaBytes > 0 ? ` (${formatFileSize(mediaBytes)})` : ''}`,
  };
}

/**
 * Renders the Settings view inside `container`.
 */
export function renderSettingsView(container, app) {
  const state = app.getState();
  const settings = state.settings;
  const installPrompt = app.getInstallPrompt?.() || null;
  const storageInfo = formatStorageMeter(state.storageEstimate);

  container.innerHTML = `
    <div class="stack-lg">
      ${
        installPrompt
          ? `<section class="alert-banner alert-info" style="align-items: center;">
              ${icon('download', 20)}
              <div style="flex: 1; min-width: 0;">
                <strong>تثبيت تطبيق «راصد الحصة» على جهازك</strong>
                <p style="font-size: var(--text-xs); margin-block-start: 2px;">
                  ثبّت التطبيق للوصول السريع والعمل الكامل دون اتصال بالإنترنت.
                </p>
              </div>
              <button type="button" class="btn btn-primary btn-sm" data-settings-install>
                تثبيت الآن
              </button>
            </section>`
          : ''
      }

      <section class="settings-section" aria-labelledby="settings-api-heading">
        <div class="row-between">
          <div>
            <h2 id="settings-api-heading" class="card-title">
              ${icon('key', 18)}
              <span>مفتاح Gemini API (BYOK)</span>
            </h2>
            <p class="text-muted" style="font-size: var(--text-xs); margin-block-start: 4px;">
              أدخل مفتاحك من Google AI Studio، واختبره أولاً. لن يُحفظ المفتاح أو يُستخدم للتحليل المباشر إلا بعد نجاح الاتصال الفعلي.
            </p>
          </div>
          <span class="badge ${settings.apiKey ? 'badge-mode-live' : 'badge-mode-demo'}" data-settings-key-badge>
            ${settings.apiKey ? 'مفتاح محفوظ بعد الاختبار' : 'لا يوجد مفتاح صالح محفوظ'}
          </span>
        </div>

        <div class="field">
          <label class="field-label" for="settings-api-key-input">مفتاح Gemini API</label>
          <div class="row" style="gap: var(--space-2);">
            <input
              id="settings-api-key-input"
              type="password"
              class="input"
              dir="ltr"
              autocomplete="off"
              spellcheck="false"
              data-testid="settings-api-key"
              placeholder="أدخل مفتاح Gemini API الخاص بك هنا..."
              value="${escapeHtml(settings.apiKey || '')}"
              style="flex: 1; font-family: var(--font-mono);"
            />
            <button
              type="button"
              class="btn btn-outline btn-icon"
              data-settings-key-toggle
              aria-label="إظهار أو إخفاء المفتاح"
              title="إظهار أو إخفاء المفتاح"
            >
              ${icon('eye', 18)}
            </button>
          </div>
        </div>

        <label class="switch" style="width: fit-content;">
          <input
            type="checkbox"
            data-testid="settings-api-remember"
            ${settings.rememberApiKey ? 'checked' : ''}
          />
          <span class="switch-track"><span class="switch-thumb"></span></span>
          <span class="stack-sm" style="gap: 0;">
            <span class="font-bold" style="font-size: var(--text-sm);">تذكّر المفتاح على هذا الجهاز</span>
            <span class="text-subtle" style="font-size: var(--text-xs);">يُطبّق هذا الخيار بعد نجاح الاختبار فقط. عند تعطيله يُحفظ المفتاح للجلسة الحالية؛ وعند تفعيله يبقى على هذا الجهاز. قد تحتاج إلى إعادة إدخال مفتاح من إصدار سابق واختباره مرة واحدة.</span>
          </span>
        </label>

        <div class="row-wrap" style="gap: var(--space-2);">
          <button type="button" class="btn btn-primary" data-testid="settings-api-test">
            ${icon('shield-check', 16)}
            <span>اختبار المفتاح وحفظه</span>
          </button>
          <button type="button" class="btn btn-danger-soft" data-testid="settings-api-clear">
            ${icon('trash', 16)}
            <span>مسح المفتاح</span>
          </button>
        </div>

        <div
          data-testid="settings-api-status"
          role="status"
          aria-live="polite"
          class="alert-banner alert-info hidden"
        ></div>

        <div class="alert-banner alert-warning" style="font-size: var(--text-xs);">
          ${icon('shield', 18)}
          <div class="stack-sm" style="gap: 4px;">
            <strong>إرشادات الأمان والتفعيل المهمة:</strong>
            <ul style="margin: 0; padding-inline-start: 1.2rem; display: flex; flex-direction: column; gap: 3px;">
              <li>يُرسل المفتاح مباشرةً إلى Gemini من المتصفح، ولا يمر بخادم وسيط تابع للتطبيق ولا يُضمّن في النسخ الاحتياطية.</li>
              <li>sessionStorage ليس مخزناً مشفراً؛ أما تفعيل «تذكّر المفتاح» فيحفظه في localStorage غير المشفّر، ويمكن لأي JavaScript يعمل على النطاق نفسه قراءته. استخدمه على جهاز موثوق فقط.</li>
              <li>يُنصح بتقييد المفتاح لواجهة <strong>Gemini API</strong> فقط داخل إعدادات Google AI Studio.</li>
              <li>قد يستغرق المفتاح الجديد نحو <strong>دقيقة واحدة</strong> بعد إنشائه ليبدأ بالعمل.</li>
              <li>على الأجهزة المشتركة أو في المختبرات، اترك خيار التذكّر معطلاً وامسح المفتاح بعد الانتهاء. قيّد المفتاح في Google AI Studio، ولا تضعه في ملفات المشروع أو GitHub.</li>
            </ul>
          </div>
        </div>
      </section>

      <section class="settings-section" aria-labelledby="settings-defaults-heading">
        <h2 id="settings-defaults-heading" class="card-title">
          ${icon('layers', 18)}
          <span>تفضيلات التفريغ والترجمة</span>
        </h2>

        <div class="settings-row">
          <div class="stack-sm" style="gap: 2px;">
            <span class="font-bold" style="font-size: var(--text-sm);">وضع التفريغ الافتراضي</span>
            <span class="text-subtle" style="font-size: var(--text-xs);">«ذكي منظّم» يعيد الصياغة ويقسم الفقرات؛ «حرفي كامل» يحافظ على كل كلمة منطوقة.</span>
          </div>
          <div class="segmented-control" role="group" aria-label="وضع التفريغ الافتراضي">
            <button
              type="button"
              class="segmented-btn ${settings.transcriptionMode === 'smart' ? 'is-active' : ''}"
              data-settings-mode="smart"
              aria-pressed="${settings.transcriptionMode === 'smart' ? 'true' : 'false'}"
            >ذكي منظّم</button>
            <button
              type="button"
              class="segmented-btn ${settings.transcriptionMode === 'verbatim' ? 'is-active' : ''}"
              data-settings-mode="verbatim"
              aria-pressed="${settings.transcriptionMode === 'verbatim' ? 'true' : 'false'}"
            >حرفي كامل</button>
          </div>
        </div>

        <div class="settings-row">
          <div class="stack-sm" style="gap: 2px;">
            <span class="font-bold" style="font-size: var(--text-sm);">ترجمة الحصص الإنجليزية تلقائياً للعربية</span>
            <span class="text-subtle" style="font-size: var(--text-xs);">يوفر ترجمة عربية واضحة للمقاطع الإنجليزية مع الاحتفاظ بالنص الأصلي للمقارنة.</span>
          </div>
          <label class="switch">
            <input type="checkbox" data-settings-translate ${settings.translateToArabic ? 'checked' : ''} aria-label="ترجمة تلقائية إلى العربية" />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>

        <div class="settings-row">
          <div class="stack-sm" style="gap: 2px;">
            <span class="font-bold" style="font-size: var(--text-sm);">إظهار النص الأصلي افتراضياً</span>
            <span class="text-subtle" style="font-size: var(--text-xs);">عرض النص الإنجليزي الأصلي أسفل الترجمة العربية فور فتح استوديو التفاصيل.</span>
          </div>
          <label class="switch">
            <input type="checkbox" data-settings-show-original ${settings.showOriginalByDefault ? 'checked' : ''} aria-label="إظهار النص الأصلي افتراضياً" />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
      </section>

      <section class="settings-section" aria-labelledby="settings-vocab-heading">
        <div>
          <h2 id="settings-vocab-heading" class="card-title">
            ${icon('tag', 18)}
            <span>قاموس المصطلحات المخصصة</span>
          </h2>
          <p class="text-muted" style="font-size: var(--text-xs); margin-block-start: 4px;">
            أضف أسماء العلماء، المصطلحات العلمية أو الإنجليزية الخاصة بمادتك لتحسين دقة التفريغ في Gemini.
          </p>
        </div>

        <div class="row" style="gap: var(--space-2);">
          <input
            type="text"
            class="input"
            data-testid="settings-vocab-input"
            aria-label="إضافة مصطلح مخصص"
            placeholder="مثال: Photosynthesis أو البلاستيدات الخضراء"
            style="flex: 1;"
          />
          <button type="button" class="btn btn-primary" data-testid="settings-vocab-add">
            ${icon('plus', 16)}
            <span>إضافة</span>
          </button>
        </div>

        <div class="row-wrap" data-settings-vocab-list style="gap: var(--space-2);">
          ${renderVocabChipsHtml(settings.customVocabulary)}
        </div>
      </section>

      <section class="settings-section" aria-labelledby="settings-theme-heading">
        <div class="settings-row" style="padding-block: 0;">
          <div class="stack-sm" style="gap: 2px;">
            <h2 id="settings-theme-heading" class="card-title">
              ${icon('sun', 18)}
              <span>المظهر والألوان</span>
            </h2>
            <span class="text-subtle" style="font-size: var(--text-xs);">اختر الوضع المفضل أو اجعله يتبع مظهر النظام تلقائياً.</span>
          </div>

          <div class="segmented-control" role="group" aria-label="اختيار المظهر">
            <button
              type="button"
              class="segmented-btn ${settings.theme === 'light' ? 'is-active' : ''}"
              data-testid="settings-theme-light"
              data-theme-opt="light"
              aria-pressed="${settings.theme === 'light' ? 'true' : 'false'}"
            >
              ${icon('sun', 15)}
              <span>فاتح</span>
            </button>
            <button
              type="button"
              class="segmented-btn ${settings.theme === 'dark' ? 'is-active' : ''}"
              data-testid="settings-theme-dark"
              data-theme-opt="dark"
              aria-pressed="${settings.theme === 'dark' ? 'true' : 'false'}"
            >
              ${icon('moon', 15)}
              <span>داكن</span>
            </button>
            <button
              type="button"
              class="segmented-btn ${settings.theme === 'system' ? 'is-active' : ''}"
              data-testid="settings-theme-system"
              data-theme-opt="system"
              aria-pressed="${settings.theme === 'system' ? 'true' : 'false'}"
            >
              ${icon('monitor', 15)}
              <span>النظام</span>
            </button>
          </div>
        </div>
      </section>

      <section class="settings-section" aria-labelledby="settings-storage-heading">
        <div class="row-between">
          <h2 id="settings-storage-heading" class="card-title">
            ${icon('folder', 18)}
            <span>التخزين المحلي والنسخ الاحتياطي</span>
          </h2>
          <button type="button" class="btn btn-ghost btn-sm" data-settings-cleanup-media>
            ${icon('refresh', 14)}
            <span>تنظيف الوسائط اليتيمة</span>
          </button>
        </div>

        <div class="stack-sm" data-testid="settings-storage-info">
          <div class="row-between" style="font-size: var(--text-sm);">
            <span class="font-bold tabular-nums" data-storage-usage-line>${escapeHtml(storageInfo.usageLine)}</span>
            <span class="text-subtle" data-storage-detail-line>${escapeHtml(storageInfo.detailLine)}</span>
          </div>
          <div class="storage-meter" aria-hidden="true">
            <div class="storage-meter-fill" data-storage-meter-fill style="width: ${storageInfo.pct.toFixed(1)}%;"></div>
          </div>
        </div>

        <div class="grid-2" style="gap: var(--space-3); padding-block-start: var(--space-2);">
          <div class="card card-compact card-muted stack-sm">
            <strong style="font-size: var(--text-sm);">تصدير نسخة احتياطية كاملة</strong>
            <p class="text-subtle" style="font-size: var(--text-xs);">
              تُنزَّل جميع الحصص والإعدادات بصيغة JSON آمنة (دون تضمين مفتاح API نهائياً).
            </p>
            <button type="button" class="btn btn-outline" data-testid="settings-backup-export">
              ${icon('download', 16)}
              <span>تصدير النسخة الاحتياطية</span>
            </button>
          </div>

          <div class="card card-compact card-muted stack-sm">
            <strong style="font-size: var(--text-sm);">استيراد نسخة احتياطية أو ملف حصة</strong>
            <p class="text-subtle" style="font-size: var(--text-xs);">
              متوافق مع ملفات JSON الصادرة من نسخة الويب وتطبيق Flutter.
            </p>
            <div class="row" style="gap: var(--space-2);">
              <select class="select" data-settings-import-mode aria-label="وضع استيراد النسخة الاحتياطية" style="width: auto; min-height: 38px; font-size: var(--text-xs);">
                <option value="merge">دمج مع الحالي</option>
                <option value="replace">استبدال الكل</option>
              </select>
              <label class="btn btn-outline btn-sm" style="position: relative; cursor: pointer; flex: 1; min-height: 38px; overflow: hidden;">
                ${icon('upload', 15)}
                <span>اختيار ملف JSON</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  data-testid="settings-backup-import"
                  aria-label="استيراد ملف نسخة احتياطية JSON"
                  style="position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer;"
                />
              </label>
            </div>
          </div>
        </div>

        <div class="settings-row" style="border-block-start: 1px solid var(--border); padding-block-start: var(--space-4);">
          <div class="stack-sm" style="gap: 2px;">
            <span class="font-bold" style="font-size: var(--text-sm);">استعادة الحصص النموذجية</span>
            <span class="text-subtle" style="font-size: var(--text-xs);">إضافة الحصص النموذجية المفقودة فقط دون المساس بأي تعديلات أو ملاحظات حفظتها.</span>
          </div>
          <button type="button" class="btn btn-secondary" data-testid="settings-restore-samples">
            ${icon('refresh', 16)}
            <span>استعادة النماذج</span>
          </button>
        </div>

        <div class="settings-row">
          <div class="stack-sm" style="gap: 2px;">
            <span class="font-bold text-error" style="font-size: var(--text-sm);">حذف جميع الحصص والوسائط</span>
            <span class="text-subtle" style="font-size: var(--text-xs);">يمسح جميع الحصص والتسجيلات المحفوظة نهائياً من قاعدة البيانات المحلية.</span>
          </div>
          <button type="button" class="btn btn-danger-soft" data-testid="settings-delete-all">
            ${icon('trash', 16)}
            <span>حذف جميع الحصص</span>
          </button>
        </div>
      </section>

      <section class="card card-compact card-muted row-between" aria-label="حول التطبيق والخصوصية">
        <div class="stack-sm" style="gap: 2px;">
          <strong style="font-size: var(--text-sm);">راصد الحصة — الإصدار 1.0.0 Web PWA</strong>
          <span class="text-subtle" style="font-size: var(--text-xs);">مبني بتقنية Local-First دون خادم خلفي أو تتبّع خارجي، وبخط Tajawal المدمج محلياً.</span>
        </div>
        <span class="badge badge-success">
          ${icon('shield', 13)}
          <span>خصوصية كاملة</span>
        </span>
      </section>
    </div>
  `;

  const keyInput = container.querySelector('[data-testid="settings-api-key"]');
  const keyToggleBtn = container.querySelector('[data-settings-key-toggle]');
  const rememberCheck = container.querySelector('[data-testid="settings-api-remember"]');
  const keyBadge = container.querySelector('[data-settings-key-badge]');
  const statusEl = container.querySelector('[data-testid="settings-api-status"]');
  const testBtn = container.querySelector('[data-testid="settings-api-test"]');
  const clearKeyBtn = container.querySelector('[data-testid="settings-api-clear"]');
  const vocabInput = container.querySelector('[data-testid="settings-vocab-input"]');
  const vocabListEl = container.querySelector('[data-settings-vocab-list]');

  function showApiStatus(message, kind = 'info') {
    if (!statusEl) return;
    statusEl.className = `alert-banner alert-${kind}`;
    const iconName =
      kind === 'success' ? 'check-circle' : kind === 'error' ? 'alert' : kind === 'warning' ? 'alert' : 'info';
    statusEl.innerHTML = `${icon(iconName, 17)}<span>${escapeHtml(message)}</span>`;
  }

  function refreshKeyBadge(hasKey) {
    if (!keyBadge) return;
    keyBadge.className = `badge ${hasKey ? 'badge-mode-live' : 'badge-mode-demo'}`;
    keyBadge.textContent = hasKey ? 'مفتاح محفوظ ومختبر' : 'لا يوجد مفتاح صالح محفوظ';
  }

  async function refreshStorageMeterUI() {
    const est = await app.refreshStorageEstimate();
    const info = formatStorageMeter(est);
    const usageLine = container.querySelector('[data-storage-usage-line]');
    const detailLine = container.querySelector('[data-storage-detail-line]');
    const fill = container.querySelector('[data-storage-meter-fill]');
    if (usageLine) usageLine.textContent = info.usageLine;
    if (detailLine) detailLine.textContent = info.detailLine;
    if (fill) fill.style.width = `${info.pct.toFixed(1)}%`;
  }

  // Install PWA prompt button
  container.querySelector('[data-settings-install]')?.addEventListener('click', async () => {
    await app.triggerInstallPrompt?.();
    renderSettingsView(container, app);
  });

  // Eye visibility toggle
  keyToggleBtn?.addEventListener('click', () => {
    const isPassword = keyInput.type === 'password';
    keyInput.type = isPassword ? 'text' : 'password';
    keyToggleBtn.innerHTML = icon(isPassword ? 'eye-off' : 'eye', 18);
  });

  // A newly typed candidate is unverified until the single test-and-save action succeeds.
  keyInput?.addEventListener('input', () => {
    const candidate = keyInput.value.trim();
    const accepted = String(app.getState().settings.apiKey || '').trim();
    if (candidate && candidate !== accepted) {
      showApiStatus(
        'تم تعديل نص المفتاح. هذا المفتاح غير مختبر ولن يُحفظ أو يُستخدم. سيظل المفتاح المحفوظ السابق كما هو حتى ينجح الاختبار.',
        'warning'
      );
    } else if (candidate === accepted && accepted) {
      showApiStatus('هذا هو المفتاح المحفوظ بعد اختبار ناجح.', 'success');
    } else if (!candidate) {
      showApiStatus('لا يوجد مفتاح جديد جاهز للاختبار. لم يتغير المفتاح المحفوظ.', 'info');
    }
  });

  // Storage preference only affects the next successfully verified key.
  rememberCheck?.addEventListener('change', () => {
    app.updateSettings({ rememberApiKey: rememberCheck.checked });
    app.showToast(
      rememberCheck.checked
        ? 'سيُحفظ المفتاح على هذا الجهاز بعد نجاح الاختبار.'
        : 'سيُحفظ المفتاح للجلسة الحالية فقط بعد نجاح الاختبار.',
      'info'
    );
  });
// Clear API Key
  clearKeyBtn?.addEventListener('click', () => {
    app.clearApiKey();
    keyInput.value = '';
    refreshKeyBadge(false);
    showApiStatus('تم مسح مفتاح Gemini API من التخزين المحلي والجلسة بنجاح.', 'info');
    app.showToast('تم مسح المفتاح.', 'success');
  });

  // A key is accepted only after a successful live request to Gemini.
  testBtn?.addEventListener('click', async () => {
    const candidateKey = keyInput.value.trim();
    if (!candidateKey) {
      showApiStatus('أدخل مفتاح Gemini API أولاً. لم يتم حفظ أي تغيير.', 'warning');
      keyInput?.focus();
      return;
    }

    testBtn.disabled = true;
    keyInput.disabled = true;
    if (rememberCheck) rememberCheck.disabled = true;
    if (clearKeyBtn) clearKeyBtn.disabled = true;
    testBtn.innerHTML = `${icon('loader-circle', 16)}<span>جارٍ اختبار المفتاح…</span>`;
    showApiStatus('جارٍ اختبار المفتاح فعليًا مع Google Gemini. لن يُحفظ إلا إذا نجح الاختبار.', 'info');

    try {
      const result = await testApiKey(candidateKey);
      if (result.ok) {
        const saved = app.updateSettings({
          apiKey: candidateKey,
          rememberApiKey: Boolean(rememberCheck?.checked),
        });
        refreshKeyBadge(Boolean(saved.apiKey));
        showApiStatus(
          `نجح الاختبار وتم حفظ المفتاح. زمن الاستجابة: ${result.latencyMs} مللي ثانية. ${rememberCheck?.checked ? 'سيبقى على هذا الجهاز.' : 'سيظل محفوظًا لهذه الجلسة فقط.'}` ,
          'success'
        );
        app.showToast('تم التحقق من مفتاح Gemini وحفظه.', 'success');
      } else {
        const currentKey = String(app.getState().settings.apiKey || '').trim();
        const authRejected = [400, 401, 403].includes(Number(result.statusCode));
        if (candidateKey === currentKey && authRejected) {
          app.clearApiKey();
          keyInput.value = '';
          refreshKeyBadge(false);
          showApiStatus(
            `${result.message || 'رفضت Google المفتاح.'} أُزيل المفتاح المحفوظ لأنه لم يعد مقبولًا. أدخل مفتاحًا صالحًا واختبره من جديد.`,
            'error'
          );
        } else {
          showApiStatus(
            `${result.message || 'فشل اختبار المفتاح.'} لم يتم حفظ المفتاح أو استبدال المفتاح المحفوظ.`,
            'error'
          );
        }
      }
    } catch (err) {
      showApiStatus(
        `${err?.message || 'تعذّر الاتصال بخدمة Gemini.'} لم يتم حفظ المفتاح.`,
        'error'
      );
    } finally {
      testBtn.disabled = false;
      keyInput.disabled = false;
      if (rememberCheck) rememberCheck.disabled = false;
      if (clearKeyBtn) clearKeyBtn.disabled = false;
      testBtn.innerHTML = `${icon('shield-check', 16)}<span>اختبار المفتاح وحفظه</span>`;
    }
  });

  // Defaults: transcription mode
  container.querySelectorAll('[data-settings-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-settings-mode') === 'verbatim' ? 'verbatim' : 'smart';
      app.updateSettings({ transcriptionMode: mode });
      container.querySelectorAll('[data-settings-mode]').forEach((b) => {
        const active = b.getAttribute('data-settings-mode') === mode;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      app.showToast('تم تحديث وضع التفريغ الافتراضي.', 'success');
    });
  });

  container.querySelector('[data-settings-translate]')?.addEventListener('change', (event) => {
    app.updateSettings({ translateToArabic: event.target.checked });
  });

  container.querySelector('[data-settings-show-original]')?.addEventListener('change', (event) => {
    app.updateSettings({ showOriginalByDefault: event.target.checked });
  });

  // Custom vocabulary chips
  function bindVocabRemoveButtons() {
    vocabListEl?.querySelectorAll('[data-vocab-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-vocab-remove'));
        const list = [...(app.getState().settings.customVocabulary || [])];
        if (idx >= 0 && idx < list.length) {
          list.splice(idx, 1);
          app.updateSettings({ customVocabulary: list });
          vocabListEl.innerHTML = renderVocabChipsHtml(list);
          bindVocabRemoveButtons();
        }
      });
    });
  }

  function addVocabTerm() {
    const raw = vocabInput.value.trim();
    if (!raw) return;
    const current = [...(app.getState().settings.customVocabulary || [])];
    if (current.includes(raw)) {
      app.showToast('هذا المصطلح موجود مسبقاً في القائمة.', 'warning');
      vocabInput.value = '';
      return;
    }
    const next = [...current, raw];
    app.updateSettings({ customVocabulary: next });
    vocabInput.value = '';
    vocabListEl.innerHTML = renderVocabChipsHtml(next);
    bindVocabRemoveButtons();
    app.showToast('تمت إضافة المصطلح إلى القاموس المخصص.', 'success');
  }

  container.querySelector('[data-testid="settings-vocab-add"]')?.addEventListener('click', addVocabTerm);
  vocabInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addVocabTerm();
    }
  });
  bindVocabRemoveButtons();

  // Theme segmented buttons
  container.querySelectorAll('[data-theme-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTheme = btn.getAttribute('data-theme-opt') || 'system';
      app.updateSettings({ theme: nextTheme });
      container.querySelectorAll('[data-theme-opt]').forEach((b) => {
        const active = b.getAttribute('data-theme-opt') === nextTheme;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    });
  });

  // Cleanup orphaned media
  container.querySelector('[data-settings-cleanup-media]')?.addEventListener('click', async () => {
    const validIds = (app.getState().lessons || []).map((l) => l.mediaId).filter(Boolean);
    const res = await cleanupOrphanedMedia(validIds);
    await refreshStorageMeterUI();
    app.showToast(
      res.removedCount > 0
        ? `تم تنظيف ${res.removedCount} ملف وسائط يتيم (${formatFileSize(res.freedBytes)}).`
        : 'لا توجد ملفات وسائط يتيمة للتنظيف.',
      'success'
    );
  });

  // Backup Export (never includes API key)
  container.querySelector('[data-testid="settings-backup-export"]')?.addEventListener('click', () => {
    const fileName = app.exportBackup();
    if (fileName) {
      app.showToast(`تم تصدير النسخة الاحتياطية: ${fileName}`, 'success');
    } else {
      app.showToast('تعذّر تصدير النسخة الاحتياطية.', 'error');
    }
  });

  // Backup Import
  const importInput = container.querySelector('[data-testid="settings-backup-import"]');
  importInput?.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    const modeSelect = container.querySelector('[data-settings-import-mode]');
    const mode = modeSelect?.value === 'replace' ? 'replace' : 'merge';

    try {
      const text = await file.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (_parseErr) {
        throw new Error('ملف النسخة الاحتياطية غير صالح أو يحتوي على JSON تالف.');
      }
      const validation = validateBackupEnvelope(parsed);
      if (!validation.ok) {
        throw new Error(validation.error || 'بنية ملف النسخة الاحتياطية غير صالحة.');
      }

      if (mode === 'replace') {
        const confirmed = await app.confirm({
          title: 'استبدال المكتبة الحالية',
          message: 'سيتم حذف جميع الحصص الحالية واستبدالها بمحتوى ملف النسخة الاحتياطية. هل تريد المتابعة؟',
          confirmLabel: 'استبدال الآن',
          cancelLabel: 'إلغاء',
          danger: true,
        });
        if (!confirmed) {
          importInput.value = '';
          return;
        }
      }
      const res = await app.importBackup(parsed, { mode });
      await refreshStorageMeterUI();
      app.showToast(
        `تم الاستيراد بنجاح: أُضيفت ${res.importedCount} حصة وحُدّثت ${res.updatedCount} حصة.`,
        'success'
      );
    } catch (err) {
      app.showToast(err?.message || 'ملف النسخة الاحتياطية غير صالح أو تالف.', 'error');
    } finally {
      importInput.value = '';
    }
  });

  // Restore sample lessons (NON-DESTRUCTIVE by default!)
  container.querySelector('[data-testid="settings-restore-samples"]')?.addEventListener('click', async () => {
    const res = await app.restoreSampleLessons({ overwrite: false });
    await refreshStorageMeterUI();
    if (res.addedCount > 0) {
      app.showToast(
        `تمت إضافة ${formatArabicCount(res.addedCount, LESSON_FORMS)} نموذجية مع الحفاظ على تعديلاتك (${res.skippedCount} موجودة مسبقاً).`,
        'success'
      );
    } else {
      app.showToast(
        `جميع الحصص النموذجية موجودة مسبقاً (${res.skippedCount}) ولم يتم استبدال أي تعديلات.`,
        'info'
      );
    }
  });

  // Delete all lessons
  container.querySelector('[data-testid="settings-delete-all"]')?.addEventListener('click', async () => {
    const count = (app.getState().lessons || []).length;
    if (count === 0) {
      app.showToast('لا توجد حصص لحذفها.', 'info');
      return;
    }
    const ok = await app.confirm({
      title: 'حذف جميع الحصص والوسائط',
      message: `سيتم حذف ${formatArabicCount(count, LESSON_FORMS)} وجميع ملفات الصوت والفيديو المرتبطة بها نهائياً من هذا الجهاز. هل أنت متأكد؟`,
      confirmLabel: 'حذف الكل نهائياً',
      cancelLabel: 'إلغاء',
      danger: true,
    });
    if (!ok) return;
    await app.deleteAllLessons();
    await refreshStorageMeterUI();
    app.showToast('تم حذف جميع الحصص وملفات الوسائط بنجاح.', 'success');
  });

  // Refresh live quota asynchronously when opening settings
  refreshStorageMeterUI();
}
