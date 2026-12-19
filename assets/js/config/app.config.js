import { FIREBASE_CONFIG } from './firebase.config.js';

/**
 * Configuration centrale de l'application.
 * Aucun système de build : ces fichiers sont servis tels quels.
 */
export const APP_CONFIG = {
  name: 'MARVEL ARCHIVE',
  version: '0.3.0',
  phase: 3,

  /**
   * Tant que Firebase n'est pas configuré (`enabled: false`), l'app tourne
   * en mode démo local, sans aucune fausse synchronisation.
   */
  demoMode: !FIREBASE_CONFIG.enabled,

  admin: {
    /** En mode démo, l'administration est locale et clairement signalée. */
    demoUnlocked: true
  },

  data: {
    catalog: './assets/data/catalog.json',
    categories: './assets/data/categories.json',
    readingPath: './assets/data/reading-path.json',
    demoProfile: './assets/data/demo-profile.json'
  },

  storage: {
    prefix: 'marvel_archive_v1',
    adminOverrides: 'admin_overrides',
    personal: 'personal',
    ui: 'ui'
  },

  pwa: {
    enabled: true,
    serviceWorker: './service-worker.js'
  },

  search: {
    maxResults: 8
  },

  cover: {
    /** Largeur maximale (px) d'une couverture uploadée avant stockage local. */
    maxUploadWidth: 640,
    maxUploadBytes: 900 * 1024
  }
};

export { FIREBASE_CONFIG };
