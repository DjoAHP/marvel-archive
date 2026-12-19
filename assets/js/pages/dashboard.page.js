import { getState } from '../core/store.js';
import {
  getStats,
  getNextReadings,
  getLastRead,
  getHickmanProgress,
  getSecretWarsProgress,
  getEraProgress,
  getPathPosition,
  getPathComics
} from '../data/catalog.service.js';
import { renderCover } from '../services/cover.service.js';
import {
  pageHeading,
  progressBar,
  progressRing,
  categoryTag,
  importanceBadge,
  emptyState
} from '../components/ui.js';
import { escapeHtml, icon, categoryStyle } from '../utils/dom.js';
import { formatDate, formatYear, clampText, pct } from '../utils/format.js';

/**
 * A. DASHBOARD — page d'accueil personnelle.
 * Toutes les valeurs proviennent du catalogue réel et des données
 * personnelles : aucun chiffre fictif si le catalogue est vide.
 */

function statCard({ label, value, iconName, note, tone }) {
  return `
    <div class="stat stat--${tone}">
      <div class="stat__head">
        <span class="stat__icon">${icon(iconName, 16)}</span>
        <span class="stat__label">${escapeHtml(label)}</span>
      </div>
      <strong class="stat__value">${escapeHtml(value)}</strong>
      <span class="stat__note">${escapeHtml(note)}</span>
    </div>`;
}

function goalMilestones(state) {
  const eras = getEraProgress(state).filter((era) => era.id !== 'era-after');
  return `
    <ol class="milestones" aria-label="Étapes clés jusqu'à Secret Wars">
      ${eras
        .map((era) => {
          const cls = era.done ? 'is-done' : era.started ? 'is-active' : '';
          return `<li class="milestone ${cls}">
            <span class="milestone__mark" aria-hidden="true">${era.done ? icon('Check', 11) : escapeHtml(era.index)}</span>
            <span class="milestone__body">
              <span class="milestone__label">${escapeHtml(era.label)}</span>
              <span class="milestone__meta">${era.total ? `${era.read} / ${era.total} lus` : 'Aucune étape'}</span>
            </span>
          </li>`;
        })
        .join('')}
    </ol>`;
}

function nextReadingBlock(state, nextInfo) {
  if (nextInfo.allDone) {
    return `
      <article class="next-card next-card--done reveal" style="--i:2">
        <div class="next-card__done-icon">${icon('Trophy', 30)}</div>
        <div class="next-card__body">
          <p class="kicker">Parcours accompli</p>
          <h2 class="next-card__title">Toutes les étapes sont lues.</h2>
          <p class="next-card__summary">Vous avez terminé le parcours principal. Explorez les albums associés ou les éditions alternatives pour prolonger la lecture.</p>
          <div class="next-card__actions">
            <a class="btn btn--primary btn--sm" href="#/collection">${icon('BookMarked', 15)} Ouvrir ma collection</a>
          </div>
        </div>
      </article>`;
  }

  if (!nextInfo.next) {
    return `
      <article class="next-card next-card--done reveal" style="--i:2">
        <div class="next-card__done-icon">${icon('Compass', 30)}</div>
        <div class="next-card__body">
          <p class="kicker">Parcours de lecture</p>
          <h2 class="next-card__title">Aucune étape dans le parcours.</h2>
          <p class="next-card__summary">Ajoutez des albums avec un ordre de lecture depuis l'administration, ou consultez la bibliothèque.</p>
          <div class="next-card__actions"><a class="btn btn--primary btn--sm" href="#/bibliotheque">Explorer la bibliothèque</a></div>
        </div>
      </article>`;
  }

  const comic = nextInfo.next;
  const stateNow = state;
  const status = stateNow.personal?.[comic.id]?.status || 'to_buy';
  const position = getPathPosition(stateNow, comic.id);
  const category =
    (comic.categories || [])
      .map((id) => stateNow.categories.find((item) => item.id === id))
      .find(Boolean) || null;

  const skipped = nextInfo.skippedBefore;
  const skippedNote = skipped
    ? `<p class="next-card__note">${icon('Info', 13)} <span>${skipped} étape${skipped > 1 ? 's' : ''} précédente${skipped > 1 ? 's' : ''} du parcours reste${skipped > 1 ? 'nt' : ''} non lue${skipped > 1 ? 's' : ''}. Vous pouvez y revenir à tout moment depuis <a href="#/parcours">Mon parcours</a>.</span></p>`
    : '';

  return `
    <article class="next-card reveal" style="--i:2;${categoryStyle(category)}" data-cat="${escapeHtml(category?.id || '')}">
      <a class="next-card__cover" href="#/comic/${encodeURIComponent(comic.id)}" aria-label="Voir la fiche de ${escapeHtml(comic.title_fr)}">
        ${renderCover(comic, stateNow, { size: 'card' })}
      </a>
      <div class="next-card__body">
        <div class="next-card__top">
          <p class="kicker">Prochaine lecture recommandée</p>
          <span class="step-chip">${position.position ? `Étape ${position.position} / ${position.total}` : 'Hors parcours'}</span>
        </div>
        <h2 class="next-card__title"><a href="#/comic/${encodeURIComponent(comic.id)}">${escapeHtml(comic.title_fr)}</a></h2>
        ${comic.title_original ? `<p class="next-card__sub">${escapeHtml(comic.title_original)}</p>` : ''}
        <div class="meta-row">
          ${categoryTag(category)}
          ${importanceBadge(comic.importance)}
          <span class="meta-text">${escapeHtml(formatYear(comic.original_year))}</span>
          ${(comic.author || []).length ? `<span class="meta-text">${escapeHtml(comic.author.join(', '))}</span>` : ''}
        </div>
        <p class="next-card__summary">${escapeHtml(clampText(comic.summary, 200))}</p>
        <div class="next-card__actions">
          <button type="button" class="btn btn--primary btn--sm" data-set-status="read" data-comic-id="${escapeHtml(comic.id)}">
            ${icon('CircleCheck', 15)} Marquer comme lu
          </button>
          ${
            status === 'to_buy'
              ? `<button type="button" class="btn btn--soft btn--sm" data-set-status="owned" data-comic-id="${escapeHtml(comic.id)}">
                  ${icon('Bookmark', 15)} Ajouter à ma collection
                </button>`
              : ''
          }
          <a class="btn btn--ghost btn--sm" href="#/comic/${encodeURIComponent(comic.id)}">Voir la fiche ${icon('ArrowRight', 14)}</a>
        </div>
        ${skippedNote}
      </div>
    </article>`;
}

export function render() {
  const state = getState();

  if (!state.catalog.length) {
    return {
      title: 'Tableau de bord',
      label: 'Accueil',
      html: `
        ${pageHeading({
          kicker: 'Tableau de bord',
          title: 'Votre bibliothèque, <em>chapitre par chapitre.</em>',
          lede: "Aucun album n'est encore référencé dans le catalogue."
        })}
        ${emptyState({
          iconName: 'LibraryBig',
          title: 'Le catalogue est vide',
          text: "Ajoutez un premier album depuis l'administration ou vérifiez le fichier assets/data/catalog.json. Aucune statistique fictive n'est affichée tant que le catalogue est vide.",
          actionHtml: `<a class="btn btn--primary" href="#/admin">${icon('Plus', 16)} Ouvrir l'administration</a>`
        })}`
    };
  }

  const stats = getStats(state);
  const nextInfo = getNextReadings(state, 4);
  const lastRead = getLastRead(state, 4);
  const hickman = getHickmanProgress(state);
  const sw = getSecretWarsProgress(state);
  const pathTotal = getPathComics(state).length;
  const user = state.user;

  const statsHtml = `
    <section class="stats-strip reveal" style="--i:1" aria-label="Statistiques de la collection">
      ${statCard({
        label: 'Albums référencés',
        value: String(stats.total),
        iconName: 'LibraryBig',
        note: `${pathTotal} étape${pathTotal > 1 ? 's' : ''} dans le parcours principal`,
        tone: 'neutral'
      })}
      ${statCard({
        label: 'Possédés',
        value: String(stats.owned),
        iconName: 'Bookmark',
        note: `${pct(stats.owned, stats.total)} % du catalogue`,
        tone: 'owned'
      })}
      ${statCard({
        label: 'Lus',
        value: String(stats.read),
        iconName: 'CircleCheck',
        note: `${pct(stats.read, stats.total)} % du catalogue`,
        tone: 'read'
      })}
      ${statCard({
        label: 'À acheter',
        value: String(stats.toBuy),
        iconName: 'ShoppingCart',
        note: stats.toBuy === 0 ? 'Collection complète' : 'Albums à ajouter à la collection',
        tone: 'tobuy'
      })}
    </section>`;

  const lastReadHtml = lastRead.length
    ? `<ul class="read-list">
        ${lastRead
          .map(({ comic, record }) => {
            const category =
              (comic.categories || [])
                .map((id) => state.categories.find((item) => item.id === id))
                .find(Boolean) || null;
            return `<li class="read-row" style="${categoryStyle(category)}">
              <a class="read-row__cover" href="#/comic/${encodeURIComponent(comic.id)}" aria-label="Voir ${escapeHtml(comic.title_fr)}">
                ${renderCover(comic, state, { size: 'thumb' })}
              </a>
              <div class="read-row__body">
                <a class="read-row__title" href="#/comic/${encodeURIComponent(comic.id)}">${escapeHtml(comic.title_fr)}</a>
                <p class="read-row__meta">
                  ${category ? categoryTag(category) : ''}
                  <span>${record.read_at ? `Lu le ${escapeHtml(formatDate(record.read_at))}` : 'Lu'}</span>
                </p>
              </div>
              <span class="read-row__check" aria-hidden="true">${icon('CircleCheck', 18)}</span>
            </li>`;
          })
          .join('')}
      </ul>`
    : emptyState({
        iconName: 'BookOpen',
        title: 'Aucune lecture enregistrée',
        text: 'Marquez un album comme lu pour le retrouver dans votre journal de lecture.'
      });

  const upcomingHtml = nextInfo.upcoming.length
    ? `<ol class="upcoming-list">
        ${nextInfo.upcoming
          .map((comic) => {
            const position = getPathPosition(state, comic.id);
            const category =
              (comic.categories || [])
                .map((id) => state.categories.find((item) => item.id === id))
                .find(Boolean) || null;
            return `<li class="upcoming-row" style="${categoryStyle(category)}">
              <a class="upcoming-row__cover" href="#/comic/${encodeURIComponent(comic.id)}" tabindex="-1" aria-hidden="true">
                ${renderCover(comic, state, { size: 'thumb' })}
              </a>
              <div class="upcoming-row__body">
                <span class="upcoming-row__step">${position.position ? `Étape ${position.position}` : 'Hors parcours'} · ${escapeHtml(formatYear(comic.original_year))}</span>
                <a class="upcoming-row__title" href="#/comic/${encodeURIComponent(comic.id)}">${escapeHtml(comic.title_fr)}</a>
                <span class="upcoming-row__meta">${category ? escapeHtml(category.short_name || category.name) : ''}</span>
              </div>
              <a class="icon-btn" href="#/comic/${encodeURIComponent(comic.id)}" aria-label="Voir la fiche de ${escapeHtml(comic.title_fr)}">${icon('ArrowRight', 16)}</a>
            </li>`;
          })
          .join('')}
      </ol>`
    : emptyState({
        iconName: nextInfo.allDone ? 'Trophy' : 'CheckCheck',
        title: nextInfo.allDone ? 'Parcours terminé' : 'Vous êtes à jour',
        text: nextInfo.allDone
          ? 'Toutes les étapes du parcours principal ont été lues.'
          : 'Aucune autre lecture en attente dans la suite immédiate du parcours.'
      });

  return {
    title: 'Tableau de bord',
    label: 'Accueil',
    html: `
      <header class="dash-hero reveal">
        <div class="dash-hero__main">
          <p class="kicker"><span class="kicker__dot" aria-hidden="true"></span>Tableau de bord · Archive personnelle</p>
          <h1 class="page-title">Votre bibliothèque,<br><em>chapitre par chapitre.</em></h1>
          <p class="page-lede">Suivez votre collection, avancez dans le parcours Jonathan Hickman et préparez votre arrivée jusqu'à Secret Wars.</p>
          <div class="dash-hero__actions">
            <a class="btn btn--primary" href="#/parcours">${icon('Route', 16)} Reprendre mon parcours</a>
            <a class="btn btn--ghost" href="#/collection">${icon('BookMarked', 16)} Voir ma collection</a>
          </div>
        </div>
        <aside class="dash-hero__aside" aria-label="Progression globale">
          ${progressRing(stats.progress, { size: 144, stroke: 9, label: 'du parcours lu', tone: 'accent' })}
          <div class="dash-hero__aside-meta">
            <strong>${stats.pathRead} / ${stats.pathTotal} étapes</strong>
            <span>${user?.isDemo ? 'Profil de démonstration' : 'Progression personnelle'}</span>
          </div>
        </aside>
      </header>

      ${statsHtml}

      <div class="dash-grid">
        <div class="dash-col dash-col--main">
          <section class="dash-section reveal" style="--i:2" aria-labelledby="resume-title">
            <div class="section-head">
              <div>
                <p class="kicker">Reprendre mon parcours</p>
                <h2 class="section-title" id="resume-title">Là où vous en étiez</h2>
              </div>
              <a class="link-arrow" href="#/parcours">Tout le parcours ${icon('ArrowRight', 14)}</a>
            </div>
            ${nextReadingBlock(state, nextInfo)}
          </section>

          <section class="panel reveal" style="--i:3" aria-labelledby="last-read-title">
            <div class="section-head">
              <div>
                <p class="kicker">Journal de lecture</p>
                <h2 class="section-title" id="last-read-title">Derniers albums lus</h2>
              </div>
              <a class="link-arrow" href="#/collection">Ma collection ${icon('ArrowRight', 14)}</a>
            </div>
            ${lastReadHtml}
          </section>
        </div>

        <div class="dash-col dash-col--side">
          <section class="panel reveal" style="--i:2" aria-labelledby="goals-title">
            <div class="section-head">
              <div>
                <p class="kicker">Objectifs de lecture</p>
                <h2 class="section-title" id="goals-title">Deux caps, un même élan</h2>
              </div>
            </div>

            <div class="goal">
              <div class="goal__head">
                <span class="goal__label">${icon('Sparkles', 15)} Parcours Jonathan Hickman</span>
                <strong class="goal__value">${hickman.read}/${hickman.total} <em>· ${hickman.progress}%</em></strong>
              </div>
              ${progressBar(hickman.progress, { label: 'Progression du parcours Jonathan Hickman', tone: 'hickman' })}
              <p class="goal__hint">Les récits de Hickman dans le parcours principal, hors éditions françaises alternatives.</p>
            </div>

            <div class="goal">
              <div class="goal__head">
                <span class="goal__label">${icon('Target', 15)} Cap vers Secret Wars</span>
                <strong class="goal__value">${sw.read}/${sw.total} <em>· ${sw.progress}%</em></strong>
              </div>
              ${progressBar(sw.progress, { label: 'Progression vers Secret Wars', tone: 'secret' })}
              ${sw.targetReached ? `<p class="goal__hint goal__hint--success">${icon('CircleCheck', 13)} Secret Wars est lu : cap atteint.</p>` : `<p class="goal__hint">${sw.remaining} étape${sw.remaining > 1 ? 's' : ''} avant d'atteindre Secret Wars.</p>`}
              ${goalMilestones(state)}
            </div>
          </section>

          <section class="panel reveal" style="--i:3" aria-labelledby="upcoming-title">
            <div class="section-head">
              <div>
                <p class="kicker">Dans la continuité</p>
                <h2 class="section-title" id="upcoming-title">Prochaines lectures</h2>
              </div>
            </div>
            ${upcomingHtml}
          </section>
        </div>
      </div>`
  };
}
