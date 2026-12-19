import { getState } from '../core/store.js';
import { getCategorySummary, getCategory } from '../data/catalog.service.js';
import { renderCover } from '../services/cover.service.js';
import { pageHeading, progressBar, emptyState } from '../components/ui.js';
import { escapeHtml, icon, categoryStyle } from '../utils/dom.js';
import { clampText } from '../utils/format.js';
import { getImportance } from '../core/constants.js';

/**
 * C. BIBLIOTHÈQUE MARVEL — vue d'ensemble des catégories éditoriales.
 */

function pickFanComics(state, category) {
  const tagged = state.catalog.filter((comic) => (comic.categories || []).includes(category.id));
  const preferredIds =
    category.id === 'hickman' ? ['hickman-ff-solutions', 'hickman-infinity', 'hickman-secret-wars'] : [];
  const selected = [];
  for (const id of preferredIds) {
    const comic = tagged.find((item) => item.id === id);
    if (comic) selected.push(comic);
  }
  const sorted = [...tagged].sort((a, b) => {
    const ra = getImportance(a.importance).rank;
    const rb = getImportance(b.importance).rank;
    return rb - ra || Number(a.original_year || 0) - Number(b.original_year || 0);
  });
  for (const comic of sorted) {
    if (selected.length >= 3) break;
    if (!selected.includes(comic)) selected.push(comic);
  }
  return selected.slice(0, 3);
}

function coverFan(state, comics) {
  return `
    <div class="cover-fan" aria-hidden="true">
      ${comics
        .map(
          (comic, index) => `
            <span class="cover-fan__item cover-fan__item--${index + 1}">
              ${renderCover(comic, state, { size: 'card' })}
            </span>`
        )
        .join('')}
    </div>`;
}

export function render() {
  const state = getState();
  const categories = state.categories;

  // Catalogue vide : aucune fausse statistique ni collections fantômes.
  if (!state.catalog.length) {
    return {
      title: 'Bibliothèque Marvel',
      label: 'Bibliothèque',
      html: `
        ${pageHeading({
          kicker: 'Bibliothèque Marvel',
          title: 'Choisissez votre <em>porte d’entrée.</em>',
          lede: "Le catalogue est actuellement vide : aucune collection ne contient d'album."
        })}
        ${emptyState({
          iconName: 'LibraryBig',
          title: 'Le catalogue est vide',
          text: "Ajoutez un premier album depuis l'administration ou vérifiez le fichier assets/data/catalog.json pour faire vivre les collections.",
          actionHtml: `<a class="btn btn--primary" href="#/admin">${icon('Plus', 16)} Ouvrir l'administration</a>`
        })}`
    };
  }

  if (!categories.length) {
    return {
      title: 'Bibliothèque Marvel',
      label: 'Bibliothèque',
      html: `
        ${pageHeading({
          kicker: 'Bibliothèque Marvel',
          title: 'Choisissez votre <em>porte d’entrée.</em>',
          lede: "Aucune catégorie n'est encore définie."
        })}
        ${emptyState({
          iconName: 'LibraryBig',
          title: 'Bibliothèque vide',
          text: 'Les catégories éditoriales sont décrites dans assets/data/categories.json.'
        })}`
    };
  }

  const featured = categories.find((category) => category.featured) || categories[0];
  const others = categories.filter((category) => category.id !== featured.id);
  const featuredSummary = getCategorySummary(state, featured);
  const featuredCategory = getCategory(state, featured.id) || featured;
  const fan = pickFanComics(state, featuredCategory);

  return {
    title: 'Bibliothèque Marvel',
    label: 'Bibliothèque',
    html: `
      ${pageHeading({
        kicker: 'Bibliothèque Marvel',
        title: 'Choisissez votre <em>porte d’entrée.</em>',
        lede: "Sept collections éditoriales pour parcourir l'univers Marvel : commencez par le grand dessein de Jonathan Hickman, puis explorez Fatalis, les Illuminati, le Multivers et les grandes sagas.",
        aside: `
          <div class="library-count">
            <strong>${state.catalog.length}</strong>
            <span>albums référencés</span>
            <small>${categories.length} collections</small>
          </div>`
      })}

      <section class="library-feature reveal" style="--i:1;${categoryStyle(featuredCategory)}" aria-labelledby="featured-title">
        <div class="library-feature__content">
          <p class="kicker"><span class="kicker__dot" aria-hidden="true"></span>${escapeHtml(featured.number)} · Collection signature</p>
          <h2 class="library-feature__title" id="featured-title">${escapeHtml(featured.name).replace('Hickman', '<em>Hickman</em>')}</h2>
          <p class="library-feature__tagline">${escapeHtml(featured.tagline)}</p>
          <p class="library-feature__desc">${escapeHtml(featured.description)}</p>
          <div class="library-feature__stats">
            <div><strong>${featuredSummary.count}</strong><span>albums</span></div>
            <div><strong>${featuredSummary.read}/${featuredSummary.pathTotal}</strong><span>récits lus</span></div>
            <div><strong>${featuredSummary.progress}%</strong><span>progression</span></div>
          </div>
          ${progressBar(featuredSummary.progress, { label: `Progression de la collection ${featured.name}`, tone: 'cat' })}
          <div class="library-feature__actions">
            <a class="btn btn--primary" href="#/bibliotheque/${encodeURIComponent(featured.id)}">
              Explorer la collection ${icon('ArrowRight', 16)}
            </a>
          </div>
        </div>
        <a class="library-feature__art" href="#/bibliotheque/${encodeURIComponent(featured.id)}" aria-label="Explorer la collection ${escapeHtml(featured.name)}">
          ${coverFan(state, fan)}
          <span class="library-feature__glow" aria-hidden="true"></span>
        </a>
      </section>

      <div class="library-grid">
        ${others
          .map((category, index) => {
            const summary = getCategorySummary(state, category);
            return `
              <a class="library-card reveal" style="--i:${Math.min(index + 2, 9)};${categoryStyle(category)}" href="#/bibliotheque/${encodeURIComponent(category.id)}">
                <span class="library-card__ghost" aria-hidden="true">${escapeHtml(category.number)}</span>
                <div class="library-card__top">
                  <span class="library-card__num">${escapeHtml(category.number)}</span>
                  <span class="library-card__arrow" aria-hidden="true">${icon('ArrowUpRight', 18)}</span>
                </div>
                <div class="library-card__body">
                  <p class="library-card__tagline">${escapeHtml(category.tagline)}</p>
                  <h2 class="library-card__title">${escapeHtml(category.name)}</h2>
                  <p class="library-card__desc">${escapeHtml(clampText(category.description, 118))}</p>
                </div>
                <div class="library-card__footer">
                  <div class="library-card__meta">
                    <span>${summary.count} album${summary.count > 1 ? 's' : ''}</span>
                    <span>${summary.read}/${summary.pathTotal} lus</span>
                  </div>
                  ${progressBar(summary.progress, { label: `Progression de la collection ${category.name}`, tone: 'cat' })}
                </div>
              </a>`;
          })
          .join('')}
      </div>

      <p class="library-note reveal" style="--i:6">
        ${icon('Info', 14)}
        <span>Catalogue de démonstration Phase 1 : les libellés français, collections Panini et contenus des albums restent à vérifier.</span>
      </p>`
  };
}
