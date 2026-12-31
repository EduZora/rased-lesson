/**
 * «راصد الحصة» — 4-Tab Lesson Detail Studio & Synced Media Player
 * Features:
 *  - Dynamic lesson switcher across all lessons (no hardcoded binary labels)
 *  - Synced audio/video player with playback speed & clickable strategy markers
 *  - Tab 1: IME-safe transcript search, AR/EN toggle, speaker filter, inline edit, copy
 *  - Tab 2: Summary, key points, vocab table + 3D flip flashcards, persisted homework checklist
 *  - Tab 3: Classification, language breakdown bar, 1-5 star rating, persisted objectives, supervisor notes
 *  - Tab 4: Interactive SVG donut chart w/ hover tooltips, distribution bars, filter/sort, jump-to-timestamp
 */

import {
  CONFIDENCE_LABELS,
  CONFIDENCE_SCORES,
  LANGUAGE_LABELS,
  SOURCE_TYPE_LABELS,
  computeLanguageBreakdown,
  formatArabicCount,
  formatDuration,
  normalizeLesson,
  parseTimestampToSeconds,
} from '../models/schema.js';
import { copyTextToClipboard } from '../services/exporter.js';
import { isVideoMime } from '../services/mediaInfo.js';
import {
  debounce,
  escapeHtml,
  formatRelativeDate,
  highlightText,
  icon,
  nextElementId,
  trapFocus,
} from '../utils/dom.js';

const TAB_ORDER = Object.freeze(['transcript', 'summary', 'classification', 'strategies']);
const CHART_COLORS = Object.freeze([
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
]);

let activeSession = null;

function findSegmentIndexForTime(segments, seconds) {
  if (!Array.isArray(segments) || segments.length === 0) return -1;
  const target = Math.max(0, Number(seconds) || 0);
  let bestIdx = 0;

  for (let i = 0; i < segments.length; i += 1) {
    const start = parseTimestampToSeconds(segments[i].startTime);
    const end = parseTimestampToSeconds(segments[i].endTime);
    if (target >= start && (end <= start || target < end)) {
      return i;
    }
    if (start <= target) {
      bestIdx = i;
    }
  }
  return bestIdx;
}

function segmentMatchesFilters(seg, { query, speaker }) {
  if (speaker && speaker !== 'all' && String(seg.speaker || '') !== speaker) {
    return false;
  }
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  return (
    String(seg.arabicText || '').toLowerCase().includes(q) ||
    String(seg.originalText || '').toLowerCase().includes(q) ||
    String(seg.speaker || '').toLowerCase().includes(q) ||
    String(seg.sectionTitle || '').toLowerCase().includes(q) ||
    String(seg.startTime || '').toLowerCase().includes(q)
  );
}

function getEffectiveDuration(lesson, mediaDuration = 0) {
  if (Number.isFinite(mediaDuration) && mediaDuration > 0) {
    return Math.round(mediaDuration);
  }
  if (Number(lesson.durationSeconds) > 0) {
    return Math.round(Number(lesson.durationSeconds));
  }
  let maxSec = 0;
  for (const seg of lesson.segments || []) {
    maxSec = Math.max(maxSec, parseTimestampToSeconds(seg.endTime), parseTimestampToSeconds(seg.startTime));
  }
  for (const st of lesson.strategies || []) {
    maxSec = Math.max(maxSec, parseTimestampToSeconds(st.timestamp));
  }
  return maxSec;
}

function groupStrategyCategories(strategies) {
  const counts = new Map();
  for (const st of strategies || []) {
    const cat = String(st?.category || 'استراتيجيات أخرى').trim() || 'استراتيجيات أخرى';
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([category, count], idx) => ({
      category,
      count,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }))
    .sort((a, b) => b.count - a.count);
}

function removeIndexAndReindex(checkedList, removedIdx) {
  return (Array.isArray(checkedList) ? checkedList : [])
    .filter((i) => i !== removedIdx)
    .map((i) => (i > removedIdx ? i - 1 : i));
}

function closeEditModal(session) {
  if (!session) return;
  if (session.releaseModalTrap) {
    session.releaseModalTrap();
    session.releaseModalTrap = null;
  }
  if (session.editModalEl) {
    session.editModalEl.remove();
    session.editModalEl = null;
  }
}

export function unmountLessonDetailView() {
  if (!activeSession) return;
  const session = activeSession;
  activeSession = null;

  if (typeof session.flushPendingNotes === 'function') {
    session.flushPendingNotes();
  }
  session.mounted = false;

  if (session.saveNotesDebounced?.cancel) {
    session.saveNotesDebounced.cancel();
  }
  if (session.highlightTimeoutId != null) {
    clearTimeout(session.highlightTimeoutId);
    session.highlightTimeoutId = null;
  }
  if (session.mediaCleanup) {
    session.mediaCleanup();
    session.mediaCleanup = null;
  }
  closeEditModal(session);
}

function openMetadataModal(session, app, lesson, onUpdated) {
  closeEditModal(session);

  const modalRoot = document.getElementById('modal-root') || document.body;
  const returnFocusEl = document.activeElement;
  const draftTags = [...(lesson.tags || [])];

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('data-testid', 'edit-lesson-modal-backdrop');

  const titleId = nextElementId('edit-lesson-title');
  backdrop.innerHTML = `
    <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="${titleId}" tabindex="-1">
      <div class="modal-header">
        <h2 id="${titleId}" class="modal-title">تعديل بيانات الحصة والوسوم</h2>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-modal-close aria-label="إغلاق">
          ${icon('x', 18)}
        </button>
      </div>
      <form id="edit-lesson-form" class="modal-body">
        <div class="field">
          <label class="field-label" for="edit-lesson-title-input">عنوان الحصة</label>
          <input type="text" id="edit-lesson-title-input" class="input" required value="${escapeHtml(lesson.title)}" />
        </div>
        <div class="grid-2">
          <div class="field">
            <label class="field-label" for="edit-lesson-subject-input">المادة الدراسية</label>
            <input type="text" id="edit-lesson-subject-input" class="input" value="${escapeHtml(lesson.classification?.subject || '')}" />
          </div>
          <div class="field">
            <label class="field-label" for="edit-lesson-grade-input">الصف الدراسي</label>
            <input type="text" id="edit-lesson-grade-input" class="input" value="${escapeHtml(lesson.classification?.grade || '')}" />
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="edit-lesson-topic-input">موضوع الدرس</label>
          <input type="text" id="edit-lesson-topic-input" class="input" value="${escapeHtml(lesson.classification?.topic || '')}" />
        </div>
        <div class="field">
          <label class="field-label" for="edit-lesson-tag-input">الوسوم</label>
          <div class="row">
            <input type="text" id="edit-lesson-tag-input" class="input" placeholder="أضف وسمًا واضغط إضافة" />
            <button type="button" class="btn btn-outline" id="edit-lesson-tag-add">
              ${icon('plus', 16)}
              <span>إضافة</span>
            </button>
          </div>
          <div id="edit-lesson-tags-list" class="row-wrap" style="margin-top:0.35rem;"></div>
        </div>
      </form>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" data-modal-close>إلغاء</button>
        <button type="submit" form="edit-lesson-form" class="btn btn-primary">
          ${icon('check', 16)}
          <span>حفظ التعديلات</span>
        </button>
      </div>
    </div>
  `;

  const tagsList = backdrop.querySelector('#edit-lesson-tags-list');
  const tagInput = backdrop.querySelector('#edit-lesson-tag-input');
  const tagAddBtn = backdrop.querySelector('#edit-lesson-tag-add');
  const form = backdrop.querySelector('#edit-lesson-form');

  const renderTags = () => {
    if (!tagsList) return;
    if (draftTags.length === 0) {
      tagsList.innerHTML = '<span class="field-hint">لا توجد وسوم مضافة بعد.</span>';
      return;
    }
    tagsList.innerHTML = draftTags
      .map(
        (tag, idx) => `
          <span class="tag-pill">
            <span>${escapeHtml(tag)}</span>
            <button type="button" class="tag-pill-remove" data-remove-tag="${idx}" aria-label="حذف الوسم ${escapeHtml(tag)}">
              ${icon('x', 13)}
            </button>
          </span>
        `
      )
      .join('');
    tagsList.querySelectorAll('[data-remove-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-remove-tag'));
        if (Number.isInteger(idx) && idx >= 0) {
          draftTags.splice(idx, 1);
          renderTags();
        }
      });
    });
  };

  const addTag = () => {
    const val = String(tagInput?.value || '').trim();
    if (!val) return;
    if (!draftTags.includes(val)) {
      draftTags.push(val);
      renderTags();
    }
    if (tagInput) tagInput.value = '';
    tagInput?.focus();
  };

  tagAddBtn?.addEventListener('click', addTag);
  tagInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag();
    }
  });

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeEditModal(session);
  });
  backdrop.querySelectorAll('[data-modal-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeEditModal(session));
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newTitle = String(backdrop.querySelector('#edit-lesson-title-input')?.value || '').trim();
    if (!newTitle) {
      app.showToast('يرجى إدخال عنوان للحصة.', 'warning');
      return;
    }
    const updated = normalizeLesson({
      ...lesson,
      title: newTitle,
      updatedAt: new Date().toISOString(),
      tags: draftTags,
      classification: {
        ...lesson.classification,
        subject: String(backdrop.querySelector('#edit-lesson-subject-input')?.value || '').trim() || 'عام',
        grade: String(backdrop.querySelector('#edit-lesson-grade-input')?.value || '').trim(),
        topic: String(backdrop.querySelector('#edit-lesson-topic-input')?.value || '').trim(),
      },
    });
    await app.upsertLesson(updated);
    closeEditModal(session);
    app.showToast('تم تحديث بيانات الحصة بنجاح.', 'success');
    onUpdated(updated);
  });

  renderTags();
  modalRoot.appendChild(backdrop);
  session.editModalEl = backdrop;
  const dialog = backdrop.querySelector('[role="dialog"]');
  session.releaseModalTrap = trapFocus(dialog, {
    onEscape: () => closeEditModal(session),
    returnFocusEl,
  });
}

export function renderLessonDetailView(container, app) {
  unmountLessonDetailView();

  const state = app.getState();
  const lessons = Array.isArray(state.lessons) ? state.lessons : [];
  const settings = state.settings || {};

  if (lessons.length === 0) {
    container.innerHTML = `
      <div class="view-container">
        <div class="empty-state">
          <span class="empty-state-icon">${icon('book', 28)}</span>
          <h2>لا توجد حصص محفوظة لعرضها</h2>
          <p class="text-muted">ابدأ بتسجيل حصة مباشرة من الميكروفون أو استيراد ملف صوتي/فيديو أو لصق نص الحصة.</p>
          <div class="row-wrap" style="justify-content:center;">
            <button type="button" class="btn btn-primary" data-empty-go="record">
              ${icon('mic', 18)}
              <span>تسجيل حصة</span>
            </button>
            <button type="button" class="btn btn-outline" data-empty-go="import">
              ${icon('upload', 18)}
              <span>استيراد ملف أو نص</span>
            </button>
          </div>
        </div>
      </div>
    `;
    container.querySelectorAll('[data-empty-go]').forEach((btn) => {
      btn.addEventListener('click', () => app.navigate(btn.getAttribute('data-empty-go')));
    });
    return;
  }

  let currentLesson =
    lessons.find((l) => l.id === state.activeLessonId) || lessons[0];

  const requestedTab = state.activeTab || state.routeParams?.tab;
  const initialTab = TAB_ORDER.includes(requestedTab) ? requestedTab : 'transcript';

  const session = {
    mounted: true,
    lessonId: currentLesson.id,
    activeTab: initialTab,
    showOriginal: Boolean(settings.showOriginalByDefault),
    transcriptQuery: '',
    isComposing: false,
    speakerFilter: 'all',
    editingSegmentIdx: -1,
    activeSegmentIdx: -1,
    highlightedSegmentIdx: -1,
    flashcardMode: false,
    flashcardIndex: 0,
    flashcardFlipped: false,
    strategyCategoryFilter: 'all',
    strategySort: 'time', // 'time' | 'confidence' | 'name'
    playbackSpeed: 1,
    mediaEl: null,
    mediaUrl: null,
    mediaDuration: 0,
    mediaCleanup: null,
    highlightTimeoutId: null,
    saveNotesDebounced: null,
    releaseModalTrap: null,
    editModalEl: null,
  };

  activeSession = session;

  const getFreshLesson = () => {
    const all = app.getState().lessons || [];
    return all.find((l) => l.id === session.lessonId) || currentLesson;
  };

  const persistLesson = async (updated) => {
    currentLesson = normalizeLesson({
      ...updated,
      updatedAt: new Date().toISOString(),
    });
    await app.upsertLesson(currentLesson);
    return currentLesson;
  };

  session.pendingNotesText = null;

  session.flushPendingNotes = () => {
    if (session.saveNotesDebounced?.cancel) {
      session.saveNotesDebounced.cancel();
    }
    if (session.pendingNotesText === null) return;
    const textToSave = session.pendingNotesText;
    session.pendingNotesText = null;
    const latest = getFreshLesson();
    if (latest.supervisorNotes !== textToSave) {
      persistLesson({
        ...latest,
        supervisorNotes: textToSave,
      }).catch(() => {});
    }
  };

  session.saveNotesDebounced = debounce(async (notesText) => {
    session.pendingNotesText = null;
    if (!session.mounted) return;
    const latest = getFreshLesson();
    if (latest.supervisorNotes === notesText) return;
    await persistLesson({
      ...latest,
      supervisorNotes: notesText,
    });
    const badge = container.querySelector('#supervisor-notes-status');
    if (badge) {
      badge.textContent = 'تم الحفظ تلقائيًا';
      badge.className = 'badge badge-success';
    }
  }, 400);

  // Build static outer layout shell once; update inner sections cleanly
  container.innerHTML = `
    <div class="view-container detail-layout">
      <section id="detail-header-slot" class="card stack-sm"></section>
      <section id="detail-player-slot" data-testid="audio-player" class="audio-player-bar" aria-label="مشغّل الوسائط والمخطط الزمني"></section>

      <div class="detail-sticky-tabs">
        <div class="tab-bar" role="tablist" aria-label="أقسام تقرير الحصة">
          <button
            type="button"
            role="tab"
            id="detail-tab-transcript"
            data-testid="detail-tab-transcript"
            data-tab="transcript"
            class="tab-btn"
            aria-controls="detail-panel-transcript"
          >
            ${icon('file-text', 16)}
            <span>النص المنظّم</span>
          </button>
          <button
            type="button"
            role="tab"
            id="detail-tab-summary"
            data-testid="detail-tab-summary"
            data-tab="summary"
            class="tab-btn"
            aria-controls="detail-panel-summary"
          >
            ${icon('book', 16)}
            <span>الملخص</span>
          </button>
          <button
            type="button"
            role="tab"
            id="detail-tab-classification"
            data-testid="detail-tab-classification"
            data-tab="classification"
            class="tab-btn"
            aria-controls="detail-panel-classification"
          >
            ${icon('target', 16)}
            <span>التصنيف والتقييم</span>
          </button>
          <button
            type="button"
            role="tab"
            id="detail-tab-strategies"
            data-testid="detail-tab-strategies"
            data-tab="strategies"
            class="tab-btn"
            aria-controls="detail-panel-strategies"
          >
            ${icon('sparkles', 16)}
            <span>الاستراتيجيات</span>
          </button>
        </div>
      </div>

      <div id="detail-panel-transcript" role="tabpanel" aria-labelledby="detail-tab-transcript"></div>
      <div id="detail-panel-summary" role="tabpanel" aria-labelledby="detail-tab-summary"></div>
      <div id="detail-panel-classification" role="tabpanel" aria-labelledby="detail-tab-classification"></div>
      <div id="detail-panel-strategies" role="tabpanel" aria-labelledby="detail-tab-strategies"></div>
    </div>
  `;

  const headerSlot = container.querySelector('#detail-header-slot');
  const playerSlot = container.querySelector('#detail-player-slot');
  const tabPanels = {
    transcript: container.querySelector('#detail-panel-transcript'),
    summary: container.querySelector('#detail-panel-summary'),
    classification: container.querySelector('#detail-panel-classification'),
    strategies: container.querySelector('#detail-panel-strategies'),
  };
  const tabButtons = Array.from(container.querySelectorAll('[role="tab"][data-tab]'));

  function renderHeader() {
    if (!headerSlot) return;
    const allLessons = app.getState().lessons || [];
    const lesson = getFreshLesson();
    const langLabel = LANGUAGE_LABELS[lesson.detectedLanguage] || lesson.detectedLanguage;
    const langCls =
      lesson.detectedLanguage === 'ar'
        ? 'badge-lang-ar'
        : lesson.detectedLanguage === 'en'
          ? 'badge-lang-en'
          : 'badge-lang-mixed';
    const srcLabel = SOURCE_TYPE_LABELS[lesson.sourceType] || lesson.sourceType;
    const ratingVal = Number(lesson.classification?.overallRating) || 0;

    headerSlot.innerHTML = `
      <div class="row-between">
        <div class="row-wrap" style="gap:0.5rem;">
          <button type="button" class="btn btn-ghost btn-sm" id="detail-back-home">
            ${icon('chevron-right', 16)}
            <span>المكتبة</span>
          </button>
          <span class="badge ${langCls}">${icon('globe', 13)}<span>${escapeHtml(langLabel)}</span></span>
          <span class="badge">${escapeHtml(srcLabel)}</span>
          ${lesson.durationSeconds > 0 ? `<span class="badge tabular-nums">${icon('clock', 13)}<span>${escapeHtml(formatDuration(lesson.durationSeconds))}</span></span>` : ''}
          ${ratingVal > 0 ? `<span class="badge badge-warning tabular-nums">${icon('star', 13)}<span dir="ltr" class="tabular-nums">${escapeHtml(ratingVal.toFixed(1))} / 5</span></span>` : ''}
        </div>

        <div class="row-wrap" style="gap:0.45rem;">
          ${allLessons.length > 1 ? `
            <label class="sr-only" for="detail-lesson-switcher">تبديل الحصة</label>
            <select id="detail-lesson-switcher" class="select" style="width:auto; min-width:220px; max-width:min(360px, 100%); min-height:36px; padding-block:0.3rem;">
              ${allLessons
                .map(
                  (item) => `<option value="${escapeHtml(item.id)}" ${item.id === lesson.id ? 'selected' : ''}>${escapeHtml(item.title)}</option>`
                )
                .join('')}
            </select>
          ` : ''}
          <button type="button" class="btn btn-outline btn-sm" data-testid="rename-lesson-btn" id="detail-rename-btn">
            ${icon('edit', 15)}
            <span>تعديل</span>
          </button>
          <button type="button" class="btn btn-primary btn-sm" data-testid="export-btn" id="detail-export-btn">
            ${icon('download', 15)}
            <span>تصدير</span>
          </button>
          <button type="button" class="btn btn-danger-soft btn-sm" data-testid="delete-lesson-btn" id="detail-delete-btn">
            ${icon('trash', 15)}
            <span>حذف</span>
          </button>
        </div>
      </div>

      <h1 data-testid="detail-title" style="font-size: clamp(1.3rem, 2.2vw, 1.75rem); line-height:1.3; overflow-wrap:anywhere;">
        ${escapeHtml(lesson.title)}
      </h1>

      <div class="row-wrap field-hint">
        <span>${escapeHtml(lesson.classification?.subject || 'عام')}</span>
        ${lesson.classification?.grade ? `<span>• ${escapeHtml(lesson.classification.grade)}</span>` : ''}
        ${lesson.classification?.topic ? `<span style="overflow-wrap:anywhere; word-break:break-word; min-width:0; max-width:100%;">• ${escapeHtml(lesson.classification.topic)}</span>` : ''}
        ${lesson.createdAt ? `<span>• ${escapeHtml(formatRelativeDate(lesson.createdAt))}</span>` : ''}
      </div>
      ${lesson.sourceUrl ? `<div class="row-wrap"><a class="btn btn-outline btn-sm" href="${escapeHtml(lesson.sourceUrl)}" target="_blank" rel="noopener noreferrer">${icon('external-link', 14)}<span>فتح مصدر الفيديو</span></a></div>` : ''}

      ${Array.isArray(lesson.tags) && lesson.tags.length > 0 ? `
        <div class="row-wrap" style="gap:6px; margin-block-start:2px;">
          ${lesson.tags.map((t) => `<span class="tag-pill">${icon('tag', 12)}<span>${escapeHtml(t)}</span></span>`).join('')}
        </div>
      ` : ''}
    `;

    headerSlot.querySelector('#detail-back-home')?.addEventListener('click', () => {
      app.navigate('home');
    });
    headerSlot.querySelector('#detail-lesson-switcher')?.addEventListener('change', (e) => {
      const nextId = e.target.value;
      if (nextId && nextId !== lesson.id) {
        app.navigate('detail', { id: nextId, tab: session.activeTab });
      }
    });
    headerSlot.querySelector('#detail-rename-btn')?.addEventListener('click', () => {
      openMetadataModal(session, app, getFreshLesson(), () => {
        renderHeader();
        renderClassificationTab();
      });
    });
    headerSlot.querySelector('#detail-export-btn')?.addEventListener('click', () => {
      if (typeof app.openExportModal === 'function') {
        app.openExportModal(getFreshLesson());
      }
    });
    headerSlot.querySelector('#detail-delete-btn')?.addEventListener('click', async () => {
      const fresh = getFreshLesson();
      const confirmed = await app.confirm({
        title: 'حذف الحصة الدراسية',
        message: `هل أنت متأكد من حذف «${fresh.title}» نهائيًا من التخزين المحلي؟`,
        confirmLabel: 'حذف نهائيًا',
        cancelLabel: 'إلغاء',
        danger: true,
      });
      if (!confirmed || !session.mounted) return;
      await app.deleteLesson(fresh.id);
      app.showToast('تم حذف الحصة بنجاح.', 'success');
      app.navigate('home');
    });
  }

  function renderTimelineMarkersHtml(lesson, effectiveDur) {
    const strategies = Array.isArray(lesson.strategies) ? lesson.strategies : [];
    if (strategies.length === 0 || effectiveDur <= 0) return '';
    return strategies
      .map((st, idx) => {
        const sec = parseTimestampToSeconds(st.timestamp);
        const pct = Math.max(0, Math.min(100, (sec / effectiveDur) * 100));
        const label = `${st.name} (${st.timestamp})`;
        return `
          <button
            type="button"
            class="strategy-marker"
            style="inset-inline-start: ${pct.toFixed(2)}%;"
            data-marker-idx="${idx}"
            data-marker-sec="${sec}"
            title="${escapeHtml(label)}"
            aria-label="الانتقال إلى استراتيجية ${escapeHtml(label)}"
          ></button>
        `;
      })
      .join('');
  }

  function wireTimelineMarkers(rootEl, lesson) {
    rootEl.querySelectorAll('[data-marker-sec]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sec = Number(btn.getAttribute('data-marker-sec')) || 0;
        const idx = findSegmentIndexForTime(lesson.segments, sec);
        jumpToTimestamp(sec, idx);
      });
    });
  }

  function mountPlayer(mediaUrl) {
    if (!playerSlot || !session.mounted) return;
    if (session.mediaCleanup) {
      session.mediaCleanup();
      session.mediaCleanup = null;
    }
    session.mediaEl = null;
    session.mediaUrl = mediaUrl || null;

    const lesson = getFreshLesson();
    const effectiveDur = getEffectiveDuration(lesson, session.mediaDuration);

    if (!mediaUrl) {
      playerSlot.innerHTML = `
        <div class="row-between">
          <div class="row" style="gap:0.5rem;">
            ${icon('info', 17, 'text-subtle')}
            <span class="field-hint">لا يوجد ملف وسائط مرفق — انقر على أي توقيت للانتقال للنص</span>
          </div>
          <div class="row-wrap" style="gap:0.4rem;">
            ${effectiveDur > 0 ? `<span class="badge badge-info tabular-nums">${icon('clock', 13)}<span dir="ltr">${escapeHtml(formatDuration(effectiveDur))}</span></span>` : ''}
            ${lesson.strategies?.length > 0 ? `<span class="badge tabular-nums">${escapeHtml(formatArabicCount(lesson.strategies.length, { zero: 'لا استراتيجيات', one: 'علامة واحدة', two: 'علامتان', few: 'علامات', many: 'علامة' }))} على الخط الزمني</span>` : ''}
          </div>
        </div>
        ${lesson.strategies?.length > 0 && effectiveDur > 0 ? `
          <div class="timeline-track" role="group" aria-label="علامات استراتيجيات التعلّم النشط">
            <div class="timeline-progress" style="width:0%;"></div>
            ${renderTimelineMarkersHtml(lesson, effectiveDur)}
          </div>
        ` : ''}
      `;
      wireTimelineMarkers(playerSlot, lesson);
      return;
    }

    const isVideo = isVideoMime(lesson.mediaMimeType || '');
    const mediaTag = isVideo
      ? `<video id="detail-media-el" preload="metadata" src="${escapeHtml(mediaUrl)}" style="width:100%; max-height:300px; border-radius:var(--radius-md); background:#000;"></video>`
      : `<audio id="detail-media-el" preload="metadata" src="${escapeHtml(mediaUrl)}"></audio>`;

    playerSlot.innerHTML = `
      ${mediaTag}
      <div class="row-wrap" style="gap:0.75rem; align-items:center;">
        <button type="button" class="btn btn-primary btn-icon" id="player-play-btn" aria-label="تشغيل أو إيقاف مؤقت">
          ${icon('play', 18)}
        </button>

        <span id="player-current-time" class="field-hint tabular-nums ltr">00:00</span>

        <div class="timeline-track" id="player-timeline-track" style="flex:1; min-width:140px;" role="slider" aria-label="شريط التقدّم الزمني" aria-valuemin="0" aria-valuemax="${effectiveDur}" aria-valuenow="0" tabindex="0">
          <div class="timeline-progress" id="player-progress-bar" style="width:0%;"></div>
          <div id="player-markers-layer">${renderTimelineMarkersHtml(lesson, effectiveDur)}</div>
        </div>

        <span id="player-total-time" class="field-hint tabular-nums ltr">${escapeHtml(formatDuration(effectiveDur))}</span>

        <label class="sr-only" for="player-speed">سرعة التشغيل</label>
        <select id="player-speed" data-testid="player-speed" class="select" style="width:auto; min-width:78px; min-height:34px; padding:0.2rem 0.5rem;">
          <option value="0.75">0.75x</option>
          <option value="1" selected>1x</option>
          <option value="1.25">1.25x</option>
          <option value="1.5">1.5x</option>
          <option value="2">2x</option>
        </select>
      </div>
    `;

    const mediaEl = playerSlot.querySelector('#detail-media-el');
    const playBtn = playerSlot.querySelector('#player-play-btn');
    const curTimeEl = playerSlot.querySelector('#player-current-time');
    const totTimeEl = playerSlot.querySelector('#player-total-time');
    const trackEl = playerSlot.querySelector('#player-timeline-track');
    const progressBar = playerSlot.querySelector('#player-progress-bar');
    const markersLayer = playerSlot.querySelector('#player-markers-layer');
    const speedSel = playerSlot.querySelector('#player-speed');

    session.mediaEl = mediaEl;
    if (speedSel) {
      speedSel.value = String(session.playbackSpeed || 1);
      mediaEl.playbackRate = Number(speedSel.value) || 1;
    }

    const syncUi = () => {
      const dur = getEffectiveDuration(getFreshLesson(), mediaEl.duration);
      const cur = Number(mediaEl.currentTime) || 0;
      const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
      if (curTimeEl) curTimeEl.textContent = formatDuration(cur);
      if (totTimeEl) totTimeEl.textContent = formatDuration(dur);
      if (progressBar) progressBar.style.width = `${pct.toFixed(2)}%`;
      if (trackEl) {
        trackEl.setAttribute('aria-valuemax', String(dur));
        trackEl.setAttribute('aria-valuenow', String(Math.round(cur)));
      }
      if (playBtn) {
        playBtn.innerHTML = icon(mediaEl.paused ? 'play' : 'pause', 18);
      }

      // Real-time highlight of active transcript segment
      const segIdx = findSegmentIndexForTime(getFreshLesson().segments, cur);
      if (segIdx !== session.activeSegmentIdx) {
        session.activeSegmentIdx = segIdx;
        const listEl = tabPanels.transcript?.querySelector('#detail-segments-list');
        if (listEl) {
          listEl.querySelectorAll('.transcript-segment').forEach((card) => {
            const cIdx = Number(card.getAttribute('data-seg-idx'));
            card.classList.toggle('is-active', cIdx === segIdx);
          });
        }
      }
    };

    const onLoadedMeta = () => {
      if (Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
        session.mediaDuration = mediaEl.duration;
        const dur = getEffectiveDuration(getFreshLesson(), mediaEl.duration);
        if (markersLayer) {
          markersLayer.innerHTML = renderTimelineMarkersHtml(getFreshLesson(), dur);
          wireTimelineMarkers(markersLayer, getFreshLesson());
        }
      }
      syncUi();
    };

    const onPlayClick = () => {
      if (mediaEl.paused) {
        mediaEl.play().catch(() => {});
      } else {
        mediaEl.pause();
      }
    };

    const onSpeedChange = () => {
      const rate = Number(speedSel.value) || 1;
      session.playbackSpeed = rate;
      mediaEl.playbackRate = rate;
    };

    const onTrackClick = (e) => {
      if (!trackEl) return;
      const rect = trackEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const isRtl = getComputedStyle(trackEl).direction === 'rtl';
      const ratio = isRtl
        ? (rect.right - e.clientX) / rect.width
        : (e.clientX - rect.left) / rect.width;
      const clamped = Math.max(0, Math.min(1, ratio));
      const dur = getEffectiveDuration(getFreshLesson(), mediaEl.duration);
      if (dur > 0) {
        mediaEl.currentTime = clamped * dur;
        syncUi();
      }
    };

    const onTrackKeyDown = (e) => {
      const dur = getEffectiveDuration(getFreshLesson(), mediaEl.duration);
      if (dur <= 0) return;
      const isRtl = getComputedStyle(trackEl).direction === 'rtl';
      const forward = isRtl ? e.key === 'ArrowLeft' : e.key === 'ArrowRight';
      const back = isRtl ? e.key === 'ArrowRight' : e.key === 'ArrowLeft';
      if (forward || back) {
        e.preventDefault();
        const delta = forward ? 5 : -5;
        mediaEl.currentTime = Math.max(0, Math.min(dur, (mediaEl.currentTime || 0) + delta));
        syncUi();
      }
    };

    mediaEl.addEventListener('loadedmetadata', onLoadedMeta);
    mediaEl.addEventListener('timeupdate', syncUi);
    mediaEl.addEventListener('play', syncUi);
    mediaEl.addEventListener('pause', syncUi);
    mediaEl.addEventListener('ended', syncUi);
    playBtn?.addEventListener('click', onPlayClick);
    speedSel?.addEventListener('change', onSpeedChange);
    trackEl?.addEventListener('click', onTrackClick);
    trackEl?.addEventListener('keydown', onTrackKeyDown);
    if (markersLayer) wireTimelineMarkers(markersLayer, lesson);

    session.mediaCleanup = () => {
      mediaEl.pause();
      mediaEl.removeEventListener('loadedmetadata', onLoadedMeta);
      mediaEl.removeEventListener('timeupdate', syncUi);
      mediaEl.removeEventListener('play', syncUi);
      mediaEl.removeEventListener('pause', syncUi);
      mediaEl.removeEventListener('ended', syncUi);
    };
  }

  function resolveAndMountPlayer() {
    const lesson = getFreshLesson();
    if (!lesson.mediaId || typeof app.getMediaObjectUrl !== 'function') {
      mountPlayer(null);
      return;
    }
    const maybeUrl = app.getMediaObjectUrl(lesson);
    if (typeof maybeUrl === 'string') {
      mountPlayer(maybeUrl);
      return;
    }
    if (maybeUrl && typeof maybeUrl.then === 'function') {
      mountPlayer(null);
      maybeUrl
        .then((url) => {
          if (session.mounted && url) {
            mountPlayer(url);
          }
        })
        .catch(() => {
          if (session.mounted) mountPlayer(null);
        });
      return;
    }
    mountPlayer(null);
  }

  function setActiveTab(nextTab, { focusTab = false } = {}) {
    const valid = TAB_ORDER.includes(nextTab) ? nextTab : 'transcript';
    session.activeTab = valid;
    if (typeof app.setActiveTab === 'function') {
      app.setActiveTab(valid);
    }

    tabButtons.forEach((btn) => {
      const t = btn.getAttribute('data-tab');
      const isSelected = t === valid;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.setAttribute('tabindex', isSelected ? '0' : '-1');
      if (isSelected && focusTab) btn.focus();
    });

    TAB_ORDER.forEach((t) => {
      tabPanels[t]?.classList.toggle('hidden', t !== valid);
    });
  }

  function seekAndHighlightSegment(sec, segIdx) {
    if (session.mediaEl && Number.isFinite(sec)) {
      try {
        session.mediaEl.currentTime = Math.max(0, sec);
      } catch (_ignore) {
        // Media might not be ready yet
      }
    }
    session.highlightedSegmentIdx = segIdx;
    const listEl = tabPanels.transcript?.querySelector('#detail-segments-list');
    if (!listEl || segIdx < 0) return;

    listEl.querySelectorAll('.transcript-segment').forEach((card) => {
      const cIdx = Number(card.getAttribute('data-seg-idx'));
      card.classList.toggle('is-highlighted', cIdx === segIdx);
    });

    const targetEl = listEl.querySelector(`[data-seg-idx="${segIdx}"]`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    if (session.highlightTimeoutId != null) clearTimeout(session.highlightTimeoutId);
    session.highlightTimeoutId = setTimeout(() => {
      if (!session.mounted) return;
      session.highlightedSegmentIdx = -1;
      listEl.querySelectorAll('.transcript-segment.is-highlighted').forEach((card) => {
        card.classList.remove('is-highlighted');
      });
    }, 2400);
  }

  function jumpToTimestamp(sec, explicitSegIdx = -1) {
    const lesson = getFreshLesson();
    const targetIdx =
      explicitSegIdx >= 0
        ? explicitSegIdx
        : findSegmentIndexForTime(lesson.segments, sec);

    setActiveTab('transcript');

    // Clear ONLY the filter(s) that currently hide the target segment
    const targetSeg = targetIdx >= 0 ? lesson.segments[targetIdx] : null;
    if (targetSeg) {
      let clearedAny = false;
      let clearedSearch = false;

      if (session.transcriptQuery) {
        const matchesQuery = segmentMatchesFilters(targetSeg, {
          query: session.transcriptQuery,
          speaker: 'all',
        });
        if (!matchesQuery) {
          session.transcriptQuery = '';
          const searchInput = tabPanels.transcript?.querySelector('[data-testid="transcript-search"]');
          if (searchInput) searchInput.value = '';
          clearedAny = true;
          clearedSearch = true;
        }
      }

      if (session.speakerFilter !== 'all') {
        const matchesSpeaker = segmentMatchesFilters(targetSeg, {
          query: '',
          speaker: session.speakerFilter,
        });
        if (!matchesSpeaker) {
          session.speakerFilter = 'all';
          const speakerSel = tabPanels.transcript?.querySelector('#transcript-speaker-filter');
          if (speakerSel) speakerSel.value = 'all';
          clearedAny = true;
        }
      }

      if (clearedAny) {
        renderSegmentsListOnly();
        if (clearedSearch) {
          app.showToast('تم مسح البحث لإظهار المقطع المطلوب.', 'info');
        }
      }
    }

    requestAnimationFrame(() => seekAndHighlightSegment(sec, targetIdx));
  }

  /* =========================================================
     Tab 1: Transcript (IME-safe search, AR/EN toggle, edit)
     ========================================================= */

  function renderSegmentsListOnly() {
    const listEl = tabPanels.transcript?.querySelector('#detail-segments-list');
    const countEl = tabPanels.transcript?.querySelector('#transcript-match-count');
    if (!listEl) return;

    const lesson = getFreshLesson();
    const segments = Array.isArray(lesson.segments) ? lesson.segments : [];
    const filtered = segments
      .map((seg, idx) => ({ seg, idx }))
      .filter(({ seg }) =>
        segmentMatchesFilters(seg, {
          query: session.transcriptQuery,
          speaker: session.speakerFilter,
        })
      );

    if (countEl) {
      countEl.textContent = session.transcriptQuery || session.speakerFilter !== 'all'
        ? `${filtered.length} من ${segments.length} مقطع`
        : formatArabicCount(segments.length, {
            zero: 'لا مقاطع',
            one: 'مقطع واحد',
            two: 'مقطعان',
            few: 'مقاطع',
            many: 'مقطعًا',
          });
    }

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state" style="padding:2.5rem 1.5rem;">
          <span class="empty-state-icon">${icon('search', 24)}</span>
          <p class="text-muted">${segments.length === 0 ? 'لا يوجد نص مفرّغ لهذه الحصة بعد.' : 'لا توجد مقاطع تطابق عبارة البحث أو المتحدث المحدد.'}</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map(({ seg, idx }) => {
        const isEditing = session.editingSegmentIdx === idx;
        const isActive = session.activeSegmentIdx === idx;
        const isHighlighted = session.highlightedSegmentIdx === idx;
        const hasDiff =
          seg.hasOriginalDifference &&
          seg.originalText &&
          seg.originalText !== seg.arabicText;

        const langBadgeCls =
          seg.detectedLanguage === 'en'
            ? 'badge-lang-en'
            : seg.detectedLanguage === 'mixed'
              ? 'badge-lang-mixed'
              : 'badge-lang-ar';

        return `
          <article
            class="transcript-segment ${isActive ? 'is-active' : ''} ${isHighlighted ? 'is-highlighted' : ''}"
            data-seg-idx="${idx}"
          >
            <div class="transcript-segment-meta">
              <div class="row-wrap" style="gap:0.45rem;">
                <button
                  type="button"
                  class="btn btn-outline btn-sm tabular-nums ltr"
                  data-seg-seek="${idx}"
                  title="الانتقال إلى ${escapeHtml(seg.startTime)}"
                >
                  ${icon('clock', 13)}
                  <span>${escapeHtml(seg.startTime)}${seg.endTime && seg.endTime !== seg.startTime ? ` – ${escapeHtml(seg.endTime)}` : ''}</span>
                </button>
                ${seg.speaker ? `<span class="badge">${escapeHtml(seg.speaker)}</span>` : ''}
                ${seg.sectionTitle ? `<span class="badge badge-info">${highlightText(seg.sectionTitle, session.transcriptQuery)}</span>` : ''}
                <span class="badge ${langBadgeCls}">${escapeHtml(LANGUAGE_LABELS[seg.detectedLanguage] || seg.detectedLanguage)}</span>
              </div>
              <div class="row" style="gap:0.25rem;">
                <button type="button" class="btn btn-ghost btn-icon btn-sm" data-seg-copy="${idx}" aria-label="نسخ هذا المقطع" title="نسخ المقطع">
                  ${icon('copy', 15)}
                </button>
                <button type="button" class="btn btn-ghost btn-icon btn-sm" data-seg-edit="${idx}" aria-label="تعديل هذا المقطع" title="تعديل النص">
                  ${icon('edit', 15)}
                </button>
              </div>
            </div>

            ${isEditing ? `
              <div class="stack-sm">
                <textarea class="textarea" data-seg-edit-area="${idx}" style="min-height:96px;">${escapeHtml(seg.arabicText)}</textarea>
                <div class="row" style="justify-content:flex-end; gap:0.5rem;">
                  <button type="button" class="btn btn-outline btn-sm" data-seg-edit-cancel="${idx}">إلغاء</button>
                  <button type="button" class="btn btn-primary btn-sm" data-seg-edit-save="${idx}">
                    ${icon('check', 14)}
                    <span>حفظ التعديل</span>
                  </button>
                </div>
              </div>
            ` : `
              <p class="transcript-arabic">${highlightText(seg.arabicText, session.transcriptQuery)}</p>
              ${session.showOriginal && hasDiff ? `
                <div class="transcript-original" dir="ltr">
                  <div class="field-hint" style="margin-bottom:4px; direction:rtl; text-align:right;">النص الأصلي المنطوق:</div>
                  <div>${highlightText(seg.originalText, session.transcriptQuery)}</div>
                </div>
              ` : ''}
            `}
          </article>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-seg-seek]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-seg-seek'));
        const seg = getFreshLesson().segments[idx];
        if (!seg) return;
        const sec = parseTimestampToSeconds(seg.startTime);
        seekAndHighlightSegment(sec, idx);
        if (session.mediaEl) {
          session.mediaEl.play().catch(() => {});
        }
      });
    });

    listEl.querySelectorAll('[data-seg-copy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-seg-copy'));
        const seg = getFreshLesson().segments[idx];
        if (!seg) return;
        const lines = [`[${seg.startTime}] ${seg.speaker ? `${seg.speaker}: ` : ''}${seg.arabicText}`];
        if (session.showOriginal && seg.hasOriginalDifference && seg.originalText !== seg.arabicText) {
          lines.push(seg.originalText);
        }
        const ok = await copyTextToClipboard(lines.join('\n'));
        app.showToast(ok ? 'تم نسخ المقطع.' : 'تعذّر النسخ للحافظة.', ok ? 'success' : 'error');
      });
    });

    listEl.querySelectorAll('[data-seg-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-seg-edit'));
        session.editingSegmentIdx = session.editingSegmentIdx === idx ? -1 : idx;
        renderSegmentsListOnly();
        if (session.editingSegmentIdx === idx) {
          listEl.querySelector(`[data-seg-edit-area="${idx}"]`)?.focus();
        }
      });
    });

    listEl.querySelectorAll('[data-seg-edit-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        session.editingSegmentIdx = -1;
        renderSegmentsListOnly();
      });
    });

    listEl.querySelectorAll('[data-seg-edit-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-seg-edit-save'));
        const area = listEl.querySelector(`[data-seg-edit-area="${idx}"]`);
        const nextText = String(area?.value || '').trim();
        if (!nextText) {
          app.showToast('لا يمكن حفظ مقطع فارغ.', 'warning');
          return;
        }
        const latest = getFreshLesson();
        const updatedSegments = latest.segments.map((seg, i) =>
          i === idx
            ? {
                ...seg,
                arabicText: nextText,
                hasOriginalDifference: Boolean(seg.originalText && seg.originalText !== nextText),
              }
            : seg
        );
        await persistLesson({
          ...latest,
          segments: updatedSegments,
          languageBreakdown: computeLanguageBreakdown(updatedSegments),
        });
        session.editingSegmentIdx = -1;
        renderSegmentsListOnly();
        renderClassificationTab();
        app.showToast('تم حفظ تعديل المقطع.', 'success');
      });
    });
  }

  function renderTranscriptTab() {
    const panel = tabPanels.transcript;
    if (!panel) return;
    const lesson = getFreshLesson();
    const speakers = Array.from(
      new Set((lesson.segments || []).map((s) => String(s.speaker || '').trim()).filter(Boolean))
    );

    panel.innerHTML = `
      <div class="stack">
        <div class="card card-compact stack-sm">
          <div class="row-between" style="gap:0.75rem;">
            <div class="search-box" style="max-width:440px;">
              <span class="search-box-icon">${icon('search', 17)}</span>
              <input
                type="search"
                class="input"
                data-testid="transcript-search"
                id="transcript-search-input"
                placeholder="ابحث داخل النص المفرّغ أو العناوين…"
                value="${escapeHtml(session.transcriptQuery)}"
                autocomplete="off"
              />
              <button
                type="button"
                class="search-box-clear ${session.transcriptQuery ? '' : 'hidden'}"
                id="transcript-search-clear"
                aria-label="مسح البحث"
              >
                ${icon('x', 15)}
              </button>
            </div>

            <div class="row-wrap" style="gap:0.5rem;">
              ${speakers.length > 1 ? `
                <label class="sr-only" for="transcript-speaker-filter">تصفية حسب المتحدث</label>
                <select id="transcript-speaker-filter" class="select" style="width:auto; min-height:38px; padding-block:0.25rem;">
                  <option value="all">جميع المتحدثين</option>
                  ${speakers
                    .map(
                      (sp) => `<option value="${escapeHtml(sp)}" ${session.speakerFilter === sp ? 'selected' : ''}>${escapeHtml(sp)}</option>`
                    )
                    .join('')}
                </select>
              ` : ''}

              <button
                type="button"
                class="filter-chip ${session.showOriginal ? 'is-active' : ''}"
                data-testid="toggle-original"
                id="toggle-original-btn"
                aria-pressed="${session.showOriginal ? 'true' : 'false'}"
              >
                ${icon('globe', 15)}
                <span>عرض النص الأصلي</span>
              </button>

              <button type="button" class="btn btn-outline btn-sm" id="copy-full-transcript-btn">
                ${icon('copy', 15)}
                <span>نسخ النص كاملًا</span>
              </button>
            </div>
          </div>
          <div class="row-between">
            <span id="transcript-match-count" class="field-hint"></span>
            <span class="field-hint">انقر على التوقيت للاستماع أو على قلم التحرير لتصحيح الصياغة.</span>
          </div>
        </div>

        <div id="detail-segments-list" class="stack-sm"></div>
      </div>
    `;

    const searchInput = panel.querySelector('#transcript-search-input');
    const clearBtn = panel.querySelector('#transcript-search-clear');
    const speakerSel = panel.querySelector('#transcript-speaker-filter');
    const toggleOrigBtn = panel.querySelector('#toggle-original-btn');

    const applySearch = () => {
      session.transcriptQuery = searchInput?.value || '';
      clearBtn?.classList.toggle('hidden', !session.transcriptQuery);
      renderSegmentsListOnly();
    };

    // IME-safe search updates ONLY #detail-segments-list (never re-renders input!)
    searchInput?.addEventListener('compositionstart', () => {
      session.isComposing = true;
    });
    searchInput?.addEventListener('compositionend', () => {
      session.isComposing = false;
      applySearch();
    });
    searchInput?.addEventListener('input', () => {
      if (!session.isComposing) applySearch();
    });
    clearBtn?.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      applySearch();
      searchInput?.focus();
    });

    speakerSel?.addEventListener('change', () => {
      session.speakerFilter = speakerSel.value;
      renderSegmentsListOnly();
    });

    toggleOrigBtn?.addEventListener('click', () => {
      session.showOriginal = !session.showOriginal;
      toggleOrigBtn.classList.toggle('is-active', session.showOriginal);
      toggleOrigBtn.setAttribute('aria-pressed', session.showOriginal ? 'true' : 'false');
      renderSegmentsListOnly();
    });

    panel.querySelector('#copy-full-transcript-btn')?.addEventListener('click', async () => {
      const fresh = getFreshLesson();
      const text = (fresh.segments || [])
        .map((seg) => {
          const head = `[${seg.startTime}]${seg.speaker ? ` ${seg.speaker}` : ''}${seg.sectionTitle ? ` — ${seg.sectionTitle}` : ''}`;
          const lines = [head, seg.arabicText];
          if (session.showOriginal && seg.hasOriginalDifference && seg.originalText !== seg.arabicText) {
            lines.push(`(${seg.originalText})`);
          }
          return lines.join('\n');
        })
        .join('\n\n');
      const ok = await copyTextToClipboard(text);
      app.showToast(ok ? 'تم نسخ التفريغ الكامل للحافظة.' : 'تعذّر النسخ.', ok ? 'success' : 'error');
    });

    renderSegmentsListOnly();
  }

  /* =========================================================
     Tab 2: Summary (Key points, Vocab / Flashcards, Homework)
     ========================================================= */

  function renderSummaryTab() {
    const panel = tabPanels.summary;
    if (!panel) return;
    const lesson = getFreshLesson();
    const sum = lesson.summary || {};
    const keyTerms = Array.isArray(sum.keyTerms) ? sum.keyTerms : [];
    const homework = Array.isArray(sum.homeworkAndActions) ? sum.homeworkAndActions : [];
    const checkedHw = new Set(Array.isArray(lesson.checkedHomework) ? lesson.checkedHomework : []);

    if (session.flashcardIndex >= keyTerms.length) session.flashcardIndex = 0;

    const currentCard = keyTerms[session.flashcardIndex] || null;

    const vocabMarkup = session.flashcardMode && keyTerms.length > 0
      ? `
        <div class="stack">
          <div class="row-between">
            <span class="field-hint">انقر على البطاقة لقلبها واستعراض المعنى والتعريف</span>
            <span class="badge badge-info tabular-nums"><span dir="ltr" class="tabular-nums">${session.flashcardIndex + 1} / ${keyTerms.length}</span></span>
          </div>

          <button
            type="button"
            class="flashcard ${session.flashcardFlipped ? 'is-flipped' : ''}"
            id="flashcard-focus-btn"
            style="width:100%; max-width:520px; margin-inline:auto; min-height:200px;"
            aria-label="قلب بطاقة المصطلح"
          >
            <div class="flashcard-inner" style="min-height:200px;">
              <div class="flashcard-face">
                <span class="badge badge-lang-en">المصطلح</span>
                <strong style="font-size:1.35rem;" class="ltr">${escapeHtml(currentCard.term)}</strong>
                <span class="field-hint">اضغط لإظهار المعنى بالعربية</span>
              </div>
              <div class="flashcard-face flashcard-back">
                <span class="badge badge-lang-ar">المعنى والتعريف</span>
                <strong style="font-size:1.15rem;">${escapeHtml(currentCard.arabicMeaning || currentCard.term)}</strong>
                <p class="text-muted" style="font-size:0.9rem;">${escapeHtml(currentCard.definition || '')}</p>
              </div>
            </div>
          </button>

          <div class="row" style="justify-content:center; gap:0.75rem;">
            <button type="button" class="btn btn-outline btn-sm" id="fc-prev-btn">
              ${icon('chevron-right', 16)}
              <span>السابق</span>
            </button>
            <button type="button" class="btn btn-primary btn-sm" id="fc-flip-btn">
              ${icon('refresh', 15)}
              <span>قلب البطاقة</span>
            </button>
            <button type="button" class="btn btn-outline btn-sm" id="fc-next-btn">
              <span>التالي</span>
              ${icon('chevron-left', 16)}
            </button>
          </div>
        </div>
      `
      : keyTerms.length > 0
        ? `
          <div class="vocab-table-wrap">
            <table class="vocab-table">
              <thead>
                <tr>
                  <th>المصطلح</th>
                  <th>المعنى بالعربية</th>
                  <th>التعريف</th>
                </tr>
              </thead>
              <tbody>
                ${keyTerms
                  .map(
                    (t) => `
                      <tr>
                        <td class="font-bold"><span class="ltr">${escapeHtml(t.term)}</span></td>
                        <td>${escapeHtml(t.arabicMeaning)}</td>
                        <td class="text-muted">${escapeHtml(t.definition)}</td>
                      </tr>
                    `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
        : '<p class="text-muted">لم تُستخرج مصطلحات أساسية لهذه الحصة.</p>';

    panel.innerHTML = `
      <div class="stack">
        <section class="card stack-sm">
          <h2 class="section-title">${icon('book', 18)}<span>الملخص التنفيذي</span></h2>
          <p style="line-height:var(--leading-relaxed);">${escapeHtml(sum.executiveSummary || 'لا يوجد ملخص تنفيذي بعد.')}</p>
        </section>

        <div class="grid-2">
          <section class="card stack-sm">
            <h2 class="section-title">${icon('check-circle', 18)}<span>أهم النقاط</span></h2>
            ${Array.isArray(sum.keyPoints) && sum.keyPoints.length > 0
              ? `<ol class="stack-sm">${sum.keyPoints.map((pt) => `<li style="line-height:1.65;">${escapeHtml(pt)}</li>`).join('')}</ol>`
              : '<p class="text-muted">لا توجد نقاط مسجّلة.</p>'}
          </section>

          <section class="card stack-sm">
            <h2 class="section-title">${icon('quote', 18)}<span>الأسئلة المطروحة في الحصة</span></h2>
            ${Array.isArray(sum.questionsAsked) && sum.questionsAsked.length > 0
              ? `<ul class="stack-sm">${sum.questionsAsked.map((q) => `<li style="line-height:1.65;">${escapeHtml(q)}</li>`).join('')}</ul>`
              : '<p class="text-muted">لم تُرصد أسئلة صفية في هذه الحصة.</p>'}
          </section>
        </div>

        <section class="card stack">
          <div class="row-between">
            <h2 class="section-title">${icon('layers', 18)}<span>المصطلحات والمفاهيم الأساسية</span></h2>
            ${keyTerms.length > 0 ? `
              <button
                type="button"
                class="filter-chip ${session.flashcardMode ? 'is-active' : ''}"
                data-testid="flashcard-toggle"
                id="flashcard-toggle-btn"
                aria-pressed="${session.flashcardMode ? 'true' : 'false'}"
              >
                ${icon('sparkles', 15)}
                <span>${session.flashcardMode ? 'عرض الجدول' : 'وضع البطاقات التعليمية'}</span>
              </button>
            ` : `
              <button
                type="button"
                class="filter-chip"
                data-testid="flashcard-toggle"
                id="flashcard-toggle-btn"
                disabled
              >
                ${icon('sparkles', 15)}
                <span>وضع البطاقات التعليمية</span>
              </button>
            `}
          </div>
          ${vocabMarkup}
        </section>

        <section class="card stack">
          <div class="row-between">
            <h2 class="section-title">${icon('bookmark', 18)}<span>الواجبات والمهام</span></h2>
            <span class="badge tabular-nums"><span dir="ltr" class="tabular-nums">${checkedHw.size} / ${homework.length}</span> مكتمل</span>
          </div>

          <div class="stack-sm" id="homework-list">
            ${homework.length > 0
              ? homework
                  .map((hw, idx) => {
                    const isChecked = checkedHw.has(idx);
                    return `
                      <div class="checklist-item ${isChecked ? 'is-checked' : ''}" data-testid="homework-item">
                        <input
                          type="checkbox"
                          id="hw-check-${idx}"
                          data-hw-check="${idx}"
                          ${isChecked ? 'checked' : ''}
                        />
                        <label class="checklist-text" for="hw-check-${idx}">${escapeHtml(hw)}</label>
                        <button
                          type="button"
                          class="btn btn-ghost btn-icon btn-sm"
                          data-hw-remove="${idx}"
                          aria-label="حذف المهمة"
                        >
                          ${icon('x', 15)}
                        </button>
                      </div>
                    `;
                  })
                  .join('')
              : '<p class="text-muted">لا توجد واجبات أو مهام مضافة بعد.</p>'}
          </div>

          <form id="add-homework-form" class="row">
            <input
              type="text"
              id="add-homework-input"
              class="input"
              placeholder="أضف واجبًا أو مهمة متابعة جديدة…"
            />
            <button type="submit" class="btn btn-outline">
              ${icon('plus', 16)}
              <span>إضافة</span>
            </button>
          </form>
        </section>
      </div>
    `;

    panel.querySelector('#flashcard-toggle-btn')?.addEventListener('click', () => {
      session.flashcardMode = !session.flashcardMode;
      session.flashcardFlipped = false;
      renderSummaryTab();
    });

    const toggleFlip = () => {
      session.flashcardFlipped = !session.flashcardFlipped;
      panel.querySelector('#flashcard-focus-btn')?.classList.toggle('is-flipped', session.flashcardFlipped);
    };
    panel.querySelector('#flashcard-focus-btn')?.addEventListener('click', toggleFlip);
    panel.querySelector('#fc-flip-btn')?.addEventListener('click', toggleFlip);
    panel.querySelector('#fc-prev-btn')?.addEventListener('click', () => {
      if (keyTerms.length === 0) return;
      session.flashcardIndex = (session.flashcardIndex - 1 + keyTerms.length) % keyTerms.length;
      session.flashcardFlipped = false;
      renderSummaryTab();
    });
    panel.querySelector('#fc-next-btn')?.addEventListener('click', () => {
      if (keyTerms.length === 0) return;
      session.flashcardIndex = (session.flashcardIndex + 1) % keyTerms.length;
      session.flashcardFlipped = false;
      renderSummaryTab();
    });

    panel.querySelectorAll('[data-hw-check]').forEach((input) => {
      input.addEventListener('change', async () => {
        const idx = Number(input.getAttribute('data-hw-check'));
        const latest = getFreshLesson();
        const set = new Set(latest.checkedHomework || []);
        if (input.checked) set.add(idx);
        else set.delete(idx);
        await persistLesson({
          ...latest,
          checkedHomework: Array.from(set).sort((a, b) => a - b),
        });
        renderSummaryTab();
      });
    });

    panel.querySelectorAll('[data-hw-remove]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-hw-remove'));
        const latest = getFreshLesson();
        const nextList = (latest.summary?.homeworkAndActions || []).filter((_, i) => i !== idx);
        const nextChecked = removeIndexAndReindex(latest.checkedHomework, idx);
        await persistLesson({
          ...latest,
          checkedHomework: nextChecked,
          summary: {
            ...latest.summary,
            homeworkAndActions: nextList,
          },
        });
        renderSummaryTab();
      });
    });

    panel.querySelector('#add-homework-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = panel.querySelector('#add-homework-input');
      const val = String(input?.value || '').trim();
      if (!val) return;
      const latest = getFreshLesson();
      await persistLesson({
        ...latest,
        summary: {
          ...latest.summary,
          homeworkAndActions: [...(latest.summary?.homeworkAndActions || []), val],
        },
      });
      renderSummaryTab();
      app.showToast('تمت إضافة المهمة.', 'success');
    });
  }

  /* =========================================================
     Tab 3: Classification, Rating, Objectives & Supervisor Notes
     ========================================================= */

  function renderClassificationTab() {
    const panel = tabPanels.classification;
    if (!panel) return;
    const lesson = getFreshLesson();
    const cls = lesson.classification || {};
    const breakdown = lesson.languageBreakdown || { ar: 100, en: 0 };
    const hasModelRating = cls.overallRating !== null && cls.overallRating !== undefined;
    const ratingVal = Number(cls.overallRating) || 0;
    const objectives = Array.isArray(cls.objectives) ? cls.objectives : [];
    const checkedObj = new Set(Array.isArray(lesson.checkedObjectives) ? lesson.checkedObjectives : []);

    panel.innerHTML = `
      <div class="stack">
        <section class="card stack">
          <h2 class="section-title">${icon('layers', 18)}<span>بطاقة التصنيف</span></h2>
          <div class="grid-3">
            <div class="card card-muted card-compact">
              <div class="field-hint">المادة الدراسية</div>
              <div class="font-bold" style="overflow-wrap:anywhere; word-break:break-word; min-width:0; max-width:100%;">${escapeHtml(cls.subject || 'عام')}</div>
            </div>
            <div class="card card-muted card-compact">
              <div class="field-hint">الصف الدراسي</div>
              <div class="font-bold" style="overflow-wrap:anywhere; word-break:break-word; min-width:0; max-width:100%;">${escapeHtml(cls.grade || 'غير محدد')}</div>
            </div>
            <div class="card card-muted card-compact">
              <div class="field-hint">موضوع الدرس</div>
              <div class="font-bold" style="overflow-wrap:anywhere; word-break:break-word; min-width:0; max-width:100%;">${escapeHtml(cls.topic || lesson.title)}</div>
            </div>
            <div class="card card-muted card-compact">
              <div class="field-hint">اللغة المكتشفة</div>
              <div class="font-bold">${escapeHtml(LANGUAGE_LABELS[lesson.detectedLanguage] || lesson.detectedLanguage)}</div>
            </div>
            <div class="card card-muted card-compact">
              <div class="field-hint">مصدر الحصة</div>
              <div class="font-bold">${escapeHtml(SOURCE_TYPE_LABELS[lesson.sourceType] || lesson.sourceType)}</div>
            </div>
            <div class="card card-muted card-compact">
              <div class="field-hint">المدة الزمنية</div>
              <div class="font-bold tabular-nums">${escapeHtml(formatDuration(lesson.durationSeconds))}</div>
            </div>
          </div>

          <div class="stack-sm">
            <div class="row-between">
              <span class="field-label">توزيع اللغة في الحصة</span>
              <span class="field-hint tabular-nums">عربي ${breakdown.ar}% • إنجليزي ${breakdown.en}%</span>
            </div>
            <div class="lang-breakdown-bar" role="img" aria-label="توزيع اللغة: عربي ${breakdown.ar} بالمئة وإنجليزي ${breakdown.en} بالمئة">
              <div class="lang-breakdown-seg" style="width:${breakdown.ar}%; background:var(--primary);"></div>
              <div class="lang-breakdown-seg" style="width:${breakdown.en}%; background:var(--secondary);"></div>
            </div>
          </div>
        </section>

        <section class="card stack">
          <div class="row-between">
            <h2 class="section-title">${icon('star', 18)}<span>التقييم العام للحصة</span></h2>
            <div class="row" style="gap:0.5rem;">
              <div class="star-rating" role="group" aria-label="تقييم الحصة من 1 إلى 5 نجوم">
                ${[1, 2, 3, 4, 5]
                  .map((star) => {
                    const filled = star <= Math.round(ratingVal);
                    return `
                      <button
                        type="button"
                        class="star-btn ${filled ? 'is-filled' : ''}"
                        data-testid="rating-star-${star}"
                        data-rating-val="${star}"
                        aria-label="تقييم ${star} من 5"
                        aria-pressed="${Math.round(ratingVal) === star ? 'true' : 'false'}"
                      >
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                        </svg>
                      </button>
                    `;
                  })
                  .join('')}
              </div>
              <span class="badge badge-warning tabular-nums"><span dir="ltr" class="tabular-nums">${hasModelRating ? `${escapeHtml(ratingVal.toFixed(1))} / 5` : "غير محتسب"}</span></span>
            </div>
          </div>

          <p style="line-height:var(--leading-relaxed);">${escapeHtml(cls.evaluationSummary || 'انقر على النجوم لتحديد تقييمك للحصة.')}</p>

          <div class="grid-2">
            <div class="card card-muted card-compact stack-sm">
              <strong class="text-success" style="display:inline-flex; align-items:center; gap:6px; color: var(--success-ink);">
                ${icon('check-circle', 16)}
                <span>نقاط القوة</span>
              </strong>
              ${Array.isArray(cls.strengths) && cls.strengths.length > 0
                ? `<ul class="stack-sm">${cls.strengths.map((s) => `<li style="font-size:0.9rem;">${escapeHtml(s)}</li>`).join('')}</ul>`
                : '<p class="field-hint">لا توجد نقاط قوة مسجّلة.</p>'}
            </div>
            <div class="card card-muted card-compact stack-sm">
              <strong class="text-warning" style="display:inline-flex; align-items:center; gap:6px; color: var(--warning-ink);">
                ${icon('alert', 16)}
                <span>فرص التحسين</span>
              </strong>
              ${Array.isArray(cls.improvements) && cls.improvements.length > 0
                ? `<ul class="stack-sm">${cls.improvements.map((s) => `<li style="font-size:0.9rem;">${escapeHtml(s)}</li>`).join('')}</ul>`
                : '<p class="field-hint">لا توجد توصيات تحسين مسجّلة.</p>'}
            </div>
          </div>
        </section>

        <section class="card stack">
          <div class="row-between">
            <h2 class="section-title">${icon('target', 18)}<span>تحقّق الأهداف التعليمية</span></h2>
            <span class="badge tabular-nums"><span dir="ltr" class="tabular-nums">${checkedObj.size} / ${objectives.length}</span> متحقق</span>
          </div>

          <div class="stack-sm">
            ${objectives.length > 0
              ? objectives
                  .map((obj, idx) => {
                    const isChecked = checkedObj.has(idx);
                    return `
                      <div class="checklist-item ${isChecked ? 'is-checked' : ''}" data-testid="objective-item">
                        <input
                          type="checkbox"
                          id="obj-check-${idx}"
                          data-obj-check="${idx}"
                          ${isChecked ? 'checked' : ''}
                        />
                        <label class="checklist-text" for="obj-check-${idx}">${escapeHtml(obj)}</label>
                        <button
                          type="button"
                          class="btn btn-ghost btn-icon btn-sm"
                          data-obj-remove="${idx}"
                          aria-label="حذف الهدف"
                        >
                          ${icon('x', 15)}
                        </button>
                      </div>
                    `;
                  })
                  .join('')
              : '<p class="text-muted">لم تُضف أهداف تعليمية بعد.</p>'}
          </div>

          <form id="add-objective-form" class="row">
            <input
              type="text"
              id="add-objective-input"
              class="input"
              placeholder="أضف هدفًا تعليميًا جديدًا…"
            />
            <button type="submit" class="btn btn-outline">
              ${icon('plus', 16)}
              <span>إضافة</span>
            </button>
          </form>
        </section>

        <section class="card stack-sm">
          <div class="row-between">
            <label class="section-title" for="supervisor-notes-input">
              ${icon('edit', 18)}
              <span>ملاحظات المشرف التربوي / المعلم</span>
            </label>
            <span id="supervisor-notes-status" class="badge">محفوظ محليًا</span>
          </div>
          <textarea
            id="supervisor-notes-input"
            data-testid="supervisor-notes"
            class="textarea"
            placeholder="دوّن ملاحظات الزيارة الصفية أو خطة المتابعة هنا — تُحفظ تلقائيًا…"
          >${escapeHtml(lesson.supervisorNotes || '')}</textarea>
        </section>
      </div>
    `;

    panel.querySelectorAll('[data-rating-val]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const star = Number(btn.getAttribute('data-rating-val'));
        const latest = getFreshLesson();
        await persistLesson({
          ...latest,
          classification: {
            ...latest.classification,
            overallRating: star,
          },
        });
        renderHeader();
        renderClassificationTab();
        app.showToast(`تم تحديث التقييم إلى ${star} من 5.`, 'success');
      });
    });

    panel.querySelectorAll('[data-obj-check]').forEach((input) => {
      input.addEventListener('change', async () => {
        const idx = Number(input.getAttribute('data-obj-check'));
        const latest = getFreshLesson();
        const set = new Set(latest.checkedObjectives || []);
        if (input.checked) set.add(idx);
        else set.delete(idx);
        await persistLesson({
          ...latest,
          checkedObjectives: Array.from(set).sort((a, b) => a - b),
        });
        renderClassificationTab();
      });
    });

    panel.querySelectorAll('[data-obj-remove]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-obj-remove'));
        const latest = getFreshLesson();
        const nextList = (latest.classification?.objectives || []).filter((_, i) => i !== idx);
        const nextChecked = removeIndexAndReindex(latest.checkedObjectives, idx);
        await persistLesson({
          ...latest,
          checkedObjectives: nextChecked,
          classification: {
            ...latest.classification,
            objectives: nextList,
          },
        });
        renderClassificationTab();
      });
    });

    panel.querySelector('#add-objective-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = panel.querySelector('#add-objective-input');
      const val = String(input?.value || '').trim();
      if (!val) return;
      const latest = getFreshLesson();
      await persistLesson({
        ...latest,
        classification: {
          ...latest.classification,
          objectives: [...(latest.classification?.objectives || []), val],
        },
      });
      renderClassificationTab();
      app.showToast('تمت إضافة الهدف التعليمي.', 'success');
    });

    const notesArea = panel.querySelector('#supervisor-notes-input');
    const notesStatus = panel.querySelector('#supervisor-notes-status');
    notesArea?.addEventListener('input', () => {
      session.pendingNotesText = notesArea.value;
      if (notesStatus) {
        notesStatus.textContent = 'جارٍ الحفظ…';
        notesStatus.className = 'badge badge-warning';
      }
      session.saveNotesDebounced(notesArea.value);
    });
    notesArea?.addEventListener('blur', async () => {
      session.pendingNotesText = null;
      if (session.saveNotesDebounced?.cancel) {
        session.saveNotesDebounced.cancel();
      }
      const latest = getFreshLesson();
      if (latest.supervisorNotes !== notesArea.value) {
        await persistLesson({
          ...latest,
          supervisorNotes: notesArea.value,
        });
      }
      if (notesStatus) {
        notesStatus.textContent = 'تم الحفظ تلقائيًا';
        notesStatus.className = 'badge badge-success';
      }
    });
  }

  /* =========================================================
     Tab 4: Active-Learning Strategies (Donut chart + Cards)
     ========================================================= */

  function buildDonutSvg(groups, total) {
    const radius = 72;
    const stroke = 24;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    const slices = groups
      .map((g) => {
        const fraction = total > 0 ? g.count / total : 0;
        const dash = fraction * circumference;
        const pct = Math.round(fraction * 100);
        const slice = `
          <circle
            cx="100"
            cy="100"
            r="${radius}"
            fill="none"
            stroke="${g.color}"
            stroke-width="${stroke}"
            stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}"
            stroke-dashoffset="${(-offset).toFixed(2)}"
            transform="rotate(-90 100 100)"
            data-donut-cat="${escapeHtml(g.category)}"
            data-donut-count="${g.count}"
            data-donut-pct="${pct}"
            tabindex="0"
            role="button"
            aria-label="${escapeHtml(g.category)}: ${g.count} (${pct}%)"
            style="cursor:pointer; transition: opacity 150ms ease;"
          />
        `;
        offset += dash;
        return slice;
      })
      .join('');

    return `
      <svg viewBox="0 0 200 200" width="210" height="210" data-testid="strategy-donut" role="img" aria-label="مخطط دائري لتوزيع استراتيجيات التعلّم النشط">
        <circle cx="100" cy="100" r="${radius}" fill="none" stroke="var(--surface-variant)" stroke-width="${stroke}" />
        ${slices}
        <text x="100" y="96" text-anchor="middle" fill="var(--foreground)" font-size="28" font-weight="700">${total}</text>
        <text x="100" y="118" text-anchor="middle" fill="var(--muted-foreground)" font-size="12" font-weight="500">استراتيجية</text>
      </svg>
    `;
  }

  function renderStrategiesTab() {
    const panel = tabPanels.strategies;
    if (!panel) return;
    const lesson = getFreshLesson();
    const strategies = Array.isArray(lesson.strategies) ? lesson.strategies : [];
    const groups = groupStrategyCategories(strategies);
    const highConfCount = strategies.filter((s) => s.confidence === 'high').length;

    const filtered = strategies
      .filter(
        (s) =>
          session.strategyCategoryFilter === 'all' ||
          String(s.category || 'استراتيجيات أخرى') === session.strategyCategoryFilter
      )
      .slice();

    if (session.strategySort === 'confidence') {
      filtered.sort(
        (a, b) => (CONFIDENCE_SCORES[b.confidence] || 0) - (CONFIDENCE_SCORES[a.confidence] || 0)
      );
    } else if (session.strategySort === 'name') {
      filtered.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
    } else {
      filtered.sort((a, b) => {
        const aTime = a.timestamp ? parseTimestampToSeconds(a.timestamp) : Number.MAX_SAFE_INTEGER;
        const bTime = b.timestamp ? parseTimestampToSeconds(b.timestamp) : Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      });
    }

    if (strategies.length === 0) {
      panel.innerHTML = `
        <div class="empty-state">
          <span class="empty-state-icon">${icon('sparkles', 28)}</span>
          <h3>لم تُرصد استراتيجيات تعلّم نشط بعد</h3>
          <p class="text-muted">أعد تحليل الحصة عبر Gemini لاستخراج الاستراتيجيات وأدلتها النصية وتوقيتاتها.</p>
        </div>
      `;
      return;
    }

    panel.innerHTML = `
      <div class="stack">
        <p class="text-muted" role="note" style="font-size:0.88rem; line-height:1.6; margin:0;">
          الرصد الآلي قرينة أولية: راجع تسلسل خطوات الاستراتيجية وسياق التفاعل داخل الحصة قبل اعتمادها في التقييم الإشرافي. مستوى الثقة تقدير يقدمه النموذج وليس نسبة دقة إحصائية.
        </p>
        <div class="grid-3">
          <div class="kpi-card">
            <div class="kpi-icon">${icon('sparkles', 20)}</div>
            <div class="kpi-body">
              <span class="kpi-label">إجمالي الاستراتيجيات</span>
              <span class="kpi-value">${strategies.length}</span>
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-icon is-secondary">${icon('layers', 20)}</div>
            <div class="kpi-body">
              <span class="kpi-label">التصنيفات التربوية</span>
              <span class="kpi-value">${groups.length}</span>
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-icon is-success">${icon('check-circle', 20)}</div>
            <div class="kpi-body">
              <span class="kpi-label">تقدير مرتفع من النموذج</span>
              <span class="kpi-value">${highConfCount}</span>
            </div>
          </div>
        </div>

        <section class="card">
          <div class="grid-2" style="align-items:center;">
            <div class="donut-wrap">
              ${buildDonutSvg(groups, strategies.length)}
              <div id="strategy-donut-tooltip" class="donut-tooltip hidden" role="tooltip"></div>
            </div>
            <div class="stack-sm">
              <h2 class="section-title" style="margin-bottom:0.25rem;">${icon('bar-chart', 18)}<span>توزيع فئات الاستراتيجيات</span></h2>
              ${groups
                .map((g) => {
                  const pct = Math.round((g.count / strategies.length) * 100);
                  return `
                    <div class="bar-chart-row">
                      <div class="row-between" style="font-size:0.86rem;">
                        <button type="button" class="btn-ghost" data-cat-filter="${escapeHtml(g.category)}" style="border:0; padding:0; font-weight:700; color:var(--foreground);">
                          ${escapeHtml(g.category)}
                        </button>
                        <span class="field-hint tabular-nums">${g.count} (${pct}%)</span>
                      </div>
                      <div class="bar-chart-track">
                        <div class="bar-chart-fill" style="width:${pct}%; background:${g.color};"></div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        </section>

        <div class="row-between">
          <div class="row-wrap" style="gap:0.4rem;">
            <button type="button" class="filter-chip ${session.strategyCategoryFilter === 'all' ? 'is-active' : ''}" data-cat-filter="all">الكل (${strategies.length})</button>
            ${groups
              .map(
                (g) => `
                  <button
                    type="button"
                    class="filter-chip ${session.strategyCategoryFilter === g.category ? 'is-active' : ''}"
                    data-cat-filter="${escapeHtml(g.category)}"
                  >
                    ${escapeHtml(g.category)} (${g.count})
                  </button>
                `
              )
              .join('')}
          </div>

          <div class="row" style="gap:0.5rem;">
            <label class="sr-only" for="strategy-sort-select">ترتيب الاستراتيجيات</label>
            <select id="strategy-sort-select" class="select" style="width:auto; min-height:36px; padding-block:0.25rem;">
              <option value="time" ${session.strategySort === 'time' ? 'selected' : ''}>الترتيب: حسب التوقيت</option>
              <option value="confidence" ${session.strategySort === 'confidence' ? 'selected' : ''}>الترتيب: حسب تقدير النموذج</option>
              <option value="name" ${session.strategySort === 'name' ? 'selected' : ''}>الترتيب: أبجديًا</option>
            </select>
          </div>
        </div>

        <div class="grid-2">
          ${filtered
            .map((st) => {
              const confCls =
                st.confidence === 'high'
                  ? 'badge-confidence-high'
                  : st.confidence === 'medium'
                    ? 'badge-confidence-medium'
                    : 'badge-confidence-low';
              const tsSec = st.timestamp ? parseTimestampToSeconds(st.timestamp) : null;
              return `
                <article class="strategy-card" data-testid="strategy-card">
                  <div class="row-between">
                    <div class="stack-sm" style="gap:4px;">
                      <h3 style="font-size:1.05rem;">${escapeHtml(st.name)}</h3>
                      <div class="row-wrap" style="gap:6px;">
                        ${Number.isInteger(st.compassId) ? `<span class="badge badge-info" dir="ltr">بوصلة #${String(st.compassId).padStart(3, '0')}</span>` : ''}
                        <span class="badge">${escapeHtml(st.category)}</span>
                      </div>
                    </div>
                    <span class="badge ${confCls}">تقدير النموذج: ${escapeHtml(CONFIDENCE_LABELS[st.confidence] || st.confidence)}</span>
                  </div>

                  <p class="text-muted" style="font-size:0.9rem; line-height:1.6;">${escapeHtml(st.description)}</p>

                  ${st.evidenceQuote ? `
                    <blockquote class="strategy-quote" style="margin:0;">
                      «${escapeHtml(st.evidenceQuote)}»
                    </blockquote>
                  ` : ''}


                  <div class="row-between" style="margin-top:auto;">
                    ${tsSec !== null ? `
                      <button
                        type="button"
                        class="btn btn-outline btn-sm tabular-nums"
                        data-jump-sec="${tsSec}"
                      >
                        ${icon('clock', 14)}
                        <span>الانتقال إلى <span class="ltr">${escapeHtml(st.timestamp)}</span></span>
                      </button>
                    ` : '<span class="text-subtle" style="font-size:0.8rem;">التوقيت غير متاح للتحقق</span>'}
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    // Interactive SVG donut hover/focus tooltips & click filtering
    const tooltip = panel.querySelector('#strategy-donut-tooltip');
    panel.querySelectorAll('[data-donut-cat]').forEach((slice) => {
      const showTip = () => {
        if (!tooltip) return;
        const cat = slice.getAttribute('data-donut-cat');
        const cnt = slice.getAttribute('data-donut-count');
        const pct = slice.getAttribute('data-donut-pct');
        tooltip.textContent = `${cat}: ${cnt} (${pct}%)`;
        tooltip.classList.remove('hidden');
        slice.style.opacity = '0.82';
      };
      const hideTip = () => {
        tooltip?.classList.add('hidden');
        slice.style.opacity = '1';
      };
      const toggleCat = () => {
        const cat = slice.getAttribute('data-donut-cat');
        session.strategyCategoryFilter = session.strategyCategoryFilter === cat ? 'all' : cat;
        renderStrategiesTab();
      };
      slice.addEventListener('mouseenter', showTip);
      slice.addEventListener('focus', showTip);
      slice.addEventListener('mouseleave', hideTip);
      slice.addEventListener('blur', hideTip);
      slice.addEventListener('click', toggleCat);
      slice.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleCat();
        }
      });
    });

    panel.querySelectorAll('[data-cat-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        session.strategyCategoryFilter = btn.getAttribute('data-cat-filter') || 'all';
        renderStrategiesTab();
      });
    });

    panel.querySelector('#strategy-sort-select')?.addEventListener('change', (e) => {
      session.strategySort = e.target.value;
      renderStrategiesTab();
    });

    panel.querySelectorAll('[data-jump-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sec = Number(btn.getAttribute('data-jump-sec')) || 0;
        jumpToTimestamp(sec);
      });
    });
  }

  // Wire accessible RTL-aware 4-tab keyboard navigation
  tabButtons.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      setActiveTab(btn.getAttribute('data-tab'));
    });
    btn.addEventListener('keydown', (e) => {
      let nextIdx = -1;
      // In RTL, ArrowLeft advances visually forward (to the next tab)
      if (e.key === 'ArrowLeft') nextIdx = (idx + 1) % tabButtons.length;
      else if (e.key === 'ArrowRight') nextIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = tabButtons.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        setActiveTab(TAB_ORDER[nextIdx], { focusTab: true });
      }
    });
  });

  // Initial render
  renderHeader();
  resolveAndMountPlayer();
  renderTranscriptTab();
  renderSummaryTab();
  renderClassificationTab();
  renderStrategiesTab();
  setActiveTab(session.activeTab);
}
