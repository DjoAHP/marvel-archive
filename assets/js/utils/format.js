/** Utilitaires de formatage (dates, nombres, textes) — locale française. */

export function formatDate(iso, opts = {}) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...opts
  }).format(date);
}

export function formatYear(year) {
  return Number.isFinite(Number(year)) && Number(year) > 0 ? String(year) : 'Année à vérifier';
}

export function pct(part, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count > 1 ? plural : singular}`;
}

export function clampText(text, max = 160) {
  const value = String(text ?? '').trim();
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1).trimEnd()}…`;
}

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Retourne les initiales d'un nom (max 2 lettres). */
export function initials(name = '') {
  const parts = String(name)
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'MA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** Position lisible dans le parcours : « Étape 12 sur 35 ». */
export function formatStep(position, total) {
  if (!position || !total) return 'Hors parcours principal';
  return `Étape ${position} sur ${total}`;
}
