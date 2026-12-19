import { getState, updateUi } from '../core/store.js';
import { getOverrideStats } from '../data/admin.repository.js';
import {
  saveSharedComic,
  deleteSharedComic,
  restoreSharedComic,
  resetSharedCatalog
} from '../core/actions.js';
import { openModal, closeModal } from '../services/modal.service.js';
import { renderCover } from '../services/cover.service.js';
import { retryCatalogSync } from '../services/catalog-sync.service.js';
import { deriveCatalogSync, translateCatalogError } from '../data/admin.remote.js';
import { openComicForm } from '../components/admin-form.js';
import {
  pageHeading,
  emptyState,
  dataStatusBadge
} from '../components/ui.js';
import {
  escapeHtml,
  escapeAttr,
  icon,
  categoryStyle,
  refreshIcons
} from '../utils/dom.js';
import { formatDate, formatYear, normalizeText } from '../utils/format.js';

/**
 * F. ADMINISTRATION PARTAGÉE — Phase 4 (Cloud Firestore).
 *
 * Écran réservé aux administrateurs disposant du custom claim `admin`.
 * Toutes les modifications sont des surcharges Firestore publiques ; le
 * catalogue JSON de base reste intact. L'état du bandeau est toujours dérivé
 * des métadonnées réelles du dernier snapshot (aucune fausse synchronisation).
 */

const RESET_CONFIRM_WORD = 'RÉINITIALISER';

function browserOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function sharedResultMessage(result) {
  const error = result?.error;
  if (!error) return result?.message || "L'opération a échoué. Réessayez.";
  if (error.code && error.code !== 'too-large') {
    return translateCatalogError(error);
  }
  return error.message || translateCatalogError(error);
}

function syncViewFor(state) {
  const catalogSync = state.catalogSync || {};
  if (catalogSync.status === 'unavailable') {
    return {
      status: 'unavailable',
      label: 'Service Firebase indisponible',
      detail:
        "Le catalogue JSON de base est affiché ; l'administration partagée nécessite Firebase."
    };
  }
  if (catalogSync.status === 'idle') {
    return {
      status: 'idle',
      label: 'Chargement des surcharges…',
      detail: "En attente de l'abonnement Firestore."
    };
  }
  return deriveCatalogSync({
    online: browserOnline(),
    fromCache: Boolean(catalogSync.fromCache),
    hasPendingWrites: Boolean(catalogSync.hasPendingWrites),
    error: catalogSync.error || null,
    hasSnapshot: Boolean(catalogSync.hasSnapshot)
  });
}

function syncIconName(status) {
  switch (status) {
    case 'error':
      return 'CloudAlert';
    case 'offline':
      return 'CloudOff';
    case 'syncing':
      return 'RefreshCw';
    case 'synced':
      return 'CloudCheck';
    case 'unavailable':
      return 'CloudOff';
    default:
      return 'Cloud';
  }
}

/* ------------------------------------------------------------------ */
/* Liste du catalogue partagé                                          */
/* ------------------------------------------------------------------ */

function comicMatchesQuery(comic, query) {
  const q = normalizeText(query);
  if (!q) return true;
  return normalizeText(
    [comic.title_fr, comic.title_original, comic.id, ...(comic.author || []), ...(comic.artist || [])].join(' ')
  ).includes(q);
}

function visibleComics(state, query) {
  const list = (state.catalog || []).filter((comic) => comicMatchesQuery(comic, query));
  const showHidden = Boolean(state.ui?.admin?.showHidden);
  if (!showHidden) return { list, hiddenCount: 0 };

  const deletedIds = new Set([
    ...(state.overrides?.deleted || []),
    ...Object.entries(state.overrideMeta || {})
      .filter(([, meta]) => meta?.kind === 'deleted')
      .map(([id]) => id)
  ]);
  const presentIds = new Set((state.catalog || []).map((comic) => comic.id));
  const hidden = (state.baseComics || [])
    .filter((comic) => deletedIds.has(comic.id) && !presentIds.has(comic.id))
    .map((comic) => ({ ...comic, _origin: 'base', _deletedOverride: true }))
    .filter((comic) => comicMatchesQuery(comic, query));

  return { list: [...list, ...hidden], hiddenCount: hidden.length };
}

function originBadgeMarkup(comic, meta) {
  if (meta?.kind === 'deleted' || comic._deletedOverride) {
    return '<span class="data-badge data-badge--warning">Masqué</span>';
  }
  if (meta?.kind === 'created' || comic._origin === 'local') {
    return '<span class="data-badge data-badge--info">Ajout partagé</span>';
  }
  if (meta?.kind === 'updated' || comic._edited) {
    return '<span class="data-badge data-badge--warning">Modifié</span>';
  }
  return '<span class="data-badge data-badge--muted">Catalogue JSON</span>';
}

function adminSharedListMarkup(state, query) {
  const { list } = visibleComics(state, query);
  const totalOverrides = Object.values(getOverrideStats(state.overrides)).reduce((sum, value) => sum + value, 0);

  if (!list.length) {
    const hasHiddenAvailable = (state.overrides?.deleted || []).length > 0;
    return emptyState({
      iconName: state.catalog.length ? 'SearchX' : 'LibraryBig',
      title: state.catalog.length ? 'Aucun album ne correspond à cette recherche' : 'Le catalogue est vide',
      text: state.catalog.length
        ? hasHiddenAvailable
          ? 'Modifiez votre recherche, affichez les albums masqués ou effacez-la pour retrouver tous les albums.'
          : 'Modifiez votre recherche ou effacez-la pour retrouver tous les albums.'
        : 'Ajoutez un premier album pour commencer à construire le catalogue partagé.',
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
              const meta = state.overrideMeta?.[comic.id] || null;
              const isHiddenRow = meta?.kind === 'deleted' || comic._deletedOverride;
              const categories = (comic.categories || [])
                .map((id) => state.categories.find((item) => item.id === id))
                .filter(Boolean);
              const inPath = comic.in_reading_path !== false && Number.isFinite(Number(comic.reading_order));
              const originBadge = originBadgeMarkup(comic, meta);
              const metaLine = meta
                ? `<span class="admin-origin__meta">par ${escapeHtml(meta.updated_by_name || meta.updated_by || 'Administrateur')} · ${escapeHtml(formatDate(meta.updated_at) || 'date inconnue')}</span>`
                : '';
              const actions = isHiddenRow
                ? `<button type="button" class="btn btn--soft btn--sm" data-admin-restore="${escapeAttr(comic.id)}" aria-label="Restaurer ${escapeAttr(comic.title_fr)}" title="Restaurer l’album pour tous les visiteurs">
                    ${icon('RotateCcw', 14)} Restaurer
                  </button>`
                : `<button type="button" class="icon-btn icon-btn--ghost" data-admin-edit="${escapeAttr(comic.id)}" aria-label="Modifier ${escapeAttr(comic.title_fr)}" title="Modifier">
                    ${icon('Pencil', 16)}
                  </button>
                  ${
                    meta?.kind === 'updated'
                      ? `<button type="button" class="icon-btn icon-btn--ghost" data-admin-restore="${escapeAttr(comic.id)}" aria-label="Restaurer l’original de ${escapeAttr(comic.title_fr)}" title="Restaurer l’original">
                          ${icon('RotateCcw', 16)}
                        </button>`
                      : ''
                  }
                  <button type="button" class="icon-btn icon-btn--ghost icon-btn--danger" data-admin-delete="${escapeAttr(comic.id)}" aria-label="Supprimer ${escapeAttr(comic.title_fr)}" title="Supprimer">
                    ${icon('Trash2', 16)}
                  </button>`;

              return `
                <tr${isHiddenRow ? ' class="admin-row--hidden"' : ''}>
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
                  <td data-label="Origine">
                    <div class="admin-origin">
                      <span class="admin-origin__badges">${originBadge}${dataStatusBadge(comic)}</span>
                      ${metaLine}
                    </div>
                  </td>
                  <td data-label="Actions">
                    <div class="admin-row-actions">${actions}</div>
                  </td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>
    <p class="admin-table__foot">${totalOverrides} surcharge${totalOverrides > 1 ? 's' : ''} partagée${totalOverrides > 1 ? 's' : ''} · ${list.length} ligne${list.length > 1 ? 's' : ''}</p>`;
}

/* ------------------------------------------------------------------ */
/* Modales de confirmation (suppression, restauration, reset renforcé) */
/* ------------------------------------------------------------------ */

function openSharedDeleteConfirm(comic, meta) {
  const state = getState();
  const isBase = state.baseIds.includes(comic.id);
  const text = !isBase
    ? `<strong>${escapeHtml(comic.title_fr)}</strong> sera définitivement retiré du catalogue partagé pour tous les visiteurs. Les statuts personnels des lecteurs ne sont pas modifiés.`
    : meta?.kind === 'updated'
      ? `<strong>${escapeHtml(comic.title_fr)}</strong> sera masqué pour tous les visiteurs ; la surcharge de modification est remplacée par une suppression réversible via les albums masqués.`
      : `<strong>${escapeHtml(comic.title_fr)}</strong> sera masqué pour tous les visiteurs. Le JSON de base reste intact ; la suppression est réversible via les albums masqués.`;

  openModal({
    size: 'sm',
    label: `Supprimer ${comic.title_fr}`,
    content: `
      <div class="confirm">
        <span class="confirm__icon confirm__icon--danger">${icon('Trash2', 22)}</span>
        <p class="kicker">Administration partagée</p>
        <h2 class="confirm__title">Supprimer cet album&nbsp;?</h2>
        <p class="confirm__text">${text}</p>
        <div class="confirm__error" id="confirm-delete-error" role="alert" tabindex="-1" hidden></div>
        <div class="confirm__actions">
          <button type="button" class="btn btn--ghost" data-modal-close>Annuler</button>
          <button type="button" class="btn btn--danger" id="confirm-delete-btn">${icon('Trash2', 15)} Supprimer</button>
        </div>
      </div>`,
    onMount(panel) {
      const button = panel.querySelector('#confirm-delete-btn');
      const errorBox = panel.querySelector('#confirm-delete-error');
      const originalHtml = button?.innerHTML || '';
      button?.addEventListener('click', async () => {
        if (button.disabled) return;
        if (errorBox) {
          errorBox.hidden = true;
          errorBox.textContent = '';
        }
        button.disabled = true;
        button.innerHTML = `${icon('RefreshCw', 15)} Suppression…`;
        refreshIcons(button);

        let result;
        try {
          result = await deleteSharedComic(comic.id);
        } catch (error) {
          result = { ok: false, error };
        }

        if (result?.ok) {
          closeModal('deleted');
          return;
        }
        button.disabled = false;
        button.innerHTML = originalHtml;
        refreshIcons(button);
        if (errorBox) {
          errorBox.textContent = sharedResultMessage(result);
          errorBox.hidden = false;
          errorBox.focus({ preventScroll: true });
        }
      });
    }
  });
}

function openSharedRestoreConfirm(comic, meta) {
  const isHidden = meta?.kind === 'deleted' || comic._deletedOverride;
  const text = isHidden
    ? `<strong>${escapeHtml(comic.title_fr)}</strong> réapparaîtra pour tous les visiteurs avec la fiche JSON d’origine.`
    : `<strong>${escapeHtml(comic.title_fr)}</strong> : la fiche JSON d’origine redeviendra la référence pour tous les visiteurs.`;

  openModal({
    size: 'sm',
    label: `Restaurer ${comic.title_fr}`,
    content: `
      <div class="confirm">
        <span class="confirm__icon confirm__icon--warning">${icon('RotateCcw', 22)}</span>
        <p class="kicker">Administration partagée</p>
        <h2 class="confirm__title">Restaurer cet album&nbsp;?</h2>
        <p class="confirm__text">${text}</p>
        <div class="confirm__error" id="confirm-restore-error" role="alert" tabindex="-1" hidden></div>
        <div class="confirm__actions">
          <button type="button" class="btn btn--ghost" data-modal-close>Annuler</button>
          <button type="button" class="btn btn--primary" id="confirm-restore-btn">${icon('RotateCcw', 15)} Restaurer</button>
        </div>
      </div>`,
    onMount(panel) {
      const button = panel.querySelector('#confirm-restore-btn');
      const errorBox = panel.querySelector('#confirm-restore-error');
      const originalHtml = button?.innerHTML || '';
      button?.addEventListener('click', async () => {
        if (button.disabled) return;
        if (errorBox) {
          errorBox.hidden = true;
          errorBox.textContent = '';
        }
        button.disabled = true;
        button.innerHTML = `${icon('RefreshCw', 15)} Restauration…`;
        refreshIcons(button);

        let result;
        try {
          result = await restoreSharedComic(comic.id);
        } catch (error) {
          result = { ok: false, error };
        }

        if (result?.ok) {
          closeModal('restored');
          return;
        }
        button.disabled = false;
        button.innerHTML = originalHtml;
        refreshIcons(button);
        if (errorBox) {
          errorBox.textContent = sharedResultMessage(result);
          errorBox.hidden = false;
          errorBox.focus({ preventScroll: true });
        }
      });
    }
  });
}

function openSharedResetConfirm() {
  const state = getState();
  const stats = getOverrideStats(state.overrides);
  const total = stats.created + stats.updated + stats.deleted;
  const subject = `${total} surcharge${total > 1 ? 's' : ''} partagée${total > 1 ? 's' : ''}`;
  const verb = total > 1 ? 'seront supprimées' : 'sera supprimée';

  openModal({
    size: 'sm',
    label: 'Réinitialiser toutes les surcharges partagées',
    content: `
      <div class="confirm reset-confirm">
        <span class="confirm__icon confirm__icon--warning">${icon('RotateCcw', 22)}</span>
        <p class="kicker">Administration partagée</p>
        <h2 class="confirm__title">Réinitialiser toutes les surcharges&nbsp;?</h2>
        <p class="confirm__text">${subject} ${verb} de Cloud Firestore. Tous les visiteurs reverront le catalogue JSON de base. Votre progression personnelle n'est pas affectée.</p>
        <label class="reset-confirm__field">
          <span class="form-label">Saisissez ${RESET_CONFIRM_WORD} pour confirmer</span>
          <input type="text" class="form-input reset-confirm__input" id="reset-confirm-input" placeholder="${RESET_CONFIRM_WORD}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="reset-confirm-hint">
          <span class="form-hint" id="reset-confirm-hint">Cette action supprime toutes les surcharges partagées pour tous les visiteurs.</span>
        </label>
        <div class="confirm__error reset-confirm__errors" id="reset-confirm-errors" role="alert" tabindex="-1" hidden></div>
        <div class="confirm__actions">
          <button type="button" class="btn btn--ghost" data-modal-close>Annuler</button>
          <button type="button" class="btn btn--danger" id="confirm-reset-btn" disabled>${icon('RotateCcw', 15)} Réinitialiser</button>
        </div>
      </div>`,
    onMount(panel) {
      const input = panel.querySelector('#reset-confirm-input');
      const button = panel.querySelector('#confirm-reset-btn');
      const errorBox = panel.querySelector('#reset-confirm-errors');
      const originalHtml = button?.innerHTML || '';
      let busy = false;

      const isValid = () => input.value.trim().toUpperCase() === RESET_CONFIRM_WORD;
      const refreshButton = () => {
        if (!button) return;
        button.disabled = busy || !isValid();
      };

      input.addEventListener('input', refreshButton);

      button?.addEventListener('click', async () => {
        if (busy || !isValid()) return;
        busy = true;
        input.disabled = true;
        button.disabled = true;
        button.innerHTML = `${icon('RefreshCw', 15)} Réinitialisation…`;
        refreshIcons(button);
        if (errorBox) {
          errorBox.hidden = true;
          errorBox.textContent = '';
        }

        let result;
        try {
          result = await resetSharedCatalog();
        } catch (error) {
          result = { ok: false, error };
        }

        if (result?.ok) {
          closeModal('reset');
          return;
        }

        busy = false;
        input.disabled = false;
        button.innerHTML = originalHtml;
        refreshIcons(button);
        refreshButton();

        if (errorBox) {
          const detail = result?.error?.code
            ? translateCatalogError(result.error)
            : result?.error?.message || result?.message || '';
          let message;
          if (typeof result?.remaining === 'number' && result.remaining > 0) {
            message = `Réinitialisation interrompue : ${result.remaining} surcharge${result.remaining > 1 ? 's restent présentes' : ' reste présente'} (dernier état connu). Réessayez.${detail ? ` Détail : ${detail}` : ''}`;
          } else {
            message = detail || 'La réinitialisation a échoué. Réessayez.';
          }
          errorBox.textContent = message;
          errorBox.hidden = false;
          errorBox.focus({ preventScroll: true });
        }
      });
    }
  });
}

/* ------------------------------------------------------------------ */
/* Rendu de la page                                                    */
/* ------------------------------------------------------------------ */

export function render() {
  const state = getState();
  const user = state.user || {};
  const stats = getOverrideStats(state.overrides);
  const totalOverrides = stats.created + stats.updated + stats.deleted;
  const hasOverrides = totalOverrides > 0;
  const online = browserOnline();
  const showHidden = Boolean(state.ui?.admin?.showHidden);
  const query = state.ui?.admin?.q || '';
  const syncView = syncViewFor(state);
  const resetTitle = !online
    ? 'Connexion requise pour réinitialiser les surcharges partagées.'
    : !hasOverrides
      ? 'Aucune surcharge partagée à réinitialiser.'
      : 'Supprimer toutes les surcharges partagées (confirmation renforcée).';

  return {
    title: 'Administration partagée',
    label: 'Administration',
    html: `
      <div class="admin-view admin-view--shared">
        ${pageHeading({
          kicker: 'Administration partagée · Firestore',
          title: 'Gérer le <em>catalogue partagé.</em>',
          lede: 'Ajoutez, modifiez, masquez ou restaurez des albums publiés pour tous les visiteurs via Cloud Firestore. Le JSON de base reste intact.',
          aside: `<button type="button" class="btn btn--primary" data-admin-add>${icon('Plus', 16)} Ajouter un album</button>`
        })}

        <div class="admin-banner admin-banner--shared reveal" style="--i:1">
          <span class="admin-banner__icon">${icon('Database', 20)}</span>
          <div class="admin-banner__body">
            <strong>Administration partagée — Cloud Firestore</strong>
            <p>Chaque modification est publiée pour tous les visiteurs. Le catalogue JSON de base reste intact : les surcharges sont fusionnées à l’affichage.</p>
            <p class="admin-banner__identity">Vous : <strong>${escapeHtml(user.displayName || 'Administrateur')}</strong>${user.email ? ` (${escapeHtml(user.email)})` : ''}</p>
          </div>
          <div class="admin-sync" data-sync-status="${escapeAttr(syncView.status)}">
            <span class="admin-sync__badge">${icon(syncIconName(syncView.status), 14)} ${escapeHtml(syncView.label)}</span>
            <span class="admin-sync__detail">${escapeHtml(syncView.detail || '')}</span>
            ${
              syncView.status === 'error' || syncView.status === 'unavailable'
                ? `<button type="button" class="btn btn--soft btn--sm" data-admin-retry>${icon('RefreshCw', 14)} Réessayer</button>`
                : ''
            }
          </div>
          <button type="button" class="btn btn--soft btn--sm" data-admin-reset ${hasOverrides && online ? '' : 'disabled'} title="${escapeAttr(resetTitle)}">
            ${icon('RotateCcw', 14)} Réinitialiser les surcharges
          </button>
        </div>

        <section class="admin-stats reveal" style="--i:2" aria-label="État du catalogue partagé">
          <div class="admin-stat"><span class="kicker">Catalogue actuel</span><strong>${state.catalog.length}</strong><small>dont ${state.baseComics.length} dans le JSON de base</small></div>
          <div class="admin-stat"><span class="kicker">Ajouts partagés</span><strong>${stats.created}</strong><small>albums créés dans Firestore</small></div>
          <div class="admin-stat"><span class="kicker">Fiches modifiées</span><strong>${stats.updated}</strong><small>surcharges de fiches de base</small></div>
          <div class="admin-stat"><span class="kicker">Albums masqués</span><strong>${stats.deleted}</strong><small>tombstones réversibles</small></div>
        </section>

        <section class="panel admin-panel reveal" style="--i:3" aria-labelledby="admin-list-title">
          <div class="admin-toolbar">
            <div>
              <p class="kicker">Catalogue éditorial</p>
              <h2 class="section-title" id="admin-list-title">Tous les albums</h2>
            </div>
            <div class="admin-toolbar__controls">
              ${
                stats.deleted > 0
                  ? `<button type="button" class="btn btn--ghost btn--sm admin-hidden-toggle" data-admin-toggle-hidden aria-pressed="${showHidden ? 'true' : 'false'}">
                      ${icon(showHidden ? 'EyeOff' : 'Eye', 14)}
                      ${showHidden ? `Masquer les albums masqués (${stats.deleted})` : `Afficher les albums masqués (${stats.deleted})`}
                    </button>`
                  : ''
              }
              <label class="search-field admin-toolbar__search">
                <span class="search-field__icon">${icon('Search', 16)}</span>
                <span class="sr-only">Rechercher un album dans l'administration partagée</span>
                <input type="search" id="admin-search" placeholder="Rechercher par titre, auteur, identifiant…" value="${escapeAttr(query)}" autocomplete="off" spellcheck="false">
              </label>
            </div>
          </div>
          <div id="admin-list">${adminSharedListMarkup(state, query)}</div>
        </section>
      </div>`,
    onMount(root) {
      const view = root.querySelector('.admin-view--shared');
      const listEl = root.querySelector('#admin-list');
      const searchInput = root.querySelector('#admin-search');
      if (!view || !listEl) return;

      const rerenderList = () => {
        listEl.innerHTML = adminSharedListMarkup(getState(), getState().ui?.admin?.q || '');
        refreshIcons(listEl);
      };

      searchInput?.addEventListener('input', () => {
        updateUi('admin', { q: searchInput.value });
        rerenderList();
      });

      view.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        if (target.closest('[data-admin-add]')) {
          openComicForm({ comic: null, mode: 'shared', onSave: saveSharedComic });
          return;
        }

        const toggleBtn = target.closest('[data-admin-toggle-hidden]');
        if (toggleBtn) {
          const stateNow = getState();
          const next = !stateNow.ui?.admin?.showHidden;
          updateUi('admin', { showHidden: next });
          rerenderList();
          const stats = getOverrideStats(getState().overrides);
          toggleBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
          toggleBtn.innerHTML = `${icon(next ? 'EyeOff' : 'Eye', 14)} ${
            next ? `Masquer les albums masqués (${stats.deleted})` : `Afficher les albums masqués (${stats.deleted})`
          }`;
          refreshIcons(toggleBtn);
          return;
        }

        if (target.closest('[data-admin-retry]')) {
          retryCatalogSync();
          return;
        }

        const resetBtn = target.closest('[data-admin-reset]');
        if (resetBtn) {
          if (!resetBtn.disabled) openSharedResetConfirm();
          return;
        }

        const editBtn = target.closest('[data-admin-edit]');
        if (editBtn) {
          const comic = getState().catalog.find((item) => item.id === editBtn.dataset.adminEdit);
          if (comic) {
            openComicForm({ comic, mode: 'shared', onSave: saveSharedComic });
          }
          return;
        }

        const deleteBtn = target.closest('[data-admin-delete]');
        if (deleteBtn) {
          const stateNow = getState();
          const comic = stateNow.catalog.find((item) => item.id === deleteBtn.dataset.adminDelete);
          if (comic) openSharedDeleteConfirm(comic, stateNow.overrideMeta?.[comic.id] || null);
          return;
        }

        const restoreBtn = target.closest('[data-admin-restore]');
        if (restoreBtn) {
          const stateNow = getState();
          const id = restoreBtn.dataset.adminRestore;
          const comic =
            stateNow.catalog.find((item) => item.id === id) ||
            stateNow.baseComics.find((item) => item.id === id);
          if (comic) openSharedRestoreConfirm(comic, stateNow.overrideMeta?.[id] || null);
        }
      });
    }
  };
}
