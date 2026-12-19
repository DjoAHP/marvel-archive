import { getState, updateUi } from '../core/store.js';
import { canAccessAdmin } from '../services/auth.service.js';
import { getOverrideStats } from '../data/admin.repository.js';
import {
  saveCatalogComic,
  deleteCatalogComic,
  resetCatalogOverrides
} from '../core/actions.js';
import { openModal, closeModal } from '../services/modal.service.js';
import { renderCover } from '../services/cover.service.js';
import { openComicForm } from '../components/admin-form.js';
import { render as renderSharedAdmin } from './admin-shared.page.js';
import { pageHeading, emptyState, dataStatusBadge } from '../components/ui.js';
import { escapeHtml, escapeAttr, icon, categoryStyle, refreshIcons } from '../utils/dom.js';
import { formatYear, normalizeText } from '../utils/format.js';
import { FIREBASE_CONFIG } from '../config/app.config.js';

/**
 * F. ADMINISTRATION — Phase 1 : administration locale de démonstration.
 *
 * Sécurité :
 *   - guard de route (app.js) + vérification de défense en profondeur ici ;
 *   - en mode Firebase (Phase 4), seul un utilisateur avec le custom claim
 *     `admin: true` pourra lire/écrire les overrides, via les règles Firestore.
 *
 * Les modifications sont stockées dans localStorage (overrides) et ne
 * touchent jamais le fichier JSON de base.
 */

export function renderAccessDenied() {
  return {
    title: 'Accès restreint',
    label: 'Administration',
    html: `
      <div class="access-denied reveal">
        <span class="access-denied__icon">${icon('Lock', 30)}</span>
        <p class="kicker">Administration</p>
        <h1 class="page-title">Accès <em>restreint.</em></h1>
        <p class="page-lede">Cette interface est réservée aux administrateurs autorisés. Vos droits ne permettent pas d'accéder à la gestion du catalogue.</p>
        <a class="btn btn--ghost" href="#/">${icon('House', 16)} Retour à l'accueil</a>
      </div>`
  };
}

function renderAdminChecking() {
  return {
    title: 'Administration',
    label: 'Administration',
    html: `
      <div class="state-view reveal" role="status">
        <span class="state-view__icon">${icon('ShieldCheck', 30)}</span>
        <p class="kicker">Administration</p>
        <h1 class="page-title">Vérification des <em>droits d’administration…</em></h1>
        <p class="page-lede">La session Firebase est en cours de chargement.</p>
      </div>`
  };
}

function renderFirebaseAccessDenied(user) {
  const isGuest = !user || user.isGuest || !user.uid || user.uid === 'guest';
  const message = isGuest
    ? 'Cette interface est réservée aux administrateurs. Connectez-vous avec un compte Google disposant du custom claim admin.'
    : 'Votre compte connecté ne dispose pas du droit d’administration (custom claim admin requis).';
  return {
    title: 'Accès restreint',
    label: 'Administration',
    html: `
      <div class="access-denied reveal">
        <span class="access-denied__icon">${icon('Lock', 30)}</span>
        <p class="kicker">Administration</p>
        <h1 class="page-title">Accès <em>restreint.</em></h1>
        <p class="page-lede">${escapeHtml(message)}</p>
        <a class="btn btn--ghost" href="#/">${icon('House', 16)} Retour à l'accueil</a>
      </div>`
  };
}

function openDeleteConfirm(comic) {
  const isLocal = comic._origin === 'local';
  openModal({
    size: 'sm',
    label: `Supprimer ${comic.title_fr}`,
    content: `
      <div class="confirm">
        <span class="confirm__icon confirm__icon--danger">${icon('Trash2', 22)}</span>
        <p class="kicker">Suppression</p>
        <h2 class="confirm__title">Supprimer cet album&nbsp;?</h2>
        <p class="confirm__text">
          <strong>${escapeHtml(comic.title_fr)}</strong> sera ${
            isLocal
              ? "définitivement retiré du catalogue local, ainsi que son statut personnel éventuel."
              : "masqué de votre catalogue local. Le fichier JSON d'origine n'est pas modifié : la suppression est réversible via « Réinitialiser les modifications »."
          }
        </p>
        <div class="confirm__actions">
          <button type="button" class="btn btn--ghost" data-modal-close>Annuler</button>
          <button type="button" class="btn btn--danger" id="confirm-delete-btn">${icon('Trash2', 15)} Supprimer</button>
        </div>
      </div>`,
    onMount(panel) {
      panel.querySelector('#confirm-delete-btn')?.addEventListener('click', () => {
        deleteCatalogComic(comic.id);
        closeModal('deleted');
      });
    }
  });
}

function openResetConfirm() {
  openModal({
    size: 'sm',
    label: 'Réinitialiser les modifications du catalogue',
    content: `
      <div class="confirm">
        <span class="confirm__icon confirm__icon--warning">${icon('RotateCcw', 22)}</span>
        <p class="kicker">Administration locale</p>
        <h2 class="confirm__title">Réinitialiser les modifications&nbsp;?</h2>
        <p class="confirm__text">Tous les ajouts, modifications et suppressions enregistrés localement seront effacés. Le catalogue JSON de base sera restauré tel quel. Votre progression personnelle n'est pas affectée.</p>
        <div class="confirm__actions">
          <button type="button" class="btn btn--ghost" data-modal-close>Annuler</button>
          <button type="button" class="btn btn--danger" id="confirm-reset-btn">${icon('RotateCcw', 15)} Réinitialiser</button>
        </div>
      </div>`,
    onMount(panel) {
      panel.querySelector('#confirm-reset-btn')?.addEventListener('click', () => {
        resetCatalogOverrides();
        closeModal('reset');
      });
    }
  });
}

/* ------------------------------------------------------------------ */
/* Liste du catalogue                                                  */
/* ------------------------------------------------------------------ */

function filteredComics(state, query) {
  const q = normalizeText(query);
  if (!q) return state.catalog;
  return state.catalog.filter((comic) =>
    normalizeText(
      [comic.title_fr, comic.title_original, comic.id, ...(comic.author || []), ...(comic.artist || [])].join(' ')
    ).includes(q)
  );
}

function adminListMarkup(state, query) {
  const list = filteredComics(state, query);

  if (!list.length) {
    return emptyState({
      iconName: state.catalog.length ? 'SearchX' : 'LibraryBig',
      title: state.catalog.length ? 'Aucun album ne correspond à cette recherche' : 'Le catalogue est vide',
      text: state.catalog.length
        ? 'Modifiez votre recherche ou effacez-la pour retrouver tous les albums.'
        : 'Ajoutez un premier album pour commencer à construire votre catalogue.',
      actionHtml: `<button type="button" class="btn btn--primary btn--sm" data-admin-add>${icon('Plus', 15)} Ajouter un album</button>`
    });
  }

  return `
    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead>
          <tr>
            <th scope="col">Album</th>
            <th scope="col">Collections</th>
            <th scope="col">Année</th>
            <th scope="col">Parcours</th>
            <th scope="col">Origine</th>
            <th scope="col" class="admin-table__actions-col">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map((comic) => {
              const categories = (comic.categories || [])
                .map((id) => state.categories.find((item) => item.id === id))
                .filter(Boolean);
              const originBadge =
                comic._origin === 'local'
                  ? '<span class="data-badge data-badge--info">Ajout local</span>'
                  : comic._edited
                    ? '<span class="data-badge data-badge--warning">Modifié</span>'
                    : '<span class="data-badge data-badge--muted">Catalogue JSON</span>';
              const inPath = comic.in_reading_path !== false && Number.isFinite(Number(comic.reading_order));
              return `
                <tr>
                  <td data-label="Album">
                    <div class="admin-book">
                      <span class="admin-book__cover">${renderCover(comic, state, { size: 'thumb' })}</span>
                      <div class="admin-book__text">
                        <strong>${escapeHtml(comic.title_fr)}</strong>
                        <span>${escapeHtml(comic.title_original || 'Titre original à vérifier')}</span>
                        <code>${escapeHtml(comic.id)}</code>
                      </div>
                    </div>
                  </td>
                  <td data-label="Collections">
                    <div class="admin-cats">
                      ${categories
                        .map(
                          (category) =>
                            `<span class="mini-cat" style="${categoryStyle(category)}"><span class="mini-cat__dot"></span>${escapeHtml(category.short_name)}</span>`
                        )
                        .join('')}
                    </div>
                  </td>
                  <td data-label="Année">${escapeHtml(formatYear(comic.original_year))}</td>
                  <td data-label="Parcours">${inPath ? `Repère ${escapeHtml(String(comic.reading_order))}` : '<span class="muted">Hors parcours</span>'}</td>
                  <td data-label="Origine"><div class="admin-origin">${originBadge}${dataStatusBadge(comic)}</div></td>
                  <td data-label="Actions">
                    <div class="admin-row-actions">
                      <button type="button" class="icon-btn icon-btn--ghost" data-admin-edit="${escapeAttr(comic.id)}" aria-label="Modifier ${escapeAttr(comic.title_fr)}" title="Modifier">
                        ${icon('Pencil', 16)}
                      </button>
                      <button type="button" class="icon-btn icon-btn--ghost icon-btn--danger" data-admin-delete="${escapeAttr(comic.id)}" aria-label="Supprimer ${escapeAttr(comic.title_fr)}" title="Supprimer">
                        ${icon('Trash2', 16)}
                      </button>
                    </div>
                  </td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Rendu de la page                                                    */
/* ------------------------------------------------------------------ */

export function render() {
  const state = getState();

  // Mode Firebase activé : vérification des droits puis administration partagée.
  if (FIREBASE_CONFIG.enabled) {
    if (state.sync?.mode === 'initializing' || state.user?.pending) {
      return renderAdminChecking();
    }
    if (!canAccessAdmin(state.user)) {
      return renderFirebaseAccessDenied(state.user);
    }
    return renderSharedAdmin();
  }

  if (!canAccessAdmin(state.user)) {
    return renderAccessDenied();
  }

  const overrideStats = getOverrideStats(state.overrides);
  const hasOverrides = overrideStats.created + overrideStats.updated + overrideStats.deleted > 0;
  const query = state.ui?.admin?.q || '';

  return {
    title: 'Administration',
    label: 'Administration',
    html: `
      <div class="admin-view">
      ${pageHeading({
        kicker: 'Administration · Accès privé',
        title: 'Gérer le <em>catalogue.</em>',
        lede: "Ajoutez des albums, ajustez les informations éditoriales, associez plusieurs collections et modifiez l'ordre de lecture. En Phase 1, toutes les opérations restent locales à ce navigateur.",
        aside: `<button type="button" class="btn btn--primary" data-admin-add>${icon('Plus', 16)} Ajouter un album</button>`
      })}

      <div class="admin-banner reveal" style="--i:1">
        <span class="admin-banner__icon">${icon('FlaskConical', 20)}</span>
        <div class="admin-banner__body">
          <strong>Mode démonstration local — Phase 1</strong>
          <p>Les ajouts, modifications et suppressions sont enregistrés uniquement dans ce navigateur (localStorage). Aucune donnée n'est publiée ni synchronisée. Le catalogue de base reste intact dans <code>assets/data/catalog.json</code>.</p>
        </div>
        <button type="button" class="btn btn--soft btn--sm" data-admin-reset ${hasOverrides ? '' : 'disabled'}>
          ${icon('RotateCcw', 14)} Réinitialiser les modifications
        </button>
      </div>

      <section class="admin-stats reveal" style="--i:2" aria-label="État du catalogue local">
        <div class="admin-stat"><span class="kicker">Catalogue actuel</span><strong>${state.catalog.length}</strong><small>dont ${state.baseComics.length} dans le JSON de base</small></div>
        <div class="admin-stat"><span class="kicker">Ajoutés localement</span><strong>${overrideStats.created}</strong><small>albums créés dans ce navigateur</small></div>
        <div class="admin-stat"><span class="kicker">Modifiés</span><strong>${overrideStats.updated}</strong><small>fiches du JSON de base éditées</small></div>
        <div class="admin-stat"><span class="kicker">Masqués / supprimés</span><strong>${overrideStats.deleted}</strong><small>albums retirés localement</small></div>
      </section>

      <section class="panel admin-panel reveal" style="--i:3" aria-labelledby="admin-list-title">
        <div class="admin-toolbar">
          <div>
            <p class="kicker">Catalogue éditorial</p>
            <h2 class="section-title" id="admin-list-title">Tous les albums</h2>
          </div>
          <label class="search-field admin-toolbar__search">
            <span class="search-field__icon">${icon('Search', 16)}</span>
            <span class="sr-only">Rechercher un album dans l'administration</span>
            <input type="search" id="admin-search" placeholder="Rechercher par titre, auteur, identifiant…" value="${escapeAttr(query)}" autocomplete="off" spellcheck="false">
          </label>
        </div>
        <div id="admin-list">${adminListMarkup(state, query)}</div>
      </section>
      </div>`,
    onMount(root) {
      // Écouteur attaché au conteneur recréé à chaque rendu (et non à #page-root,
      // qui persiste entre les pages) pour éviter d'empiler les écouteurs.
      const view = root.querySelector('.admin-view');
      const listEl = root.querySelector('#admin-list');
      const searchInput = root.querySelector('#admin-search');

      const openFormFor = (id) => {
        const stateNow = getState();
        const comic = id ? stateNow.catalog.find((item) => item.id === id) : null;
        openComicForm({
          comic: comic || null,
          mode: 'local',
          onSave: (payload) => saveCatalogComic(payload)
        });
      };

      searchInput.addEventListener('input', () => {
        const value = searchInput.value;
        updateUi('admin', { q: value });
        listEl.innerHTML = adminListMarkup(getState(), value);
        refreshIcons(listEl);
      });

      view.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        if (target.closest('[data-admin-add]')) {
          openFormFor(null);
          return;
        }

        const resetBtn = target.closest('[data-admin-reset]');
        if (resetBtn) {
          if (!resetBtn.disabled) openResetConfirm();
          return;
        }

        const editBtn = target.closest('[data-admin-edit]');
        if (editBtn) {
          openFormFor(editBtn.dataset.adminEdit);
          return;
        }

        const deleteBtn = target.closest('[data-admin-delete]');
        if (deleteBtn) {
          const comic = getState().catalog.find((item) => item.id === deleteBtn.dataset.adminDelete);
          if (comic) openDeleteConfirm(comic);
        }
      });
    }
  };
}
