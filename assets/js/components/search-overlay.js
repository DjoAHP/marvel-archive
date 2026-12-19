import { APP_CONFIG } from '../config/app.config.js';
import { getState, updateUi } from '../core/store.js';
import { navigate } from '../core/router.js';
import { searchCatalog, QUICK_SUGGESTIONS } from '../services/search.service.js';
import { openModal, closeModal } from '../services/modal.service.js';
import { getStatus, getNextReadings } from '../data/catalog.service.js';
import { renderCover } from '../services/cover.service.js';
import { statusPill } from './status-control.js';
import { categoryTag, emptyState } from './ui.js';
import {
  escapeHtml,
  escapeAttr,
  icon,
  refreshIcons,
  categoryStyle
} from '../utils/dom.js';
import { formatYear } from '../utils/format.js';

/**
 * Recherche globale (overlay accessible).
 * - Recherche instantanée dans le catalogue éditorial (titre, auteurs, séries…).
 * - Suggestions rapides quand le champ est vide.
 * - Navigation clavier : ↑ ↓ pour parcourir, Entrée pour ouvrir, Échap pour fermer.
 */

let searchApi = null;

function primaryCategory(comic, state) {
  return (
    (comic.categories || [])
      .map((id) => state.categories.find((category) => category.id === id))
      .find(Boolean) || null
  );
}

function resultRow(comic, state) {
  const category = primaryCategory(comic, state);
  return `
    <a class="search-result" href="#/comic/${encodeURIComponent(comic.id)}" data-search-result style="${categoryStyle(category)}">
      <div class="search-result__cover">${renderCover(comic, state, { size: 'thumb' })}</div>
      <div class="search-result__body">
        <div class="search-result__meta">
          ${category ? `<span class="cat-tag cat-tag--ghost"><span class="cat-tag__dot" aria-hidden="true"></span>${escapeHtml(category.short_name || category.name)}</span>` : ''}
          <span class="meta-text">${escapeHtml(formatYear(comic.original_year))}</span>
          <span class="meta-text">${escapeHtml((comic.author || [])[0] || '')}</span>
        </div>
        <strong class="search-result__title">${escapeHtml(comic.title_fr)}</strong>
        <span class="search-result__sub">${escapeHtml(comic.title_original || '')}</span>
      </div>
      <div class="search-result__side">${statusPill(getStatus(state, comic.id))}</div>
    </a>`;
}

function defaultPanel(state) {
  const next = getNextReadings(state, 3);
  const upcoming = next.allDone ? [] : [next.next, ...next.upcoming].filter(Boolean).slice(0, 3);

  return `
    <div class="search-default">
      <div class="search-block">
        <p class="search-block__label">Suggestions rapides</p>
        <div class="search-chips">
          ${QUICK_SUGGESTIONS.map(
            (term) =>
              `<button type="button" class="chip-btn" data-search-quick="${escapeAttr(term)}">${icon('Search', 13)} ${escapeHtml(term)}</button>`
          ).join('')}
        </div>
      </div>
      ${
        upcoming.length
          ? `<div class="search-block">
              <p class="search-block__label">À découvrir dans le parcours</p>
              <div class="search-results">
                ${upcoming.map((comic) => resultRow(comic, state)).join('')}
              </div>
            </div>`
          : ''
      }
      <div class="search-links">
        <a class="link-arrow" href="#/bibliotheque" data-search-nav>${icon('LibraryBig', 14)} Parcourir les collections</a>
        <a class="link-arrow" href="#/collection" data-search-nav>${icon('BookMarked', 14)} Ouvrir ma collection</a>
      </div>
    </div>`;
}

export function openSearchOverlay() {
  if (searchApi) {
    searchApi.overlay?.querySelector('#search-input')?.focus();
    return searchApi;
  }

  const state = getState();

  searchApi = openModal({
    size: 'lg',
    className: 'modal--search',
    label: 'Recherche globale dans le catalogue',
    content: `
      <div class="search-panel">
        <div class="search-panel__bar">
          <span class="search-panel__icon">${icon('Search', 20)}</span>
          <input type="search" id="search-input" class="search-panel__input"
            placeholder="Rechercher un album, un auteur, une série…"
            aria-label="Rechercher dans le catalogue"
            autocomplete="off" spellcheck="false" data-autofocus>
          <kbd class="search-panel__kbd">Échap</kbd>
        </div>
        <div class="search-panel__body">
          <div class="search-default" id="search-default">${defaultPanel(state)}</div>
          <div class="search-results" id="search-results" aria-live="polite" hidden></div>
        </div>
        <footer class="search-panel__footer">
          <span class="search-kbd-hint"><kbd>↑</kbd><kbd>↓</kbd> parcourir</span>
          <span class="search-kbd-hint"><kbd>Entrée</kbd> ouvrir la fiche</span>
          <span class="search-kbd-hint"><kbd>/</kbd> rouvrir la recherche</span>
        </footer>
      </div>`,
    onClose() {
      searchApi = null;
    },
    onMount(panel, api) {
      const input = panel.querySelector('#search-input');
      const defaultEl = panel.querySelector('#search-default');
      const resultsEl = panel.querySelector('#search-results');

      let activeIndex = -1;
      let currentQuery = '';
      let timer = null;

      const getLinks = () => Array.from(resultsEl.querySelectorAll('[data-search-result]'));

      const setActive = (index) => {
        const links = getLinks();
        if (!links.length) {
          activeIndex = -1;
          return;
        }
        activeIndex = (index + links.length) % links.length;
        links.forEach((link, i) => {
          link.classList.toggle('is-active', i === activeIndex);
        });
        links[activeIndex].scrollIntoView({ block: 'nearest' });
      };

      const runSearch = () => {
        const query = input.value.trim();
        currentQuery = query;
        activeIndex = -1;

        if (!query) {
          resultsEl.hidden = true;
          resultsEl.innerHTML = '';
          defaultEl.hidden = false;
          return;
        }

        const stateNow = getState();
        const results = searchCatalog(stateNow, query, APP_CONFIG.search.maxResults);
        defaultEl.hidden = true;
        resultsEl.hidden = false;

        if (!results.length) {
          resultsEl.innerHTML = `
            <div class="search-no-result">
              ${emptyState({
                iconName: 'SearchX',
                title: 'Aucun album trouvé',
                text: `Aucun résultat pour « ${query} ». Vérifiez l'orthographe ou explorez la collection.`
              })}
              <button type="button" class="btn btn--soft btn--sm" data-search-to-collection>
                ${icon('BookMarked', 14)} Chercher « ${escapeHtml(query)} » dans ma collection
              </button>
            </div>`;
          refreshIcons(resultsEl);
          return;
        }

        resultsEl.innerHTML = `
          <p class="search-results__count">${results.length} résultat${results.length > 1 ? 's' : ''} pour « ${escapeHtml(query)} »</p>
          ${results.map((comic) => resultRow(comic, stateNow)).join('')}`;
        refreshIcons(resultsEl);
      };

      input.addEventListener('input', () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(runSearch, 70);
      });

      input.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown') {
          if (resultsEl.hidden) return;
          event.preventDefault();
          setActive(activeIndex + 1);
        } else if (event.key === 'ArrowUp') {
          if (resultsEl.hidden) return;
          event.preventDefault();
          setActive(activeIndex - 1);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          const links = resultsEl.hidden ? [] : getLinks();
          if (!links.length) {
            window.clearTimeout(timer);
            runSearch();
            return;
          }
          const chosen = links[activeIndex >= 0 ? activeIndex : 0];
          if (chosen) chosen.click();
        }
      });

      // Délégation dans la modale : suggestions, résultats, liens, « chercher dans ma collection ».
      panel.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        const quick = target.closest('[data-search-quick]');
        if (quick) {
          input.value = quick.dataset.searchQuick;
          input.focus();
          runSearch();
          return;
        }

        if (target.closest('[data-search-to-collection]')) {
          const query = currentQuery;
          closeModal('search-collection');
          updateUi('collection', { q: query, status: 'all', category: 'all' });
          navigate('/collection');
          return;
        }

        if (target.closest('[data-search-result]') || target.closest('[data-search-nav]')) {
          closeModal('search-navigate');
        }
      });

      // Met à jour l'état actif au survol de la souris.
      resultsEl.addEventListener('mousemove', (event) => {
        const link = event.target instanceof Element ? event.target.closest('[data-search-result]') : null;
        if (!link) return;
        const links = getLinks();
        const index = links.indexOf(link);
        if (index >= 0 && index !== activeIndex) {
          activeIndex = index;
          links.forEach((item, i) => item.classList.toggle('is-active', i === index));
        }
      });

      refreshIcons(panel);
      // Focus immédiat : la saisie clavier qui suit l'ouverture (touche « / »)
      // ne doit jamais perdre ses premiers caractères.
      input.focus({ preventScroll: true });
    }
  });

  return searchApi;
}

/** Ferme la recherche si elle est ouverte (utilisé par le routeur). */
export function closeSearchOverlay(reason = 'route') {
  if (!searchApi) return;
  closeModal(reason);
}
