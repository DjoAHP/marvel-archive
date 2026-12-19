import { APP_CONFIG, FIREBASE_CONFIG } from '../config/app.config.js';
import { initials } from '../utils/format.js';
import {
  createFirebaseBackend,
  validateFirebaseConfig
} from './firebase.provider.js';

/**
 * Service d'authentification.
 *
 * - Firebase désactivé (`enabled: false`) : session locale de démonstration,
 *   strictement identique à la Phase 1. Aucune connexion distante n'est simulée.
 * - Firebase activé : Google via Firebase Authentication (popup, repli
 *   redirection), custom claim `admin` lu dans le jeton, états honnêtes.
 *
 * Aucune clé privée ici : uniquement la configuration Web publique.
 */

const DEMO_USER = Object.freeze({
  uid: 'demo-local',
  displayName: 'Lecteur de démonstration',
  email: null,
  initials: initials('Lecteur de démonstration'),
  isAdmin: APP_CONFIG.admin.demoUnlocked,
  provider: 'demo',
  isDemo: true,
  isGuest: false,
  pending: false
});

const GUEST_USER = Object.freeze({
  uid: 'guest',
  displayName: 'Invité',
  email: null,
  initials: initials('Invité'),
  isAdmin: false,
  provider: 'guest',
  isDemo: false,
  isGuest: true,
  pending: false
});

const REDIRECT_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
  'auth/cancelled-popup-request'
]);

const CANCELLED_CODES = new Set(['auth/popup-closed-by-user', 'auth/user-cancelled']);

/** Traduit les codes d'erreur Firebase Auth en messages français explicites. */
export function translateAuthError(error) {
  const code = error?.code || '';
  switch (code) {
    case 'auth/unauthorized-domain':
      return "Ce domaine n’est pas autorisé dans la console Firebase (Authentication → Settings → Authorized domains).";
    case 'auth/operation-not-allowed':
      return "Le fournisseur Google n’est pas activé dans Firebase Authentication.";
    case 'auth/network-request-failed':
      return 'Réseau indisponible : impossible de joindre Firebase pour le moment.';
    case 'auth/popup-blocked':
      return 'La fenêtre de connexion a été bloquée par le navigateur.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'La connexion par fenêtre popup n’est pas disponible dans cet environnement.';
    case 'auth/too-many-requests':
      return 'Trop de tentatives de connexion : réessayez dans quelques minutes.';
    case 'auth/popup-closed-by-user':
    case 'auth/user-cancelled':
    case 'auth/cancelled-popup-request':
      return 'Connexion annulée.';
    default:
      return `La connexion Google a échoué (${code || 'erreur inconnue'}).`;
  }
}

let backend = null;
let unsubscribeAuth = null;
let authGeneration = 0;
let currentUid = undefined; // undefined = jamais émis, null = déconnecté
const listeners = new Set();

function emitAuth(user) {
  for (const listener of [...listeners]) {
    try {
      listener(user);
    } catch (error) {
      console.error('[auth] Erreur dans un abonné', error);
    }
  }
}

async function buildAppUser(raw) {
  let isAdmin = false;
  try {
    isAdmin = Boolean(await backend.isAdmin(raw));
  } catch {
    isAdmin = false;
  }
  const displayName = (raw.displayName || '').trim() || (raw.email ? raw.email.split('@')[0] : 'Lecteur');
  return {
    uid: raw.uid,
    displayName,
    email: raw.email || null,
    initials: initials(displayName || raw.email || 'Lecteur'),
    isAdmin,
    provider: 'google',
    isDemo: false,
    isGuest: false,
    pending: false
  };
}

async function handleRawAuth(raw) {
  if (!raw) {
    authGeneration += 1;
    currentUid = null;
    emitAuth(null);
    return;
  }
  if (currentUid === raw.uid) return;
  const generation = ++authGeneration;
  const appUser = await buildAppUser(raw);
  if (generation !== authGeneration) return;
  currentUid = raw.uid;
  emitAuth(appUser);
}

export const authService = {
  /** Utilisateur initial synchrone (démo) ou invité en attente de `start()`. */
  init() {
    if (FIREBASE_CONFIG.enabled) {
      return { ...GUEST_USER };
    }
    return { ...DEMO_USER };
  },

  isDemo() {
    return !FIREBASE_CONFIG.enabled;
  },

  /** Abonnement aux changements d'identité (utilisateurs mappés ou null). */
  onChange(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /**
   * Démarre Firebase Auth. À appeler uniquement si `FIREBASE_CONFIG.enabled`.
   * @returns {Promise<{ok: boolean, skipped?: boolean, reason?: string, missing?: string[], error?: unknown}>}
   */
  async start() {
    if (!FIREBASE_CONFIG.enabled) {
      return { ok: true, skipped: true };
    }

    const validation = validateFirebaseConfig();
    if (!validation.ok) {
      return { ok: false, reason: 'config', missing: validation.missing };
    }

    try {
      // Nettoie une éventuelle initialisation précédente (tests, hot reload).
      if (typeof unsubscribeAuth === 'function') {
        try {
          unsubscribeAuth();
        } catch {
          /* ignore */
        }
      }
      unsubscribeAuth = null;
      backend = await createFirebaseBackend();
      await backend.init();
      currentUid = undefined;
      unsubscribeAuth = backend.onAuthChange((raw) => {
        handleRawAuth(raw).catch((error) => {
          console.warn('[auth] Impossible de construire la session utilisateur', error);
        });
      });

      let redirectError = null;
      let redirectUser = null;
      try {
        redirectUser = await backend.getRedirectResult();
      } catch (error) {
        redirectError = error;
      }
      // Filet de sécurité : si l'observateur n'a pas déjà émis l'utilisateur
      // issu de la redirection, on l'applique explicitement.
      if (redirectUser && currentUid !== redirectUser.uid) {
        await handleRawAuth(redirectUser);
      }
      if (redirectError) {
        return { ok: false, reason: 'auth', error: redirectError };
      }
      return { ok: true };
    } catch (error) {
      backend = null;
      currentUid = undefined;
      return { ok: false, reason: 'sdk', error };
    }
  },

  /**
   * Connexion Google : popup puis repli automatique vers la redirection.
   * @returns {Promise<{ok: boolean, redirecting?: boolean, cancelled?: boolean, message?: string, code?: string, reason?: string}>}
   */
  async signInWithGoogle() {
    if (!FIREBASE_CONFIG.enabled) {
      return {
        ok: false,
        reason: 'demo',
        message: "La connexion Google n'est pas disponible en mode démonstration local."
      };
    }
    if (!backend) {
      return {
        ok: false,
        reason: 'sdk',
        message: 'Le service de connexion Firebase est indisponible pour le moment.'
      };
    }

    try {
      await backend.signInWithGoogle();
      return { ok: true };
    } catch (error) {
      const code = error?.code || '';
      if (REDIRECT_FALLBACK_CODES.has(code)) {
        try {
          await backend.signInWithRedirect();
          return { ok: true, redirecting: true };
        } catch (redirectError) {
          const redirectCode = redirectError?.code || '';
          if (CANCELLED_CODES.has(redirectCode)) {
            return { ok: false, cancelled: true, message: 'Connexion annulée.' };
          }
          return {
            ok: false,
            code: redirectCode,
            message: translateAuthError(redirectError)
          };
        }
      }
      if (CANCELLED_CODES.has(code)) {
        return { ok: false, cancelled: true, message: 'Connexion annulée.' };
      }
      return { ok: false, code, message: translateAuthError(error) };
    }
  },

  /** Déconnexion — sans effet en mode démonstration local. */
  async signOut() {
    if (this.isDemo()) {
      return { ok: false, reason: 'demo' };
    }
    if (!backend) {
      return { ok: false, reason: 'sdk', message: 'Le service de connexion Firebase est indisponible.' };
    }
    try {
      await backend.signOut();
      return { ok: true };
    } catch (error) {
      return { ok: false, code: error?.code || '', message: translateAuthError(error) };
    }
  },

  getBackend() {
    return backend;
  }
};

/**
 * Guard d'administration : utilisé par le routeur ET par les règles Firestore.
 * En mode démo (Firebase désactivé), l'admin locale est autorisée et signalée.
 * En production, `user.isAdmin` provient du custom claim `admin === true`.
 */
export function canAccessAdmin(user) {
  if (!user) return false;
  if (user.isDemo) return Boolean(APP_CONFIG.admin.demoUnlocked && !FIREBASE_CONFIG.enabled);
  return user.isAdmin === true;
}
