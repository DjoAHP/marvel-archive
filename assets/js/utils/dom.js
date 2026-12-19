/**
 * Utilitaires DOM et templating léger.
 * Tout contenu dynamique passe par escapeHtml() avant injection dans le DOM.
 */

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function escapeAttr(value) {
  return escapeHtml(value);
}

export function qs(selector, root = document) {
  return root.querySelector(selector);
}

export function qsa(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

/**
 * Retourne un placeholder Lucide. Les icônes sont remplacées par
 * refreshIcons() après chaque rendu.
 */
export function icon(name, size = 18, extraClass = '') {
  const cls = ['icon', extraClass].filter(Boolean).join(' ');
  return `<i data-lucide="${escapeAttr(name)}" class="${cls}" width="${size}" height="${size}" aria-hidden="true"></i>`;
}

/** Remplace tous les <i data-lucide> présents dans root. */
export function refreshIcons(root = document) {
  if (!window.lucide || typeof window.lucide.createIcons !== 'function') return;
  window.lucide.createIcons({
    root,
    attrs: {
      'stroke-width': 1.75,
      'aria-hidden': 'true'
    }
  });
}

export function debounce(fn, delay = 200) {
  let timer = null;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), delay);
  };
}

/** Attributs HTML à partir d'un objet (les valeur null/false sont ignorées). */
export function attrs(map = {}) {
  return Object.entries(map)
    .filter(([, v]) => v !== false && v !== null && v !== undefined)
    .map(([k, v]) => (v === true ? k : `${k}="${escapeAttr(v)}"`))
    .join(' ');
}

/** Style inline pour les variables de catégorie. */
export function categoryStyle(category) {
  if (!category) return '';
  return `--cat:${category.accent};--cat-2:${category.accent_secondary};--cat-deep:${category.deep};`;
}

/** Construit une liste d'options <option> à partir d'un tableau [{value,label}]. */
export function options(list, selected) {
  return list
    .map(
      (item) =>
        `<option value="${escapeAttr(item.value)}"${String(item.value) === String(selected) ? ' selected' : ''}>${escapeHtml(item.label)}</option>`
    )
    .join('');
}
