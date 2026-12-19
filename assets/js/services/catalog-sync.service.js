import { FIREBASE_CONFIG } from '../config/app.config.js';
import { getState, setState } from '../core/store.js';
import { authService } from './auth.service.js';
import { mergeCatalog } from '../data/admin.repository.js';
import {
  normalizeOverrideDocs,
  deriveCatalogSync
} from '../data/admin.remote.js';

/**
 * Synchronisation publique des surcharges du catalogue partagé (Phase 4).
 *
 * Responsabilités :
 *   - s'abonner en temps réel à `catalog_overrides` (lecture publique,
 *     indépendante du custom claim admin) ;
 *   - fusionner le JSON de base immuable avec les surcharges normalisées ;
 *   - refléter honnêtement l'état réel (snapshot serveur, cache, écritures
 *     en attente, hors-ligne, erreur) sans jamais simuler une synchronisation.
 *
 * Le mode démo (`FIREBASE_CONFIG.enabled === false`) n'appelle jamais ce
 * service et conserve strictement le comportement de la Phase 1.
 */

let unsubscribeCatalog = null;
let generation = 0;
let started = false;
let connectivityBound = false;
let lastMeta = { fromCache: false, hasPendingWrites: false };
let hasSnapshot = false;
let lastError = null;

function currentOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function catalogSyncState(extra = {}) {
  const current = getState().catalogSync || {};
  return {
    status: 'idle',
    fromCache: false,
    hasPendingWrites: false,
    hasSnapshot: false,
    error: null,
    ...current,
    ...extra
  };
}

function markUnavailable() {
  stopSubscription();
  lastError = null;
  setState({
    catalogSync: {
      status: 'unavailable',
      fromCache: false,
      hasPendingWrites: false,
      hasSnapshot: false,
      error: null
    }
  });
}

function stopSubscription() {
  generation += 1;
  if (typeof unsubscribeCatalog === 'function') {
    try {
      unsubscribeCatalog();
    } catch {
      /* désabonnement sans effet si déjà fermé */
    }
  }
  unsubscribeCatalog = null;
}

function backendUnavailable() {
  const backend = authService.getBackend();
  const mode = getState().sync?.mode;
  if (!backend || mode === 'config-error' || mode === 'sdk-unavailable') {
    markUnavailable();
    return true;
  }
  return false;
}

function connect() {
  if (backendUnavailable()) return;

  const backend = authService.getBackend();
  const previous = getState().catalogSync || {};
  const online = currentOnline();
  setState({
    catalogSync: {
      status: online ? 'syncing' : 'offline',
      fromCache: Boolean(previous.fromCache),
      hasPendingWrites: Boolean(previous.hasPendingWrites),
      hasSnapshot: Boolean(previous.hasSnapshot ?? hasSnapshot),
      error: null
    }
  });

  generation += 1;
  const gen = generation;

  unsubscribeCatalog = backend.subscribeCatalogOverrides({
    onData: (snapshot) => {
      if (gen !== generation) return;
      handleData(snapshot);
    },
    onError: (error) => {
      if (gen !== generation) return;
      handleError(error);
    }
  });
}

function handleData(snapshot = {}) {
  lastMeta = {
    fromCache: Boolean(snapshot?.fromCache),
    hasPendingWrites: Boolean(snapshot?.hasPendingWrites)
  };
  hasSnapshot = true;
  lastError = null;

  const { overrides, meta } = normalizeOverrideDocs(snapshot?.docs || {});
  const state = getState();
  const baseComics = Array.isArray(state.baseComics) ? state.baseComics : [];
  const catalog = mergeCatalog(baseComics, overrides);
  const derived = deriveCatalogSync({
    online: currentOnline(),
    ...lastMeta,
    hasSnapshot: true
  });

  setState({
    overrides,
    overrideMeta: meta,
    catalog,
    catalogSync: {
      status: derived.status,
      fromCache: lastMeta.fromCache,
      hasPendingWrites: lastMeta.hasPendingWrites,
      hasSnapshot: true,
      error: null
    }
  });
}

function handleError(error) {
  lastError = error || new Error('Synchronisation des surcharges indisponible.');
  const current = catalogSyncState();
  setState({
    catalogSync: {
      ...current,
      status: 'error',
      error: lastError
    }
  });
}

/**
 * Démarre l'abonnement public aux surcharges (idempotent).
 * Sans effet en mode démo ou si le backend Firebase est indisponible.
 */
export function startCatalogSync() {
  if (!FIREBASE_CONFIG.enabled || started) return;
  started = true;

  if (!connectivityBound && typeof window !== 'undefined') {
    window.addEventListener('online', () => refreshCatalogConnectivity(true));
    window.addEventListener('offline', () => refreshCatalogConnectivity(false));
    connectivityBound = true;
  }

  if (backendUnavailable()) return;
  connect();
}

/**
 * Réessaie l'abonnement après une erreur de lecture (désabonne puis réabonne).
 * Conserve le dernier catalogue confirmé pendant la tentative.
 */
export function retryCatalogSync() {
  if (!started) return;
  stopSubscription();

  if (backendUnavailable()) return;
  lastError = null;
  const current = getState().catalogSync || {};
  setState({
    catalogSync: {
      ...catalogSyncState(),
      status: 'syncing',
      error: null,
      hasSnapshot: Boolean(current.hasSnapshot ?? hasSnapshot)
    }
  });
  connect();
}

/**
 * Met à jour l'état affiché au changement de connectivité, sans attendre
 * un nouveau snapshot.
 */
export function refreshCatalogConnectivity(online = currentOnline()) {
  if (!started) return;
  const current = catalogSyncState();
  if (current.status === 'unavailable' || current.status === 'idle') return;

  const derived = deriveCatalogSync({
    online: Boolean(online),
    ...lastMeta,
    error: lastError,
    hasSnapshot
  });

  setState({
    catalogSync: {
      ...current,
      status: derived.status,
      fromCache: lastMeta.fromCache,
      hasPendingWrites: lastMeta.hasPendingWrites,
      hasSnapshot,
      error: lastError
    }
  });
}

/**
 * Signale une erreur d'écriture en arrière-plan (file hors-ligne refusée,
 * claim retiré, règle Firestore). Effacée au prochain snapshot serveur.
 */
export function reportCatalogError(error) {
  if (!started) return;
  lastError = error || new Error('Écriture des surcharges impossible.');
  setState({
    catalogSync: {
      ...catalogSyncState(),
      status: 'error',
      error: lastError
    }
  });
}
