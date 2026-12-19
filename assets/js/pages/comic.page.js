import { getState } from '../core/store.js';
import {
  getComic,
  getStatus,
  getPersonalRecord,
  getPathPosition,
  getPathComics,
  getDuplicateRelations,
  getRelatedComics
} from '../data/catalog.service.js';
import { renderCover } from '../services/cover.service.js';
import { statusSegmented } from '../components/status-control.js';
import {
  categoryTag,
  importanceBadge,
  dataStatusBadge,
  emptyState
} from '../components/ui.js';
import { escapeHtml, icon, categoryStyle } from '../utils/dom.js';
import { formatDate, formatYear } from '../utils/format.js';
import { getEditionType, getImportance } from '../core/constants.js';

/**
 * E. FICHE COMIC — informations éditoriales complètes + actions personnelles.
 * La fiche distingue clairement :
 *   - les données éditoriales (catalogue JSON / overrides admin) ;
 *   - les données personnelles (statut, dates) ;
 *   - les données de démonstration non vérifiées.
 */

function relationCard(relation, state) {
  const category =
    (relation.categories || [])
      .map((id) => state.categories.find((item) => item.id === id))
      .find(Boolean) || null;
  const isFrench = relation.edition_type === 'french_edition';
  return `
    <a class="relation-card" href="#/comic/${encodeURIComponent(relation.id)}" style="${categoryStyle(category)}">
      <span class="relation-card__cover">${renderCover(relation, state, { size: 'thumb' })}</span>
      <span class="relation-card__body">
        <span class="relation-card__tags">
          <span class="row-flag${isFrench ? '' : ' row-flag--muted'}">${escapeHtml(getEditionType(relation.edition_type))}</span>
          ${dataStatusBadge(relation)}
        </span>
        <strong class="relation-card__title">${escapeHtml(relation.title_fr)}</strong>
        <span class="relation-card__hint">${
          isFrench
            ? 'Édition française susceptible de compiler ce récit — contenu exact à vérifier.'
            : 'Récit original compilé par cette édition alternative.'
        }</span>
      </span>
      <span class="relation-card__arrow" aria-hidden="true">${icon('ArrowUpRight', 16)}</span>
    </a>`;
}

function relatedCard(comic, state) {
  const category =
    (comic.categories || [])
      .map((id) => state.categories.find((item) => item.id === id))
      .find(Boolean) || null;
  return `
    <a class="related-card" href="#/comic/${encodeURIComponent(comic.id)}" style="${categoryStyle(category)}">
      <span class="related-card__cover">${renderCover(comic, state, { size: 'thumb' })}</span>
      <span class="related-card__body">
        <span class="related-card__meta">${category ? escapeHtml(category.short_name) : ''} · ${escapeHtml(formatYear(comic.original_year))}</span>
        <strong class="related-card__title">${escapeHtml(comic.title_fr)}</strong>
        <span class="related-card__sub">${escapeHtml(comic.title_original || '')}</span>
      </span>
    </a>`;
}

export function render({ params }) {
  const state = getState();
  const comic = getComic(state, params.id);

  if (!comic) {
    return {
      title: 'Album introuvable',
      label: 'Fiche album',
      html: `
        <div class="detail-top">
          <a class="back-link" href="#/collection">${icon('ArrowLeft', 15)} Retour à ma collection</a>
        </div>
        ${emptyState({
          iconName: 'BookX',
          title: 'Cet album n’existe pas dans le catalogue',
          text: "Il a peut-être été supprimé ou l'identifiant est incorrect.",
          actionHtml: `<a class="btn btn--primary" href="#/collection">${icon('BookMarked', 16)} Ouvrir ma collection</a>`
        })}`
    };
  }

  const categories = (comic.categories || [])
    .map((id) => state.categories.find((item) => item.id === id))
    .filter(Boolean);
  const primaryCategory = categories[0] || null;
  const status = getStatus(state, comic.id);
  const record = getPersonalRecord(state, comic.id);
  const position = getPathPosition(state, comic.id);
  const path = getPathComics(state);
  const pathIndex = path.findIndex((item) => item.id === comic.id);
  const previous = pathIndex > 0 ? path[pathIndex - 1] : null;
  const next = pathIndex >= 0 && pathIndex < path.length - 1 ? path[pathIndex + 1] : null;

  const relations = getDuplicateRelations(state, comic);
  const relationIds = new Set(relations.map((item) => item.id));
  const related = getRelatedComics(state, comic, 8)
    .filter((item) => !relationIds.has(item.id))
    .slice(0, 4);

  const authors = (comic.author || []).length ? comic.author.join(', ') : 'À vérifier';
  const artists = (comic.artist || []).length ? comic.artist.join(', ') : 'À vérifier';
  const issues = Array.isArray(comic.issues) ? comic.issues : [];
  const isFrenchEdition = comic.edition_type === 'french_edition';
  const hasEpisodeCount =
    comic.episode_count !== null &&
    comic.episode_count !== undefined &&
    Number.isFinite(Number(comic.episode_count));
  const importance = getImportance(comic.importance);

  const statusNotice =
    comic.data_status === 'demo'
      ? `<div class="notice notice--warning detail-notice">
          ${icon('FlaskConical', 16)}
          <p><strong>Fiche de démonstration (Phase 1).</strong> Les informations éditoriales — titre français, collection Panini, année, épisodes — ne sont pas encore vérifiées. Elles seront remplacées par des références contrôlées en Phase 2.</p>
        </div>`
      : comic.data_status === 'local'
        ? `<div class="notice notice--info detail-notice">
            ${icon('HardDrive', 16)}
            <p><strong>Album ajouté localement.</strong> Cette fiche est enregistrée dans ce navigateur uniquement (Phase 1, sans synchronisation).</p>
          </div>`
        : comic.data_status === 'shared'
          ? `<div class="notice notice--info detail-notice">
              ${icon('CloudUpload', 16)}
              <p><strong>Album ajouté par un administrateur.</strong> Cette fiche est publiée via Firestore pour tous les visiteurs ; le catalogue JSON de base reste intact.</p>
            </div>`
          : '';

  const buyBlock =
    status === 'to_buy'
      ? `<button type="button" class="btn btn--primary btn--block" data-set-status="owned" data-comic-id="${escapeHtml(comic.id)}">
          ${icon('ShoppingBag', 16)} Acheter
        </button>
        <p class="detail-actions-card__hint">Le bouton « Acheter » marque l'album comme acheté et l'ajoute à votre collection (statut Possédé).</p>`
      : status === 'owned'
        ? `<button type="button" class="btn btn--soft btn--block" data-set-status="read" data-comic-id="${escapeHtml(comic.id)}">
            ${icon('CircleCheck', 16)} Marquer comme lu
          </button>
          <p class="detail-actions-card__hint">${record.owned_at ? `Dans votre collection depuis le ${escapeHtml(formatDate(record.owned_at))}.` : 'Album dans votre collection.'}</p>`
        : `<div class="detail-read-state">${icon('CircleCheck', 18)}<span>Album lu${record.read_at ? ` le ${escapeHtml(formatDate(record.read_at))}` : ''}</span></div>
           <p class="detail-actions-card__hint">Un album lu est automatiquement compté comme possédé.</p>`;

  return {
    title: comic.title_fr,
    label: primaryCategory ? `Bibliothèque · ${primaryCategory.name}` : 'Fiche album',
    html: `
      <div class="detail-top reveal">
        <nav class="breadcrumb" aria-label="Fil d’Ariane">
          <a href="#/bibliotheque">Bibliothèque</a>${icon('ChevronRight', 12)}
          ${
            primaryCategory
              ? `<a href="#/bibliotheque/${encodeURIComponent(primaryCategory.id)}">${escapeHtml(primaryCategory.name)}</a>${icon('ChevronRight', 12)}`
              : ''
          }
          <span>${escapeHtml(comic.title_fr)}</span>
        </nav>
        <a class="back-link" href="#/collection">${icon('ArrowLeft', 15)} Ma collection</a>
      </div>

      <article class="detail-grid" style="${categoryStyle(primaryCategory)}" data-cat="${escapeHtml(primaryCategory?.id || '')}">
        <aside class="detail-side">
          <div class="detail-cover reveal">
            ${renderCover(comic, state, { size: 'hero' })}
            ${isFrenchEdition ? `<span class="detail-cover__flag">${icon('Layers', 12)} Édition alternative</span>` : ''}
          </div>

          <div class="detail-status-card reveal" style="--i:1">
            <p class="kicker">Votre statut</p>
            ${statusSegmented(comic.id, status)}
            <div class="detail-cta">${buyBlock}</div>
          </div>

          <div class="detail-path-card reveal" style="--i:2">
            <p class="kicker">Dans le parcours</p>
            ${
              position.position
                ? `<p class="detail-path-card__value"><strong>Étape ${position.position}</strong> sur ${position.total}</p>
                   <p class="detail-path-card__meta">Repère de lecture : ${escapeHtml(String(comic.reading_order))}${state.eras?.find((era) => era.id === comic.era) ? ` · ${escapeHtml(state.eras.find((era) => era.id === comic.era).label)}` : ''}</p>`
                : `<p class="detail-path-card__value">Hors parcours principal</p>
                   <p class="detail-path-card__meta">Édition alternative non comptée dans la progression.</p>`
            }
            <a class="link-arrow" href="#/parcours">Voir la chronologie ${icon('ArrowRight', 14)}</a>
          </div>
        </aside>

        <div class="detail-main">
          <header class="detail-head reveal" style="--i:1">
            <div class="meta-row">
              ${categories.map((category) => categoryTag(category)).join('')}
              ${importanceBadge(comic.importance)}
              ${dataStatusBadge(comic)}
            </div>
            <h1 class="detail-title">${escapeHtml(comic.title_fr)}</h1>
            ${comic.title_original ? `<p class="detail-original">${escapeHtml(comic.title_original)}</p>` : ''}
            <p class="detail-byline">
              <span><strong>Scénario</strong> ${escapeHtml(authors)}</span>
              <span class="detail-byline__sep" aria-hidden="true">·</span>
              <span><strong>Dessin</strong> ${escapeHtml(artists)}</span>
            </p>
          </header>

          ${statusNotice}

          <section class="detail-section reveal" style="--i:2">
            <h2 class="detail-section__title">Le récit <span class="detail-section__tag">Sans spoiler</span></h2>
            <p class="detail-summary">${escapeHtml(comic.summary || 'Résumé à compléter.')}</p>
          </section>

          <section class="detail-impact reveal" style="--i:3">
            <span class="detail-impact__icon">${icon('Sparkles', 18)}</span>
            <div>
              <h2 class="detail-section__title">Importance dans l'univers Marvel</h2>
              <p class="detail-impact__text">${escapeHtml(comic.impact || 'Impact éditorial à compléter.')}</p>
              <p class="detail-impact__scale">
                ${icon('Flag', 13)} Niveau d'importance : <strong>${escapeHtml(importance.label)}</strong>
              </p>
            </div>
          </section>

          <section class="detail-section reveal" style="--i:4">
            <h2 class="detail-section__title">Informations éditoriales</h2>
            <dl class="meta-grid">
              <div><dt>Année originale</dt><dd>${escapeHtml(formatYear(comic.original_year))}</dd></div>
              <div><dt>Scénariste${(comic.author || []).length > 1 ? 's' : ''}</dt><dd>${escapeHtml(authors)}</dd></div>
              <div><dt>Dessinateur${(comic.artist || []).length > 1 ? 's' : ''}</dt><dd>${escapeHtml(artists)}</dd></div>
              <div><dt>Éditeur français</dt><dd>${escapeHtml(comic.publisher_fr || 'À vérifier')}</dd></div>
              <div><dt>Collection Panini</dt><dd>${escapeHtml(comic.french_collection || 'À vérifier')}</dd></div>
              <div><dt>Type d'édition</dt><dd>${escapeHtml(getEditionType(comic.edition_type))}</dd></div>
              <div><dt>Épisodes inclus</dt><dd>${hasEpisodeCount ? `${escapeHtml(String(comic.episode_count))} épisode${Number(comic.episode_count) > 1 ? 's' : ''}` : 'À vérifier'}</dd></div>
              <div><dt>Position dans le parcours</dt><dd>${position.position ? `Étape ${position.position} / ${position.total} · repère ${escapeHtml(String(comic.reading_order))}` : 'Hors parcours principal'}</dd></div>
            </dl>
          </section>

          <section class="detail-section reveal" style="--i:5">
            <h2 class="detail-section__title">Références des épisodes originaux</h2>
            ${
              issues.length
                ? `<ul class="issue-list">${issues
                    .map(
                      (issue, index) => `<li class="issue-item"><span class="issue-item__num">${String(index + 1).padStart(2, '0')}</span><span>${escapeHtml(issue)}</span></li>`
                    )
                    .join('')}</ul>`
                : `<p class="detail-placeholder">${icon('Info', 15)} Références des épisodes à vérifier avant publication.</p>`
            }
          </section>

          <section class="detail-section reveal" style="--i:6">
            <h2 class="detail-section__title">Doublons de contenu & éditions alternatives</h2>
            ${
              relations.length
                ? `<div class="relation-list">${relations.map((relation) => relationCard(relation, state)).join('')}</div>
                   <p class="detail-hint">${icon('Info', 13)} Ces entrées partagent le même contenu éditorial sous une autre forme (édition française ou compilation). Le parcours principal ne compte qu'une seule version pour éviter les doublons.</p>`
                : `<p class="detail-placeholder">${icon('CircleCheck', 15)} Aucun doublon de contenu signalé dans le catalogue.</p>`
            }
          </section>

          ${
            comic.notes
              ? `<section class="detail-section reveal" style="--i:7">
                  <h2 class="detail-section__title">Notes éditoriales</h2>
                  <p class="detail-note">${escapeHtml(comic.notes)}</p>
                </section>`
              : ''
          }

          ${
            related.length
              ? `<section class="detail-section reveal" style="--i:8">
                  <div class="section-head">
                    <h2 class="detail-section__title">Albums associés</h2>
                    <a class="link-arrow" href="#/bibliotheque/${encodeURIComponent(primaryCategory?.id || '')}">La collection ${icon('ArrowRight', 14)}</a>
                  </div>
                  <div class="related-grid">${related.map((item) => relatedCard(item, state)).join('')}</div>
                </section>`
              : ''
          }

          ${
            pathIndex >= 0
              ? `<nav class="detail-pager reveal" aria-label="Navigation dans le parcours de lecture">
                  ${
                    previous
                      ? `<a class="pager-link pager-link--prev" href="#/comic/${encodeURIComponent(previous.id)}">
                          <span class="pager-link__kicker">${icon('ArrowLeft', 13)} Étape précédente</span>
                          <strong>${escapeHtml(previous.title_fr)}</strong>
                        </a>`
                      : '<span class="pager-link pager-link--empty">Début du parcours</span>'
                  }
                  ${
                    next
                      ? `<a class="pager-link pager-link--next" href="#/comic/${encodeURIComponent(next.id)}">
                          <span class="pager-link__kicker">Étape suivante ${icon('ArrowRight', 13)}</span>
                          <strong>${escapeHtml(next.title_fr)}</strong>
                        </a>`
                      : '<span class="pager-link pager-link--empty">Fin du parcours</span>'
                  }
                </nav>`
              : ''
          }
        </div>
      </article>`
  };
}
