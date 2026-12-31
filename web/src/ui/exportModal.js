/**
 * «راصد الحصة» — Accessible Multi-Format Export Modal
 * Guarantees 100% full, non-truncated exports across PDF, TXT, JSON, MD, SRT, VTT & CSV.
 */

import {
  buildLessonCsv,
  buildLessonJson,
  buildLessonMarkdown,
  buildLessonSrt,
  buildLessonText,
  buildLessonVtt,
  buildPrintableReportHtml,
  copyTextToClipboard,
  downloadBlob,
  sanitizeFilename,
} from '../services/exporter.js';
import { escapeHtml, icon, nextElementId, trapFocus } from '../utils/dom.js';

const FORMAT_OPTIONS = Object.freeze([
  { id: 'pdf', label: 'تقرير PDF', ext: 'pdf', mime: 'text/html', icon: 'printer', testId: 'export-format-pdf' },
  { id: 'txt', label: 'نص TXT', ext: 'txt', mime: 'text/plain;charset=utf-8', icon: 'file-text', testId: 'export-format-txt' },
  { id: 'json', label: 'JSON', ext: 'json', mime: 'application/json;charset=utf-8', icon: 'layers', testId: 'export-format-json' },
  { id: 'md', label: 'Markdown', ext: 'md', mime: 'text/markdown;charset=utf-8', icon: 'book', testId: 'export-format-md' },
  { id: 'srt', label: 'ترجمة SRT', ext: 'srt', mime: 'text/plain;charset=utf-8', icon: 'volume', testId: 'export-format-srt' },
  { id: 'vtt', label: 'ترجمة VTT', ext: 'vtt', mime: 'text/vtt;charset=utf-8', icon: 'volume', testId: 'export-format-vtt' },
  { id: 'csv', label: 'جدول CSV', ext: 'csv', mime: 'text/csv;charset=utf-8', icon: 'bar-chart', testId: 'export-format-csv' },
]);

const CSV_KINDS = Object.freeze([
  { id: 'vocabulary', label: 'المصطلحات والمفاهيم' },
  { id: 'strategies', label: 'الاستراتيجيات المرصودة' },
  { id: 'transcript', label: 'النص المفرّغ الكامل' },
]);

let _activeCloseFn = null;

/**
 * Closes any currently open export modal cleanly.
 */
export function closeExportModal() {
  if (typeof _activeCloseFn === 'function') {
    const fn = _activeCloseFn;
    _activeCloseFn = null;
    fn();
  }
}

/**
 * Opens the accessible Export Modal for `lesson`.
 */
export function openExportModal(lesson, app) {
  if (!lesson) {
    app?.showToast?.('لا توجد حصة محددة للتصدير.', 'warning');
    return;
  }

  closeExportModal();

  const modalRoot = document.getElementById('modal-root') || document.body;
  const returnFocusEl = document.activeElement;

  const state = {
    format: 'txt',
    csvKind: 'vocabulary',
    opts: {
      includeOriginal: true,
      includeSummary: true,
      includeClassification: true,
      includeStrategies: true,
      includeTranscript: true,
      includeNotes: true,
    },
  };

  const titleId = nextElementId('export-modal-title');
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('data-export-backdrop', 'true');

  backdrop.innerHTML = `
    <div
      class="modal-dialog modal-lg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="${titleId}"
      data-testid="export-modal"
      tabindex="-1"
    >
      <div class="modal-header">
        <div class="stack-sm" style="gap: 2px; min-width: 0;">
          <h2 id="${titleId}" class="modal-title">تصدير تقرير الحصة</h2>
          <p class="text-subtle truncate" style="font-size: var(--text-xs);">${escapeHtml(lesson.title || '')}</p>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-icon btn-sm"
          data-testid="export-close-btn"
          aria-label="إغلاق نافذة التصدير"
        >
          ${icon('x', 19)}
        </button>
      </div>

      <div class="modal-body">
        <div class="stack-sm">
          <span class="field-label">اختر صيغة التصدير</span>
          <div class="row-wrap" role="group" aria-label="صيغ التصدير المتاحة">
            ${FORMAT_OPTIONS.map(
              (fmt) => `
              <button
                type="button"
                class="filter-chip ${fmt.id === state.format ? 'is-active' : ''}"
                data-testid="${escapeHtml(fmt.testId)}"
                data-export-format="${escapeHtml(fmt.id)}"
                aria-pressed="${fmt.id === state.format ? 'true' : 'false'}"
              >
                ${icon(fmt.icon, 15)}
                <span>${escapeHtml(fmt.label)}</span>
              </button>`
            ).join('')}
          </div>
        </div>

        <div class="stack-sm hidden" data-export-csv-wrap>
          <label class="field-label" for="export-csv-kind">محتوى جدول CSV (متوافق مع Excel بالعربية)</label>
          <select id="export-csv-kind" class="select" data-export-csv-kind style="max-width: 300px;">
            ${CSV_KINDS.map(
              (k) => `<option value="${escapeHtml(k.id)}">${escapeHtml(k.label)}</option>`
            ).join('')}
          </select>
        </div>

        <div class="stack-sm" data-export-sections-wrap>
          <span class="field-label">الأقسام المضمّنة (كاملة بدون اقتطاع)</span>
          <div class="grid-3" style="gap: var(--space-2);">
            ${buildCheckboxHtml('includeTranscript', 'النص المفرّغ الكامل', state.opts.includeTranscript)}
            ${buildCheckboxHtml('includeOriginal', 'النص الأصلي (إنجليزي)', state.opts.includeOriginal)}
            ${buildCheckboxHtml('includeSummary', 'الملخص والمصطلحات', state.opts.includeSummary)}
            ${buildCheckboxHtml('includeClassification', 'التصنيف والتقييم', state.opts.includeClassification)}
            ${buildCheckboxHtml('includeStrategies', 'الاستراتيجيات والأدلة', state.opts.includeStrategies)}
            ${buildCheckboxHtml('includeNotes', 'ملاحظات المشرف', state.opts.includeNotes)}
          </div>
        </div>

        <div class="stack-sm">
          <div class="row-between">
            <span class="field-label">معاينة كاملة للمحتوى</span>
            <span class="text-subtle tabular-nums" data-export-stats style="font-size: var(--text-xs);"></span>
          </div>
          <div data-testid="export-preview" class="export-preview" aria-live="polite"></div>
        </div>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-outline" data-testid="export-copy-btn">
          ${icon('copy', 16)}
          <span>نسخ النص</span>
        </button>
        <button type="button" class="btn btn-primary" data-testid="export-download-btn">
          <span data-export-dl-icon>${icon('download', 16)}</span>
          <span data-export-dl-label>تنزيل الملف</span>
        </button>
      </div>
    </div>
  `;

  function buildOutputContent() {
    switch (state.format) {
      case 'json':
        return buildLessonJson(lesson, state.opts);
      case 'txt':
        return buildLessonText(lesson, state.opts);
      case 'md':
        return buildLessonMarkdown(lesson, state.opts);
      case 'srt':
        return buildLessonSrt(lesson, state.opts);
      case 'vtt':
        return buildLessonVtt(lesson, state.opts);
      case 'csv':
        return buildLessonCsv(lesson, state.csvKind);
      case 'pdf':
        return buildPrintableReportHtml(lesson, state.opts);
      default:
        return buildLessonText(lesson, state.opts);
    }
  }

  function updateUI() {
    const formatMeta = FORMAT_OPTIONS.find((f) => f.id === state.format) || FORMAT_OPTIONS[1];

    backdrop.querySelectorAll('[data-export-format]').forEach((btn) => {
      const isSelected = btn.getAttribute('data-export-format') === state.format;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });

    const csvWrap = backdrop.querySelector('[data-export-csv-wrap]');
    const sectionsWrap = backdrop.querySelector('[data-export-sections-wrap]');
    if (csvWrap) csvWrap.classList.toggle('hidden', state.format !== 'csv');
    if (sectionsWrap) sectionsWrap.classList.toggle('hidden', state.format === 'csv');

    const dlLabel = backdrop.querySelector('[data-export-dl-label]');
    const dlIcon = backdrop.querySelector('[data-export-dl-icon]');
    const copyBtn = backdrop.querySelector('[data-testid="export-copy-btn"]');

    if (state.format === 'pdf') {
      if (dlLabel) dlLabel.textContent = 'طباعة / حفظ PDF';
      if (dlIcon) dlIcon.innerHTML = icon('printer', 16);
      if (copyBtn) copyBtn.classList.add('hidden');
    } else {
      if (dlLabel) dlLabel.textContent = `تنزيل ${formatMeta.ext.toUpperCase()}`;
      if (dlIcon) dlIcon.innerHTML = icon('download', 16);
      if (copyBtn) copyBtn.classList.remove('hidden');
    }

    const previewEl = backdrop.querySelector('[data-testid="export-preview"]');
    const statsEl = backdrop.querySelector('[data-export-stats]');
    const content = buildOutputContent();

    if (statsEl) {
      const segCount = Array.isArray(lesson.segments) ? lesson.segments.length : 0;
      const termCount = Array.isArray(lesson.summary?.keyTerms) ? lesson.summary.keyTerms.length : 0;
      const stCount = Array.isArray(lesson.strategies) ? lesson.strategies.length : 0;
      statsEl.textContent = `${segCount} مقطع · ${termCount} مصطلح · ${stCount} استراتيجية · ${content.length.toLocaleString('en-US')} حرف`;
    }

    if (previewEl) {
      if (state.format === 'pdf') {
        previewEl.setAttribute('dir', 'rtl');
        previewEl.innerHTML = `
          <div class="alert-banner alert-info" style="margin-block-end: var(--space-3);">
            ${icon('printer', 18)}
            <div>
              <strong>جاهز للطباعة أو الحفظ بصيغة PDF بالعربية</strong>
              <p class="text-muted" style="font-size: var(--text-xs); margin-block-start: 2px;">
                يستخدم التقرير خط Tajawal المدمج وتخطيط A4 RTL مخصص. اضغط «طباعة / حفظ PDF» ثم اختر «Save as PDF».
              </p>
            </div>
          </div>
          <div class="export-pdf-sheet">
            ${content}
          </div>
        `;
      } else {
        const isLtr = state.format === 'json' || state.format === 'srt' || state.format === 'vtt';
        previewEl.setAttribute('dir', isLtr ? 'ltr' : 'rtl');
        const pre = document.createElement('pre');
        pre.style.margin = '0';
        pre.style.fontFamily = isLtr ? 'var(--font-mono)' : 'var(--font-sans)';
        pre.style.fontSize = 'var(--text-xs)';
        pre.style.lineHeight = '1.6';
        pre.style.whiteSpace = 'pre-wrap';
        pre.style.wordBreak = 'break-word';
        pre.textContent = content;
        previewEl.innerHTML = '';
        previewEl.appendChild(pre);
      }
    }
  }

  let closed = false;
  let releaseTrap = () => {};

  const close = () => {
    if (closed) return;
    closed = true;
    releaseTrap();
    backdrop.remove();
    if (_activeCloseFn === close) {
      _activeCloseFn = null;
    }
  };

  _activeCloseFn = close;

  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close();
  });

  backdrop.querySelector('[data-testid="export-close-btn"]').addEventListener('click', close);

  backdrop.querySelectorAll('[data-export-format]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.format = btn.getAttribute('data-export-format') || 'txt';
      updateUI();
    });
  });

  const csvSelect = backdrop.querySelector('[data-export-csv-kind]');
  csvSelect.addEventListener('change', () => {
    state.csvKind = csvSelect.value || 'vocabulary';
    updateUI();
  });

  backdrop.querySelectorAll('[data-export-opt]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const key = checkbox.getAttribute('data-export-opt');
      if (key in state.opts) {
        state.opts[key] = checkbox.checked;
        updateUI();
      }
    });
  });

  backdrop.querySelector('[data-testid="export-copy-btn"]').addEventListener('click', async () => {
    const content = buildOutputContent();
    const ok = await copyTextToClipboard(content);
    if (ok) {
      app?.showToast?.('تم نسخ المحتوى الكامل إلى الحافظة.', 'success');
    } else {
      app?.showToast?.('تعذّر النسخ التلقائي إلى الحافظة.', 'error');
    }
  });

  backdrop.querySelector('[data-testid="export-download-btn"]').addEventListener('click', () => {
    const formatMeta = FORMAT_OPTIONS.find((f) => f.id === state.format) || FORMAT_OPTIONS[1];
    const baseName = sanitizeFilename(lesson.title, 'rased-lesson');

    if (state.format === 'pdf') {
      const mount = document.getElementById('print-mount');
      if (mount) {
        mount.innerHTML = buildPrintableReportHtml(lesson, state.opts);
      }
      try {
        window.print();
        app?.showToast?.('تم تجهيز التقرير للطباعة أو الحفظ بصيغة PDF.', 'success');
      } catch (_err) {
        app?.showToast?.('تعذّر فتح نافذة الطباعة في هذا المتصفح.', 'error');
      }
      return;
    }

    const fullContent = buildOutputContent();
    const suffix = state.format === 'csv' ? `-${state.csvKind}` : '';
    const fileName = `${baseName}${suffix}.${formatMeta.ext}`;
    const downloaded = downloadBlob(fullContent, fileName, formatMeta.mime);
    if (downloaded) {
      app?.showToast?.(`تم تنزيل الملف الكامل: ${fileName}`, 'success');
    } else {
      app?.showToast?.('تعذّر تنزيل الملف في هذا المتصفح.', 'error');
    }
  });

  modalRoot.appendChild(backdrop);
  updateUI();

  const dialog = backdrop.querySelector('[role="dialog"]');
  releaseTrap = trapFocus(dialog, {
    onEscape: close,
    returnFocusEl,
  });
}

function buildCheckboxHtml(optKey, label, checked) {
  return `
    <label class="row" style="gap: var(--space-2); padding: 0.45rem 0.65rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-muted); cursor: pointer; font-size: var(--text-xs);">
      <input
        type="checkbox"
        data-export-opt="${escapeHtml(optKey)}"
        ${checked ? 'checked' : ''}
        style="accent-color: var(--primary); width: 16px; height: 16px; flex-shrink: 0;"
      />
      <span>${escapeHtml(label)}</span>
    </label>
  `;
}
