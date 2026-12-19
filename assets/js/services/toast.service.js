import { icon, refreshIcons, escapeHtml } from '../utils/dom.js';

/**
 * Notifications éphémères (toasts).
 * Accessibles via aria-live="polite" (conteneur #toast-root).
 */

const ICONS = {
  success: 'CircleCheck',
  info: 'Info',
  warning: 'TriangleAlert',
  error: 'CircleX'
};

const MAX_TOASTS = 3;

export function toast(message, { type = 'success', duration = 3600 } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  while (root.children.length >= MAX_TOASTS) {
    root.firstElementChild?.remove();
  }

  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `
    <span class="toast__icon">${icon(ICONS[type] || 'Info', 17)}</span>
    <span class="toast__message">${escapeHtml(message)}</span>
    <button type="button" class="toast__close" aria-label="Fermer la notification">${icon('X', 14)}</button>
  `;
  root.appendChild(el);
  refreshIcons(el);

  let closed = false;
  const remove = () => {
    if (closed) return;
    closed = true;
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 200);
  };

  el.querySelector('.toast__close')?.addEventListener('click', remove);
  window.setTimeout(remove, duration);
}
