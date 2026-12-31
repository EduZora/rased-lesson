/**
 * «راصد الحصة» — Cross-Lesson Insights & Analytics Dashboard
 * Aggregate KPIs, active-learning strategy frequency bar chart, subject distribution,
 * language breakdown donut chart, and rating overview across all stored lessons.
 */

import { LANGUAGE_LABELS, formatArabicCount, formatDuration } from '../models/schema.js';
import { escapeHtml, icon } from '../utils/dom.js';

const CHART_COLORS = Object.freeze([
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
]);

const LESSON_FORMS = Object.freeze({
  zero: 'لا توجد حصص',
  one: 'حصة واحدة',
  two: 'حصتان',
  few: 'حصص',
  many: 'حصة',
});

const STRATEGY_FORMS = Object.freeze({
  zero: 'لا استراتيجيات',
  one: 'استراتيجية واحدة',
  two: 'استراتيجيتان',
  few: 'استراتيجيات',
  many: 'استراتيجية',
});

function buildFrequencyList(items) {
  const counts = new Map();
  for (const raw of items) {
    const label = String(raw || '').trim();
    if (!label) continue;
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ar'));
}

function buildLanguageDonutSvg(langStats, totalLessons) {
  const size = 180;
  const stroke = 24;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const slices = langStats.filter((item) => item.count > 0);
  const arcs = slices
    .map((item) => {
      const frac = totalLessons > 0 ? item.count / totalLessons : 0;
      const dash = Math.max(0, frac * circumference);
      const svg = `
        <circle
          cx="${size / 2}"
          cy="${size / 2}"
          r="${radius}"
          fill="none"
          stroke="${item.color}"
          stroke-width="${stroke}"
          stroke-dasharray="${dash.toFixed(2)} ${circumference.toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${size / 2} ${size / 2})"
        >
          <title>${escapeHtml(item.label)}: ${item.count}</title>
        </circle>
      `;
      offset += dash;
      return svg;
    })
    .join('');

  return `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="توزيع لغات الحصص">
      <circle
        cx="${size / 2}"
        cy="${size / 2}"
        r="${radius}"
        fill="none"
        stroke="var(--surface-variant)"
        stroke-width="${stroke}"
      />
      ${arcs}
      <text x="50%" y="48%" text-anchor="middle" fill="var(--foreground)" font-size="24" font-weight="700">${totalLessons}</text>
      <text x="50%" y="62%" text-anchor="middle" fill="var(--subtle-foreground)" font-size="12">حصة</text>
    </svg>
  `;
}

/**
 * Renders the Cross-Lesson Insights dashboard inside `container`.
 */
export function renderInsightsView(container, app) {
  const lessons = app.getState().lessons || [];

  if (lessons.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">${icon('bar-chart', 28)}</div>
        <h2>لا توجد بيانات تحليلية بعد</h2>
        <p class="text-muted" style="max-width: 440px;">
          أضف حصة دراسية عبر التسجيل المباشر أو الاستيراد أو استعد الحصص النموذجية لعرض توزيع الاستراتيجيات والمواد واللغات.
        </p>
        <div class="row-wrap" style="justify-content: center; margin-block-start: var(--space-2);">
          <button type="button" class="btn btn-primary" data-insights-action="record">
            ${icon('mic', 16)}
            <span>تسجيل حصة</span>
          </button>
          <button type="button" class="btn btn-secondary" data-insights-action="restore">
            ${icon('refresh', 16)}
            <span>استعادة الحصص النموذجية</span>
          </button>
        </div>
      </div>
    `;
    container.querySelector('[data-insights-action="record"]')?.addEventListener('click', () => {
      app.navigate('record');
    });
    container.querySelector('[data-insights-action="restore"]')?.addEventListener('click', async () => {
      await app.restoreSampleLessons();
      renderInsightsView(container, app);
    });
    return;
  }

  const totalLessons = lessons.length;
  const totalSeconds = lessons.reduce((sum, l) => sum + (Number(l.durationSeconds) || 0), 0);
  const totalMinutes = Math.round(totalSeconds / 60);

  const allStrategies = lessons.flatMap((l) => (l.strategies || []).map((s) => s.name));
  const totalStrategies = allStrategies.length;
  const strategyFreq = buildFrequencyList(allStrategies);
  const maxStrategyCount = strategyFreq[0]?.count || 1;

  const subjectFreq = buildFrequencyList(lessons.map((l) => l.classification?.subject || 'عام'));
  const maxSubjectCount = subjectFreq[0]?.count || 1;

  const ratedLessons = lessons.filter((l) => Number(l.classification?.overallRating) > 0);
  const avgRating =
    ratedLessons.length > 0
      ? ratedLessons.reduce((sum, l) => sum + Number(l.classification.overallRating), 0) /
        ratedLessons.length
      : 0;

  const langCounts = { ar: 0, en: 0, mixed: 0 };
  for (const lesson of lessons) {
    const lang = lesson.detectedLanguage || 'mixed';
    if (lang in langCounts) langCounts[lang] += 1;
    else langCounts.mixed += 1;
  }

  const langStats = [
    { id: 'ar', label: LANGUAGE_LABELS.ar, count: langCounts.ar, color: 'var(--chart-1)' },
    { id: 'mixed', label: LANGUAGE_LABELS.mixed, count: langCounts.mixed, color: 'var(--chart-3)' },
    { id: 'en', label: LANGUAGE_LABELS.en, count: langCounts.en, color: 'var(--chart-2)' },
  ];

  const sortedByQuality = [...lessons].sort((a, b) => {
    const ratingDiff =
      (Number(b.classification?.overallRating) || 0) -
      (Number(a.classification?.overallRating) || 0);
    if (Math.abs(ratingDiff) > 0.01) return ratingDiff;
    return (b.strategies?.length || 0) - (a.strategies?.length || 0);
  });

  container.innerHTML = `
    <section class="grid-kpi" aria-label="المؤشرات الإجمالية">
      <div class="kpi-card">
        <div class="kpi-icon">${icon('book', 20)}</div>
        <div class="kpi-body">
          <span class="kpi-label">إجمالي الحصص</span>
          <span class="kpi-value tabular-nums" data-testid="insights-total-lessons">${totalLessons}</span>
          <span class="kpi-meta">${escapeHtml(formatArabicCount(totalLessons, LESSON_FORMS))}</span>
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-icon is-secondary">${icon('clock', 20)}</div>
        <div class="kpi-body">
          <span class="kpi-label">إجمالي زمن التدريس</span>
          <span class="kpi-value tabular-nums">${totalMinutes} د</span>
          <span class="kpi-meta" dir="ltr">${escapeHtml(formatDuration(totalSeconds))}</span>
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-icon is-accent">${icon('sparkles', 20)}</div>
        <div class="kpi-body">
          <span class="kpi-label">الاستراتيجيات المرصودة</span>
          <span class="kpi-value tabular-nums">${totalStrategies}</span>
          <span class="kpi-meta">${escapeHtml(strategyFreq.length)} نوع مختلف</span>
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-icon is-success">${icon('star', 20)}</div>
        <div class="kpi-body">
          <span class="kpi-label">متوسط التقييم العام</span>
          <span class="kpi-value tabular-nums">${avgRating > 0 ? avgRating.toFixed(1) : '—'}</span>
          <span class="kpi-meta">${avgRating > 0 ? 'من 5 درجات' : 'لا توجد تقييمات بعد'}</span>
        </div>
      </div>
    </section>

    <div class="grid-2" style="align-items: start;">
      <section class="card stack" data-testid="insights-strategy-chart" aria-labelledby="insights-strategy-title">
        <div class="card-header" style="margin-block-end: 0;">
          <h2 id="insights-strategy-title" class="card-title">
            ${icon('sparkles', 18)}
            <span>تكرار استراتيجيات التعلّم النشط</span>
          </h2>
          <span class="badge">${escapeHtml(formatArabicCount(totalStrategies, STRATEGY_FORMS))}</span>
        </div>

        ${
          strategyFreq.length === 0
            ? '<p class="text-muted">لم تُرصد استراتيجيات في الحصص المحفوظة بعد.</p>'
            : `<div class="stack-sm" style="gap: var(--space-3);">
                ${strategyFreq
                  .map((item, idx) => {
                    const widthPct = Math.max(4, Math.round((item.count / maxStrategyCount) * 100));
                    const sharePct = totalStrategies > 0 ? Math.round((item.count / totalStrategies) * 100) : 0;
                    const color = CHART_COLORS[idx % CHART_COLORS.length];
                    return `
                      <div class="bar-chart-row">
                        <div class="row-between" style="font-size: var(--text-sm);">
                          <span class="font-medium" style="min-width:0; max-width:100%; overflow-wrap:anywhere; word-break:break-word;">${escapeHtml(item.label)}</span>
                          <span class="text-subtle tabular-nums" style="flex-shrink:0;">${item.count} (${sharePct}%)</span>
                        </div>
                        <div class="bar-chart-track">
                          <div class="bar-chart-fill" style="width: ${widthPct}%; background: ${color};"></div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>`
        }
      </section>

      <div class="stack">
        <section class="card stack" data-testid="insights-language-chart" aria-labelledby="insights-lang-title">
          <div class="card-header" style="margin-block-end: 0;">
            <h2 id="insights-lang-title" class="card-title">
              ${icon('globe', 18)}
              <span>توزيع لغات الحصص</span>
            </h2>
          </div>

          <div class="row-wrap" style="justify-content: center; gap: var(--space-6);">
            <div class="donut-wrap" style="min-height: 185px;">
              ${buildLanguageDonutSvg(langStats, totalLessons)}
            </div>
            <div class="stack-sm" style="min-width: 170px;">
              ${langStats
                .map((item) => {
                  const pct = totalLessons > 0 ? Math.round((item.count / totalLessons) * 100) : 0;
                  return `
                    <div class="row-between" style="font-size: var(--text-sm); gap: var(--space-4);">
                      <span class="row" style="gap: 8px;">
                        <span style="width: 10px; height: 10px; border-radius: 9999px; background: ${item.color}; display: inline-block;"></span>
                        <span>${escapeHtml(item.label)}</span>
                      </span>
                      <span class="font-bold tabular-nums">${item.count} (${pct}%)</span>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>

          <div class="lang-breakdown-bar" aria-hidden="true">
            ${langStats
              .map((item) => {
                const pct = totalLessons > 0 ? (item.count / totalLessons) * 100 : 0;
                return pct > 0
                  ? `<div class="lang-breakdown-seg" style="width: ${pct.toFixed(1)}%; background: ${item.color};"></div>`
                  : '';
              })
              .join('')}
          </div>
        </section>

        <section class="card stack" data-testid="insights-subject-chart" aria-labelledby="insights-subject-title">
          <div class="card-header" style="margin-block-end: 0;">
            <h2 id="insights-subject-title" class="card-title">
              ${icon('layers', 18)}
              <span>توزيع المواد الدراسية</span>
            </h2>
          </div>

          <div class="stack-sm" style="gap: var(--space-3);">
            ${subjectFreq
              .map((item, idx) => {
                const widthPct = Math.max(6, Math.round((item.count / maxSubjectCount) * 100));
                const sharePct = Math.round((item.count / totalLessons) * 100);
                const color = CHART_COLORS[(idx + 1) % CHART_COLORS.length];
                return `
                  <div class="bar-chart-row">
                    <div class="row-between" style="font-size: var(--text-sm);">
                      <span class="font-medium" style="min-width:0; max-width:100%; overflow-wrap:anywhere; word-break:break-word;">${escapeHtml(item.label)}</span>
                      <span class="text-subtle tabular-nums" style="flex-shrink:0;">${formatArabicCount(item.count, LESSON_FORMS)} (${sharePct}%)</span>
                    </div>
                    <div class="bar-chart-track">
                      <div class="bar-chart-fill" style="width: ${widthPct}%; background: ${color};"></div>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </section>
      </div>
    </div>

    <section class="card stack" aria-labelledby="insights-ranking-title">
      <div class="card-header" style="margin-block-end: 0;">
        <h2 id="insights-ranking-title" class="card-title">
          ${icon('star', 18)}
          <span>مقارنة أداء الحصص والتقييم العام</span>
        </h2>
        <span class="text-subtle" style="font-size: var(--text-xs);">انقر على أي حصة لفتح استوديو التفاصيل</span>
      </div>

      <div class="vocab-table-wrap">
        <table class="vocab-table">
          <thead>
            <tr>
              <th>عنوان الحصة</th>
              <th>المادة</th>
              <th>اللغة</th>
              <th>المدة</th>
              <th>الاستراتيجيات</th>
              <th>التقييم</th>
            </tr>
          </thead>
          <tbody>
            ${sortedByQuality
              .map((lesson) => {
                const rating = Number(lesson.classification?.overallRating) || 0;
                const stCount = lesson.strategies?.length || 0;
                const lang = lesson.detectedLanguage || 'mixed';
                return `
                  <tr data-insights-lesson-id="${escapeHtml(lesson.id)}" style="cursor: pointer;">
                    <td>
                      <button type="button" class="table-row-title-btn" data-insights-open>${escapeHtml(lesson.title)}</button>
                    </td>
                    <td>${escapeHtml(lesson.classification?.subject || 'عام')}</td>
                    <td><span class="badge badge-lang-${escapeHtml(lang)}">${escapeHtml(LANGUAGE_LABELS[lang] || lang)}</span></td>
                    <td class="tabular-nums" dir="ltr">${escapeHtml(formatDuration(lesson.durationSeconds))}</td>
                    <td class="tabular-nums">${stCount}</td>
                    <td class="tabular-nums font-bold">${rating > 0 ? `<span dir="ltr" class="tabular-nums">${rating.toFixed(1)} / 5</span>` : '—'}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  container.querySelectorAll('[data-insights-lesson-id]').forEach((row) => {
    const id = row.getAttribute('data-insights-lesson-id');
    const open = () => {
      if (id) app.navigate('detail', { id, tab: 'classification' });
    };
    row.querySelector('[data-insights-open]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      open();
    });
    row.addEventListener('click', (event) => {
      if (event.target.closest('button, a')) return;
      open();
    });
  });
}
