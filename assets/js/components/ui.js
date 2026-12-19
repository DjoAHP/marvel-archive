import { escapeHtml, icon } from '../utils/dom.js';
import { getImportance, getDataStatus } from '../core/constants.js';

/** Petits composants d'interface partagés entre les pages. */

export function categoryTag(category) {
  if (!category) return '';
  return `<span class="cat-tag" style="--cat:${category.accent};--cat-2:${category.accent_secondary}"><span class="cat-tag__dot" aria-hidden="true"></span>${escapeHtml(category.short_name || category.name)}</span>`;
}

export function importanceBadge(level) {
  const meta = getImportance(level);
  const iconName = meta.value === 'essential' ? 'Sparkles' : meta.value === 'high' ? 'Star' : meta.value === 'medium' ? 'Bookmark' : 'Circle';
  return `<span class="importance-badge importance-badge--${meta.tone}">${icon(iconName, 12)}<span>${escapeHtml(meta.label)}</span></span>`;
}

export function dataStatusBadge(comic) {
  const meta = getDataStatus(comic?.data_status);
  return `<span class="data-badge data-badge--${meta.tone}">${icon('FlaskConical', 12)}<span>${escapeHtml(meta.label)}</span></span>`;
}

/**
 * Barre de progression accessible.
 * @param {number} value - pourcentage 0..100
 */
export function progressBar(value, { label = 'Progression', tone = 'accent', showValue = false } = {}) {
  const safe = Math.max(0, Math.min(100, Number(value) || 0));
  return `
    <div class="progress-block">
      <div class="progress-track progress-track--${tone}" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${safe}">
        <span class="progress-track__fill" style="width:${safe}%"></span>
      </div>
      ${showValue ? `<span class="progress-block__value">${safe}%</span>` : ''}
    </div>`;
}

/** Anneau de progression SVG (dashboard, en-têtes de catégorie). */
export function progressRing(percent, { size = 132, stroke = 8, label = '', tone = 'accent' } = {}) {
  const safe = Math.max(0, Math.min(100, Number(percent) || 0));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - safe / 100);
  const center = size / 2;

  return `
    <div class="progress-ring progress-ring--${tone}" style="--ring-size:${size}px">
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true" focusable="false">
        <circle class="progress-ring__bg" cx="${center}" cy="${center}" r="${radius}" fill="none" stroke-width="${stroke}"/>
        <circle class="progress-ring__value" cx="${center}" cy="${center}" r="${radius}" fill="none" stroke-width="${stroke}" stroke-linecap="round"
          stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
          transform="rotate(-90 ${center} ${center})"/>
      </svg>
      <div class="progress-ring__center">
        <strong>${safe}%</strong>
        ${label ? `<span>${escapeHtml(label)}</span>` : ''}
      </div>
    </div>`;
}

export function emptyState({ iconName = 'SearchX', title, text = '', actionHtml = '', tone = 'default' } = {}) {
  return `
    <div class="empty-state empty-state--${tone}">
      <span class="empty-state__icon">${icon(iconName, 26)}</span>
      <h3 class="empty-state__title">${escapeHtml(title)}</h3>
      ${text ? `<p class="empty-state__text">${escapeHtml(text)}</p>` : ''}
      ${actionHtml ? `<div class="empty-state__action">${actionHtml}</div>` : ''}
    </div>`;
}

export function pageHeading({ kicker, title, lede = '', aside = '', iconName = '' }) {
  return `
    <header class="page-head reveal">
      <div class="page-head__main">
        <p class="kicker">${iconName ? icon(iconName, 13) : '<span class="kicker__dot" aria-hidden="true"></span>'}${escapeHtml(kicker)}</p>
        <h1 class="page-title">${title}</h1>
        ${lede ? `<p class="page-lede">${escapeHtml(lede)}</p>` : ''}
      </div>
      ${aside ? `<div class="page-head__aside">${aside}</div>` : ''}
    </header>`;
}
