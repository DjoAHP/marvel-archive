import { normalizeText } from '../utils/format.js';

/**
 * Recherche globale dans le catalogue (éditorial uniquement).
 * Score simple : titre > titre original > auteurs > tout le reste.
 */

export function searchCatalog(state, rawQuery, limit = 8) {
  const query = normalizeText(rawQuery);
  if (!query) return [];
  const terms = query.split(/\s+/).filter(Boolean);

  const scored = [];

  for (const comic of state.catalog) {
    const categoryNames = (comic.categories || [])
      .map((id) => state.categories.find((category) => category.id === id)?.name || '')
      .join(' ');

    const title = normalizeText(`${comic.title_fr || ''} ${comic.title_original || ''}`);
    const people = normalizeText([...(comic.author || []), ...(comic.artist || [])].join(' '));
    const haystack = normalizeText(
      [
        title,
        people,
        ...(comic.issues || []),
        categoryNames,
        comic.publisher_fr || '',
        comic.french_collection || ''
      ].join(' ')
    );

    if (!terms.every((term) => haystack.includes(term))) continue;

    let score = 1;
    if (title.startsWith(query)) score += 100;
    else if (title.includes(query)) score += 60;
    for (const term of terms) {
      if (title.includes(term)) score += 14;
      if (people.includes(term)) score += 6;
    }
    if (comic.in_reading_path !== false) score += 2;

    scored.push({ comic, score });
  }

  return scored
    .sort((a, b) => {
      const diff = b.score - a.score;
      if (diff !== 0) return diff;
      const ao = Number.isFinite(Number(a.comic.reading_order)) ? Number(a.comic.reading_order) : 9999;
      const bo = Number.isFinite(Number(b.comic.reading_order)) ? Number(b.comic.reading_order) : 9999;
      return ao - bo;
    })
    .slice(0, limit)
    .map((item) => item.comic);
}

export const QUICK_SUGGESTIONS = ['Secret Wars', 'Hickman', 'Infinity', 'Spider-Verse', 'Fatalis'];
