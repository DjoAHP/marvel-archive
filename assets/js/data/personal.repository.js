import { APP_CONFIG } from '../config/app.config.js';
import { readJson, writeJson, removeKey } from '../core/storage.js';
import { normalizeStatus } from '../core/constants.js';

/**
 * Repository des données personnelles — Phase 1 (localStorage).
 *
 * STRICT SÉPARATION : le catalogue JSON ne contient jamais de statut
 * personnel. Tout ce qui appartient à l'utilisateur (statuts, dates,
 * notes personnelles) vit ici, dans un espace de stockage dédié.
 *
 * En Phase 3, cette même interface sera implémentée avec Firestore :
 *   users/{uid}/personal/{comicId}  et  users/{uid}/settings/preferences
 */

const SCHEMA_VERSION = 1;

function storageKey(scope) {
  return `${APP_CONFIG.storage.personal}:${scope}`;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Nettoie un enregistrement personnel et applique les invariants métier. */
export function sanitizeRecord(record) {
  const status = normalizeStatus(record?.status);
  const now = new Date().toISOString();
  const clean = {
    status,
    owned_at: status === 'to_buy' ? null : record?.owned_at || now,
    read_at: status === 'read' ? record?.read_at || now : null,
    updated_at: record?.updated_at || now
  };
  if (typeof record?.note === 'string' && record.note.trim()) {
    clean.note = record.note.trim().slice(0, 1000);
  }
  return clean;
}

/**
 * Construit le nouvel enregistrement lors d'un changement de statut.
 * Règles : Lu implique Possédé ; les dates déjà connues sont préservées.
 */
export function applyStatusChange(previous, nextStatus) {
  const status = normalizeStatus(nextStatus);
  const now = new Date().toISOString();
  const next = {
    status,
    owned_at: previous?.owned_at || null,
    read_at: previous?.read_at || null,
    updated_at: now
  };

  if (status === 'to_buy') {
    next.owned_at = null;
    next.read_at = null;
  } else if (status === 'owned') {
    next.owned_at = previous?.owned_at || now;
    next.read_at = null;
  } else if (status === 'read') {
    next.owned_at = previous?.owned_at || now;
    next.read_at = previous?.status === 'read' && previous?.read_at ? previous.read_at : now;
  }

  if (previous?.note) next.note = previous.note;
  return next;
}

/**
 * Charge les données personnelles d'un utilisateur.
 * Premier lancement en mode démo : copie le profil de démonstration.
 * @returns {{ items: Record<string, object>, source: 'stored'|'demo-seed'|'empty', error?: Error }}
 */
export function loadPersonal({ scope = 'demo', seedItems = null, seedEnabled = false } = {}) {
  const stored = readJson(storageKey(scope), null);
  if (stored && typeof stored === 'object' && stored.items && typeof stored.items === 'object') {
    const items = {};
    for (const [id, record] of Object.entries(stored.items)) {
      items[id] = sanitizeRecord(record);
    }
    return { items, source: 'stored' };
  }

  let items = {};
  let source = 'empty';
  if (seedEnabled && seedItems && Object.keys(seedItems).length) {
    for (const [id, record] of Object.entries(seedItems)) {
      items[id] = sanitizeRecord(record);
    }
    source = 'demo-seed';
  }

  const result = writeJson(storageKey(scope), {
    version: SCHEMA_VERSION,
    source,
    updated_at: new Date().toISOString(),
    items
  });

  return { items, source, error: result.ok ? undefined : result.error };
}

/**
 * Lecture seule d'un scope personnel : ne crée aucune clé si absent.
 * Utilisée pour inspecter le stockage invité avant migration sans effet de bord.
 */
export function peekPersonal(scope = 'demo') {
  const stored = readJson(storageKey(scope), null);
  if (!stored || typeof stored !== 'object' || !stored.items || typeof stored.items !== 'object') {
    return { items: {}, source: 'empty' };
  }
  const items = {};
  for (const [id, record] of Object.entries(stored.items)) {
    items[id] = sanitizeRecord(record);
  }
  return { items, source: 'stored' };
}

export function savePersonal(items, scope = 'demo') {
  const result = writeJson(storageKey(scope), {
    version: SCHEMA_VERSION,
    source: 'stored',
    updated_at: new Date().toISOString(),
    items
  });
  return { ok: result.ok, error: result.error };
}

/** Réinitialise la progression avec le profil de démonstration. */
export function resetPersonalToDemo({ scope = 'demo', seedItems = {} } = {}) {
  const items = {};
  for (const [id, record] of Object.entries(seedItems || {})) {
    items[id] = sanitizeRecord(record);
  }
  const result = savePersonal(items, scope);
  return { ...result, items };
}

/** Vide entièrement les données personnelles (sans re-seed). */
export function clearPersonal(scope = 'demo') {
  const result = removeKey(storageKey(scope));
  return { ok: result.ok, error: result.error, items: {} };
}

export function cloneSeed(seedItems = {}) {
  return clone(seedItems || {});
}
