# Configuration Firebase — Guide pas à pas (Phase 3 & 4)

> **Statut vérifié au 19/12/2026**
>
> - La **Phase 3** (Firebase Authentication Google + synchronisation Firestore de la progression personnelle) est **implémentée et validée en réel** sur un projet Firebase : configuration Web renseignée dans `assets/js/config/firebase.config.js` (`enabled: true`), Google Auth activé, domaine `localhost` autorisé, Cloud Firestore créé, `firestore.rules` **publiées via la console**, connexion Google, écriture/lecture Firestore, persistance au rechargement, migration invité → compte avec fusion, hors-ligne, multi-appareils, déconnexion et effacement testés avec succès par l'utilisateur.
> - Le code reste couvert par les tests automatisés : **11 tests unitaires Node**, **14 suites E2E Phase 1** (mode démo forcé par interception) et **17 suites E2E Phase 3** avec un **backend Firebase simulé** (`tests/mock_firebase_backend.js`) — aucun réseau Firebase dans les tests automatisés.
> - **Limite restante** : les règles `firestore.rules` n'ont **pas été testées sur l'émulateur Firestore** (Java et Firebase CLI ne sont pas installés dans l'environnement de développement actuel) et il n'existe pas de suite E2E automatisée contre le projet réel.
> - Pour revenir au mode démonstration locale : passer `FIREBASE_CONFIG.enabled` à `false` dans `assets/js/config/firebase.config.js`.
> - **Site en ligne** : <https://marvel-archive-app.netlify.app>, déployé automatiquement par Netlify à chaque push sur `main` du dépôt <https://github.com/DjoAHP/marvel-archive>. **À faire** : ajouter `marvel-archive-app.netlify.app` dans *Authentication → Settings → Authorized domains* pour autoriser la connexion Google sur ce domaine (la validation réelle a été faite sur `localhost`).
>
> Ce guide décrit la procédure complète pour configurer un projet Firebase, déployer les règles et refaire la validation réelle.

---

## 1. Ce qui existe déjà dans le dépôt

| Fichier | Rôle |
|---|---|
| `assets/js/config/firebase.config.js` | Bloc de config Web + drapeau `enabled` (actuellement `true` sur le projet réel ; `false` = mode démo) + `adminEmails`. |
| `assets/js/services/firebase.provider.js` | Validation de config, import dynamique du SDK `11.6.0` depuis gstatic, création App/Auth/Firestore (cache persistant) et backend réel. |
| `assets/js/services/auth.service.js` | Démo locale (Firebase off) ou Firebase Auth : `onAuthStateChanged`, Google popup avec repli redirection, `signOut`, custom claim `admin`, erreurs traduites. |
| `assets/js/services/sync.service.js` | Fabrique d'états de synchronisation honnêtes (`local`, `config-error`, `initializing`, `sdk-unavailable`, `guest`, `syncing`, `synced`, `offline`, `error`). |
| `assets/js/services/session.service.js` | Cycle de vie de la session : restauration, cache local par uid, abonnement temps réel `onSnapshot`, migration, écritures optimistes, effacement, connectivité. |
| `assets/js/data/personal.merge.js` | Fusion pure album par album (`mergePersonal`) : `updated_at` le plus récent gagne, égalité → cloud. |
| `assets/js/data/personal.remote.js` | Cache local par compte (`personal:cache:<uid>`) et migration invité → cloud (`migrateGuestToCloud`, vide l'invité seulement après succès complet). |
| `firestore.rules` | Règles de sécurité : catalogue public, overrides admin par custom claim, données personnelles par propriétaire, validation des statuts et des dates `Timestamp`. **Publiées sur le projet réel via la console ; non testées sur émulateur.** |
| `firebase.json`, `firestore.indexes.json` | Déclaration Firestore (règles + index) et Hosting statique alternatif à Netlify. |
| `tests/mock_firebase_backend.js`, `tests/e2e_phase3.py` | Backend Firebase simulé + 17 suites E2E Phase 3 (aucun accès réseau Firebase). |

Comportement avec `enabled: true` **avant** de renseigner la config : l'application affiche « Configuration Firebase incomplète », reste en invité local, désactive le bouton de connexion et masque l'administration. Aucune fausse connexion.

---

## 2. Créer le projet Firebase (console)

1. Ouvrir la [console Firebase](https://console.firebase.google.com/) et créer un projet (ex. `marvel-archive`). Google Analytics est optionnel.
2. **Authentication** → *Commencer* → onglet **Sign-in method** → activer **Google** (choisir l'email de support) → Enregistrer.
3. **Firestore Database** → *Créer une base de données* → mode **production** → choisir une région proche (ex. `europe-west1`).
4. **Paramètres du projet** (roue crantée) → *Vos applications* → ajouter une application **Web** (`</>`), nommer par exemple `MARVEL ARCHIVE Web` (ne pas cocher Hosting pour l'instant).
5. Copier l'objet de configuration Web proposé (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).

> La configuration Web Firebase est **publique** par nature : elle identifie le projet, elle ne donne aucun droit. La sécurité vient des règles Firestore et des règles d'authentification. **Ne jamais** mettre de clé privée ou de compte de service dans le frontend.

6. **Authentication → Settings → Authorized domains** : vérifier que `localhost` y est, et ajouter le domaine Netlify du projet : `marvel-archive-app.netlify.app` (ou votre domaine personnalisé). Sans cela, Google refusera la connexion en ligne (`auth/unauthorized-domain`) ; `localhost` ne suffit pas pour le site déployé.

---

## 3. Renseigner la configuration Web dans l'application

Éditer `assets/js/config/firebase.config.js` :

```js
export const FIREBASE_CONFIG = {
  enabled: true, // passer à true quand la config ci-dessous est renseignée

  config: {
    apiKey: 'AIza…',
    authDomain: 'marvel-archive.firebaseapp.com',
    projectId: 'marvel-archive',
    storageBucket: 'marvel-archive.appspot.com',
    messagingSenderId: '1234567890',
    appId: '1:1234567890:web:abcdef'
  },

  adminEmails: []
};
```

Règles de validation côté client (`validateFirebaseConfig`) : `apiKey`, `authDomain`, `projectId` et `appId` sont obligatoires, non vides, sans placeholder (`…`, `VOTRE_`, `YOUR_`, `XXX`). `storageBucket` et `messagingSenderId` ne sont pas bloquants.

Le dépôt est actuellement configuré avec `enabled: true` et la configuration Web d'un projet réel validé. Passer `enabled` à `false` restaure le mode démonstration locale (seed de démonstration, admin locale, 14 suites Phase 1).

---

## 4. Custom claim administrateur (pour la Phase 4)

L'écriture partagée du catalogue dans Firestore (`catalog_overrides`) et l'administration en production reposeront sur un **custom claim** `admin: true`, défini uniquement côté serveur. En Phase 3, même avec ce claim, l'administration partagée n'est pas encore proposée : la navigation « Administration » est masquée et `#/admin` affiche un écran « Administration partagée — Phase 4 ».

Exemple de script d'administration (à exécuter **hors application**, avec un compte de service téléchargé depuis la console → *Paramètres du projet → Comptes de service* → *Générer une nouvelle clé privée*) :

```js
// scripts/set-admin.js — exemple à créer séparément, jamais embarqué dans le frontend
// Prérequis : npm install firebase-admin
const admin = require('firebase-admin');

admin.initializeApp({
  credential: admin.credential.cert(require(process.env.SERVICE_ACCOUNT_PATH))
});

const uid = process.argv[2];
if (!uid) {
  console.error('Usage : node scripts/set-admin.js <uid>');
  process.exit(1);
}

admin
  .auth()
  .setCustomUserClaims(uid, { admin: true })
  .then(() => console.log(`Custom claim admin défini pour ${uid}`))
  .then(() => admin.app().delete())
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
```

- Récupérer l'`uid` de l'utilisateur dans **Authentication → Users** après sa première connexion Google.
- L'utilisateur doit se reconnecter (ou rafraîchir son jeton) pour que le claim soit pris en compte.
- Ne jamais accorder ce claim depuis le client.
- Pour retirer les droits : `setCustomUserClaims(uid, { admin: false })`.

---

## 5. Déployer les règles et index Firestore

Deux options.

### Option A — Console Firebase (sans installer d'outil)

1. Ouvrir **Firestore Database → Règles**.
2. Coller l'intégralité du contenu de `firestore.rules` du dépôt, puis **Publier**.
3. `firestore.indexes.json` est vide (aucun index composite requis pour `users/{uid}/personal`).

### Option B — Firebase CLI

Prérequis : Node.js + Firebase CLI (`npm install -g firebase-tools`).

```bash
firebase login
firebase use --add                      # sélectionner le projet créé (alias par défaut)
firebase deploy --only firestore:rules,firestore:indexes
```

Hébergement Firebase optionnel à la place de Netlify :

```bash
firebase deploy --only hosting
```

`firebase.json` publie la racine en excluant `docs/`, `tests/`, `README.md`, les configurations et fichiers sensibles.

### Ce que vérifient les règles (`firestore.rules`)

- `catalog_overrides/{comicId}` : lecture publique ; création / mise à jour / suppression réservées au custom claim `admin == true`.
- `users/{uid}` : lisible et modifiable uniquement par le propriétaire ; clés strictes `displayName`, `email`, `createdAt`, `updatedAt` ; `createdAt` et `updatedAt` doivent être des `timestamp` ; `createdAt` immuable en mise à jour ; suppression interdite.
- `users/{uid}/personal/{comicId}` : propriétaire uniquement ; clés strictes `status`, `owned_at`, `read_at`, `updated_at`, `note?` :
  - `status` ∈ `to_buy | owned | read` ;
  - `updated_at` obligatoire de type `timestamp` ;
  - `to_buy` ⇒ `owned_at` et `read_at` nuls ;
  - `owned` ⇒ `owned_at` non nul de type `timestamp`, `read_at` nul ;
  - `read` ⇒ `owned_at` et `read_at` non nuls de type `timestamp` (lu implique possédé) ;
  - `note` optionnelle, chaîne non vide ≤ 1000 caractères.
- `users/{uid}/settings/{settingId}` : propriétaire uniquement (non utilisé en Phase 3).
- Tout le reste : refus par défaut.

> **Statut des règles au 19/12/2026** : ces règles ont été **publiées sur le projet réel via la console** et validées par l'usage (écriture/lecture propriétaire, migration, effacement). Elles n'ont **pas** été testées sur l'émulateur Firestore. Des tests automatisés de règles (Firebase Emulator Suite, `@firebase/rules-unit-testing`) couvrant anonyme, utilisateur A, utilisateur B et admin restent à ajouter en Phase 5.

---

## 6. Checklist de validation réelle

> **Validation réelle effectuée avec succès par l'utilisateur le 19/12/2026** (étapes 1 à 12 et 14). L'étape 13 (tentatives d'accès anonyme / autre uid) n'a pas fait l'objet d'un test manuel rapporté : elle est à couvrir par les tests émulateur en Phase 5. La checklist reste utile pour refaire la validation sur un autre projet.

Une fois le projet créé et la configuration renseignée :

1. Servir l'application en local (`python3 -m http.server 4173 --bind 127.0.0.1`) et ouvrir **`http://localhost:4173/`** (préférer `localhost` à `127.0.0.1`, déjà présent par défaut dans les domaines autorisés Firebase ; si vous utilisez `127.0.0.1`, ajoutez-le aussi dans *Authorized domains*).
2. Le catalogue est consultable **sans compte**. Le chip de synchronisation indique « Mode invité ». L'entrée « Administration » est absente.
3. Ajouter quelques statuts en invité (dans **Ma collection**), vérifier qu'ils sont stockés localement (`marvel_archive_v1:personal:guest`).
4. Ouvrir la modale Profil → **Se connecter avec Google** : la popup Google s'ouvre, la connexion aboutit. Si la popup est bloquée, l'application bascule sur une redirection.
5. Après connexion : le chip indique « Synchronisé » (uniquement après confirmation serveur), la progression invitée est importée dans `users/{uid}/personal/*` (console Firestore), le stockage invité est vidé, et un toast indique le nombre d'albums importés.
6. Modifier un statut : observer brièvement « Synchronisation… » puis « Synchronisé » ; vérifier le document dans Firestore (`owned_at`, `read_at`, `updated_at` de type `timestamp` et conformes aux invariants).
7. Recharger la page : la session est restaurée, l'état est « Synchronisé ».
8. **Multi-appareils** : se connecter avec le même compte Google sur un second navigateur ou un téléphone ; modifier un statut sur l'un, vérifier qu'il apparaît sur l'autre sans rechargement.
9. **Hors-ligne** : couper le réseau ; le chip indique « Hors ligne — en attente » ; modifier un statut ; rétablir le réseau : l'écriture part vers Firestore et l'état revient à « Synchronisé ».
10. **Déconnexion** : la progression du compte reste dans Firestore ; l'invité revient à une progression locale vide (le cache du compte n'est jamais chargé comme invité).
11. **Effacement** : invité → efface le stockage local ; connecté → supprime les documents `users/{uid}/personal/*` dans Firestore et le cache local. En cas d'échec, la progression est conservée et l'erreur est affichée.
12. **Configuration invalide** : vider `apiKey` dans `firebase.config.js` et recharger → « Configuration Firebase incomplète », bouton de connexion désactivé.
13. **Règles** : dans la console Firestore, tenter une lecture/écriture anonyme ou depuis un autre uid → refus. Seul le propriétaire accède à ses données.
14. Vérifier que `FIREBASE_CONFIG.enabled` reste documenté comme optionnel : remettre `false` restaure exactement le mode démo Phase 1.

En cas de problème, la console du navigateur (F12) affiche les codes d'erreur Firebase ; l'application traduit les plus courants (`auth/unauthorized-domain`, `auth/operation-not-allowed`, `auth/popup-blocked`, `auth/popup-closed-by-user`, `auth/network-request-failed`, `auth/too-many-requests`).

---

## 7. Modèle Firestore Phase 3

```text
users/{uid}
  { displayName, email, createdAt, updatedAt }     // Timestamps

users/{uid}/personal/{comicId}
  {
    status: 'to_buy' | 'owned' | 'read',
    owned_at: Timestamp | null,
    read_at: Timestamp | null,
    updated_at: Timestamp,
    note?: string                                    // omise si vide
  }

users/{uid}/settings/preferences                     // réservé (non utilisé en Phase 3)
catalog_overrides/{comicId}                          // Phase 4 (non utilisé en Phase 3)
```

- Le catalogue de base reste un fichier JSON statique servi avec l'application.
- Côté client, les dates sont stockées en chaînes ISO dans `localStorage` ; la conversion ISO ↔ `Timestamp` Firestore est centralisée dans `assets/js/services/firebase.provider.js`.
- Cache persistant du SDK : `persistentLocalCache` + `persistentMultipleTabManager` (repli `getFirestore` si IndexedDB est indisponible).

---

## 8. Sécurité — pièges à éviter

- **Ne jamais** se fier à `user.isAdmin` côté client pour la sécurité : uniquement un custom claim vérifié par les règles.
- **Ne jamais** stocker de clé privée ou de compte de service dans le dépôt frontend.
- **Ne pas** rendre `users/{uid}` lisible publiquement.
- **Ne pas** désactiver les règles (« mode test ») sur un projet accessible publiquement.
- **Ne jamais** afficher « Synchronisé » tant que l'écriture Firestore n'est pas confirmée (le code ne le fait pas : `synced` exige un snapshot serveur sans écriture en attente).
- **Ne pas** mettre les statuts personnels dans le JSON public du catalogue.
- **Ne pas** vider le stockage invité tant que toutes les écritures de migration ne sont pas confirmées.

---

## 9. Tests automatisés (sans projet Firebase réel)

```bash
# Unitaires (fusion + états de synchro) — Node v18+
node --test tests/unit_personal_merge.test.mjs

# Non-régression Phase 1 (mode démo forcé par interception de firebase.config.js)
python3 -u tests/e2e_phase1.py

# Phase 3 avec backend Firebase simulé (fausse config + mock, aucun réseau Firebase)
python3 -u tests/e2e_phase3.py
```

La suite `tests/e2e_phase3.py` couvre : config incomplète, SDK indisponible, invité et admin masquée, connexion popup (et admin claim ignoré), transitions de synchro, rechargement, mise à jour distante, migration cloud vide, fusion avec conflits, échec partiel de migration, erreur d'écriture, hors-ligne / retour réseau, déconnexion, effacement (invité, compte, échec), popup bloquée → redirection, popup fermée, domaine non autorisé et mobile 390 px.

Les tests `tests/e2e_phase1.py` forcent `FIREBASE_CONFIG.enabled = false` par interception, même si le dépôt est configuré sur un projet réel. Les tests unitaires vérifient l'état de synchronisation par défaut selon `FIREBASE_CONFIG.enabled`.

Ces tests automatisés valident le **comportement applicatif** contre un modèle simulé du backend. La validation avec le vrai projet Firebase a été faite **manuellement** (voir §6) ; il n'existe pas de suite E2E automatisée contre le projet réel.

---

## 10. Travaux restants après la validation réelle

### Phase 4 — Administration partagée

- [ ] Écran d'administration connecté à `catalog_overrides` (lecture publique, écriture admin via custom claim).
- [ ] Guard admin côté client à partir du claim (déjà exposé par `authService`) **et** côté règles (déjà fournies).
- [ ] Journal d'audit optionnel (qui a modifié quoi).
- [ ] Couvertures : décider entre data URL (simple mais lourde) et Firebase Storage / Cloudinary.

### Phase 5 — Industrialisation

- [ ] Tests des règles avec l'émulateur (`firebase-tools` + Java + `@firebase/rules-unit-testing`).
- [ ] Tests E2E avec un compte Firebase de test réel.
- [ ] Monitoring (budget Firestore, quotas, erreurs).
- [ ] Ajouter `marvel-archive-app.netlify.app` dans **Firebase Authentication → Settings → Authorized domains**, puis vérifier la connexion Google sur le site déployé.
- [x] Vérification HTTPS/PWA sur le domaine déployé (`https://marvel-archive-app.netlify.app`, 19/12/2026 : SW actif, routes principales, rechargement hors-ligne après un premier chargement en ligne).
