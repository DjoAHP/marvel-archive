import { STATUS, STATUS_ORDER } from '../core/constants.js';
import { escapeAttr, escapeHtml, icon } from '../utils/dom.js';

/**
 * Contrôles de statut personnel réutilisables.
 * Le changement est intercepté globalement (délégation d'événements dans app.js).
 */

/** Menu déroulant stylé (cartes, listes, parcours). */
export function statusSelect(comic, status) {
  const safeStatus = STATUS[status] ? status : 'to_buy';
  return `
    <label class="status-control status-control--${safeStatus}">
      <span class="status-control__icon">${icon(STATUS[safeStatus].icon, 14)}</span>
      <span class="sr-only">Statut de « ${escapeHtml(comic.title_fr)} »</span>
      <select class="status-select" data-status-select="${escapeAttr(comic.id)}" aria-label="Statut de lecture : ${escapeAttr(comic.title_fr)}">
        ${STATUS_ORDER.map(
          (value) =>
            `<option value="${value}"${value === safeStatus ? ' selected' : ''}>${escapeHtml(STATUS[value].label)}</option>`
        ).join('')}
      </select>
      <span class="status-control__chevron" aria-hidden="true">${icon('ChevronDown', 13)}</span>
    </label>`;
}

/** Pastille de statut en lecture seule (résultats de recherche, aperçus). */
export function statusPill(status) {
  const meta = STATUS[status] || STATUS.to_buy;
  return `<span class="status-pill status-pill--${meta.value}">${icon(meta.icon, 12)}<span>${escapeHtml(meta.label)}</span></span>`;
}

/** Contrôle segmenté (fiche comic) : trois boutons explicites. */
export function statusSegmented(comicId, status) {
  const safeStatus = STATUS[status] ? status : 'to_buy';
  return `
    <div class="status-segmented" role="group" aria-label="Modifier le statut de lecture">
      ${STATUS_ORDER.map((value) => {
        const meta = STATUS[value];
        const active = value === safeStatus;
        return `<button type="button" class="status-seg status-seg--${value}${active ? ' is-active' : ''}" data-set-status="${value}" data-comic-id="${escapeAttr(comicId)}" aria-pressed="${active}">
          ${icon(meta.icon, 15)}
          <span>${escapeHtml(meta.label)}</span>
        </button>`;
      }).join('')}
    </div>`;
}
