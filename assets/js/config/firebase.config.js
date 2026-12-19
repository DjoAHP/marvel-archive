/**
 * Configuration Firebase — MARVEL ARCHIVE
 * ------------------------------------------------------------
 * Par défaut : `enabled: false`. L'application fonctionne alors en
 * mode démonstration locale (localStorage) et l'indique clairement.
 * Le catalogue reste consultable sans compte.
 *
 * Pour activer la Phase 3 (guide complet : docs/FIREBASE-SETUP.md) :
 *   1. Créer un projet Firebase (Authentication + Cloud Firestore).
 *   2. Activer le fournisseur Google dans Authentication.
 *   3. Coller la configuration Web publique du projet ci-dessous.
 *   4. Passer `enabled` à true puis recharger l'application.
 *   5. Déployer les règles fournies dans `firestore.rules`.
 *
 * IMPORTANT : une configuration Firebase Web (apiKey, appId, etc.)
 * n'est pas un secret serveur — elle est publique par nature.
 * La sécurité repose sur les règles Firestore et les règles
 * d'authentification, jamais sur une clé cachée dans le frontend.
 */
export const FIREBASE_CONFIG = {
  enabled: true,

   config: {
    apiKey: "AIzaSyAEEFBr0gWX3COHfNmgN16CpQfGshtU7YE",
    authDomain: "marvel-archive-233a3.firebaseapp.com",
    projectId: "marvel-archive-233a3",
    storageBucket: "marvel-archive-233a3.firebasestorage.app",
    messagingSenderId: "538391997385",
    appId: "1:538391997385:web:207844584d496b0e1b5618"
  },

  /**
   * Emails administrateurs (optionnel, défense en profondeur).
   * La source de vérité reste le custom claim `admin: true`
   * vérifié par les règles Firestore et par le guard de l'admin
   * (l'administration partagée arrive en Phase 4).
   */
  adminEmails: []
};
