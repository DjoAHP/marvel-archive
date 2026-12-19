import { APP_CONFIG, FIREBASE_CONFIG } from '../config/app.config.js';
import { escapeHtml, escapeAttr, icon, refreshIcons } from '../utils/dom.js';
import { initials } from '../utils/format.js';
import { getSecretWarsProgress } from '../data/catalog.service.js';
import { canAccessAdmin } from '../services/auth.service.js';

/**
 * Coquille applicative : sidebar desktop, topbar, navigation mobile.
 * Le contenu des pages est rendu séparément dans #page-root.
 */

export const NAV_ITEMS = [
  { key: 'dashboard', label: 'Accueil', path: '/', icon: 'House', group: 'personal' },
  { key: 'parcours', label: 'Mon parcours', path: '/parcours', icon: 'Route', group: 'personal' },
  { key: 'collection', label: 'Ma collection', path: '/collection', icon: 'BookMarked', group: 'personal' },
  { key: 'library', label: 'Bibliothèque', path: '/bibliotheque', icon: 'LibraryBig', group: 'explore' },
  { key: 'admin', label: 'Administration', path: '/admin', icon: 'Settings2', group: 'manage', adminOnly: true }
];

const MOBILE_NAV_KEYS = ['dashboard', 'parcours', 'library', 'collection'];

/** Sous-texte court et honnête du bloc de synchronisation (sidebar). */
function sidebarSyncNote(sync) {
  switch (sync?.mode) {
    case 'local':
      return 'Sans synchronisation';
    case 'guest':
      return 'Stockage local invité';
    case 'initializing':
      return 'Connexion au service…';
    case 'sdk-unavailable':
      return 'Hors ligne temporaire';
    case 'config-error':
      return 'Configuration requise';
    case 'syncing':
      return 'Échange en cours…';
    case 'synced':
      return 'Compte synchronisé';
    case 'offline':
      return 'En attente de réseau';
    case 'error':
      return 'Erreur de synchronisation';
    default:
      return 'Sans synchronisation';
  }
}

const BRAND_LOGO = './assets/images/brand/marvel-logo.png';
const BRAND_LOGO_WIDTH = 1023;
const BRAND_LOGO_HEIGHT = 476;

function brandLogo(className) {
  return `<img class="${className}" src="${BRAND_LOGO}" alt="" width="${BRAND_LOGO_WIDTH}" height="${BRAND_LOGO_HEIGHT}" decoding="async" />`;
}

function navLink(item, activeNav) {
  const isActive = activeNav === item.key;
  return `
    <a class="nav-link${isActive ? ' is-active' : ''}" href="#${item.path}"${isActive ? ' aria-current="page"' : ''}>
      <span class="nav-link__icon">${icon(item.icon, 18)}</span>
      <span class="nav-link__label">${escapeHtml(item.label)}</span>
      ${isActive ? '<span class="nav-link__indicator" aria-hidden="true"></span>' : ''}
    </a>`;
}

export function renderSidebar(state, activeNav) {
  const root = document.getElementById('sidebar');
  if (!root) return;

  const isAdmin = canAccessAdmin(state.user);
  // En mode Firebase activé, l'administration partagée arrive en Phase 4 :
  // aucune entrée de navigation n'est exposée, même avec le custom claim admin.
  const adminEnabled = isAdmin && !FIREBASE_CONFIG.enabled;
  const personal = NAV_ITEMS.filter((item) => item.group === 'personal');
  const explore = NAV_ITEMS.filter((item) => item.group === 'explore');
  const manage = NAV_ITEMS.filter((item) => item.group === 'manage' && adminEnabled);
  const sync = state.sync || {
    mode: 'local',
    label: 'Stockage local',
    icon: 'CloudOff',
    detail: ''
  };

  const sw = getSecretWarsProgress(state);
  const progressCard =
    sw.total > 0
      ? `
      <div class="sidebar-progress" aria-label="Progression vers Secret Wars">
        <div class="sidebar-progress__head">
          <span class="kicker">Objectif de lecture</span>
          <span class="sidebar-progress__pct">${sw.progress}%</span>
        </div>
        <p class="sidebar-progress__title">Cap vers <em>Secret Wars</em></p>
        <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="${sw.total}" aria-valuenow="${sw.read}" aria-label="Étapes lues jusqu'à Secret Wars">
          <span class="progress-track__fill" style="width:${sw.progress}%"></span>
        </div>
        <p class="sidebar-progress__meta">${sw.read} / ${sw.total} étapes${sw.targetReached ? ' · atteint' : ''}</p>
      </div>`
      : '';

  root.innerHTML = `
    <div class="sidebar__inner">
      <a class="brand" href="#/" aria-label="MARVEL ARCHIVE — Accueil">
        <span class="brand__logo">${brandLogo('brand__logo-img')}</span>
        <span class="brand__text">
          <span class="brand__eyebrow">Bibliothèque</span>
          <span class="brand__word">Archive<span class="brand__dot">.</span></span>
        </span>
      </a>

      <nav class="nav" aria-label="Navigation principale">
        <div class="nav__group">
          <p class="nav__label">Espace personnel</p>
          ${personal.map((item) => navLink(item, activeNav)).join('')}
        </div>
        <div class="nav__group">
          <p class="nav__label">Explorer</p>
          ${explore.map((item) => navLink(item, activeNav)).join('')}
        </div>
        ${
          manage.length
            ? `<div class="nav__group">
                <p class="nav__label">Gestion</p>
                ${manage.map((item) => navLink(item, activeNav)).join('')}
              </div>`
            : ''
        }
      </nav>

      <div class="sidebar__bottom">
        ${progressCard}
        <div class="sidebar__status" title="${escapeAttr(sync.detail || '')}">
          <span class="sidebar__status-icon">${icon(sync.icon || 'CloudOff', 15)}</span>
          <span class="sidebar__status-text">
            <strong>${escapeHtml(sync.label || 'Stockage local')}</strong>
            <small>${escapeHtml(sidebarSyncNote(sync))}</small>
          </span>
        </div>
        <p class="sidebar__version">v${escapeHtml(APP_CONFIG.version)} · Phase ${escapeHtml(APP_CONFIG.phase)} · ${APP_CONFIG.demoMode ? 'Démo' : 'Firebase'}</p>
      </div>
    </div>`;

  refreshIcons(root);
}

export function renderTopbar(state, pageMeta = {}) {
  const root = document.getElementById('topbar');
  if (!root) return;

  const user = state.user || { displayName: 'Invité', initials: 'MA' };
  const label = pageMeta.label || 'Accueil';
  const sync = state.sync || { icon: 'CloudOff', shortLabel: 'Local', detail: '' };

  root.innerHTML = `
    <div class="topbar__left">
      <a class="topbar__brand" href="#/" aria-label="MARVEL ARCHIVE — Accueil">
        ${brandLogo('topbar__brand-logo')}
        <span class="topbar__brand-text">Archive<span class="brand__dot">.</span></span>
      </a>
      <div class="topbar__context" aria-label="Fil d'Ariane">
        <span class="topbar__root">MARVEL ARCHIVE</span>
        <span class="topbar__sep" aria-hidden="true">/</span>
        <span class="topbar__page">${escapeHtml(label)}</span>
      </div>
    </div>

    <div class="topbar__right">
      <button type="button" class="search-trigger" data-action="open-search" aria-label="Ouvrir la recherche globale">
        <span class="search-trigger__icon">${icon('Search', 17)}</span>
        <span class="search-trigger__text">Rechercher un album, un auteur…</span>
        <kbd class="search-trigger__kbd">/</kbd>
      </button>

      <button type="button" class="sync-chip" data-action="open-profile" title="${escapeAttr(sync.detail)}" aria-label="${escapeAttr(`${sync.label} — voir les détails`)}">
        <span class="sync-chip__dot" aria-hidden="true"></span>
        ${icon(sync.icon, 14)}
        <span class="sync-chip__text">${escapeHtml(sync.label)}</span>
      </button>

      <button type="button" class="profile-chip" data-action="open-profile" aria-label="Ouvrir le profil et les informations de session">
        <span class="avatar" aria-hidden="true">${escapeHtml(user.initials || initials(user.displayName))}</span>
        <span class="profile-chip__text">
          <strong>${escapeHtml(user.displayName)}</strong>
          <small>${user.isDemo ? 'Session locale' : user.isGuest ? 'Mode invité' : 'Compte Google'}</small>
        </span>
        <span class="profile-chip__chevron" aria-hidden="true">${icon('ChevronDown', 14)}</span>
      </button>
    </div>`;

  refreshIcons(root);
}

export function renderMobileNav(state, activeNav) {
  const root = document.getElementById('mobile-nav');
  if (!root) return;

  const items = MOBILE_NAV_KEYS.map((key) => NAV_ITEMS.find((item) => item.key === key)).filter(Boolean);

  root.innerHTML = items
    .map((item) => {
      const isActive = activeNav === item.key;
      return `
        <a class="mobile-nav__item${isActive ? ' is-active' : ''}" href="#${item.path}"${isActive ? ' aria-current="page"' : ''}>
          ${icon(item.icon, 20)}
          <span>${escapeHtml(item.label)}</span>
        </a>`;
    })
    .join('');

  refreshIcons(root);
}

export function renderChrome(state, activeNav, pageMeta) {
  renderSidebar(state, activeNav);
  renderTopbar(state, pageMeta);
  renderMobileNav(state, activeNav);
  const footerNote = document.getElementById('app-footer-note');
  if (footerNote) {
    const syncLabel = state.sync?.label || 'Stockage local';
    footerNote.textContent = `v${APP_CONFIG.version} · Phase ${APP_CONFIG.phase} · ${syncLabel}`;
  }
}
