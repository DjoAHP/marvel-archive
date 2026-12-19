import { APP_CONFIG } from '../config/app.config.js';
import { readJson, writeJson, removeKey } from '../core/storage.js';
import { clearPersonal, sanitizeRecord } from './personal.repository.js';
import { mergePersonal } from './personal.merge.js';

/**
 * Couche distante personnelle — cache local par uid et migration invité → compte.
 *
 * Le SDK Firestore réel vit dans `services/firebase.provider.js`. Ici on ne
 * manipule que des enregistrements locaux (dates ISO) et l'interface `backend`.
 *
 * Clés localStorage (préfixées par APP_CONFIG.storage.prefix) :
 *   - personal:guest            → progression invitée (Firebase activé)
 *   - personal:cache:<uid>      → cache d'affichage immédiat du compte connecté
 *   - personal:demo-local       → progression de démonstration (Firebase désactivé)
 */

function cacheKey(uid) {
  return `${APP_CONFIG.storage.personal}:cache:${uid}`;
}

/** Message lisible pour une erreur de synchronisation. */
export function formatSyncError(error) {
  const message = error?.message || (typeof error === 'string' ? error : '');
  return message
    ? `La synchronisation a échoué : ${message}`
    : 'La synchronisation a échoué. Réessayez lorsque la connexion revient.';
}

/**
 * Charge le cache local d'un compte sans créer de clé s'il est absent.
 * @returns {{ items: Record<string, object>, exists: boolean }}
 */
export function loadRemoteCache(uid) {
  const stored = readJson(cacheKey(uid), null);
  if (!stored || typeof stored !== 'object' || !stored.items || typeof stored.items !== 'object') {
    return { items: {}, exists: false };
  }
  const items = {};
  for (const [id, record] of Object.entries(stored.items)) {
    items[id] = sanitizeRecord(record);
  }
  return { items, exists: true };
}

export function saveRemoteCache(uid, items) {
  const clean = {};
  for (const [id, record] of Object.entries(items || {})) {
    clean[id] = sanitizeRecord(record);
  }
  const result = writeJson(cacheKey(uid), {
    version: 1,
    updated_at: new Date().toISOString(),
    items: clean
  });
  return { ok: result.ok, error: result.error };
}

export function clearRemoteCache(uid) {
  const result = removeKey(cacheKey(uid));
  return { ok: result.ok, error: result.error };
}

/**
 * Migration / fusion de la progression invitée vers le compte connecté.
 *
 * - Aucun invité → aucune écriture.
 * - Écrit les albums locaux manquants au cloud ou plus récents (mergePersonal).
 * - En cas d'échec (même partiel) : le stockage invité n'est JAMAIS vidé.
 * - Succès complet : le stockage invité est vidé.
 *
 * @param {{ backend: object, uid: string, cloudRecords: Record<string, object>, guestItems: Record<string, object> }} params
 */
export async function migrateGuestToCloud({ backend, uid, cloudRecords = {}, guestItems = {} }) {
  const emptyStats = { localOnly: 0, cloudOnly: 0, conflictsLocalWins: 0, conflictsCloudWins: 0 };
  const guestIds = Object.keys(guestItems || {});
  if (!guestIds.length) {
    return { ran: false, ok: true, imported: [], merged: {}, stats: emptyStats, clearedGuest: false };
  }

  const { merged, toUpload, stats } = mergePersonal(guestItems, cloudRecords);
  const imported = [];

  try {
    for (const [comicId, record] of Object.entries(toUpload)) {
      await backend.setPersonal(uid, comicId, record);
      imported.push(comicId);
    }
  } catch (error) {
    return {
      ran: true,
      ok: false,
      error,
      imported,
      toUpload: Object.keys(toUpload),
      merged,
      stats,
      clearedGuest: false
    };
  }

  const cleared = clearPersonal('guest');
  return {
    ran: true,
    ok: true,
    imported,
    merged,
    stats,
    clearedGuest: cleared.ok
  };
}
