/**
 * «راصد الحصة» — Persistent Responsive RTL App Shell
 * Uses ONE semantic <nav> adapted across desktop sidebar (>=1024px),
 * tablet compact rail (768–1023px), and mobile fixed bottom bar (<768px)
 * so every `data-testid="nav-..."` element is strictly unique in the DOM.
 */

import { escapeHtml, icon } from '../utils/dom.js';

const NAV_ITEMS = Object.freeze([
  { id: 'home', label: 'المكتبة', icon: 'home', testId: 'nav-home', mobileOrder: 1 },
  { id: 'record', label: 'تسجيل', icon: 'mic', testId: 'nav-record', mobileOrder: 2 },
  { id: 'import', label: 'استيراد', icon: 'upload', testId: 'nav-import', mobileOrder: 3 },
  { id: 'detail', label: 'تفاصيل الحصة', icon: 'book', testId: 'nav-detail', hideMobile: true },
  { id: 'insights', label: 'الإحصاءات', icon: 'bar-chart', testId: 'nav-insights', mobileOrder: 4 },
  { id: 'settings', label: 'الإعدادات', icon: 'settings', testId: 'nav-settings', mobileOrder: 5 },
]);

const ROUTE_META = Object.freeze({
  home: { title: 'مكتبة الحصص', subtitle: 'إدارة الحصص المحلّلة والبحث والتصفية الفورية' },
  record: { title: 'استوديو التسجيل المباشر', subtitle: 'تسجيل صوتي عالي الجودة مع موجة حية وتفريغ ذكي' },
  import: { title: 'استيراد حصة أو نص', subtitle: 'رفع ملفات الصوت والفيديو أو لصق النص المفرّغ للتحليل' },
  detail: { title: 'استوديو تفاصيل الحصة', subtitle: 'النص المفرّغ، الملخص، التصنيف واستراتيجيات التعلّم النشط' },
  insights: { title: 'لوحة الإحصاءات والتحليلات', subtitle: 'مؤشرات الأداء وتوزيع استراتيجيات التعلّم النشط عبر الحصص' },
  settings: { title: 'الإعدادات والخصوصية', subtitle: 'مفتاح Gemini API، المظهر، المصطلحات والنسخ الاحتياطي' },
});

const THEME_LABELS = Object.freeze({
  light: 'المظهر الحالي: فاتح — انقر للتبديل إلى الداكن',
  dark: 'المظهر الحالي: داكن — انقر للتبديل إلى الفاتح',
  system: 'المظهر الحالي: تلقائي النظام — انقر لتبديل المظهر',
});

let _shellRefs = null;

function ensureResponsiveSingleNavStyle() {
  if (document.getElementById('rased-single-nav-style')) return;
  const style = document.createElement('style');
  style.id = 'rased-single-nav-style';
  style.textContent = `
    .shell-mode-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 0.28rem 0.72rem;
      border-radius: var(--radius-full);
      font-size: var(--text-xs);
      font-weight: 700;
      white-space: nowrap;
      border: 1px solid transparent;
    }

    .shell-mode-dot {
      width: 7px;
      height: 7px;
      border-radius: 9999px;
      flex-shrink: 0;
      background: currentColor;
    }

    .shell-mobile-logo {
      width: 30px;
      height: 30px;
      border-radius: var(--radius-sm);
      overflow: hidden;
      flex-shrink: 0;
    }

    .shell-mobile-logo img {
      width: 100%;
      height: 100%;
    }

    .shell-theme-btn {
      min-width: 38px;
      gap: 6px;
    }

    .shell-theme-label {
      font-size: var(--text-xs);
      font-weight: 700;
    }

    .sidebar-brand-mark img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    /* Tablet rail (768–1023px): keep tooltips and compact pill */
    @media (max-width: 1023px) and (min-width: 768px) {
      .shell-mode-pill-sidebar {
        padding: 0.3rem;
        justify-content: center;
        width: 44px;
        height: 32px;
      }
      .shell-mode-pill-sidebar .shell-mode-text {
        display: none;
      }
    }

    /* Mobile (<768px): transform the SAME single <aside>/<nav> into the bottom navigation bar */
    @media (max-width: 767px) {
      .app-sidebar {
        display: flex !important;
        position: fixed !important;
        inset-block-start: auto !important;
        inset-block-end: 0 !important;
        inset-inline: 0 !important;
        block-size: auto !important;
        width: 100% !important;
        flex-direction: row !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 0 !important;
        padding: 0.3rem 0.35rem calc(0.35rem + env(safe-area-inset-bottom, 0px)) !important;
        border-inline-end: 0 !important;
        border-block-start: 1px solid var(--border) !important;
        background: color-mix(in srgb, var(--surface) 95%, transparent) !important;
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        box-shadow: 0 -4px 18px rgba(15, 23, 42, 0.08);
        overflow: visible !important;
      }

      .sidebar-brand,
      .sidebar-nav-label,
      .sidebar-quick-actions,
      .sidebar-footer,
      .nav-item-badge,
      .nav-item[data-hide-mobile="true"] {
        display: none !important;
      }

      .sidebar-nav {
        display: grid !important;
        grid-template-columns: repeat(5, minmax(0, 1fr)) !important;
        width: 100% !important;
        gap: 2px !important;
        align-items: center !important;
      }

      .nav-item {
        flex-direction: column !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 3px !important;
        width: 100% !important;
        min-height: 54px !important;
        padding: 0.3rem 0.15rem !important;
        border: 0 !important;
        border-radius: var(--radius-md) !important;
        font-size: 0.69rem !important;
        text-align: center !important;
        line-height: 1.15 !important;
      }

      .nav-item.is-active,
      .nav-item[aria-current="page"] {
        background: transparent !important;
        color: var(--primary) !important;
        border-color: transparent !important;
      }

      .nav-item-icon {
        width: 44px !important;
        height: 28px !important;
        border-radius: var(--radius-full) !important;
        transition: background-color var(--duration-fast) var(--ease-out);
      }

      .nav-item.is-active .nav-item-icon,
      .nav-item[aria-current="page"] .nav-item-icon {
        background: var(--primary-soft) !important;
        color: var(--primary-ink) !important;
      }

      .nav-item-text {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
      }

      .shell-theme-label,
      .topbar-subtitle,
      .topbar-mode-pill .shell-mode-text {
        display: none !important;
      }

      .topbar-mode-pill {
        padding: 0.3rem !important;
        min-width: 28px;
        justify-content: center;
      }
    }
  `;
  document.head.appendChild(style);
}

function getThemeIconName(themePref) {
  if (themePref === 'dark') return 'moon';
  if (themePref === 'light') return 'sun';
  return 'monitor';
}

function getThemeShortText(themePref) {
  if (themePref === 'dark') return 'داكن';
  if (themePref === 'light') return 'فاتح';
  return 'النظام';
}

function cycleThemePref(current, resolvedTheme) {
  if (current === 'system') {
    return resolvedTheme === 'dark' ? 'light' : 'dark';
  }
  return current === 'dark' ? 'light' : 'dark';
}

function buildNavItemHtml(item) {
  const hideMobileAttr = item.hideMobile ? 'data-hide-mobile="true"' : '';
  const mobileOrderStyle = item.mobileOrder ? `style="order:${item.mobileOrder}"` : '';
  const badgeHtml =
    item.id === 'home'
      ? '<span class="nav-item-badge tabular-nums" data-shell-lesson-count>0</span>'
      : '';
  return `
    <button
      type="button"
      class="nav-item"
      data-testid="${escapeHtml(item.testId)}"
      data-nav-route="${escapeHtml(item.id)}"
      ${hideMobileAttr}
      ${mobileOrderStyle}
      title="${escapeHtml(item.label)}"
    >
      <span class="nav-item-icon">${icon(item.icon, 19)}</span>
      <span class="nav-item-text">${escapeHtml(item.label)}</span>
      ${badgeHtml}
    </button>
  `;
}

/**
 * Mounts the persistent responsive RTL app shell into `rootEl` once.
 * Returns `{ viewRoot }` where active route views should render.
 */
export function mountShell(rootEl, app) {
  ensureResponsiveSingleNavStyle();

  rootEl.innerHTML = `
    <div class="app-shell">
      <aside class="app-sidebar" aria-label="الشريط الجانبي للتنقل">
        <div class="sidebar-brand">
          <div class="sidebar-brand-mark">
            <img src="./assets/icons/icon.svg" alt="شعار راصد الحصة" width="42" height="42" />
          </div>
          <div class="sidebar-brand-text">
            <span class="sidebar-brand-name">راصد الحصة</span>
            <span class="sidebar-brand-sub">تحليل الحصص بالذكاء الاصطناعي</span>
          </div>
        </div>

        <nav class="sidebar-nav" aria-label="التنقل الرئيسي">
          <span class="sidebar-nav-label">مساحة العمل</span>
          ${NAV_ITEMS.map(buildNavItemHtml).join('')}
        </nav>

        <div class="sidebar-quick-actions">
          <button type="button" class="btn btn-primary btn-sm" data-shell-quick="record" title="تسجيل حصة جديدة">
            ${icon('mic', 15)}
            <span>تسجيل</span>
          </button>
          <button type="button" class="btn btn-outline btn-sm" data-shell-quick="import" title="استيراد ملف أو نص">
            ${icon('upload', 15)}
            <span>استيراد</span>
          </button>
        </div>

        <div class="sidebar-footer">
          <div class="sidebar-footer-row">
            <span class="shell-mode-pill shell-mode-pill-sidebar badge-mode-demo" data-shell-mode-pill-sidebar>
              <span class="shell-mode-dot" aria-hidden="true"></span>
              <span class="shell-mode-text" data-shell-mode-text>وضع التجربة التفاعلي</span>
            </span>
          </div>
          <div class="sidebar-footer-label text-subtle" style="font-size: 0.72rem; line-height: 1.45;">
            حفظ محلي آمن 100% على جهازك بدون خادم خلفي.
          </div>
        </div>
      </aside>

      <div class="app-workspace">
        <header class="app-topbar">
          <div class="topbar-start">
            <div class="topbar-mobile-brand">
              <div class="shell-mobile-logo">
                <img src="./assets/icons/icon.svg" alt="راصد الحصة" width="30" height="30" />
              </div>
            </div>
            <div class="topbar-title-group">
              <span class="topbar-title" data-shell-title>مكتبة الحصص</span>
              <span class="topbar-subtitle" data-shell-subtitle>إدارة الحصص المحلّلة والبحث والتصفية الفورية</span>
            </div>
          </div>

          <div class="topbar-actions">
            <span class="shell-mode-pill topbar-mode-pill badge-mode-demo" data-shell-mode-pill-top title="وضع التحليل الحالي">
              <span class="shell-mode-dot" aria-hidden="true"></span>
              <span class="shell-mode-text" data-shell-mode-text>وضع التجربة التفاعلي</span>
            </span>
            <button
              type="button"
              class="btn btn-outline btn-sm shell-theme-btn"
              data-testid="theme-toggle"
              aria-label="تبديل المظهر"
              title="تبديل المظهر"
            >
              <span data-shell-theme-icon>${icon('monitor', 16)}</span>
              <span class="shell-theme-label" data-shell-theme-label>النظام</span>
            </button>
          </div>
        </header>

        <main id="main-content" class="app-main">
          <div id="view-root" class="view-container" tabindex="-1"></div>
        </main>
      </div>
    </div>
  `;

  rootEl.querySelectorAll('[data-nav-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetRoute = btn.getAttribute('data-nav-route') || 'home';
      app.navigate(targetRoute);
    });
  });

  rootEl.querySelectorAll('[data-shell-quick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-shell-quick');
      if (target) app.navigate(target);
    });
  });

  const themeToggle = rootEl.querySelector('[data-testid="theme-toggle"]');
  themeToggle.addEventListener('click', () => {
    const currentState = app.getState();
    const currentPref = currentState.settings.theme || 'system';
    const nextPref = cycleThemePref(currentPref, currentState.themeResolved);
    app.updateSettings({ theme: nextPref });
  });

  _shellRefs = {
    rootEl,
    viewRoot: rootEl.querySelector('#view-root'),
    titleEl: rootEl.querySelector('[data-shell-title]'),
    subtitleEl: rootEl.querySelector('[data-shell-subtitle]'),
    countBadge: rootEl.querySelector('[data-shell-lesson-count]'),
    modePillTop: rootEl.querySelector('[data-shell-mode-pill-top]'),
    modePillSidebar: rootEl.querySelector('[data-shell-mode-pill-sidebar]'),
    modeTextEls: Array.from(rootEl.querySelectorAll('[data-shell-mode-text]')),
    themeBtn: themeToggle,
    themeIcon: rootEl.querySelector('[data-shell-theme-icon]'),
    themeLabel: rootEl.querySelector('[data-shell-theme-label]'),
    navButtons: Array.from(rootEl.querySelectorAll('[data-nav-route]')),
  };

  updateShellChrome(app.getState());
  return { viewRoot: _shellRefs.viewRoot };
}

/**
 * Synchronizes active nav state, header titles, mode pills, lesson badge, and theme toggle.
 */
export function updateShellChrome(state) {
  if (!_shellRefs || !state) return;

  const route = state.route || 'home';
  const meta = ROUTE_META[route] || ROUTE_META.home;
  const lessonCount = Array.isArray(state.lessons) ? state.lessons.length : 0;
  const hasApiKey = Boolean(state.settings?.apiKey && state.settings.apiKey.trim().length > 0);
  const themePref = state.settings?.theme || 'system';

  if (_shellRefs.titleEl) {
    if (route === 'detail' && state.activeLessonId && Array.isArray(state.lessons)) {
      const activeLesson = state.lessons.find((l) => l.id === state.activeLessonId);
      _shellRefs.titleEl.textContent = activeLesson?.title || meta.title;
    } else {
      _shellRefs.titleEl.textContent = meta.title;
    }
  }
  if (_shellRefs.subtitleEl) {
    _shellRefs.subtitleEl.textContent = meta.subtitle;
  }

  if (_shellRefs.countBadge) {
    _shellRefs.countBadge.textContent = String(lessonCount);
  }

  _shellRefs.navButtons.forEach((btn) => {
    const isCurrent = btn.getAttribute('data-nav-route') === route;
    btn.classList.toggle('is-active', isCurrent);
    if (isCurrent) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
    if (btn.getAttribute('data-nav-route') === 'detail') {
      btn.disabled = lessonCount === 0;
      btn.title = lessonCount === 0 ? 'لا توجد حصص بعد' : 'تفاصيل الحصة';
    }
  });

  const modeLabel = hasApiKey ? 'وضع Gemini المباشر' : 'وضع التجربة التفاعلي';
  _shellRefs.modeTextEls.forEach((el) => {
    el.textContent = modeLabel;
  });

  [_shellRefs.modePillTop, _shellRefs.modePillSidebar].forEach((pill) => {
    if (!pill) return;
    pill.classList.toggle('badge-mode-live', hasApiKey);
    pill.classList.toggle('badge-mode-demo', !hasApiKey);
    pill.setAttribute('title', modeLabel);
  });

  if (_shellRefs.themeIcon) {
    _shellRefs.themeIcon.innerHTML = icon(getThemeIconName(themePref), 16);
  }
  if (_shellRefs.themeLabel) {
    _shellRefs.themeLabel.textContent = getThemeShortText(themePref);
  }
  if (_shellRefs.themeBtn) {
    const label = THEME_LABELS[themePref] || THEME_LABELS.system;
    _shellRefs.themeBtn.setAttribute('aria-label', label);
    _shellRefs.themeBtn.setAttribute('title', label);
  }
}
