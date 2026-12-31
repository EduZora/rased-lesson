/**
 * «راصد الحصة» — Home / Library Dashboard View
 * Features KPI tiles, quick capture CTAs, dismissible demo banner,
 * IME-safe full-text search (updates ONLY the cards grid on input),
 * language chips, subject/tag dropdowns, sorting, and accessible lesson cards.
 */

import {
  LANGUAGE_LABELS,
  SOURCE_TYPE_LABELS,
  formatArabicCount,
  formatDuration,
  matchesLessonQuery,
} from '../models/schema.js';
import { debounce, escapeHtml, formatRelativeDate, highlightText, icon } from '../utils/dom.js';

const LESSON_FORMS = Object.freeze({
  zero: 'لا توجد حصص',
  one: 'حصة واحدة',
  two: 'حصتان',
  few: 'حصص',
  many: 'حصة',
});

const STRATEGY_FORMS = Object.freeze({
  zero: 'بلا استراتيجيات',
  one: 'استراتيجية واحدة',
  two: 'استراتيجيتان',
  few: 'استراتيجيات',
  many: 'استراتيجية',
});

const MINUTE_FORMS = Object.freeze({
  zero: '0 دقيقة',
  one: 'دقيقة واحدة',
  two: 'دقيقتان',
  few: 'دقائق',
  many: 'دقيقة',
});

const LANG_FILTERS = Object.freeze([
  { id: 'all', label: 'الكل', testId: 'filter-lang-all' },
  { id: 'ar', label: 'عربي', testId: 'filter-lang-ar' },
  { id: 'en', label: 'إنجليزي', testId: 'filter-lang-en' },
  { id: 'mixed', label: 'ثنائي اللغة', testId: 'filter-lang-mixed' },
]);

const SORT_OPTIONS = Object.freeze([
  { id: 'newest', label: 'الأحدث أولاً' },
  { id: 'oldest', label: 'الأقدم أولاً' },
  { id: 'rating', label: 'الأعلى تقييماً' },
  { id: 'duration', label: 'الأطول مدة' },
  { id: 'strategies', label: 'الأكثر استراتيجيات' },
  { id: 'title', label: 'أبجدياً (أ–ي)' },
]);

// Persisted in-memory filter state across route navigation within a session
const _filterState = {
  query: '',
  lang: 'all',
  subject: 'all',
  tag: 'all',
  sort: 'newest',
  demoBannerDismissed: false,
};

function getFilteredLessons(lessons) {
  const safeList = Array.isArray(lessons) ? lessons : [];
  const filtered = safeList.filter((lesson) => {
    if (_filterState.lang !== 'all' && lesson.detectedLanguage !== _filterState.lang) {
      return false;
    }
    if (_filterState.subject !== 'all' && (lesson.classification?.subject || '') !== _filterState.subject) {
      return false;
    }
    if (_filterState.tag !== 'all') {
      const tags = Array.isArray(lesson.tags) ? lesson.tags : [];
      if (!tags.includes(_filterState.tag)) return false;
    }
    if (!matchesLessonQuery(lesson, _filterState.query)) {
      return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (_filterState.sort) {
      case 'oldest':
        return (Date.parse(a.createdAt || '') || 0) - (Date.parse(b.createdAt || '') || 0);
      case 'rating':
        return (Number(b.classification?.overallRating) || 0) - (Number(a.classification?.overallRating) || 0);
      case 'duration':
        return (Number(b.durationSeconds) || 0) - (Number(a.durationSeconds) || 0);
      case 'strategies':
        return (b.strategies?.length || 0) - (a.strategies?.length || 0);
      case 'title':
        return String(a.title || '').localeCompare(String(b.title || ''), 'ar');
      case 'newest':
      default:
        return (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0);
    }
  });
}

function getUniqueSubjects(lessons) {
  const set = new Set();
  for (const lesson of lessons || []) {
    const subject = String(lesson.classification?.subject || '').trim();
    if (subject) set.add(subject);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
}

function getUniqueTags(lessons) {
  const set = new Set();
  for (const lesson of lessons || []) {
    for (const tag of lesson.tags || []) {
      const clean = String(tag || '').trim();
      if (clean) set.add(clean);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
}

function renderStarsInline(rating) {
  const val = Math.max(0, Math.min(5, Number(rating) || 0));
  const rounded = Math.round(val);
  let stars = '';
  for (let i = 1; i <= 5; i += 1) {
    const filled = i <= rounded;
    stars += `<span style="color: ${filled ? 'var(--accent)' : 'var(--border-strong)'}; display:inline-flex;">${icon('star', 14)}</span>`;
  }
  return `<span class="row" style="gap: 2px; direction: ltr;" aria-label="التقييم ${escapeHtml(val.toFixed(1))} من 5">${stars}</span>`;
}

function renderLessonCardHtml(lesson, query) {
  const lang = lesson.detectedLanguage || 'mixed';
  const langLabel = LANGUAGE_LABELS[lang] || lang;
  const sourceLabel = SOURCE_TYPE_LABELS[lesson.sourceType] || lesson.sourceType;
  const subject = String(lesson.classification?.subject || '').trim();
  const grade = String(lesson.classification?.grade || '').trim();
  const topic = String(lesson.classification?.topic || '').trim();
  const execSummary = String(lesson.summary?.executiveSummary || '').trim();
  const rating = Number(lesson.classification?.overallRating) || 0;
  const strategyCount = Array.isArray(lesson.strategies) ? lesson.strategies.length : 0;
  const tags = Array.isArray(lesson.tags) ? lesson.tags : [];

  const metaBits = [subject, grade].filter(Boolean).map((m) => highlightText(m, query));
  const relDate = formatRelativeDate(lesson.createdAt);

  return `
    <article
      class="lesson-card"
      data-testid="lesson-card"
      data-lesson-id="${escapeHtml(lesson.id)}"
    >
      <div class="lesson-card-top">
        <div class="row-wrap" style="gap: 6px;">
          <span class="badge badge-lang-${escapeHtml(lang)}">${escapeHtml(langLabel)}</span>
          <span class="badge">${escapeHtml(sourceLabel)}</span>
        </div>
        <span class="text-subtle tabular-nums" style="font-size: var(--text-xs);">${escapeHtml(relDate)}</span>
      </div>

      <h3 class="lesson-card-title">
        <button type="button" class="lesson-card-title-btn" data-card-open>${highlightText(lesson.title, query)}</button>
      </h3>

      ${
        metaBits.length > 0 || topic
          ? `<div class="lesson-card-meta" style="gap: var(--space-2);">
              ${metaBits.length > 0 ? `<span class="font-medium text-primary">${metaBits.join(' · ')}</span>` : ''}
              ${topic ? `<span class="truncate" style="max-width: 100%;">${highlightText(topic, query)}</span>` : ''}
            </div>`
          : ''
      }

      ${execSummary ? `<p class="lesson-card-summary">${highlightText(execSummary, query)}</p>` : ''}

      <div class="lesson-card-meta">
        <span class="lesson-card-meta-item tabular-nums">
          ${icon('clock', 14)}
          <span dir="ltr">${escapeHtml(formatDuration(lesson.durationSeconds))}</span>
        </span>
        <span class="lesson-card-meta-item">
          ${icon('sparkles', 14)}
          <span>${escapeHtml(formatArabicCount(strategyCount, STRATEGY_FORMS))}</span>
        </span>
        ${
          rating > 0
            ? `<span class="lesson-card-meta-item">
                ${renderStarsInline(rating)}
                <span class="tabular-nums font-bold" style="color: var(--foreground);">${escapeHtml(rating.toFixed(1))}</span>
              </span>`
            : ''
        }
      </div>

      ${
        tags.length > 0
          ? `<div class="row-wrap" style="gap: 6px;">
              ${tags
                .slice(0, 4)
                .map((tag) => `<span class="tag-pill">${escapeHtml(tag)}</span>`)
                .join('')}
              ${tags.length > 4 ? `<span class="tag-pill tabular-nums">+${tags.length - 4}</span>` : ''}
            </div>`
          : ''
      }

      <div class="lesson-card-footer">
        <span class="text-primary font-bold row" style="gap: 4px; font-size: var(--text-xs);">
          <span>فتح الاستوديو</span>
          ${icon('chevron-left', 15)}
        </span>
        <div class="row" style="gap: 6px;" data-card-actions>
          <button
            type="button"
            class="btn btn-ghost btn-icon btn-sm"
            data-action="export"
            data-id="${escapeHtml(lesson.id)}"
            title="تصدير التقرير"
            aria-label="تصدير تقرير ${escapeHtml(lesson.title)}"
          >
            ${icon('download', 15)}
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-icon btn-sm text-error"
            data-action="delete"
            data-id="${escapeHtml(lesson.id)}"
            title="حذف الحصة"
            aria-label="حذف حصة ${escapeHtml(lesson.title)}"
          >
            ${icon('trash', 15)}
          </button>
        </div>
      </div>
    </article>
  `;
}

function computeKpis(lessons) {
  const safe = Array.isArray(lessons) ? lessons : [];
  const totalLessons = safe.length;
  const totalSeconds = safe.reduce((sum, l) => sum + (Number(l.durationSeconds) || 0), 0);
  const totalMinutes = Math.round(totalSeconds / 60);
  const totalStrategies = safe.reduce(
    (sum, l) => sum + (Array.isArray(l.strategies) ? l.strategies.length : 0),
    0
  );
  return { totalLessons, totalMinutes, totalStrategies };
}

/**
 * Renders the Home / Library dashboard inside `container`.
 */
export function renderHomeView(container, app) {
  const state = app.getState();
  const lessons = state.lessons || [];
  const hasApiKey = Boolean(state.settings?.apiKey && state.settings.apiKey.trim().length > 0);
  const kpis = computeKpis(lessons);
  const subjects = getUniqueSubjects(lessons);
  const tags = getUniqueTags(lessons);

  if (_filterState.subject !== 'all' && !subjects.includes(_filterState.subject)) {
    _filterState.subject = 'all';
  }
  if (_filterState.tag !== 'all' && !tags.includes(_filterState.tag)) {
    _filterState.tag = 'all';
  }

  container.innerHTML = `
    <section class="hero-banner" aria-labelledby="home-hero-title">
      <div class="hero-content">
        <span class="hero-eyebrow">
          ${icon('sparkles', 15)}
          <span>منصة محلية ذكية لتحليل الحصص الدراسية</span>
        </span>
        <h1 id="home-hero-title" class="hero-title">حوّل كل حصة دراسية إلى تقرير تربوي متكامل</h1>
        <p class="hero-subtitle">
          سجّل مباشرةً أو استورد ملف صوت أو فيديو أو نصًا مفرّغًا للحصول على تفريغ ثنائي اللغة، ملخص منظّم، تصنيف تربوي، ورصد دقيق لاستراتيجيات التعلّم النشط — مع حفظ كامل على جهازك.
        </p>
      </div>
      <div class="hero-actions">
        <button type="button" class="btn btn-primary btn-lg" data-testid="cta-record">
          ${icon('mic', 18)}
          <span>تسجيل حصة الآن</span>
        </button>
        <button type="button" class="btn btn-outline btn-lg" data-testid="cta-import">
          ${icon('upload', 18)}
          <span>استيراد ملف أو نص</span>
        </button>
      </div>
    </section>

    ${
      !hasApiKey && !_filterState.demoBannerDismissed
        ? `<div class="alert-banner alert-info" data-home-demo-banner>
            ${icon('info', 18)}
            <div style="flex: 1; min-width: 0;">
              <strong>أنت تتصفح الآن في وضع التجربة التفاعلي</strong>
              <p style="font-size: var(--text-xs); margin-block-start: 2px;">
                يمكنك تجربة جميع المزايا والتسجيل والمحاكاة فورًا دون مفتاح API. وعندما تكون جاهزًا لتحليل حصصك الحقيقية بـ Gemini AI، أضف مفتاحك الخاص من صفحة الإعدادات.
              </p>
            </div>
            <div class="row" style="gap: 6px; flex-shrink: 0;">
              <button type="button" class="btn btn-sm btn-outline" data-home-go-settings>إعداد المفتاح</button>
              <button type="button" class="btn btn-sm btn-ghost btn-icon" data-home-dismiss-banner aria-label="إخفاء التنبيه">
                ${icon('x', 16)}
              </button>
            </div>
          </div>`
        : ''
    }

    <section class="grid-3" aria-label="مؤشرات المكتبة">
      <div class="kpi-card">
        <div class="kpi-icon">${icon('book', 20)}</div>
        <div class="kpi-body">
          <span class="kpi-label">إجمالي الحصص المحفوظة</span>
          <span class="kpi-value tabular-nums" data-testid="kpi-lessons">${kpis.totalLessons}</span>
          <span class="kpi-meta">${escapeHtml(formatArabicCount(kpis.totalLessons, LESSON_FORMS))}</span>
        </div>
      </div>
      <div class="kpi-card">
        <div class="kpi-icon is-secondary">${icon('clock', 20)}</div>
        <div class="kpi-body">
          <span class="kpi-label">مجموع دقائق التدريس</span>
          <span class="kpi-value tabular-nums" data-testid="kpi-minutes">${kpis.totalMinutes}</span>
          <span class="kpi-meta">${escapeHtml(formatArabicCount(kpis.totalMinutes, MINUTE_FORMS))}</span>
        </div>
      </div>
      <div class="kpi-card">
        <div class="kpi-icon is-accent">${icon('sparkles', 20)}</div>
        <div class="kpi-body">
          <span class="kpi-label">الاستراتيجيات المرصودة</span>
          <span class="kpi-value tabular-nums" data-testid="kpi-strategies">${kpis.totalStrategies}</span>
          <span class="kpi-meta">${escapeHtml(formatArabicCount(kpis.totalStrategies, STRATEGY_FORMS))}</span>
        </div>
      </div>
    </section>

    <section class="card card-compact stack" aria-label="أدوات البحث والتصفية">
      <div class="row-wrap" style="gap: var(--space-3);">
        <div class="search-box">
          <span class="search-box-icon">${icon('search', 17)}</span>
          <input
            type="search"
            class="input"
            data-testid="home-search"
            aria-label="ابحث في العناوين والنصوص والمصطلحات والاستراتيجيات والملاحظات"
            placeholder="ابحث في الحصص، النصوص، المصطلحات أو الاستراتيجيات... (اختصار /)"
            value="${escapeHtml(_filterState.query)}"
          />
          <button
            type="button"
            class="search-box-clear ${_filterState.query ? '' : 'hidden'}"
            data-home-search-clear
            aria-label="مسح البحث"
          >
            ${icon('x', 15)}
          </button>
        </div>

        <select
          class="select"
          data-testid="home-subject-filter"
          aria-label="تصفية حسب المادة"
          style="width: auto; min-width: 150px;"
        >
          <option value="all">جميع المواد</option>
          ${subjects
            .map(
              (sub) =>
                `<option value="${escapeHtml(sub)}" ${_filterState.subject === sub ? 'selected' : ''}>${escapeHtml(sub)}</option>`
            )
            .join('')}
        </select>

        ${
          tags.length > 0
            ? `<select
                class="select"
                data-testid="home-tag-filter"
                aria-label="تصفية حسب الوسم"
                style="width: auto; min-width: 140px;"
              >
                <option value="all">جميع الوسوم</option>
                ${tags
                  .map(
                    (tag) =>
                      `<option value="${escapeHtml(tag)}" ${_filterState.tag === tag ? 'selected' : ''}>#${escapeHtml(tag)}</option>`
                  )
                  .join('')}
              </select>`
            : ''
        }

        <select
          class="select"
          data-testid="sort-select"
          aria-label="ترتيب الحصص"
          style="width: auto; min-width: 165px;"
        >
          ${SORT_OPTIONS.map(
            (opt) =>
              `<option value="${escapeHtml(opt.id)}" ${_filterState.sort === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
          ).join('')}
        </select>
      </div>

      <div class="row-between">
        <div class="row-wrap" role="group" aria-label="تصفية حسب لغة الحصة">
          ${LANG_FILTERS.map(
            (lf) => `
            <button
              type="button"
              class="filter-chip ${_filterState.lang === lf.id ? 'is-active' : ''}"
              data-testid="${escapeHtml(lf.testId)}"
              data-lang-filter="${escapeHtml(lf.id)}"
              aria-pressed="${_filterState.lang === lf.id ? 'true' : 'false'}"
            >
              ${escapeHtml(lf.label)}
            </button>`
          ).join('')}
        </div>
        <span class="text-subtle" data-home-result-count style="font-size: var(--text-xs);"></span>
      </div>
    </section>

    <section aria-label="قائمة الحصص" data-home-grid-container></section>
  `;

  const gridContainer = container.querySelector('[data-home-grid-container]');
  const resultCountEl = container.querySelector('[data-home-result-count]');
  const searchInput = container.querySelector('[data-testid="home-search"]');
  const searchClearBtn = container.querySelector('[data-home-search-clear]');
  const subjectSelect = container.querySelector('[data-testid="home-subject-filter"]');
  const tagSelect = container.querySelector('[data-testid="home-tag-filter"]');
  const sortSelect = container.querySelector('[data-testid="sort-select"]');

  function updateLessonsGridOnly() {
    const allLessons = app.getState().lessons || [];
    const filtered = getFilteredLessons(allLessons);

    if (resultCountEl) {
      resultCountEl.textContent =
        allLessons.length === 0
          ? 'المكتبة فارغة'
          : `عرض ${formatArabicCount(filtered.length, LESSON_FORMS)} من أصل ${allLessons.length}`;
    }

    if (allLessons.length === 0) {
      gridContainer.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">${icon('folder', 28)}</div>
          <h3>مكتبتك فارغة حالياً</h3>
          <p class="text-muted" style="max-width: 440px;">
            ابدأ بتسجيل حصة مباشرة من الميكروفون، أو استيراد ملف صوتي أو فيديو، أو استعد الحصص النموذجية لاستكشاف إمكانيات التحليل.
          </p>
          <div class="row-wrap" style="justify-content: center; margin-block-start: var(--space-2);">
            <button type="button" class="btn btn-primary" data-empty-action="record">
              ${icon('mic', 16)}
              <span>تسجيل حصة</span>
            </button>
            <button type="button" class="btn btn-outline" data-empty-action="import">
              ${icon('upload', 16)}
              <span>استيراد ملف</span>
            </button>
            <button type="button" class="btn btn-secondary" data-empty-action="restore-samples">
              ${icon('refresh', 16)}
              <span>استعادة الحصص النموذجية</span>
            </button>
          </div>
        </div>
      `;
      bindEmptyActions();
      return;
    }

    if (filtered.length === 0) {
      gridContainer.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">${icon('search', 28)}</div>
          <h3>لا توجد نتائج مطابقة لبحثك</h3>
          <p class="text-muted">جرّب تعديل كلمات البحث أو إعادة ضبط فلاتر اللغة والمادة والوسوم.</p>
          <button type="button" class="btn btn-outline" data-empty-action="reset-filters">
            ${icon('refresh', 16)}
            <span>إعادة ضبط التصفية</span>
          </button>
        </div>
      `;
      bindEmptyActions();
      return;
    }

    gridContainer.innerHTML = `
      <div class="lessons-grid">
        ${filtered.map((lesson) => renderLessonCardHtml(lesson, _filterState.query)).join('')}
      </div>
    `;
    bindCardEvents();
  }

  function bindEmptyActions() {
    gridContainer.querySelectorAll('[data-empty-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const action = btn.getAttribute('data-empty-action');
        if (action === 'record') app.navigate('record');
        else if (action === 'import') app.navigate('import');
        else if (action === 'restore-samples') {
          const res = await app.restoreSampleLessons();
          app.showToast(
            res.addedCount > 0
              ? `تمت استعادة ${formatArabicCount(res.addedCount, LESSON_FORMS)} بنجاح.`
              : 'الحصص النموذجية موجودة مسبقاً.',
            'success'
          );
          renderHomeView(container, app);
        } else if (action === 'reset-filters') {
          _filterState.query = '';
          _filterState.lang = 'all';
          _filterState.subject = 'all';
          _filterState.tag = 'all';
          if (searchInput) searchInput.value = '';
          if (searchClearBtn) searchClearBtn.classList.add('hidden');
          if (subjectSelect) subjectSelect.value = 'all';
          if (tagSelect) tagSelect.value = 'all';
          syncLangChips();
          updateLessonsGridOnly();
        }
      });
    });
  }

  function bindCardEvents() {
    gridContainer.querySelectorAll('[data-testid="lesson-card"]').forEach((card) => {
      const lessonId = card.getAttribute('data-lesson-id');
      const openCard = () => {
        if (lessonId) app.navigate('detail', { id: lessonId, tab: 'transcript' });
      };

      card.querySelector('[data-card-open]')?.addEventListener('click', (event) => {
        event.stopPropagation();
        openCard();
      });

      card.addEventListener('click', (event) => {
        if (event.target.closest('[data-card-actions], button, a, input, select, textarea')) return;
        openCard();
      });
    });

    gridContainer.querySelectorAll('[data-action="export"]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        const id = btn.getAttribute('data-id');
        const target = (app.getState().lessons || []).find((l) => l.id === id);
        if (target) app.openExportModal(target);
      });
    });

    gridContainer.querySelectorAll('[data-action="delete"]').forEach((btn) => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation();
        const id = btn.getAttribute('data-id');
        const target = (app.getState().lessons || []).find((l) => l.id === id);
        if (!target) return;
        const ok = await app.confirm({
          title: 'حذف الحصة الدراسية',
          message: `هل أنت متأكد من حذف حصة «${target.title}» وملف الوسائط المرتبط بها؟ لا يمكن التراجع عن هذا الإجراء.`,
          confirmLabel: 'حذف نهائي',
          cancelLabel: 'إلغاء',
          danger: true,
        });
        if (!ok) return;
        await app.deleteLesson(id);
        app.showToast('تم حذف الحصة بنجاح.', 'success');
        renderHomeView(container, app);
      });
    });
  }

  function syncLangChips() {
    container.querySelectorAll('[data-lang-filter]').forEach((chip) => {
      const isActive = chip.getAttribute('data-lang-filter') === _filterState.lang;
      chip.classList.toggle('is-active', isActive);
      chip.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  // CTAs
  container.querySelector('[data-testid="cta-record"]')?.addEventListener('click', () => {
    app.navigate('record');
  });
  container.querySelector('[data-testid="cta-import"]')?.addEventListener('click', () => {
    app.navigate('import');
  });

  // Dismissible demo banner
  container.querySelector('[data-home-go-settings]')?.addEventListener('click', () => {
    app.navigate('settings');
  });
  container.querySelector('[data-home-dismiss-banner]')?.addEventListener('click', () => {
    _filterState.demoBannerDismissed = true;
    container.querySelector('[data-home-demo-banner]')?.remove();
  });

  // IME-safe search: NEVER re-render the input itself!
  let isComposing = false;
  const debouncedGridUpdate = debounce(() => {
    updateLessonsGridOnly();
  }, 110);

  searchInput?.addEventListener('compositionstart', () => {
    isComposing = true;
  });
  searchInput?.addEventListener('compositionend', () => {
    isComposing = false;
    _filterState.query = searchInput.value;
    searchClearBtn?.classList.toggle('hidden', !_filterState.query);
    updateLessonsGridOnly();
  });
  searchInput?.addEventListener('input', () => {
    if (isComposing) return;
    _filterState.query = searchInput.value;
    searchClearBtn?.classList.toggle('hidden', !_filterState.query);
    debouncedGridUpdate();
  });
  searchClearBtn?.addEventListener('click', () => {
    _filterState.query = '';
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    searchClearBtn.classList.add('hidden');
    updateLessonsGridOnly();
  });

  // Filters & sorting
  container.querySelectorAll('[data-lang-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      _filterState.lang = chip.getAttribute('data-lang-filter') || 'all';
      syncLangChips();
      updateLessonsGridOnly();
    });
  });

  subjectSelect?.addEventListener('change', () => {
    _filterState.subject = subjectSelect.value || 'all';
    updateLessonsGridOnly();
  });

  tagSelect?.addEventListener('change', () => {
    _filterState.tag = tagSelect.value || 'all';
    updateLessonsGridOnly();
  });

  sortSelect?.addEventListener('change', () => {
    _filterState.sort = sortSelect.value || 'newest';
    updateLessonsGridOnly();
  });

  updateLessonsGridOnly();
}
