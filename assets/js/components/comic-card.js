import { renderCover } from '../services/cover.service.js';
import { getStatus } from '../data/catalog.service.js';
import { escapeHtml, icon } from '../utils/dom.js';
import { categoryStyle } from '../utils/dom.js';
import { formatYear } from '../utils/format.js';
import { statusSelect } from './status-control.js';

/**
 * Carte album (grilles de la bibliothèque, collection, sélections).
 * La couverture et le titre mènent à la fiche ; le statut se modifie
 * directement depuis la carte.
 */
export function comicCard(comic, state, { index = 0, showCategory = true, animate = true } = {}) {
  const category =
    (comic.categories || [])
      .map((id) => state.categories.find((item) => item.id === id))
      .find(Boolean) || null;
  const status = getStatus(state, comic.id);
  const isFrenchEdition = comic.edition_type === 'french_edition';

  return `
    <article class="comic-card${animate ? ' reveal' : ''}" style="--i:${Math.min(index, 9)};${categoryStyle(category)}" data-cat="${escapeHtml(category?.id || '')}">
      <a class="comic-card__cover" href="#/comic/${encodeURIComponent(comic.id)}" aria-label="Voir la fiche de ${escapeHtml(comic.title_fr)}">
        ${renderCover(comic, state, { size: 'card' })}
        ${isFrenchEdition ? `<span class="cover-flag">${icon('Layers', 11)} Édition alternative</span>` : ''}
      </a>
      <div class="comic-card__body">
        <div class="comic-card__meta">
          ${showCategory && category ? `<span class="cat-tag cat-tag--ghost"><span class="cat-tag__dot" aria-hidden="true"></span>${escapeHtml(category.short_name || category.name)}</span>` : ''}
          <span class="comic-card__year">${escapeHtml(formatYear(comic.original_year))}</span>
        </div>
        <h3 class="comic-card__title">
          <a href="#/comic/${encodeURIComponent(comic.id)}">${escapeHtml(comic.title_fr)}</a>
        </h3>
        <p class="comic-card__sub">${escapeHtml(isFrenchEdition ? 'Références françaises à vérifier' : comic.title_original || '')}</p>
        <div class="comic-card__footer">
          ${statusSelect(comic, status)}
        </div>
      </div>
    </article>`;
}
