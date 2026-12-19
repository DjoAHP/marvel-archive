import { APP_CONFIG, FIREBASE_CONFIG } from './config/app.config.js';
import { getState, setState, subscribe } from './core/store.js';
import { startRouter } from './core/router.js';
import { bootstrapData } from './core/bootstrap.js';
import { setComicStatus } from './core/actions.js';
import { authService } from './services/auth.service.js';
import { getSyncState } from './services/sync.service.js';
import { startFirebaseSession, refreshConnectivity } from './services/session.service.js';
import { startCatalogSync } from './services/catalog-sync.service.js';
import { isModalOpen, closeModal } from './services/modal.service.js';
import { refreshIcons } from './utils/dom.js';
import { renderChrome } from './components/layout.js';
import { openSearchOverlay, closeSearchOverlay } from './components/search-overlay.js';
import { openProfileModal } from './components/profile-modal.js';

import * as dashboardPage from './pages/dashboard.page.js';
import * as parcoursPage from './pages/parcours.page.js';
import * as libraryPage from './pages/library.page.js';
import * as categoryPage from './pages/category.page.js';
import * as collectionPage from './pages/collection.page.js';
import * as comicPage from './pages/comic.page.js';
import * as adminPage from './pages/admin.page.js';
import { renderLoadingState, renderErrorState, renderNotFound } from './pages/state.page.js';

/**
 * MARVEL ARCHIVE — point d'entrée de l'application (Phase 1).
 *
 * Architecture :
 *   données (JSON + localStorage) → store → rendu de la page courante.
 *   Aucun framework, aucun build : modules ES natifs.
 */

const PAGE_RENDERERS = {
  dashboard: () => dashboardPage.render(),
  parcours: () => parcoursPage.render(),
  library: () => libraryPage.render(),
  category: (route) => categoryPage.render({ params: route.params }),
  collection: () => collectionPage.render(),
  comic: (route) => comicPage.render({ params: route.params }),
  admin: () => adminPage.render(),
  'not-found': (route) => renderNotFound(route)
};

let currentRoute = null;
let lastPageKey = '';
let lastAuthKey = null;

function authKey(user) {
  if (!user) return 'none';
  const kind = user.isDemo ? 'demo' : user.isGuest ? 'guest' : 'account';
  return `${user.uid}:${kind}`;
}

function getPageRoot() {
  return document.getElementById('page-root');
}

/**
 * Rend la page correspondant à la route courante et rafraîchit la coquille
 * (sidebar, topbar, navigation mobile).
 * @param {{ scroll?: boolean }} options - scroll=true uniquement lors d'un changement de route
 */
function renderCurrentRoute({ scroll = false } = {}) {
  const root = getPageRoot();
  if (!root || !currentRoute) return;

  const state = getState();
  const activeNav = currentRoute.nav || null;

  let page;
  try {
    if (state.status === 'loading') {
      page = renderLoadingState();
    } else if (state.status === 'error') {
      page = renderErrorState(state.error);
    } else {
      const renderer = PAGE_RENDERERS[currentRoute.name];
      page = renderer ? renderer(currentRoute) : renderNotFound(currentRoute);
    }
  } catch (error) {
    console.error('[app] Erreur de rendu de la page', error);
    page = renderErrorState({
      message: "Une erreur inattendue est survenue lors de l'affichage de cette page. Rechargez ou réessayez."
    });
  }

  const html = page?.html || '';
  const pageKey = `${state.status}|${currentRoute.path}|${String(page?.title || '')}`;

  // Remplacement du contenu puis réinitialisation des icônes Lucide.
  root.innerHTML = html;
  refreshIcons(root);

  try {
    renderChrome(state, activeNav, { label: page?.label || page?.title || APP_CONFIG.name });
  } catch (error) {
    console.error('[app] Erreur de rendu de la coquille', error);
  }

  document.title = page?.title ? `${page.title} — ${APP_CONFIG.name}` : APP_CONFIG.name;

  if (typeof page?.onMount === 'function') {
    try {
      page.onMount(root);
    } catch (error) {
      console.error('[app] Erreur lors du montage de la page', error);
    }
  }

  // Défilement en haut uniquement quand on change de page (pas lors d'une
  // mise à jour de données sur la même page).
  const routeChanged = pageKey !== lastPageKey && scroll;
  lastPageKey = pageKey;
  if (routeChanged) {
    window.scrollTo(0, 0);
  }

  root.classList.remove('is-entering');
  // Force le reflow pour rejouer l'animation d'entrée si besoin.
  void root.offsetWidth;
  root.classList.add('is-entering');
}

/* ------------------------------------------------------------------ */
/* Événements globaux (délégation)                                     */
/* ------------------------------------------------------------------ */

function isTypingTarget(target) {
  if (!(target instanceof Element)) return false;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

function setupGlobalEvents() {
  /* --- Changement de statut via les menus déroulants (cartes, listes, parcours) --- */
  document.addEventListener('change', (event) => {
    const select =
      event.target instanceof Element ? event.target.closest('select[data-status-select]') : null;
    if (!select) return;
    const comicId = select.dataset.statusSelect;
    const result = setComicStatus(comicId, select.value);
    Promise.resolve(result)
      .then((ok) => {
        // Le store notifie ses abonnés : la page et la coquille sont re-rendues.
        // On restaure le focus sur le contrôle équivalent pour ne pas perdre l'utilisateur.
        if (ok) {
          window.requestAnimationFrame(() => {
            const next = document.querySelector(
              `select[data-status-select="${CSS.escape(comicId)}"]`
            );
            if (next) next.focus({ preventScroll: true });
          });
        } else {
          renderCurrentRoute();
        }
      })
      .catch((error) => {
        console.error('[app] Erreur lors du changement de statut', error);
      });
  });

  /* --- Clics : boutons de statut, recherche, profil, réessai --- */
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const statusBtn = target.closest('[data-set-status]');
    if (statusBtn) {
      event.preventDefault();
      setComicStatus(statusBtn.dataset.comicId, statusBtn.dataset.setStatus);
      return;
    }

    // Lien d'évitement : ne doit pas naviguer vers une route hash, seulement déplacer le focus.
    const skipLink = target.closest('[data-skip-link]');
    if (skipLink) {
      event.preventDefault();
      const root = getPageRoot();
      if (root) root.focus({ preventScroll: false });
      return;
    }

    const actionEl = target.closest('[data-action]');
    if (!actionEl) return;

    switch (actionEl.dataset.action) {
      case 'open-search':
        event.preventDefault();
        openSearchOverlay();
        break;
      case 'open-profile':
        event.preventDefault();
        openProfileModal();
        break;
      case 'retry-bootstrap':
        event.preventDefault();
        bootstrapData();
        break;
      default:
        break;
    }
  });

  /* --- Raccourcis clavier : « / » ou Ctrl/Cmd+K pour la recherche --- */
  document.addEventListener('keydown', (event) => {
    const isSlash = event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey;
    const isCmdK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
    if (!isSlash && !isCmdK) return;
    if (isSlash && isTypingTarget(event.target)) return;
    if (isModalOpen()) return;
    event.preventDefault();
    openSearchOverlay();
  });

  /* --- Repli automatique des couvertures locales cassées --- */
  document.addEventListener(
    'error',
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement) || !img.matches('img.js-cover-img')) return;
      const wrap = img.closest('.cover');
      if (!wrap || wrap.classList.contains('is-fallback')) return;
      wrap.classList.add('is-fallback');
      wrap.setAttribute('role', 'img');
      wrap.setAttribute('aria-label', img.alt || 'Couverture générée');
      const fallback = wrap.querySelector('.cover__fallback');
      if (fallback) fallback.hidden = false;
    },
    true
  );
}

/* ------------------------------------------------------------------ */
/* PWA : enregistrement du service worker                              */
/* ------------------------------------------------------------------ */

function registerServiceWorker() {
  if (!APP_CONFIG.pwa.enabled) return;
  if (!('serviceWorker' in navigator)) return;
  if (!/^https?:$/.test(window.location.protocol)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(new URL(APP_CONFIG.pwa.serviceWorker, document.baseURI), { scope: './' })
      .catch((error) => {
        // Échec non bloquant : l'application fonctionne sans cache hors-ligne.
        console.warn('[pwa] Service worker non enregistré :', error);
      });
  });
}

/* ------------------------------------------------------------------ */
/* Démarrage                                                           */
/* ------------------------------------------------------------------ */

function subscribeStore() {
  subscribe(() => {
    const key = authKey(getState().user);
    if (lastAuthKey !== null && key !== lastAuthKey && isModalOpen()) {
      // Changement d'identité (connexion, déconnexion, changement de compte) :
      // la modale ouverte ne doit jamais afficher un état de session périmé.
      closeModal('auth-change');
    }
    lastAuthKey = key;
    renderCurrentRoute({ scroll: false });
  });
}

function startRouting() {
  startRouter((route) => {
    if (isModalOpen()) {
      closeModal('route');
    }
    closeSearchOverlay('route');
    currentRoute = route;
    renderCurrentRoute({ scroll: true });
  });
}

async function init() {
  // 1. Session et état de synchronisation (honnêtes, définis avant le premier rendu).
  if (!FIREBASE_CONFIG.enabled) {
    // --- Phase 1 / mode démo : séquence strictement inchangée ---
    setState(
      {
        user: authService.init(),
        sync: getSyncState()
      },
      { notify: false }
    );
    lastAuthKey = authKey(getState().user);

    setupGlobalEvents();
    subscribeStore();
    startRouting();
    bootstrapData();
    registerServiceWorker();
    return;
  }

  // --- Phase 3 : Firebase activé ---
  setState(
    {
      user: authService.init(), // invité tant que la session Firebase n'est pas résolue
      sync: getSyncState('initializing')
    },
    { notify: false }
  );
  lastAuthKey = authKey(getState().user);

  setupGlobalEvents();
  subscribeStore();
  window.addEventListener('online', () => refreshConnectivity(true));
  window.addEventListener('offline', () => refreshConnectivity(false));
  startRouting();
  registerServiceWorker();

  // 2. Données éditoriales + progression invitée, puis session Firebase.
  await bootstrapData();
  try {
    await startFirebaseSession();
  } catch (error) {
    console.warn('[app] Initialisation Firebase impossible :', error?.message || error);
    setState({ sync: getSyncState('sdk-unavailable') });
  }

  // 3. Surcharges partagées du catalogue : lecture publique en temps réel.
  startCatalogSync();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
