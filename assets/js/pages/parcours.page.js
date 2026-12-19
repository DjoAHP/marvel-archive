import { getState, updateUi } from '../core/store.js';
import {
  getPathComics,
  getEraProgress,
  getStatus
} from '../data/catalog.service.js';
import { renderCover } from '../services/cover.service.js';
import { pageHeading, progressBar, categoryTag, importanceBadge, emptyState, progressRing } from '../components/ui.js';
import { statusSelect } from '../components/status-control.js';
import { escapeHtml, icon, categoryStyle, refreshIcons } from '../utils/dom.js';
import { formatYear, clampText } from '../utils/format.js';

/**
 * B. MON PARCOURS — chronologie générale de lecture.
 * Les albums sont regroupés par grande période (eras) et affichés
 * dans l'ordre de lecture recommandé.
 */

function categorize(comic, categories) {
  return (
    (comic.categories || [])
      .map((id) => categories.find((item) => item.id === id))
      .find(Boolean) || null
  );
}

function pathItem(comic, state, position) {
  const status = getStatus(state, comic.id);
  const category = categorize(comic, state.categories);
  const isRead = status === 'read';
  const authors = (comic.author || []).join(', ');

  return `
    <li class="path-item${isRead ? ' is-read' : ''} reveal" style="${categoryStyle(category)}" data-cat="${escapeHtml(category?.id || '')}">
      <div class="path-item__rail" aria-hidden="true">
        <span class="path-item__order">${String(position).padStart(2, '0')}</span>
        <span class="path-item__line"></span>
        <span class="path-item__node">${isRead ? icon('Check', 11) : ''}</span>
      </div>
      <a class="path-item__cover" href="#/comic/${encodeURIComponent(comic.id)}" tabindex="-1" aria-hidden="true">
        ${renderCover(comic, state, { size: 'thumb' })}
      </a>
      <div class="path-item__body">
        <div class="path-item__meta">
          ${categoryTag(category)}
          ${importanceBadge(comic.importance)}
          <span class="meta-text">${escapeHtml(formatYear(comic.original_year))}</span>
          ${authors ? `<span class="meta-text">${escapeHtml(authors)}</span>` : ''}
        </div>
        <h3 class="path-item__title">
          <a href="#/comic/${encodeURIComponent(comic.id)}">${escapeHtml(comic.title_fr)}</a>
        </h3>
        ${comic.title_original ? `<p class="path-item__sub">${escapeHtml(comic.title_original)}</p>` : ''}
        <p class="path-item__summary">${escapeHtml(clampText(comic.summary, 170))}</p>
      </div>
      <div class="path-item__actions">
        ${statusSelect(comic, status)}
        <a class="icon-btn icon-btn--ghost" href="#/comic/${encodeURIComponent(comic.id)}" aria-label="Voir la fiche de ${escapeHtml(comic.title_fr)}">
          ${icon('ArrowUpRight', 16)}
        </a>
      </div>
    </li>`;
}

function buildTimeline(state, filter) {
  const path = getPathComics(state);
  const eraProgress = new Map(getEraProgress(state).map((era) => [era.id, era]));

  const blocks = [];
  for (const era of state.eras) {
    const eraComics = path
      .map((comic, index) => ({ comic, position: index + 1 }))
      .filter(({ comic }) => comic.era === era.id);

    const filtered = eraComics.filter(({ comic }) => {
      const status = getStatus(state, comic.id);
      if (filter === 'read') return status === 'read';
      if (filter === 'unread') return status !== 'read';
      return true;
    });

    if (!filtered.length) continue;

    const progress = eraProgress.get(era.id) || { read: 0, total: eraComics.length, progress: 0 };

    blocks.push(`
      <section class="era" aria-labelledby="era-${escapeHtml(era.id)}">
        <header class="era__head">
          <div class="era__marker" aria-hidden="true">
            <span class="era__index">${escapeHtml(era.index)}</span>
          </div>
          <div class="era__heading">
            <p class="kicker">Période ${escapeHtml(era.index)} <span class="era__period">${escapeHtml(era.period)}</span></p>
            <h2 class="era__title" id="era-${escapeHtml(era.id)}">${escapeHtml(era.label)}</h2>
            <p class="era__desc">${escapeHtml(era.description)}</p>
          </div>
          <div class="era__progress" aria-label="Progression de la période">
            ${progressBar(progress.progress, { label: `Progression — ${era.label}`, tone: 'accent' })}
            <span class="era__count">${progress.read} / ${progress.total} lus</span>
          </div>
        </header>
        <ol class="path-list">
          ${filtered.map(({ comic, position }) => pathItem(comic, state, position)).join('')}
        </ol>
      </section>`);
  }

  if (!blocks.length) {
    return emptyState({
      iconName: filter === 'read' ? 'BookOpen' : 'CheckCheck',
      title: filter === 'read' ? 'Aucune lecture terminée pour le moment' : 'Tout est lu dans ce parcours',
      text:
        filter === 'read'
          ? 'Les albums que vous marquez comme lus apparaîtront ici, dans leur ordre de lecture.'
          : 'Vous avez terminé toutes les étapes du parcours principal.'
    });
  }

  return blocks.join('');
}

function filterCounts(state) {
  const path = getPathComics(state);
  const read = path.filter((comic) => getStatus(state, comic.id) === 'read').length;
  return { all: path.length, unread: path.length - read, read };
}

export function render() {
  const state = getState();
  const path = getPathComics(state);
  const filter = state.ui?.parcours?.filter || 'all';
  const counts = filterCounts(state);
  const read = counts.read;

  if (!path.length) {
    return {
      title: 'Mon parcours',
      label: 'Mon parcours',
      html: `
        ${pageHeading({
          kicker: 'Mon parcours',
          title: 'La grande <em>chronologie.</em>',
          lede: "Aucun album n'est encore défini dans le parcours de lecture."
        })}
        ${emptyState({
          iconName: 'Route',
          title: 'Parcours vide',
          text: "Ajoutez des albums avec un ordre de lecture depuis l'administration pour construire la chronologie.",
          actionHtml: `<a class="btn btn--primary" href="#/admin">${icon('Plus', 16)} Ouvrir l'administration</a>`
        })}`
    };
  }

  const filterButton = (value, label) => `
    <button type="button" class="chip-btn${filter === value ? ' is-active' : ''}" data-parcours-filter="${value}" aria-pressed="${filter === value}">
      ${escapeHtml(label)} <span class="chip-btn__count">${counts[value]}</span>
    </button>`;

  return {
    title: 'Mon parcours',
    label: 'Mon parcours',
    html: `
      ${pageHeading({
        kicker: 'Mon parcours',
        title: 'La grande <em>chronologie.</em>',
        lede: "Toutes les histoires rassemblées dans leur ordre de lecture recommandé : des fondations jusqu'à Secret Wars et au-delà. Suivez la ligne, période après période.",
        aside: `
          <div class="path-overview">
            ${progressRing(read === 0 ? 0 : Math.round((read / counts.all) * 100), { size: 112, stroke: 8, label: 'du parcours', tone: 'accent' })}
            <div class="path-overview__meta">
              <strong>${read} / ${counts.all}</strong>
              <span>albums lus</span>
            </div>
          </div>`
      })}

      <div class="toolbar toolbar--between reveal" style="--i:1">
        <div class="chip-group" role="group" aria-label="Filtrer le parcours">
          ${filterButton('all', 'Tout le parcours')}
          ${filterButton('unread', 'À lire')}
          ${filterButton('read', 'Lus')}
        </div>
        <p class="toolbar__note">${icon('Info', 13)} Les éditions françaises alternatives ne sont pas comptées dans le parcours principal.</p>
      </div>

      <div id="parcours-timeline" class="timeline">
        ${buildTimeline(state, filter)}
      </div>`
    ,
    onMount(root) {
      const timeline = root.querySelector('#parcours-timeline');
      root.querySelectorAll('[data-parcours-filter]').forEach((button) => {
        button.addEventListener('click', () => {
          const next = button.dataset.parcoursFilter;
          updateUi('parcours', { filter: next });
          root.querySelectorAll('[data-parcours-filter]').forEach((item) => {
            const active = item.dataset.parcoursFilter === next;
            item.classList.toggle('is-active', active);
            item.setAttribute('aria-pressed', String(active));
          });
          timeline.innerHTML = buildTimeline(getState(), next);
          refreshIcons(timeline);
        });
      });
    }
  };
}
