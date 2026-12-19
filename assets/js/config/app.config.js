import { FIREBASE_CONFIG } from './firebase.config.js';

/**
 * Configuration centrale de l'application.
 * Aucun système de build : ces fichiers sont servis tels quels.
 */
export const APP_CONFIG = {
  name: 'MARVEL ARCHIVE',
  version: '0.4.0',
  phase: 4,

  /**
   * Tant que Firebase n'est pas configuré (`enabled: false`), l'app tourne
   * en mode démo local, sans aucune fausse synchronisation.
   */
  demoMode: !FIREBASE_CONFIG.enabled,

  admin: {
    /** En mode démo, l'administration est locale et clairement signalée. */
    demoUnlocked: true,
    /** Limite client d'un document de surcharge partagée (marge sous 1 Mio Firestore). */
    maxOverrideDocumentBytes: 900 * 1024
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
    maxUploadBytes: 900 * 1024,
    /** Limite de publication partagée (Firestore) : 420 Kio bruts par image. */
    maxUploadBytesRemote: 420 * 1024,
    /** Plafond de la data URL de couverture acceptée par les règles Firestore. */
    maxDataUrlChars: 600000
  }
};

export { FIREBASE_CONFIG };
