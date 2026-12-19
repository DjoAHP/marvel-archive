/**
 * MARVEL ARCHIVE — Service Worker (PWA)
 *
 * Stratégies :
 *   - Navigation (HTML) : réseau d'abord, repli sur le cache « index.html » hors-ligne.
 *   - Fichiers JSON de données : réseau d'abord (données fraîches), repli sur cache.
 *   - Ressources statiques same-origin (JS, CSS, polices, icônes, vendor) :
 *     stale-while-revalidate (cache immédiat, mise à jour en arrière-plan).
 *   - firebase.config.js : réseau d'abord (une modification de configuration
 *     est prise en compte immédiatement), repli sur le cache hors-ligne.
 *   - SDK Firebase gstatic (URLs versionnées immuables) : cache-first runtime.
 *   - Requêtes non GET, autres cross-origin (Auth/Firestore, Google…) : non interceptées.
 *
 * Incrémenter CACHE_VERSION à chaque changement des fichiers précachés.
 */

const CACHE_VERSION = 'v8';
const SHELL_CACHE = `marvel-archive-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `marvel-archive-runtime-${CACHE_VERSION}`;
const FIREBASE_CDN_PREFIX = 'https://www.gstatic.com/firebasejs/11.6.0/';

/** Ressources essentielles précachées à l'installation. */
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',

  // Styles
  './assets/css/tokens.css',
  './assets/css/base.css',
  './assets/css/layout.css',
  './assets/css/components.css',
  './assets/css/pages.css',

  // Police auto-hébergée
  './assets/fonts/inter-variable-latin.woff2',

  // Librairie d'icônes vendorisée
  './assets/vendor/lucide.min.js',

  // Données éditoriales
  './assets/data/catalog.json',
  './assets/data/categories.json',
  './assets/data/reading-path.json',
  './assets/data/demo-profile.json',

  // Marque & icônes PWA
  './assets/images/brand/marvel-logo.png',
  './assets/images/icons/favicon-32.png',
  './assets/images/icons/apple-touch-icon.png',
  './assets/images/icons/icon-192.png',
  './assets/images/icons/icon-512.png',
  './assets/images/icons/icon-maskable-512.png',

  // Modules JavaScript
  './assets/js/app.js',
  './assets/js/config/app.config.js',
  './assets/js/config/firebase.config.js',
  './assets/js/core/actions.js',
  './assets/js/core/bootstrap.js',
  './assets/js/core/constants.js',
  './assets/js/core/router.js',
  './assets/js/core/storage.js',
  './assets/js/core/store.js',
  './assets/js/data/admin.remote.js',
  './assets/js/data/admin.repository.js',
  './assets/js/data/catalog.service.js',
  './assets/js/data/personal.merge.js',
  './assets/js/data/personal.remote.js',
  './assets/js/data/personal.repository.js',
  './assets/js/services/auth.service.js',
  './assets/js/services/catalog-sync.service.js',
  './assets/js/services/cover.service.js',
  './assets/js/services/firebase.provider.js',
  './assets/js/services/modal.service.js',
  './assets/js/services/search.service.js',
  './assets/js/services/session.service.js',
  './assets/js/services/sync.service.js',
  './assets/js/services/toast.service.js',
  './assets/js/utils/dom.js',
  './assets/js/utils/format.js',
  './assets/js/components/admin-form.js',
  './assets/js/components/comic-card.js',
  './assets/js/components/layout.js',
  './assets/js/components/profile-modal.js',
  './assets/js/components/search-overlay.js',
  './assets/js/components/status-control.js',
  './assets/js/components/ui.js',
  './assets/js/pages/admin-shared.page.js',
  './assets/js/pages/admin.page.js',
  './assets/js/pages/category.page.js',
  './assets/js/pages/collection.page.js',
  './assets/js/pages/comic.page.js',
  './assets/js/pages/dashboard.page.js',
  './assets/js/pages/library.page.js',
  './assets/js/pages/parcours.page.js',
  './assets/js/pages/state.page.js'
];

/* -------------------------------------------------------------------------- */
/* Installation                                                               */
/* -------------------------------------------------------------------------- */

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

/* -------------------------------------------------------------------------- */
/* Activation : purge des anciens caches                                      */
/* -------------------------------------------------------------------------- */

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

/* -------------------------------------------------------------------------- */
/* Fetch                                                                      */
/* -------------------------------------------------------------------------- */

function isCacheableRequest(request) {
  if (request.method !== 'GET') return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  // Ne jamais mettre en cache les API d'authentification / données distantes.
  if (url.pathname.startsWith('/__/')) return false;
  return true;
}

/** Réseau d'abord, repli cache (navigation et JSON). */
async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    // 1) Cache runtime (données récupérées en ligne pendant la session).
    let cached = await cache.match(request, { ignoreSearch: true });
    // 2) Tous les caches (les JSON précachés vivent dans le cache shell).
    if (!cached) cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (fallbackUrl) {
      const fallback = await caches.match(fallbackUrl);
      if (fallback) return fallback;
    }
    throw error;
  }
}

/** Cache d'abord, réseau ensuite : adapté aux modules Firebase versionnés. */
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response && response.ok) {
    cache.put(request, response.clone());
  }
  return response;
}

/** Cache immédiat puis mise à jour en arrière-plan (assets statiques). */
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: true });

  const networkPromise = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    return cached;
  }

  const response = await networkPromise;
  if (response) return response;

  // Dernier repli pour une navigation hors-ligne.
  if (request.mode === 'navigate') {
    const fallback = await caches.match('./index.html');
    if (fallback) return fallback;
  }
  return new Response('Ressource indisponible hors-ligne.', {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // SDK Firebase épinglé sur gstatic : cache-first (URLs immuables par version).
  // Volontairement hors du filtre same-origin ci-dessous.
  if (request.method === 'GET' && request.url.startsWith(FIREBASE_CDN_PREFIX)) {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
    return;
  }

  if (!isCacheableRequest(request)) return;

  const url = new URL(request.url);

  // Navigation : réseau d'abord, repli index.html précaché.
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, SHELL_CACHE, './index.html'));
    return;
  }

  // Données JSON : réseau d'abord pour refléter les mises à jour du catalogue.
  if (url.pathname.endsWith('.json')) {
    event.respondWith(networkFirst(request, RUNTIME_CACHE));
    return;
  }

  // Configuration Firebase : réseau d'abord pour qu'une modification de
  // firebase.config.js soit prise en compte immédiatement (repli cache hors-ligne).
  if (url.pathname.endsWith('/assets/js/config/firebase.config.js')) {
    event.respondWith(networkFirst(request, SHELL_CACHE));
    return;
  }

  // Ressources statiques same-origin.
  event.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
});

/* -------------------------------------------------------------------------- */
/* Messages (mise à jour manuelle / skipWaiting)                              */
/* -------------------------------------------------------------------------- */

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
