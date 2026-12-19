/**
 * Store applicatif minimaliste (pas de framework, pas de dépendance).
 * Un état unique + des abonnés notifiés à chaque mutation.
 */

const state = {
  status: 'loading', // 'loading' | 'ready' | 'error'
  error: null,

  // Catalogue éditorial
  meta: {},
  baseComics: [],
  baseIds: [],
  overrides: { created: {}, updated: {}, deleted: [] },
  overrideMeta: {},
  catalog: [],
  categories: [],
  eras: [],

  // Données personnelles (séparées du catalogue)
  personal: {},
  personalSource: '',
  demoSeed: {},

  // Session et synchronisation
  user: null,
  sync: null,
  catalogSync: {
    status: 'idle', // 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'unavailable'
    fromCache: false,
    hasPendingWrites: false,
    hasSnapshot: false,
    error: null
  },

  // État d'interface persistant pendant la session
  ui: {
    collection: {
      q: '',
      status: 'all',
      category: 'all',
      sort: 'reading',
      view: 'grid'
    },
    parcours: {
      filter: 'all' // 'all' | 'unread' | 'read'
    },
    admin: {
      q: '',
      showHidden: false
    }
  }
};

const listeners = new Set();

export function getState() {
  return state;
}

/**
 * Met à jour l'état et notifie les abonnés.
 * @param {object} patch
 * @param {{ notify?: boolean }} options
 */
export function setState(patch, { notify = true } = {}) {
  Object.assign(state, patch);
  if (notify) emit();
}

/** Met à jour une section de l'état d'interface sans re-rendre la page par défaut. */
export function updateUi(section, patch, { notify = false } = {}) {
  state.ui[section] = { ...state.ui[section], ...patch };
  if (notify) emit();
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  for (const listener of [...listeners]) {
    try {
      listener(state);
    } catch (error) {
      console.error('[store] Erreur dans un abonné', error);
    }
  }
}
