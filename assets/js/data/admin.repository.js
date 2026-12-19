import { APP_CONFIG } from '../config/app.config.js';
import { readJson, writeJson, removeKey } from '../core/storage.js';
import { normalizeText } from '../utils/format.js';

/**
 * Repository d'administration — Phase 1 (mode local).
 *
 * Le catalogue de base reste immuable dans les fichiers JSON.
 * Les ajouts, modifications et suppressions sont stockés séparément
 * dans localStorage sous forme d'overrides :
 *   { created: { [id]: comic }, updated: { [id]: comic }, deleted: [id] }
 *
 * En Phase 4, ce repository sera remplacé par un adapter Firestore
 * (collection `catalog_overrides` ou `comics` selon la stratégie retenue).
 */

function emptyOverrides() {
  return { created: {}, updated: {}, deleted: [] };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeOverrides(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  // Clonage systématique : les objets retournés ne doivent jamais partager
  // de référence avec un fallback ou un état précédent (sinon les mutations
  // de saveComic/deleteComic corrompent des valeurs par défaut réutilisées).
  return {
    created: data.created && typeof data.created === 'object' ? clone(data.created) : {},
    updated: data.updated && typeof data.updated === 'object' ? clone(data.updated) : {},
    deleted: Array.isArray(data.deleted) ? [...new Set(data.deleted)] : []
  };
}

export function loadOverrides() {
  return normalizeOverrides(readJson(APP_CONFIG.storage.adminOverrides, null));
}

function persist(overrides) {
  const result = writeJson(APP_CONFIG.storage.adminOverrides, overrides);
  return { ok: result.ok, error: result.error, overrides };
}

/** Fusionne le catalogue JSON immuable et les overrides locaux. */
export function mergeCatalog(baseComics, overridesInput) {
  const overrides = normalizeOverrides(overridesInput);
  const deleted = new Set(overrides.deleted);
  const merged = [];

  for (const base of baseComics) {
    if (deleted.has(base.id)) continue;
    const patch = overrides.updated[base.id];
    merged.push({ ...clone(base), ...(patch ? clone(patch) : {}), _origin: 'base', _edited: Boolean(patch) });
  }

  for (const [id, comic] of Object.entries(overrides.created)) {
    if (deleted.has(id)) continue;
    merged.push({ ...clone(comic), id, _origin: 'local', _edited: false });
  }

  return merged.sort((a, b) => {
    const ao = Number.isFinite(Number(a.reading_order)) ? Number(a.reading_order) : Number.MAX_SAFE_INTEGER;
    const bo = Number.isFinite(Number(b.reading_order)) ? Number(b.reading_order) : Number.MAX_SAFE_INTEGER;
    return ao - bo || String(a.title_fr).localeCompare(String(b.title_fr), 'fr');
  });
}

/** Génère un identifiant unique lisible à partir du titre. */
export function makeComicId(title, existingIds = []) {
  const base =
    normalizeText(title)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'comic';
  const taken = new Set(existingIds);
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

/**
 * Enregistre un comic (création ou modification).
 * @param {object} comic - comic complet et validé
 * @param {string[]} baseIds - ids présents dans le catalogue JSON de base
 */
export function saveComic(comic, baseIds = []) {
  const overrides = loadOverrides();
  const id = comic.id;
  if (!id) return { ok: false, error: new Error('Identifiant manquant.'), overrides };

  if (overrides.created[id]) {
    overrides.created[id] = clone(comic);
  } else if (baseIds.includes(id)) {
    overrides.updated[id] = clone(comic);
    overrides.deleted = overrides.deleted.filter((item) => item !== id);
  } else {
    overrides.created[id] = clone(comic);
  }
  return persist(overrides);
}

/** Supprime un comic : suppression réelle pour un ajout local, tombstone pour la base. */
export function deleteComic(id, baseIds = []) {
  const overrides = loadOverrides();
  if (overrides.created[id]) {
    delete overrides.created[id];
    overrides.deleted = overrides.deleted.filter((item) => item !== id);
  } else if (baseIds.includes(id)) {
    delete overrides.updated[id];
    if (!overrides.deleted.includes(id)) overrides.deleted.push(id);
  }
  return persist(overrides);
}

/** Restaure un comic de base supprimé (supprime le tombstone). */
export function restoreComic(id) {
  const overrides = loadOverrides();
  overrides.deleted = overrides.deleted.filter((item) => item !== id);
  return persist(overrides);
}

export function resetOverrides() {
  const result = removeKey(APP_CONFIG.storage.adminOverrides);
  return { ok: result.ok, error: result.error, overrides: emptyOverrides() };
}

export function getOverrideStats(overridesInput) {
  const overrides = normalizeOverrides(overridesInput);
  return {
    created: Object.keys(overrides.created).length,
    updated: Object.keys(overrides.updated).length,
    deleted: overrides.deleted.length
  };
}
