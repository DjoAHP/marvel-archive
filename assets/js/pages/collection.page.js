import { getState, updateUi } from '../core/store.js';
import {
  filterAndSortComics,
  getStatus,
  getPathPosition,
  getStats
} from '../data/catalog.service.js';
import { renderCover } from '../services/cover.service.js';
import { comicCard } from '../components/comic-card.js';
import { statusSelect } from '../components/status-control.js';
import { pageHeading, categoryTag, importanceBadge, emptyState } from '../components/ui.js';
import { escapeHtml, escapeAttr, icon, categoryStyle, refreshIcons, options } from '../utils/dom.js';
import { formatYear, pluralize } from '../utils/format.js';

/**
 * D. MA COLLECTION — tous les albums du catalogue avec leur statut.
 * Filtres : statut, catégorie, recherche. Tris : lecture, titre, année.
 * Vues : grille / liste. Les filtres sont conservés dans le store (ui.collection).
 */

const SORT_OPTIONS = [
  { value: 'reading', label: 'Ordre de lecture' },
  { value: 'title', label: 'Titre (A → Z)' },
  { value: 'year_desc', label: 'Année (récente → ancienne)' },
  { value: 'year_asc', label: 'Année (ancienne → récente)' }
];

function hasActiveFilters(filters) {
  return Boolean(filters.q.trim()) || filters.status !== 'all' || filters.category !== 'all';
}

function gridHtml(list, state) {
  return `<div class="comic-grid">${list
    .map((comic, index) => comicCard(comic, state, { index, animate: false }))
    .join('')}</div>`;
}

function listHtml(list, state) {
  return `
    <div class="collection-list">
      ${list
        .map((comic, index) => {
          const category =
            (comic.categories || [])
              .map((id) => state.categories.find((item) => item.id === id))
              .find(Boolean) || null;
          const status = getStatus(state, comic.id);
          const position = getPathPosition(state, comic.id);
          const isFrenchEdition = comic.edition_type === 'french_edition';
          return `
            <article class="comic-row" style="${categoryStyle(category)}" data-cat="${escapeHtml(category?.id || '')}">
              <span class="comic-row__index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
              <a class="comic-row__cover" href="#/comic/${encodeURIComponent(comic.id)}" tabindex="-1" aria-hidden="true">
                ${renderCover(comic, state, { size: 'thumb' })}
              </a>
              <div class="comic-row__main">
                <div class="comic-row__meta">
                  ${categoryTag(category)}
                  ${importanceBadge(comic.importance)}
                  <span class="meta-text">${escapeHtml(formatYear(comic.original_year))}</span>
                  ${isFrenchEdition ? '<span class="row-flag">Édition alternative</span>' : ''}
                </div>
                <h3 class="comic-row__title">
                  <a href="#/comic/${encodeURIComponent(comic.id)}">${escapeHtml(comic.title_fr)}</a>
                </h3>
                ${comic.title_original ? `<p class="comic-row__sub">${escapeHtml(comic.title_original)}</p>` : ''}
              </div>
              <div class="comic-row__author">
                <span class="comic-row__cell-label">Auteurs</span>
                ${escapeHtml((comic.author || []).join(', ') || 'À vérifier')}
              </div>
              <div class="comic-row__step">
                <span class="comic-row__cell-label">Parcours</span>
                ${position.position ? `Étape ${position.position} / ${position.total}` : 'Hors parcours'}
              </div>
              <div class="comic-row__status">${statusSelect(comic, status)}</div>
              <a class="icon-btn icon-btn--ghost comic-row__link" href="#/comic/${encodeURIComponent(comic.id)}" aria-label="Voir la fiche de ${escapeHtml(comic.title_fr)}">
                ${icon('ArrowUpRight', 16)}
              </a>
            </article>`;
        })
        .join('')}
    </div>`;
}

function resultsMarkup(list, state, filters) {
  if (!list.length) {
    return emptyState({
      iconName: 'SearchX',
      title: 'Aucun album ne correspond',
      text: 'Essayez de modifier votre recherche ou de réinitialiser les filtres.',
      actionHtml: `<button type="button" class="btn btn--soft btn--sm" data-collection-clear>${icon('RotateCcw', 14)} Réinitialiser les filtres</button>`
    });
  }
  return filters.view === 'list' ? listHtml(list, state) : gridHtml(list, state);
}

export function render() {
  const state = getState();
  const filters = state.ui.collection;
  const total = state.catalog.length;

  if (!total) {
    return {
      title: 'Ma collection',
      label: 'Ma collection',
      html: `
        ${pageHeading({
          kicker: 'Ma collection',
          title: 'Votre étagère, <em>à construire.</em>',
          lede: "Aucun album n'est encore référencé dans le catalogue."
        })}
        ${emptyState({
          iconName: 'BookMarked',
          title: 'Votre collection est vide',
          text: "Ajoutez des albums depuis l'administration pour commencer à suivre votre collection.",
          actionHtml: `<a class="btn btn--primary" href="#/admin">${icon('Plus', 16)} Ouvrir l'administration</a>`
        })}`
    };
  }

  const stats = getStats(state);
  const categoryOptions = [
    { value: 'all', label: 'Toutes les collections' },
    ...state.categories.map((category) => ({ value: category.id, label: `${category.number} · ${category.name}` }))
  ];
  const statusOptions = [
    { value: 'all', label: 'Tous les statuts' },
    { value: 'to_buy', label: 'À acheter' },
    { value: 'owned', label: 'Possédé' },
    { value: 'read', label: 'Lu' }
  ];

  return {
    title: 'Ma collection',
    label: 'Ma collection',
    html: `
      <div class="collection-view">
      ${pageHeading({
        kicker: 'Ma collection',
        title: 'Tout votre univers, <em>bien rangé.</em>',
        lede: "Retrouvez chaque album du catalogue, filtrez par statut ou par collection, et passez d'une vue grille à une vue liste selon votre envie.",
        aside: `
          <div class="collection-summary" aria-label="Répartition des statuts">
            <div class="collection-summary__item collection-summary__item--tobuy"><span class="collection-summary__dot"></span><strong>${stats.toBuy}</strong><span>À acheter</span></div>
            <div class="collection-summary__item collection-summary__item--owned"><span class="collection-summary__dot"></span><strong>${stats.owned}</strong><span>Possédés</span></div>
            <div class="collection-summary__item collection-summary__item--read"><span class="collection-summary__dot"></span><strong>${stats.read}</strong><span>Lus</span></div>
          </div>`
      })}

      <section class="collection-toolbar reveal" style="--i:1" aria-label="Filtres et tri de la collection">
        <label class="search-field collection-toolbar__search">
          <span class="search-field__icon">${icon('Search', 17)}</span>
          <span class="sr-only">Rechercher dans la collection</span>
          <input type="search" id="collection-search" placeholder="Rechercher par titre, auteur, série…" value="${escapeAttr(filters.q)}" autocomplete="off" spellcheck="false">
        </label>

        <label class="control">
          <span class="control__label">Statut</span>
          <select id="collection-status" data-collection-filter="status">${options(statusOptions, filters.status)}</select>
        </label>

        <label class="control">
          <span class="control__label">Collection</span>
          <select id="collection-category" data-collection-filter="category">${options(categoryOptions, filters.category)}</select>
        </label>

        <label class="control">
          <span class="control__label">Tri</span>
          <select id="collection-sort" data-collection-filter="sort">${options(SORT_OPTIONS, filters.sort)}</select>
        </label>

        <div class="view-toggle" role="group" aria-label="Mode d'affichage">
          <button type="button" class="view-toggle__btn${filters.view === 'grid' ? ' is-active' : ''}" data-collection-view="grid" aria-pressed="${filters.view === 'grid'}" aria-label="Vue grille" title="Vue grille">
            ${icon('LayoutGrid', 17)}
          </button>
          <button type="button" class="view-toggle__btn${filters.view === 'list' ? ' is-active' : ''}" data-collection-view="list" aria-pressed="${filters.view === 'list'}" aria-label="Vue liste" title="Vue liste">
            ${icon('List', 17)}
          </button>
        </div>

        <button type="button" class="btn btn--ghost btn--sm collection-toolbar__clear" data-collection-clear ${hasActiveFilters(filters) ? '' : 'hidden'}>
          ${icon('RotateCcw', 14)} Réinitialiser
        </button>
      </section>

      <div class="collection-meta reveal" style="--i:2">
        <p id="collection-summary" class="collection-meta__count" aria-live="polite"></p>
        <p class="collection-meta__hint">${icon('Info', 13)} Un album « Lu » est toujours considéré comme possédé.</p>
      </div>

      <div id="collection-results"></div>
      </div>`,
    onMount(root) {
      const view = root.querySelector('.collection-view');
      const results = root.querySelector('#collection-results');
      const summary = root.querySelector('#collection-summary');
      const searchInput = root.querySelector('#collection-search');
      const clearButtons = root.querySelectorAll('[data-collection-clear]');
      const viewButtons = root.querySelectorAll('[data-collection-view]');
      const toolbar = root.querySelector('.collection-toolbar');

      const currentFilters = () => getState().ui.collection;
      const syncClearButtons = () => {
        clearButtons.forEach((button) => {
          button.hidden = !hasActiveFilters(currentFilters());
        });
      };

      const updateResults = () => {
        const stateNow = getState();
        const f = currentFilters();
        const list = filterAndSortComics(stateNow, f);
        results.innerHTML = resultsMarkup(list, stateNow, f);
        summary.textContent = `${pluralize(list.length, 'album', 'albums')} affiché${list.length > 1 ? 's' : ''} sur ${stateNow.catalog.length}`;
        refreshIcons(results);
        syncClearButtons();
      };

      const syncToolbar = () => {
        const f = currentFilters();
        searchInput.value = f.q;
        const setSelect = (name, value) => {
          const el = toolbar.querySelector(`[data-collection-filter="${name}"]`);
          if (el) el.value = value;
        };
        setSelect('status', f.status);
        setSelect('category', f.category);
        setSelect('sort', f.sort);
        viewButtons.forEach((button) => {
          const active = button.dataset.collectionView === f.view;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-pressed', String(active));
        });
        syncClearButtons();
      };

      const resetFilters = () => {
        updateUi('collection', { q: '', status: 'all', category: 'all' });
        syncToolbar();
        updateResults();
      };

      // Recherche : mise à jour partielle pour ne pas perdre le focus.
      searchInput.addEventListener('input', () => {
        updateUi('collection', { q: searchInput.value });
        updateResults();
      });

      toolbar.querySelectorAll('[data-collection-filter]').forEach((select) => {
        select.addEventListener('change', () => {
          updateUi('collection', { [select.dataset.collectionFilter]: select.value });
          updateResults();
        });
      });

      viewButtons.forEach((button) => {
        button.addEventListener('click', () => {
          updateUi('collection', { view: button.dataset.collectionView });
          syncToolbar();
          updateResults();
        });
      });

      // Délégation sur le conteneur recréé à chaque rendu (évite d'empiler les
      // écouteurs sur #page-root) : bouton « Réinitialiser » de la barre et de l'état vide.
      view.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target.closest('[data-collection-clear]') : null;
        if (target) {
          event.preventDefault();
          resetFilters();
        }
      });

      updateResults();
    }
  };
}
