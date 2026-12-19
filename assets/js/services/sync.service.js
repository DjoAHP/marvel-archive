import { FIREBASE_CONFIG } from '../config/app.config.js';

/**
 * Service de synchronisation — états honnêtes.
 *
 * Règle absolue : ne jamais afficher une fausse synchronisation.
 * Chaque libellé/icône/détail correspond à un état réel du stockage
 * (démo locale, invité, chargement, Firestore synchronisé, hors-ligne, erreur).
 */

const RAW_STATES = {
  local: {
    mode: 'local',
    label: 'Stockage local',
    shortLabel: 'Local',
    icon: 'CloudOff',
    available: false,
    detail:
      "Firebase n'est pas configuré : vos statuts et modifications sont enregistrés uniquement dans ce navigateur."
  },
  'config-error': {
    mode: 'config-error',
    label: 'Configuration Firebase incomplète',
    shortLabel: 'Config',
    icon: 'CloudAlert',
    available: false,
    detail:
      'Renseignez la configuration Web dans assets/js/config/firebase.config.js, puis rechargez la page.'
  },
  initializing: {
    mode: 'initializing',
    label: 'Connexion au service…',
    shortLabel: 'Connexion',
    icon: 'RefreshCw',
    available: false,
    detail: 'Chargement de la session Firebase.'
  },
  'sdk-unavailable': {
    mode: 'sdk-unavailable',
    label: 'Synchronisation indisponible',
    shortLabel: 'Indisponible',
    icon: 'CloudOff',
    available: false,
    detail:
      'Impossible de charger Firebase hors-ligne. La progression reste stockée dans ce navigateur.'
  },
  guest: {
    mode: 'guest',
    label: 'Mode invité',
    shortLabel: 'Invité',
    icon: 'CloudOff',
    available: false,
    detail:
      'Stockage local — connectez-vous avec Google pour synchroniser votre progression.'
  },
  syncing: {
    mode: 'syncing',
    label: 'Synchronisation…',
    shortLabel: 'Synchro…',
    icon: 'RefreshCw',
    available: true,
    detail: 'Échange en cours avec Cloud Firestore.'
  },
  synced: {
    mode: 'synced',
    label: 'Synchronisé',
    shortLabel: 'Synchronisé',
    icon: 'CloudCheck',
    available: true,
    detail: 'Votre progression est synchronisée avec votre compte.'
  },
  offline: {
    mode: 'offline',
    label: 'Hors ligne — en attente',
    shortLabel: 'Hors ligne',
    icon: 'CloudOff',
    available: false,
    detail: 'Les modifications seront envoyées au retour du réseau.'
  },
  error: {
    mode: 'error',
    label: 'Synchronisation indisponible',
    shortLabel: 'Erreur',
    icon: 'CloudAlert',
    available: false,
    detail: 'La synchronisation a échoué. Vos modifications restent dans ce navigateur.'
  }
};

export const SYNC_STATES = Object.freeze(RAW_STATES);

/** Message lisible pour une erreur de synchronisation. */
export function formatSyncError(error) {
  const message = error?.message || (typeof error === 'string' ? error : '');
  return message
    ? `La synchronisation a échoué : ${message}`
    : 'La synchronisation a échoué. Réessayez lorsque la connexion revient.';
}

const DEFAULT_MODE = FIREBASE_CONFIG.enabled ? 'initializing' : 'local';

/**
 * Retourne une copie de l'état de synchronisation demandé.
 * Sans argument : « local » en mode démo, « initializing » si Firebase est activé.
 * @param {string} [mode]
 * @param {{ detail?: string, error?: unknown }} [options]
 */
export function getSyncState(mode = DEFAULT_MODE, { detail, error } = {}) {
  const base = SYNC_STATES[mode] || SYNC_STATES['config-error'];
  let finalDetail = base.detail;
  if (mode === 'error' && error) finalDetail = formatSyncError(error);
  else if (typeof detail === 'string' && detail.trim()) finalDetail = detail;
  return { ...base, detail: finalDetail };
}

/**
 * Dérive l'état d'un compte connecté à partir des métadonnées du dernier snapshot.
 * @param {{ online?: boolean, fromCache?: boolean, hasPendingWrites?: boolean, error?: unknown }} meta
 */
export function deriveConnectedSync({
  online = typeof navigator === 'undefined' ? true : navigator.onLine,
  fromCache = false,
  hasPendingWrites = false,
  error = null
} = {}) {
  if (error) return getSyncState('error', { error });
  if (online === false) return getSyncState('offline');
  if (hasPendingWrites || fromCache) return getSyncState('syncing');
  return getSyncState('synced');
}

/** Point d'entrée conservé pour compatibilité : plus aucune promesse factice. */
export function syncUnavailableReason() {
  return FIREBASE_CONFIG.enabled
    ? 'La synchronisation Firestore nécessite une session Firebase active.'
    : 'Firebase n’est pas configuré : stockage local uniquement.';
}
