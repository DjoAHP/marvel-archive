import { normalizeStatus, isOwnedStatus } from '../core/constants.js';
import { normalizeText, pct } from '../utils/format.js';

/**
 * Sélecteurs métier du catalogue.
 * Toutes les statistiques sont calculées à partir des données réelles :
 * aucune valeur fictive n'est injectée lorsque le catalogue est vide.
 */

/* ------------------------------------------------------------------ */
/* Accès de base                                                       */
/* ------------------------------------------------------------------ */

export function getComic(state, id) {
  return state.catalog.find((comic) => comic.id === id) || null;
}

export function getCategory(state, id) {
  return state.categories.find((category) => category.id === id) || null;
}

export function getCategoryMap(state) {
  return new Map(state.categories.map((category) => [category.id, category]));
}

export function getPrimaryCategory(comic, categories) {
  if (!comic) return null;
  const map = categories instanceof Map ? categories : new Map(categories.map((c) => [c.id, c]));
  for (const id of comic.categories || []) {
    if (map.has(id)) return map.get(id);
  }
  return null;
}

export function getComicCategories(comic, state) {
  if (!comic) return [];
  return (comic.categories || []).map((id) => getCategory(state, id)).filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Statut personnel                                                    */
/* ------------------------------------------------------------------ */

/** Fusionne le catalogue éditorial et l'enregistrement personnel (sans les mélanger). */
export function getPersonalRecord(state, comicId) {
  const stored = state.personal?.[comicId];
  const status = normalizeStatus(stored?.status);
  return {
    status,
    is_owned: isOwnedStatus(status),
    is_read: status === 'read',
    owned_at: stored?.owned_at || null,
    read_at: stored?.read_at || null,
    updated_at: stored?.updated_at || null,
    note: stored?.note || ''
  };
}

export function getStatus(state, comicId) {
  return normalizeStatus(state.personal?.[comicId]?.status);
}

/* ------------------------------------------------------------------ */
/* Parcours de lecture                                                 */
/* ------------------------------------------------------------------ */

/** Comics du parcours principal, triés par ordre de lecture. */
export function getPathComics(state) {
  return state.catalog
    .filter((comic) => comic.in_reading_path !== false && Number.isFinite(Number(comic.reading_order)))
    .sort((a, b) => Number(a.reading_order) - Number(b.reading_order));
}

/** Position d'un comic dans le parcours (1-based) ou null s'il n'en fait pas partie. */
export function getPathPosition(state, comicId) {
  const path = getPathComics(state);
  const index = path.findIndex((comic) => comic.id === comicId);
  return {
    position: index >= 0 ? index + 1 : null,
    total: path.length,
    reading_order: index >= 0 ? Number(path[index].reading_order) : null
  };
}

export function getEraProgress(state) {
  const path = getPathComics(state);
  return (state.eras || []).map((era) => {
    const comics = path.filter((comic) => comic.era === era.id);
    const read = comics.filter((comic) => getStatus(state, comic.id) === 'read').length;
    const started = read > 0;
    const done = comics.length > 0 && read === comics.length;
    return { ...era, total: comics.length, read, progress: pct(read, comics.length), started, done };
  });
}

export function getLastReadOrder(state) {
  const read = getPathComics(state).filter((comic) => getStatus(state, comic.id) === 'read');
  if (!read.length) return 0;
  return Math.max(...read.map((comic) => Number(comic.reading_order)));
}

/**
 * Détermine la prochaine lecture recommandée :
 * premier album non lu dont l'ordre est supérieur au dernier album lu.
 * À défaut : premier album non lu du parcours.
 */
export function getNextReadings(state, limit = 4) {
  const path = getPathComics(state);
  const unread = path.filter((comic) => getStatus(state, comic.id) !== 'read');
  if (!unread.length) {
    return { next: null, upcoming: [], allDone: path.length > 0, skippedBefore: 0 };
  }

  const lastOrder = getLastReadOrder(state);
  const next = unread.find((comic) => Number(comic.reading_order) > lastOrder) || unread[0];
  const index = path.findIndex((comic) => comic.id === next.id);
  const upcoming = path
    .slice(index + 1)
    .filter((comic) => getStatus(state, comic.id) !== 'read')
    .slice(0, limit);

  const skippedBefore = unread.filter(
    (comic) => Number(comic.reading_order) < Number(next.reading_order)
  ).length;

  return { next, upcoming, allDone: false, skippedBefore };
}

export function getLastRead(state, limit = 5) {
  return state.catalog
    .filter((comic) => getStatus(state, comic.id) === 'read')
    .map((comic) => ({ comic, record: getPersonalRecord(state, comic.id) }))
    .sort((a, b) => {
      const ta = a.record.read_at ? new Date(a.record.read_at).getTime() : 0;
      const tb = b.record.read_at ? new Date(b.record.read_at).getTime() : 0;
      return tb - ta;
    })
    .slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Statistiques et objectifs                                           */
/* ------------------------------------------------------------------ */

export function getStats(state) {
  const comics = state.catalog;
  let owned = 0;
  let read = 0;
  let toBuy = 0;

  for (const comic of comics) {
    const status = getStatus(state, comic.id);
    if (status === 'read') {
      read += 1;
      owned += 1;
    } else if (status === 'owned') {
      owned += 1;
    } else {
      toBuy += 1;
    }
  }

  const path = getPathComics(state);
  const pathRead = path.filter((comic) => getStatus(state, comic.id) === 'read').length;
  const pathOwned = path.filter((comic) => isOwnedStatus(getStatus(state, comic.id))).length;

  return {
    total: comics.length,
    owned,
    read,
    toBuy,
    pathTotal: path.length,
    pathRead,
    pathOwned,
    progress: pct(pathRead, path.length)
  };
}

/** Progression du parcours Jonathan Hickman (hors éditions françaises alternatives). */
export function getHickmanProgress(state) {
  const path = getPathComics(state).filter((comic) => (comic.categories || []).includes('hickman'));
  const read = path.filter((comic) => getStatus(state, comic.id) === 'read').length;
  return { total: path.length, read, progress: pct(read, path.length) };
}

/** Progression vers Secret Wars : étapes du parcours jusqu'à Secret Wars inclus. */
export function getSecretWarsProgress(state) {
  const path = getPathComics(state);
  const target =
    path.find((comic) => comic.id === 'hickman-secret-wars') ||
    path.find((comic) => /secret wars/i.test(comic.title_original || '')) ||
    null;

  if (!target) {
    return { total: 0, read: 0, progress: 0, targetId: null, targetReached: false, remaining: 0 };
  }

  const targetOrder = Number(target.reading_order);
  const steps = path.filter((comic) => Number(comic.reading_order) <= targetOrder);
  const read = steps.filter((comic) => getStatus(state, comic.id) === 'read').length;

  return {
    total: steps.length,
    read,
    remaining: steps.length - read,
    progress: pct(read, steps.length),
    targetId: target.id,
    targetReached: getStatus(state, target.id) === 'read'
  };
}

/* ------------------------------------------------------------------ */
/* Catégories                                                          */
/* ------------------------------------------------------------------ */

export function getCategorySummary(state, category) {
  const tagged = state.catalog.filter((comic) => (comic.categories || []).includes(category.id));
  const pathComics = tagged.filter((comic) => comic.in_reading_path !== false);
  const read = pathComics.filter((comic) => getStatus(state, comic.id) === 'read').length;
  return {
    count: tagged.length,
    pathTotal: pathComics.length,
    read,
    progress: pct(read, pathComics.length)
  };
}

/**
 * Prépare les données d'une page catégorie :
 * sections éditoriales + éventuels récits ajoutés localement.
 */
export function getCategoryView(state, categoryId) {
  const category = getCategory(state, categoryId);
  if (!category) return null;

  const tagged = state.catalog.filter((comic) => (comic.categories || []).includes(categoryId));
  const byId = new Map(tagged.map((comic) => [comic.id, comic]));

  const sections = (category.sections || [])
    .map((section) => ({
      ...section,
      comics: (section.comic_ids || []).map((id) => byId.get(id)).filter(Boolean)
    }))
    .filter((section) => section.comics.length > 0);

  const listed = new Set(sections.flatMap((section) => section.comics.map((comic) => comic.id)));
  const extras = tagged
    .filter((comic) => !listed.has(comic.id))
    .sort((a, b) => {
      const ao = Number.isFinite(Number(a.reading_order)) ? Number(a.reading_order) : 9999;
      const bo = Number.isFinite(Number(b.reading_order)) ? Number(b.reading_order) : 9999;
      return ao - bo || String(a.title_fr).localeCompare(String(b.title_fr), 'fr');
    });

  return { category, sections, extras, summary: getCategorySummary(state, category) };
}

/* ------------------------------------------------------------------ */
/* Relations entre albums                                              */
/* ------------------------------------------------------------------ */

/**
 * Relations de doublon / compilation dans les deux sens :
 * - duplicates déclarés sur la fiche ;
 * - collects_ids d'une édition française qui compile ce récit ;
 * - relations inverses (une autre fiche pointe vers celle-ci).
 */
export function getDuplicateRelations(state, comic) {
  const ids = new Set([...(comic.duplicates || []), ...(comic.collects_ids || [])]);
  for (const other of state.catalog) {
    if (other.id === comic.id) continue;
    if ((other.duplicates || []).includes(comic.id) || (other.collects_ids || []).includes(comic.id)) {
      ids.add(other.id);
    }
  }
  ids.delete(comic.id);
  return [...ids].map((id) => getComic(state, id)).filter(Boolean);
}

/** Albums associés : relations explicites d'abord, puis proximité thématique. */
export function getRelatedComics(state, comic, limit = 4) {
  const relations = getDuplicateRelations(state, comic);
  const relationIds = new Set(relations.map((item) => item.id));

  const scored = state.catalog
    .filter((other) => other.id !== comic.id && !relationIds.has(other.id))
    .map((other) => {
      const sharedCategories = (other.categories || []).filter((id) =>
        (comic.categories || []).includes(id)
      ).length;
      const sameAuthor = (other.author || []).some((name) => (comic.author || []).includes(name));
      const yearGap = Math.abs(Number(other.original_year || 0) - Number(comic.original_year || 0));
      let score = sharedCategories * 10;
      if (sameAuthor) score += 4;
      if (yearGap <= 3) score += 1;
      return { other, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      const bScore = b.score - a.score;
      if (bScore !== 0) return bScore;
      const ao = Number.isFinite(Number(a.other.reading_order)) ? Number(a.other.reading_order) : 9999;
      const bo = Number.isFinite(Number(b.other.reading_order)) ? Number(b.other.reading_order) : 9999;
      return ao - bo;
    });

  return [...relations, ...scored.map((item) => item.other)].slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Collection : filtrage et tri                                        */
/* ------------------------------------------------------------------ */

/**
 * Filtre et trie le catalogue pour la page Ma Collection.
 * @param {object} state
 * @param {{ q?: string, status?: string, category?: string, sort?: string }} filters
 */
export function filterAndSortComics(state, filters = {}) {
  const { q = '', status = 'all', category = 'all', sort = 'reading' } = filters;
  const query = normalizeText(q);

  let list = state.catalog.filter((comic) => {
    const comicStatus = getStatus(state, comic.id);
    if (status !== 'all' && comicStatus !== status) return false;
    if (category !== 'all' && !(comic.categories || []).includes(category)) return false;
    if (query) {
      const haystack = normalizeText(
        [
          comic.title_fr,
          comic.title_original,
          ...(comic.author || []),
          ...(comic.artist || []),
          ...(comic.issues || []),
          ...(comic.categories || []).map((id) => getCategory(state, id)?.name || '')
        ].join(' ')
      );
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  const orderValue = (comic) => {
    if (comic.in_reading_path === false) return Number.MAX_SAFE_INTEGER;
    return Number.isFinite(Number(comic.reading_order)) ? Number(comic.reading_order) : Number.MAX_SAFE_INTEGER - 1;
  };

  list = [...list].sort((a, b) => {
    switch (sort) {
      case 'title':
        return String(a.title_fr).localeCompare(String(b.title_fr), 'fr', { sensitivity: 'base' });
      case 'year_asc':
        return Number(a.original_year || 0) - Number(b.original_year || 0) || orderValue(a) - orderValue(b);
      case 'year_desc':
        return Number(b.original_year || 0) - Number(a.original_year || 0) || orderValue(a) - orderValue(b);
      case 'reading':
      default:
        return orderValue(a) - orderValue(b) || String(a.title_fr).localeCompare(String(b.title_fr), 'fr');
    }
  });

  return list;
}
