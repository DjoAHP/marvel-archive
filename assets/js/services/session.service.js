import { FIREBASE_CONFIG } from '../config/app.config.js';
import { getState, setState } from '../core/store.js';
import { authService, translateAuthError } from './auth.service.js';
import { deriveConnectedSync, getSyncState } from './sync.service.js';
import { peekPersonal, sanitizeRecord } from '../data/personal.repository.js';
import {
  loadRemoteCache,
  saveRemoteCache,
  clearRemoteCache,
  migrateGuestToCloud
} from '../data/personal.remote.js';
import { toast } from './toast.service.js';

/**
 * Cycle de vie de la session Firebase (Phase 3).
 *
 * Responsabilités :
 *   - démarrer Firebase Auth et réagir aux changements d'identité ;
 *   - afficher immédiatement le cache local du compte, puis s'abonner à Firestore ;
 *   - exécuter la migration/fusion invité → compte au premier snapshot ;
 *   - pousser les écritures personnelles et refléter honnêtement l'état réel ;
 *   - gérer la connectivité (online/offline) et l'effacement de la progression.
 *
 * Garde-fou de course : chaque callback vérifie que l'uid concerné est toujours
 * l'utilisateur actif avant de modifier le store.
 */

let activeUid = null;
let unsubscribePersonal = null;
let migrationAttempted = false;
let migrationInFlight = false;
let lastSnapshotMeta = { fromCache: true, hasPendingWrites: false };
let lastError = null;
let authListenerBound = false;

function currentOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function guestState(syncMode, extra = {}) {
  const guest = peekPersonal('guest');
  return {
    user: authService.init(),
    personal: guest.items,
    personalSource: guest.source,
    sync: syncMode,
    ...extra
  };
}

function cleanupPersonal() {
  if (typeof unsubscribePersonal === 'function') {
    try {
      unsubscribePersonal();
    } catch {
      /* ignore */
    }
  }
  unsubscribePersonal = null;
  migrationAttempted = false;
  migrationInFlight = false;
  lastError = null;
  lastSnapshotMeta = { fromCache: true, hasPendingWrites: false };
}

function sanitizeRecords(records) {
  const clean = {};
  for (const [id, record] of Object.entries(records || {})) {
    clean[id] = sanitizeRecord(record);
  }
  return clean;
}

function handleSignedOut() {
  cleanupPersonal();
  activeUid = null;
  setState(guestState(getSyncState('guest')));
}

async function runMigration(uid, cloudRecords, guestItems) {
  const currentBackend = authService.getBackend();
  if (!currentBackend) {
    lastError = new Error('Service Firebase indisponible.');
    if (uid === activeUid) {
      setState({ sync: getSyncState('error', { error: lastError }) });
    }
    return;
  }

  if (uid === activeUid) {
    migrationInFlight = true;
    setState({ sync: getSyncState('syncing') });
  }

  let result;
  try {
    result = await migrateGuestToCloud({ backend: currentBackend, uid, cloudRecords, guestItems });
  } catch (error) {
    result = { ok: false, error };
  }
  if (uid !== activeUid) return;
  migrationInFlight = false;

  if (!result.ok) {
    lastError = result.error || new Error('Import impossible.');
    setState({ sync: getSyncState('error', { error: lastError }) });
    toast('Import incomplet : votre progression locale est conservée.', { type: 'error' });
    return;
  }

  if (result.imported?.length) {
    const count = result.imported.length;
    toast(`${count} album${count > 1 ? 's' : ''} importé${count > 1 ? 's' : ''} dans votre compte.`);
  }

  // Les snapshots éventuels ont déjà mis à jour lastSnapshotMeta ; on re-dérive
  // l'état réel (syncing tant que des écritures sont en attente, synced sinon).
  lastError = null;
  setState({
    sync: deriveConnectedSync({
      online: currentOnline(),
      ...lastSnapshotMeta,
      error: lastError
    })
  });
}

function handleRemoteSnapshot(uid, snapshot) {
  if (uid !== activeUid) return;

  const records = sanitizeRecords(snapshot?.records);
  const meta = {
    fromCache: Boolean(snapshot?.fromCache),
    hasPendingWrites: Boolean(snapshot?.hasPendingWrites)
  };
  lastSnapshotMeta = meta;
  lastError = null;

  setState({
    personal: records,
    personalSource: meta.fromCache ? 'cache' : 'remote'
  });
  saveRemoteCache(uid, records);

  if (!migrationAttempted) {
    migrationAttempted = true;
    const guest = peekPersonal('guest');
    if (Object.keys(guest.items).length) {
      runMigration(uid, records, guest.items).catch((error) => {
        if (uid === activeUid) {
          lastError = error;
          setState({ sync: getSyncState('error', { error }) });
          toast('Import incomplet : votre progression locale est conservée.', { type: 'error' });
        }
      });
      return;
    }
  }

  // Tant qu'une fusion invité → compte est en cours, on reste honnêtement en
  // « Synchronisation… » : un snapshot intermédiaire ne doit pas afficher
  // « Synchronisé » avant la fin complète de l'import.
  setState({
    sync: migrationInFlight
      ? getSyncState('syncing')
      : deriveConnectedSync({
          online: currentOnline(),
          ...lastSnapshotMeta,
          error: lastError
        })
  });
}

function handlePersonalError(uid, error) {
  if (uid !== activeUid) return;
  lastError = error || new Error('Erreur Firestore inconnue.');
  setState({ sync: getSyncState('error', { error: lastError }) });
}

function handleAuthUser(user) {
  if (!FIREBASE_CONFIG.enabled) return;
  if (!user) {
    handleSignedOut();
    return;
  }

  cleanupPersonal();
  activeUid = user.uid;
  migrationAttempted = false;

  const cache = loadRemoteCache(user.uid);
  lastSnapshotMeta = { fromCache: true, hasPendingWrites: false };

  setState({
    user,
    personal: cache.items,
    personalSource: cache.exists ? 'cache' : 'empty',
    sync: getSyncState('syncing')
  });

  const currentBackend = authService.getBackend();
  if (!currentBackend) {
    lastError = new Error('Service Firebase indisponible.');
    setState({ sync: getSyncState('error', { error: lastError }) });
    return;
  }

  Promise.resolve()
    .then(() => currentBackend.ensureProfile(user))
    .catch((error) => {
      console.warn('[session] Profil utilisateur non enregistré :', error?.message || error);
    });

  unsubscribePersonal = currentBackend.subscribePersonal(user.uid, {
    onData: (snapshot) => handleRemoteSnapshot(user.uid, snapshot),
    onError: (error) => handlePersonalError(user.uid, error)
  });
}

/**
 * Démarre la session Firebase (à appeler uniquement si Firebase est activé).
 * En cas de config invalide / SDK indisponible, reste en invité local honnête.
 */
export async function startFirebaseSession() {
  if (!FIREBASE_CONFIG.enabled) return;

  if (!authListenerBound) {
    authService.onChange(handleAuthUser);
    authListenerBound = true;
  }

  const result = await authService.start();
  if (result.ok) return;

  if (result.reason === 'config') {
    cleanupPersonal();
    activeUid = null;
    console.warn('[session] Configuration Firebase incomplète :', (result.missing || []).join(', '));
    setState(guestState(getSyncState('config-error')));
    return;
  }

  if (result.reason === 'sdk') {
    cleanupPersonal();
    activeUid = null;
    console.warn('[session] SDK Firebase indisponible :', result.error?.message || result.error);
    setState(guestState(getSyncState('sdk-unavailable')));
    return;
  }

  if (result.reason === 'auth') {
    const message = translateAuthError(result.error);
    if (!activeUid) {
      setState(guestState(getSyncState('guest')));
    }
    toast(message, { type: 'error' });
  }
}

/** Écrit un enregistrement personnel dans Firestore pour le compte connecté. */
export function pushPersonalRecord(comicId, record) {
  if (!FIREBASE_CONFIG.enabled) return Promise.resolve({ ok: false, skipped: true });
  const uid = activeUid;
  const currentBackend = authService.getBackend();
  if (!uid || !currentBackend) {
    return Promise.resolve({ ok: false, reason: 'not-connected' });
  }

  setState({ sync: currentOnline() ? getSyncState('syncing') : getSyncState('offline') });

  return Promise.resolve()
    .then(() => currentBackend.setPersonal(uid, comicId, record))
    .then(() => {
      if (uid === activeUid) {
        lastError = null;
        setState({
          sync: deriveConnectedSync({
            online: currentOnline(),
            ...lastSnapshotMeta,
            error: lastError
          })
        });
      }
      return { ok: true };
    })
    .catch((error) => {
      if (uid === activeUid) {
        lastError = error;
        setState({ sync: getSyncState('error', { error }) });
      }
      return { ok: false, error };
    });
}

/** Réagit aux événements réseau (online/offline) pour un compte connecté. */
export function refreshConnectivity(online) {
  if (!FIREBASE_CONFIG.enabled) return;
  const state = getState();
  const user = state.user;
  if (!user || user.isDemo || user.isGuest || !activeUid) return;
  setState({
    sync: deriveConnectedSync({
      online: Boolean(online),
      ...lastSnapshotMeta,
      error: lastError
    })
  });
}

/** Efface toute la progression du compte connecté dans Firestore. */
export async function eraseAccountProgress() {
  if (!FIREBASE_CONFIG.enabled || !activeUid) {
    return { ok: false, reason: 'guest' };
  }
  const currentBackend = authService.getBackend();
  if (!currentBackend) {
    return { ok: false, reason: 'sdk', error: new Error('Service Firebase indisponible.') };
  }

  const uid = activeUid;
  const ids = new Set([
    ...Object.keys(getState().personal || {}),
    ...Object.keys(loadRemoteCache(uid).items || {})
  ]);
  const hadRecords = ids.size > 0;

  setState({ sync: currentOnline() ? getSyncState('syncing') : getSyncState('offline') });

  try {
    await currentBackend.deleteAllPersonal(uid, [...ids]);
    if (uid !== activeUid) return { ok: true, stale: true };
    lastError = null;
    clearRemoteCache(uid);
    setState({ personal: {}, personalSource: 'remote' });
    if (!hadRecords) {
      setState({
        sync: deriveConnectedSync({
          online: currentOnline(),
          ...lastSnapshotMeta,
          error: lastError
        })
      });
    }
    return { ok: true };
  } catch (error) {
    if (uid === activeUid) {
      lastError = error;
      setState({ sync: getSyncState('error', { error }) });
    }
    return { ok: false, error };
  }
}
