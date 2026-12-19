import { getState } from '../core/store.js';
import { getCategoryView } from '../data/catalog.service.js';
import { renderCover } from '../services/cover.service.js';
import { comicCard } from '../components/comic-card.js';
import { progressRing, emptyState } from '../components/ui.js';
import { escapeHtml, icon, categoryStyle, refreshIcons } from '../utils/dom.js';
import { getImportance } from '../core/constants.js';

/**
 * C (suite). Page dédiée à une catégorie éditoriale.
 * Les sections (rubriques) proviennent de categories.json ; les albums
 * ajoutés localement sont automatiquement rattachés aux « autres récits ».
 */

function fanComics(state, view) {
  const unique = [];
  const all = view.sections.flatMap((section) => section.comics);
  const sorted = [...all].sort((a, b) => {
    const ra = getImportance(a.importance).rank;
    const rb = getImportance(b.importance).rank;
    return rb - ra || Number(a.original_year || 0) - Number(b.original_year || 0);
  });
  const preferred = ['hickman-secret-wars', 'hickman-infinity', 'hickman-ff-solutions'];
  for (const id of preferred) {
    const found = all.find((comic) => comic.id === id);
    if (found && unique.length < 3) unique.push(found);
  }
  for (const comic of sorted) {
    if (unique.length >= 3) break;
    if (!unique.includes(comic)) unique.push(comic);
  }
  return unique;
}

function renderSection(section, index, state, category) {
  const isFrench = section.id === 'hickman-french' || section.comics.every((comic) => comic.edition_type === 'french_edition');
  return `
    <section class="cat-section" id="section-${escapeHtml(section.id)}" aria-labelledby="section-title-${escapeHtml(section.id)}">
      <header class="cat-section__head">
        <div class="cat-section__heading">
          <p class="kicker">Sélection ${String(index + 1).padStart(2, '0')}</p>
          <h2 class="cat-section__title" id="section-title-${escapeHtml(section.id)}">${escapeHtml(section.label)}</h2>
          ${section.description ? `<p class="cat-section__desc">${escapeHtml(section.description)}</p>` : ''}
        </div>
        <span class="cat-section__count">${section.comics.length} album${section.comics.length > 1 ? 's' : ''}</span>
      </header>
      ${
        isFrench
          ? `<div class="notice notice--warning">
              ${icon('TriangleAlert', 16)}
              <p><strong>Section à vérifier.</strong> Ces fiches représentent les éditions françaises en Phase 1 : aucun numéro de tome, ISBN, prix ou date de commercialisation n'est inventé. Le contenu exact et les références Panini seront documentés en Phase 2.</p>
            </div>`
          : ''
      }
      <div class="comic-grid">
        ${section.comics.map((comic, i) => comicCard(comic, state, { index: i })).join('')}
      </div>
    </section>`;
}

export function render({ params }) {
  const state = getState();
  const view = getCategoryView(state, params.slug);

  if (!view) {
    return {
      title: 'Collection introuvable',
      label: 'Bibliothèque',
      html: `
        <nav class="breadcrumb" aria-label="Fil d’Ariane">
          <a href="#/bibliotheque">Bibliothèque</a>${icon('ChevronRight', 12)}<span>Collection introuvable</span>
        </nav>
        ${emptyState({
          iconName: 'Compass',
          title: 'Cette collection n’existe pas',
          text: "La catégorie demandée n'est pas référencée dans la bibliothèque.",
          actionHtml: `<a class="btn btn--primary" href="#/bibliotheque">${icon('LibraryBig', 16)} Revenir à la bibliothèque</a>`
        })}`
    };
  }

  const { category, sections, extras, summary } = view;
  const fan = fanComics(state, view);
  const otherCategories = state.categories.filter((item) => item.id !== category.id);

  return {
    title: category.name,
    label: `Bibliothèque · ${category.name}`,
    html: `
      <nav class="breadcrumb reveal" aria-label="Fil d’Ariane">
        <a href="#/bibliotheque">Bibliothèque</a>${icon('ChevronRight', 12)}<span>${escapeHtml(category.name)}</span>
      </nav>

      <header class="cat-hero reveal" style="${categoryStyle(category)}" data-cat="${escapeHtml(category.id)}">
        <div class="cat-hero__content">
          <p class="kicker"><span class="cat-hero__num">${escapeHtml(category.number)}</span> Collection thématique</p>
          <h1 class="cat-hero__title">${escapeHtml(category.name)}</h1>
          <p class="cat-hero__tagline">${escapeHtml(category.tagline)}</p>
          <p class="cat-hero__desc">${escapeHtml(category.description)}</p>
          <div class="cat-hero__stats">
            <div class="cat-hero__stat">
              <strong>${summary.count}</strong>
              <span>album${summary.count > 1 ? 's' : ''}</span>
            </div>
            <div class="cat-hero__stat">
              <strong>${summary.read} / ${summary.pathTotal}</strong>
              <span>récits lus</span>
            </div>
            <div class="cat-hero__ring">
              ${progressRing(summary.progress, { size: 88, stroke: 7, label: 'lus', tone: 'cat' })}
            </div>
          </div>
        </div>
        <div class="cat-hero__art" aria-hidden="true">
          <div class="cover-fan cover-fan--category">
            ${fan
              .map(
                (comic, index) => `
                  <span class="cover-fan__item cover-fan__item--${index + 1}">
                    ${renderCover(comic, state, { size: 'card' })}
                  </span>`
              )
              .join('')}
          </div>
        </div>
      </header>

      ${
        sections.length > 1
          ? `<nav class="section-nav reveal" aria-label="Sections de la collection">
              ${sections
                .map(
                  (section, index) =>
                    `<button type="button" class="chip-btn" data-scroll-to="section-${escapeHtml(section.id)}">${String(index + 1).padStart(2, '0')} · ${escapeHtml(section.label)}</button>`
                )
                .join('')}
            </nav>`
          : ''
      }

      <div class="cat-sections">
        ${sections.map((section, index) => renderSection(section, index, state, category)).join('')}
        ${
          extras.length
            ? `
            <section class="cat-section" id="section-extras" aria-labelledby="section-title-extras">
              <header class="cat-section__head">
                <div class="cat-section__heading">
                  <p class="kicker">Compléments</p>
                  <h2 class="cat-section__title" id="section-title-extras">Autres récits associés</h2>
                  <p class="cat-section__desc">Albums rattachés à cette collection en dehors des sélections éditoriales (ajouts locaux compris).</p>
                </div>
                <span class="cat-section__count">${extras.length} album${extras.length > 1 ? 's' : ''}</span>
              </header>
              <div class="comic-grid">
                ${extras.map((comic, i) => comicCard(comic, state, { index: i })).join('')}
              </div>
            </section>`
            : ''
        }
      </div>

      <footer class="cat-footer reveal">
        <div>
          <p class="kicker">Continuer l’exploration</p>
          <h2 class="cat-footer__title">Autres collections</h2>
        </div>
        <div class="cat-footer__links">
          ${otherCategories
            .map(
              (item) =>
                `<a class="cat-link" href="#/bibliotheque/${encodeURIComponent(item.id)}" style="${categoryStyle(item)}">
                  <span class="cat-link__num">${escapeHtml(item.number)}</span>
                  <span class="cat-link__name">${escapeHtml(item.name)}</span>
                  ${icon('ArrowUpRight', 14)}
                </a>`
            )
            .join('')}
        </div>
      </footer>`,
    onMount(root) {
      root.querySelectorAll('[data-scroll-to]').forEach((button) => {
        button.addEventListener('click', () => {
          const target = document.getElementById(button.dataset.scrollTo);
          if (!target) return;
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          // Marque brièvement la section ciblée pour guider l'œil.
          target.classList.add('is-highlighted');
          window.setTimeout(() => target.classList.remove('is-highlighted'), 1400);
          refreshIcons(root);
        });
      });
    }
  };
}
