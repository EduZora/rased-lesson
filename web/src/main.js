/**
 * «راصد الحصة» — Application Bootstrap, Central Store, Hash Router & Controller
 * Local-first zero-backend ES-module PWA.
 */

import { buildSampleLessons } from './data/sampleLessons.js';
import { normalizeLesson, normalizeSettings } from './models/schema.js';
import { downloadBlob } from './services/exporter.js';
import {
  clearApiKey as storageClearApiKey,
  deleteAllLessons as storageDeleteAllLessons,
  deleteLesson as storageDeleteLesson,
  deleteMediaBlob as storageDeleteMediaBlob,
  exportBackupData,
  getMediaBlob as storageGetMediaBlob,
  getStorageEstimate,
  importBackupData,
  initStorage,
  loadLessons,
  loadSettings,
  restoreSampleLessons as storageRestoreSampleLessons,
  saveLesson,
  saveLessonsBatch,
  saveMediaBlob as storageSaveMediaBlob,
  saveSettings,
} from './services/storage.js';
import { createConfirmModal, showToast } from './utils/dom.js';
import { closeExportModal, openExportModal } from './ui/exportModal.js';
import { renderHomeView } from './ui/homeView.js';
import { renderInsightsView } from './ui/insightsView.js';
import { renderSettingsView } from './ui/settingsView.js';
import { mountShell, updateShellChrome } from './ui/shellView.js';
import { renderImportView, unmountImportView } from './ui/importView.js';
import { renderLessonDetailView, unmountLessonDetailView } from './ui/lessonDetailView.js';
import { renderRecordView, unmountRecordView } from './ui/recordView.js';

const SEED_FLAG_KEY = 'rased_seeded_v1';
const VALID_ROUTES = new Set(['home', 'record', 'import', 'detail', 'insights', 'settings']);
const VALID_DETAIL_TABS = new Set(['transcript', 'summary', 'classification', 'strategies']);

const state = {
  route: 'home',
  routeParams: {},
  activeLessonId: null,
  lessons: [],
  settings: normalizeSettings({}),
  themeResolved: 'light',
  pendingImport: null,
  storageEstimate: { usedBytes: 0, quotaBytes: 0, lessonCount: 0, mediaCount: 0, mediaBytes: 0 },
};

const mediaUrlCache = new Map();
const mediaUrlInFlight = new Map();
let _viewRoot = null;
let _currentMountedRoute = null;
let _deferredInstallPrompt = null;
let _handlingHashChange = false;

function resolveTheme(pref) {
  if (pref === 'dark') return 'dark';
  if (pref === 'light') return 'light';
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function applyTheme(pref) {
  const safePref = pref === 'light' || pref === 'dark' || pref === 'system' ? pref : 'system';
  const resolved = resolveTheme(safePref);
  state.themeResolved = resolved;
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.setAttribute('data-theme-pref', safePref);
}

function sortLessonsNewest(lessons) {
  return [...lessons].sort((a, b) => {
    const ta = Date.parse(a?.createdAt || '') || 0;
    const tb = Date.parse(b?.createdAt || '') || 0;
    return tb - ta;
  });
}

function revokeMediaUrlForId(mediaId) {
  if (!mediaId) return;
  const cached = mediaUrlCache.get(mediaId);
  if (cached) {
    try {
      URL.revokeObjectURL(cached);
    } catch (_ignore) {
      // Ignore revoke error
    }
    mediaUrlCache.delete(mediaId);
  }
}

function revokeAllMediaUrls() {
  for (const url of mediaUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch (_ignore) {
      // Ignore revoke error
    }
  }
  mediaUrlCache.clear();
}

function buildHash(route, params = {}) {
  if (route === 'detail') {
    const id = params.id || state.activeLessonId || '';
    const tab = params.tab && VALID_DETAIL_TABS.has(params.tab) ? params.tab : '';
    if (id && tab) return `#/detail/${encodeURIComponent(id)}/${tab}`;
    if (id) return `#/detail/${encodeURIComponent(id)}`;
    return '#/detail';
  }
  return `#/${route}`;
}

function parseHash(rawHash) {
  const cleaned = String(rawHash || '').replace(/^#\/?/, '').trim();
  if (!cleaned) return { route: 'home', params: {}, isUnknown: false };
  const parts = cleaned.split('/').filter(Boolean);
  const isKnownRoute = VALID_ROUTES.has(parts[0]);
  const route = isKnownRoute ? parts[0] : 'home';
  const params = {};
  if (route === 'detail') {
    if (parts[1]) {
      try {
        params.id = decodeURIComponent(parts[1]);
      } catch (_err) {
        params.id = parts[1];
      }
    }
    if (parts[2] && VALID_DETAIL_TABS.has(parts[2])) {
      params.tab = parts[2];
    }
  }
  return { route, params, isUnknown: !isKnownRoute };
}

function unmountCurrentView(nextRoute) {
  if (!_currentMountedRoute || _currentMountedRoute === nextRoute) return;
  try {
    if (_currentMountedRoute === 'record' && typeof unmountRecordView === 'function') {
      unmountRecordView();
    } else if (_currentMountedRoute === 'import' && typeof unmountImportView === 'function') {
      unmountImportView();
    } else if (_currentMountedRoute === 'detail' && typeof unmountLessonDetailView === 'function') {
      unmountLessonDetailView();
    }
  } catch (err) {
    console.warn('[rased] unmount error:', err);
  }
}

function renderActiveRoute() {
  if (!_viewRoot) return;
  updateShellChrome(state);
  _viewRoot.innerHTML = '';

  switch (state.route) {
    case 'record':
      renderRecordView(_viewRoot, app);
      break;
    case 'import':
      renderImportView(_viewRoot, app);
      break;
    case 'detail':
      renderLessonDetailView(_viewRoot, app);
      break;
    case 'insights':
      renderInsightsView(_viewRoot, app);
      break;
    case 'settings':
      renderSettingsView(_viewRoot, app);
      break;
    case 'home':
    default:
      renderHomeView(_viewRoot, app);
      break;
  }

  _currentMountedRoute = state.route;
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function safelyReadSeedFlag() {
  try {
    return window.localStorage.getItem(SEED_FLAG_KEY);
  } catch (_err) {
    return '0';
  }
}

function safelySetSeedFlag() {
  try {
    window.localStorage.setItem(SEED_FLAG_KEY, '1');
  } catch (_err) {
    // Ignore storage denial
  }
}

function registerServiceWorkerSafely() {
  if (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1')
  ) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Quietly ignore SW registration issues in restricted or ephemeral contexts
    });
  }
}

const app = {
  navigate(route, params = {}) {
    const safeRoute = VALID_ROUTES.has(route) ? route : 'home';
    const nextParams = { ...(params && typeof params === 'object' ? params : {}) };

    if (safeRoute === 'detail') {
      const requestedId = nextParams.id || nextParams.lessonId || state.activeLessonId || state.lessons[0]?.id || null;
      const found = requestedId && state.lessons.some((l) => l.id === requestedId);
      if (found) {
        state.activeLessonId = requestedId;
        nextParams.id = requestedId;
      } else if (state.lessons.length > 0) {
        state.activeLessonId = state.lessons[0].id;
        nextParams.id = state.activeLessonId;
      } else {
        state.activeLessonId = null;
        showToast('لا توجد حصص لعرض تفاصيلها بعد.', 'info');
        try {
          window.history.replaceState(null, '', '#/home');
        } catch (_err) {
          try {
            window.location.hash = '#/home';
          } catch (_hashErr) {
            // Ignore restricted hash mutation in sandboxed iframes
          }
        }
        if (state.route !== 'home') {
          unmountCurrentView('home');
          state.route = 'home';
          state.routeParams = {};
          renderActiveRoute();
        } else if (!_currentMountedRoute) {
          state.route = 'home';
          state.routeParams = {};
          renderActiveRoute();
        }
        return;
      }
      if (!nextParams.tab || !VALID_DETAIL_TABS.has(nextParams.tab)) {
        nextParams.tab = 'transcript';
      }
    }

    unmountCurrentView(safeRoute);
    state.route = safeRoute;
    state.routeParams = nextParams;

    const targetHash = buildHash(safeRoute, nextParams);
    let currentHash = '';
    try {
      currentHash = window.location.hash;
    } catch (_err) {
      currentHash = '';
    }
    if (currentHash !== targetHash && !_handlingHashChange) {
      try {
        window.history.pushState(null, '', targetHash);
      } catch (_err) {
        try {
          window.location.hash = targetHash;
        } catch (_hashErr) {
          // Ignore restricted hash mutation in sandboxed iframes
        }
      }
    }

    renderActiveRoute();
  },

  getState() {
    return {
      route: state.route,
      routeParams: { ...state.routeParams },
      activeLessonId: state.activeLessonId,
      lessons: state.lessons,
      settings: state.settings,
      themeResolved: state.themeResolved,
      pendingImport: state.pendingImport,
      storageEstimate: state.storageEstimate,
    };
  },

  async upsertLesson(lesson) {
    const nowIso = new Date().toISOString();
    const normalized = normalizeLesson({
      ...lesson,
      updatedAt: nowIso,
    });
    const saved = await saveLesson(normalized);
    const idx = state.lessons.findIndex((item) => item.id === saved.id);
    if (idx >= 0) {
      const next = [...state.lessons];
      next[idx] = saved;
      state.lessons = sortLessonsNewest(next);
    } else {
      state.lessons = sortLessonsNewest([saved, ...state.lessons]);
    }
    state.activeLessonId = saved.id;
    updateShellChrome(state);
    this.refreshStorageEstimate();
    return saved;
  },

  async deleteLesson(id) {
    const target = state.lessons.find((l) => l.id === id);
    if (!target) return false;

    await storageDeleteLesson(id);
    if (target.mediaId) {
      await storageDeleteMediaBlob(target.mediaId);
      revokeMediaUrlForId(target.mediaId);
    }

    state.lessons = state.lessons.filter((l) => l.id !== id);
    if (state.activeLessonId === id) {
      state.activeLessonId = state.lessons[0]?.id || null;
    }
    await this.refreshStorageEstimate();
    updateShellChrome(state);
    return true;
  },

  async deleteAllLessons() {
    await storageDeleteAllLessons();
    revokeAllMediaUrls();
    state.lessons = [];
    state.activeLessonId = null;
    await this.refreshStorageEstimate();
    updateShellChrome(state);
    return true;
  },

  updateSettings(patch = {}) {
    const merged = {
      ...state.settings,
      ...(patch && typeof patch === 'object' ? patch : {}),
    };
    const saved = saveSettings(merged);
    state.settings = saved;
    applyTheme(saved.theme);
    updateShellChrome(state);
    return saved;
  },

  clearApiKey() {
    const saved = storageClearApiKey();
    state.settings = saved;
    updateShellChrome(state);
    return saved;
  },

  async restoreSampleLessons(opts = {}) {
    const res = await storageRestoreSampleLessons(state.lessons, {
      overwrite: Boolean(opts.overwrite),
    });
    state.lessons = sortLessonsNewest(res.lessons);
    if (!state.activeLessonId && state.lessons.length > 0) {
      state.activeLessonId = state.lessons[0].id;
    }
    await this.refreshStorageEstimate();
    updateShellChrome(state);
    return { addedCount: res.addedCount, skippedCount: res.skippedCount };
  },

  async importBackup(rawJsonOrObj, opts = { mode: 'merge' }) {
    const mode = opts?.mode === 'replace' ? 'replace' : 'merge';
    const res = await importBackupData(rawJsonOrObj, state.lessons, { mode });
    if (mode === 'replace') {
      revokeAllMediaUrls();
    }
    state.lessons = sortLessonsNewest(res.lessons);
    if (res.settings && typeof res.settings === 'object') {
      // Preserve live API key when importing settings from a backup
      const nextSettings = saveSettings({
        ...state.settings,
        ...res.settings,
        apiKey: state.settings.apiKey,
      });
      state.settings = nextSettings;
      applyTheme(nextSettings.theme);
    }
    if (!state.activeLessonId && state.lessons.length > 0) {
      state.activeLessonId = state.lessons[0].id;
    }
    await this.refreshStorageEstimate();
    updateShellChrome(state);
    return { importedCount: res.importedCount, updatedCount: res.updatedCount };
  },

  exportBackup() {
    const { jsonString, fileName } = exportBackupData(state.lessons, state.settings);
    const ok = downloadBlob(jsonString, fileName, 'application/json;charset=utf-8');
    return ok ? fileName : null;
  },

  saveMediaBlob(id, blob, meta) {
    return storageSaveMediaBlob(id, blob, meta);
  },

  getMediaBlob(id) {
    return storageGetMediaBlob(id);
  },

  async deleteMediaBlob(id) {
    revokeMediaUrlForId(id);
    return storageDeleteMediaBlob(id);
  },

  async getMediaObjectUrl(lesson) {
    const mediaId = lesson?.mediaId;
    if (!mediaId) return null;
    if (mediaUrlCache.has(mediaId)) {
      return mediaUrlCache.get(mediaId);
    }
    if (mediaUrlInFlight.has(mediaId)) {
      return mediaUrlInFlight.get(mediaId);
    }
    const promise = (async () => {
      try {
        const record = await storageGetMediaBlob(mediaId);
        if (!record?.blob) return null;
        if (mediaUrlCache.has(mediaId)) {
          return mediaUrlCache.get(mediaId);
        }
        const url = URL.createObjectURL(record.blob);
        mediaUrlCache.set(mediaId, url);
        return url;
      } catch (_err) {
        return null;
      } finally {
        mediaUrlInFlight.delete(mediaId);
      }
    })();
    mediaUrlInFlight.set(mediaId, promise);
    return promise;
  },

  startImportFromRecording(rec) {
    state.pendingImport = rec || null;
    this.navigate('import');
  },

  consumePendingImport() {
    const pending = state.pendingImport;
    state.pendingImport = null;
    return pending;
  },

  openExportModal(lesson) {
    openExportModal(lesson, this);
  },

  showToast(msg, type = 'info', durationMs = 3400) {
    showToast(msg, type, durationMs);
  },

  confirm(opts) {
    return createConfirmModal(opts);
  },

  async refreshStorageEstimate() {
    try {
      state.storageEstimate = await getStorageEstimate();
    } catch (_err) {
      // Keep prior estimate on failure
    }
    return state.storageEstimate;
  },

  getInstallPrompt() {
    return _deferredInstallPrompt;
  },

  async triggerInstallPrompt() {
    if (!_deferredInstallPrompt) return false;
    try {
      _deferredInstallPrompt.prompt();
      const choice = await _deferredInstallPrompt.userChoice;
      _deferredInstallPrompt = null;
      return choice?.outcome === 'accepted';
    } catch (_err) {
      _deferredInstallPrompt = null;
      return false;
    }
  },

  setActiveTab(tab) {
    if (!tab || !VALID_DETAIL_TABS.has(tab)) return;
    state.routeParams = { ...state.routeParams, tab };
    if (state.route === 'detail') {
      const targetHash = buildHash('detail', state.routeParams);
      let currentHash = '';
      try {
        currentHash = window.location.hash;
      } catch (_err) {
        currentHash = '';
      }
      if (currentHash !== targetHash) {
        try {
          window.history.replaceState(null, '', targetHash);
        } catch (_err) {
          // Ignore history error
        }
      }
    }
  },
};

function bindGlobalListeners() {
  // Hash navigation (back/forward browser buttons)
  window.addEventListener('hashchange', () => {
    let rawHash = '';
    try {
      rawHash = window.location.hash;
    } catch (_err) {
      rawHash = '';
    }
    const { route, params, isUnknown } = parseHash(rawHash);
    if (isUnknown) {
      try {
        window.history.replaceState(null, '', '#/home');
      } catch (_err) {
        try {
          window.location.hash = '#/home';
        } catch (_hashErr) {
          // Ignore restricted hash mutation in sandboxed iframes
        }
      }
    }
    _handlingHashChange = true;
    try {
      app.navigate(route, params);
    } finally {
      _handlingHashChange = false;
    }
  });

  // Live OS color-scheme sync when theme === 'system'
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSchemeChange = () => {
      if (state.settings.theme === 'system') {
        applyTheme('system');
        updateShellChrome(state);
      }
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onSchemeChange);
    } else if (typeof mq.addListener === 'function') {
      mq.addListener(onSchemeChange);
    }
  }

  // Global keyboard shortcuts
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (document.querySelector('[data-testid="export-modal"]')) {
        closeExportModal();
      }
      return;
    }

    const active = document.activeElement;
    const tag = active?.tagName?.toLowerCase() || '';
    const isTyping =
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      active?.isContentEditable;
    if (isTyping || event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === '/') {
      const searchTarget =
        document.querySelector('[data-testid="home-search"]') ||
        document.querySelector('[data-testid="transcript-search"]');
      if (searchTarget && typeof searchTarget.focus === 'function') {
        event.preventDefault();
        searchTarget.focus();
      }
    }
  });

  // PWA install prompt capture
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    _deferredInstallPrompt = event;
  });

  window.addEventListener('appinstalled', () => {
    _deferredInstallPrompt = null;
    showToast('تم تثبيت «راصد الحصة» على جهازك بنجاح.', 'success');
  });

  // Release cached Object URLs on page unload
  window.addEventListener('beforeunload', () => {
    revokeAllMediaUrls();
  });
}

async function bootstrap() {
  await initStorage();

  state.settings = loadSettings();
  applyTheme(state.settings.theme);

  let loadedLessons = await loadLessons();

  // Seed sample lessons ONLY on true first-ever run (never re-seed after deliberate delete-all!)
  if (safelyReadSeedFlag() !== '1' && loadedLessons.length === 0) {
    const samples = buildSampleLessons();
    await saveLessonsBatch(samples);
    safelySetSeedFlag();
    loadedLessons = sortLessonsNewest(samples);
  } else if (safelyReadSeedFlag() !== '1') {
    safelySetSeedFlag();
  }

  state.lessons = sortLessonsNewest(loadedLessons);
  state.activeLessonId = state.lessons[0]?.id || null;
  await app.refreshStorageEstimate();

  const rootEl = document.getElementById('app');
  if (!rootEl) return;

  const { viewRoot } = mountShell(rootEl, app);
  _viewRoot = viewRoot;

  bindGlobalListeners();
  registerServiceWorkerSafely();

  let initialHash = '';
  try {
    initialHash = window.location.hash;
  } catch (_err) {
    initialHash = '';
  }
  const initial = parseHash(initialHash);
  if (initial.isUnknown) {
    try {
      window.history.replaceState(null, '', '#/home');
    } catch (_err) {
      try {
        window.location.hash = '#/home';
      } catch (_hashErr) {
        // Ignore restricted hash mutation in sandboxed iframes
      }
    }
  }
  _handlingHashChange = false;
  app.navigate(initial.route, initial.params);
}

bootstrap().catch((err) => {
  console.error('[rased] fatal boot error:', err);
  const rootEl = document.getElementById('app');
  if (rootEl) {
    rootEl.textContent = 'حدث خطأ أثناء تشغيل تطبيق «راصد الحصة». يُرجى إعادة تحميل الصفحة.';
  }
});
