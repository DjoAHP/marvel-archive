import { FIREBASE_CONFIG } from '../config/app.config.js';
import { getState, setState } from './store.js';
import { normalizeStatus } from './constants.js';
import { getComic, getPathComics } from '../data/catalog.service.js';
import {
  applyStatusChange,
  savePersonal,
  resetPersonalToDemo,
  clearPersonal
} from '../data/personal.repository.js';
import * as adminRepository from '../data/admin.repository.js';
import { authService, canAccessAdmin } from '../services/auth.service.js';
import {
  pushPersonalRecord,
  eraseAccountProgress
} from '../services/session.service.js';
import { toast } from '../services/toast.service.js';
import { reportCatalogError } from '../services/catalog-sync.service.js';
import {
  buildOverrideDocument,
  estimateOverrideBytes,
  MAX_OVERRIDE_DOCUMENT_BYTES,
  translateCatalogError
} from '../data/admin.remote.js';

/**
 * Actions métier centralisées.
 * Chaque action persiste la donnée (cache local immédiat) puis met à jour le
 * store ; en mode Firebase connecté, l'écriture Firestore suit de façon
 * optimiste et les erreurs de synchronisation sont signalées honnêtement.
 */

function currentScope(state) {
  const user = state.user;
  if (!user) return FIREBASE_CONFIG.enabled ? 'guest' : 'demo-local';
  if (user.isDemo) return 'demo-local';
  if (user.isGuest || !user.uid) return 'guest';
  return `cache:${user.uid}`;
}

function isConnectedFirebaseUser(user) {
  return Boolean(FIREBASE_CONFIG.enabled && user && !user.isDemo && !user.isGuest && user.uid);
}

function storageErrorMessage(error) {
  if (error?.name === 'QuotaExceededError') {
    return 'Stockage local saturé : réduisez la taille de la couverture ou réinitialisez les modifications.';
  }
  return "Impossible d'enregistrer les données dans ce navigateur.";
}

/* ------------------------------------------------------------------ */
/* Statuts personnels                                                  */
/* ------------------------------------------------------------------ */

/**
 * Modifie le statut personnel d'un album.
 * Invariant : « Lu » implique toujours « Possédé » et « À acheter » n'est jamais possédé.
 */
export function setComicStatus(comicId, nextStatus, { silent = false } = {}) {
  const state = getState();
  const comic = getComic(state, comicId);
  if (!comic) {
    toast('Album introuvable dans le catalogue.', { type: 'error' });
    return false;
  }

  const status = normalizeStatus(nextStatus);
  const previous = state.personal?.[comicId] || null;
  if (previous?.status === status) return true;

  const record = applyStatusChange(previous, status);
  const personal = { ...(state.personal || {}), [comicId]: record };
  const saved = savePersonal(personal, currentScope(state));

  if (!saved.ok) {
    toast(storageErrorMessage(saved.error), { type: 'error' });
    return false;
  }

  setState({ personal });

  if (!silent) {
    if (status === 'read') {
      toast(`« ${comic.title_fr} » marqué comme lu.`);
    } else if (status === 'owned') {
      // Message spécifique lorsqu'on ajoute un album via le bouton « Acheter »
      toast(`« ${comic.title_fr} » ajouté à votre collection.`);
    } else {
      toast(`« ${comic.title_fr} » placé dans les albums à acheter.`, { type: 'info' });
    }
  }

  // Mode Firebase connecté : l'intention est déjà en cache local ; on pousse
  // vers Firestore et on signale un éventuel échec sans jamais mentir.
  if (isConnectedFirebaseUser(state.user)) {
    const comicLabel = comic.title_fr;
    return pushPersonalRecord(comicId, record).then((result) => {
      if (!result?.ok && !result?.skipped) {
        toast(
          `« ${comicLabel} » est enregistré dans ce navigateur, mais la synchronisation avec votre compte a échoué.`,
          { type: 'error' }
        );
      }
      return true;
    });
  }

  return true;
}

/** Réinitialise la progression personnelle avec le profil de démonstration. */
export function resetDemoProgress() {
  const state = getState();
  const result = resetPersonalToDemo({
    scope: currentScope(state),
    seedItems: state.demoSeed
  });

  if (!result.ok) {
    toast(storageErrorMessage(result.error), { type: 'error' });
    return false;
  }

  setState({ personal: result.items, personalSource: 'demo-seed' });
  toast('Progression de démonstration réinitialisée.', { type: 'info' });
  return true;
}

/* ------------------------------------------------------------------ */
/* Session Firebase & effacement de progression                        */
/* ------------------------------------------------------------------ */

/**
 * Efface la progression personnelle :
 *   - démo (Firebase off) : réinitialise avec le profil de démonstration ;
 *   - invité Firebase : vide le stockage local invité ;
 *   - connecté Firebase : supprime les documents Firestore du compte.
 * @returns {boolean|Promise<boolean>}
 */
export function erasePersonalProgress() {
  if (!FIREBASE_CONFIG.enabled) {
    return resetDemoProgress();
  }

  const state = getState();
  if (isConnectedFirebaseUser(state.user)) {
    return eraseAccountProgress().then((result) => {
      if (result?.ok) {
        toast('Progression du compte effacée.', { type: 'info' });
        return true;
      }
      toast('Impossible d’effacer la progression du compte pour le moment. Vos données sont conservées.', {
        type: 'error'
      });
      return false;
    });
  }

  const cleared = clearPersonal('guest');
  if (!cleared.ok) {
    toast(storageErrorMessage(cleared.error), { type: 'error' });
    return false;
  }
  setState({ personal: {}, personalSource: 'empty' });
  toast('Progression locale effacée.', { type: 'info' });
  return true;
}

/** Lance la connexion Google (popup ou redirection) et signale les erreurs. */
export async function signInWithGoogleAccount() {
  const result = await authService.signInWithGoogle();
  if (result?.ok) {
    if (!result.redirecting) toast('Connexion réussie.');
  } else if (!result?.cancelled) {
    toast(result?.message || 'La connexion Google a échoué.', { type: 'error' });
  }
  return result;
}

/** Déconnecte le compte Firebase courant. */
export async function signOutAccount() {
  const result = await authService.signOut();
  if (result?.ok) {
    toast('Vous êtes déconnecté. Votre progression reste dans votre compte.', { type: 'info' });
  } else {
    toast(result?.message || 'La déconnexion a échoué.', { type: 'error' });
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Administration locale du catalogue                                  */
/* ------------------------------------------------------------------ */

function refreshCatalogFromOverrides(overrides, patch = {}) {
  const state = getState();
  const catalog = adminRepository.mergeCatalog(state.baseComics, overrides);
  setState({ overrides, catalog, ...patch });
  return catalog;
}

/**
 * Crée ou met à jour un comic (override local en Phase 1).
 * @param {object} comic
 * @returns {{ ok: boolean, error?: Error }}
 */
export function saveCatalogComic(comic) {
  const state = getState();
  const isNew = !state.catalog.some((item) => item.id === comic.id);
  const result = adminRepository.saveComic(comic, state.baseIds);

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  refreshCatalogFromOverrides(result.overrides);
  toast(isNew ? 'Album ajouté au catalogue local.' : 'Album mis à jour.');
  return { ok: true };
}

export function deleteCatalogComic(comicId) {
  const state = getState();
  const existing = getComic(state, comicId);
  const result = adminRepository.deleteComic(comicId, state.baseIds);

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  let extra = {};
  // Nettoyage des données personnelles orphelines pour un ajout local supprimé.
  if (existing?._origin === 'local' && state.personal?.[comicId]) {
    const personal = { ...state.personal };
    delete personal[comicId];
    const saved = savePersonal(personal, currentScope(state));
    if (saved.ok) extra = { personal };
  }

  refreshCatalogFromOverrides(result.overrides, extra);
  toast('Album supprimé du catalogue local.', { type: 'info' });
  return { ok: true };
}

export function restoreCatalogComic(comicId) {
  const state = getState();
  const result = adminRepository.restoreComic(comicId);
  if (!result.ok) return { ok: false, error: result.error };
  refreshCatalogFromOverrides(result.overrides);
  toast('Album restauré dans le catalogue.');
  return { ok: true };
}

export function resetCatalogOverrides() {
  const result = adminRepository.resetOverrides();
  refreshCatalogFromOverrides(result.overrides);
  toast('Modifications du catalogue réinitialisées.', { type: 'info' });
  return { ok: result.ok, error: result.error };
}

/* ------------------------------------------------------------------ */
/* Administration partagée du catalogue (Firestore — Phase 4)          */
/* ------------------------------------------------------------------ */

function browserOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function sharedAdminGuard() {
  const state = getState();
  if (!FIREBASE_CONFIG.enabled || !canAccessAdmin(state.user)) {
    return {
      ok: false,
      error: new Error('Droits administrateur requis (custom claim admin).'),
      code: 'permission-denied'
    };
  }
  const backend = authService.getBackend();
  if (!backend) {
    return {
      ok: false,
      error: new Error('Service Firebase indisponible : administration partagée inaccessible.'),
      message: 'Service Firebase indisponible : administration partagée inaccessible.'
    };
  }
  return { ok: true, backend };
}

function overrideIdSet(state) {
  const ids = new Set();
  for (const id of Object.keys(state.overrides?.created || {})) ids.add(id);
  for (const id of Object.keys(state.overrides?.updated || {})) ids.add(id);
  for (const id of state.overrides?.deleted || []) ids.add(id);
  for (const id of Object.keys(state.overrideMeta || {})) ids.add(id);
  return ids;
}

function overrideIdsFromState(state) {
  return [...overrideIdSet(state)];
}

function followWriteInBackground(promise, successMessage) {
  promise.then(
    () => {
      toast(successMessage);
    },
    (error) => {
      reportCatalogError(error);
      toast(translateCatalogError(error), { type: 'error' });
    }
  );
}

/**
 * Exécute une écriture partagée avec un comportement honnête en ligne et hors-ligne.
 * - Hors-ligne : Firestore met l'écriture en file ; la modale peut se fermer avec
 *   un toast explicite, tandis que la promesse reste suivie en arrière-plan.
 * - En ligne : la promesse n'est résolue qu'à la confirmation réelle, sauf si le
 *   réseau tombe pendant l'attente (bascule vers le suivi en arrière-plan).
 */
function runSharedWrite(startWrite, successMessage) {
  let writePromise;
  try {
    writePromise = Promise.resolve(startWrite());
  } catch (error) {
    writePromise = Promise.reject(error);
  }

  if (!browserOnline()) {
    followWriteInBackground(writePromise, successMessage);
    toast('Hors-ligne : modification en attente de synchronisation.', { type: 'info' });
    return Promise.resolve({ ok: true, pending: true });
  }

  return new Promise((resolve) => {
    let settled = false;
    let offlineHandler = null;

    const detachOffline = () => {
      if (offlineHandler && typeof window !== 'undefined') {
        window.removeEventListener('offline', offlineHandler);
      }
      offlineHandler = null;
    };

    if (typeof window !== 'undefined') {
      offlineHandler = () => {
        if (settled) return;
        settled = true;
        detachOffline();
        followWriteInBackground(writePromise, successMessage);
        toast('Hors-ligne : modification en attente de synchronisation.', { type: 'info' });
        resolve({ ok: true, pending: true });
      };
      window.addEventListener('offline', offlineHandler, { once: true });
    }

    writePromise.then(
      () => {
        if (settled) return;
        settled = true;
        detachOffline();
        toast(successMessage);
        resolve({ ok: true });
      },
      (error) => {
        if (settled) return;
        settled = true;
        detachOffline();
        reportCatalogError(error);
        resolve({ ok: false, error, code: error?.code });
      }
    );
  });
}

/**
 * Crée ou modifie un album dans le catalogue partagé Firestore.
 * @param {object} comic fiche complète (data_status forcé à 'shared' pour un ajout)
 */
export async function saveSharedComic(comic) {
  const guard = sharedAdminGuard();
  if (!guard.ok) return guard;

  const state = getState();
  if (!comic || typeof comic !== 'object' || typeof comic.id !== 'string' || !comic.id.trim()) {
    return { ok: false, error: new Error('Identifiant d’album manquant.') };
  }

  const comicId = comic.id;
  const kind = state.baseIds.includes(comicId) ? 'updated' : 'created';
  const isNew = kind === 'created' && !(state.catalog || []).some((item) => item.id === comicId);

  let doc;
  try {
    doc = buildOverrideDocument({ comicId, kind, comic, user: state.user });
  } catch (error) {
    return { ok: false, error };
  }

  if (estimateOverrideBytes(doc) > MAX_OVERRIDE_DOCUMENT_BYTES) {
    return {
      ok: false,
      error: new Error('Document trop volumineux (limite 900 Ko) : réduisez la couverture ou le texte.'),
      code: 'too-large'
    };
  }

  return runSharedWrite(
    () => guard.backend.setCatalogOverride(comicId, doc),
    isNew ? 'Album ajouté au catalogue partagé.' : 'Album enregistré dans le catalogue partagé.'
  );
}

/** Supprime (masque un album de base, retire un ajout partagé) dans Firestore. */
export async function deleteSharedComic(comicId) {
  const guard = sharedAdminGuard();
  if (!guard.ok) return guard;

  const state = getState();
  const isBase = state.baseIds.includes(comicId);

  if (!isBase) {
    return runSharedWrite(
      () => guard.backend.deleteCatalogOverride(comicId),
      'Album retiré du catalogue partagé.'
    );
  }

  let doc;
  try {
    doc = buildOverrideDocument({
      comicId,
      kind: 'deleted',
      comic: null,
      user: state.user
    });
  } catch (error) {
    return { ok: false, error };
  }

  return runSharedWrite(
    () => guard.backend.setCatalogOverride(comicId, doc),
    'Album masqué pour tous les visiteurs.'
  );
}

/** Restaure la fiche JSON d'origine (supprime la surcharge/tombstone). */
export async function restoreSharedComic(comicId) {
  const guard = sharedAdminGuard();
  if (!guard.ok) return guard;

  return runSharedWrite(
    () => guard.backend.deleteCatalogOverride(comicId),
    'Album restauré pour tous les visiteurs.'
  );
}

/**
 * Réinitialise toutes les surcharges partagées (suppression par lots).
 * Interdit hors-ligne pour éviter une file de suppressions ambiguë.
 */
export async function resetSharedCatalog() {
  const guard = sharedAdminGuard();
  if (!guard.ok) return guard;

  if (!browserOnline()) {
    return {
      ok: false,
      error: new Error(
        'Réinitialisation indisponible hors-ligne : reconnectez-vous pour éviter une file de suppressions ambiguë.'
      )
    };
  }

  const state = getState();
  const ids = overrideIdsFromState(state);
  if (!ids.length) return { ok: true, remaining: 0 };

  try {
    await guard.backend.deleteCatalogOverrides(ids);
    toast('Surcharges partagées réinitialisées : catalogue JSON de base restauré.');
    return { ok: true };
  } catch (error) {
    reportCatalogError(error);
    const remaining = overrideIdSet(getState()).size;
    return { ok: false, error, remaining };
  }
}

/* ------------------------------------------------------------------ */
/* Lecture / statistiques dérivées (helpers pour les vues)             */
/* ------------------------------------------------------------------ */

export function markAsBought(comicId) {
  return setComicStatus(comicId, 'owned');
}

export function markAsRead(comicId) {
  return setComicStatus(comicId, 'read');
}

export function markAsToBuy(comicId) {
  return setComicStatus(comicId, 'to_buy');
}

export function countPathSteps() {
  return getPathComics(getState()).length;
}
