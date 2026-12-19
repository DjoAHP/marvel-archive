# Phase 3 — Firebase Authentication & synchronisation Firestore

**Date** : 2026-12-19  
**Statut** : design validé par l'utilisateur, implémenté et **validé en réel le 19/12/2026** (voir §10)
**Portée** : authentification Google réelle + synchronisation de la progression personnelle (Firestore). L'administration partagée reste en Phase 4.

---

## 1. Objectifs

1. Permettre à l'utilisateur de **se connecter avec Google** (Firebase Authentication) et de se déconnecter.
2. Synchroniser sa **progression personnelle** (statuts, dates, notes) dans **Cloud Firestore**, en temps réel et sur plusieurs appareils.
3. Garder le **catalogue consultable sans compte** et une progression locale en **mode invité**.
4. **Ne jamais afficher de fausse synchronisation** : chaque indicateur correspond à un état réel.
5. Préserver intégralement le **mode démo Phase 1** quand `FIREBASE_CONFIG.enabled === false` (les 14 suites E2E existantes doivent rester vertes).
6. Fournir un **guide pas à pas** de création du projet Firebase, puisque l'utilisateur n'en a pas encore.
7. Mettre à jour la version applicative (`0.3.0`, phase 3) ; la bannière de l'administration locale de démonstration conserve la mention explicite « Phase 1 » (l'admin locale est une fonctionnalité de la Phase 1).

## 2. Hors périmètre (Phase 3)

- Administration partagée du catalogue dans Firestore (Phase 4) : en mode Firebase activé, l'administration est masquée et la route `#/admin` explique que l'admin partagée arrive en Phase 4. L'admin locale de démo reste inchangée quand Firebase est désactivé.
- Synchronisation des préférences d'interface (filtres, tri, vue) : pourra être ajoutée plus tard via `users/{uid}/settings/preferences`, déjà autorisée par les règles.
- Stockage Firebase Storage pour les couvertures.
- Emulateur Firebase (Java non installé sur l'environnement actuel) : la validation réelle se fera avec le projet Firebase de l'utilisateur.

## 3. Décisions validées

| Sujet | Décision |
|---|---|
| Intégration SDK | Import dynamique depuis le CDN officiel gstatic, version **épinglée `11.6.0`** : `firebase-app.js`, `firebase-auth.js`, `firebase-firestore.js`. Aucun build, aucun npm. |
| Cache hors-ligne SDK | Service worker : cache runtime des modules `https://www.gstatic.com/firebasejs/11.6.0/...` (stratégie cache-first car URLs versionnées). |
| Source de vérité connectée | Firestore (`users/{uid}/personal`) + cache persistant IndexedDB du SDK (`persistentLocalCache` + `persistentMultipleTabManager`). Le `localStorage` sert de cache d'affichage immédiat et de stockage invité. |
| Migration au 1er login | **Fusion automatique par album** : cloud vide → envoi du local ; cloud plein + local vide → rien ; les deux → par album, l'enregistrement avec le `updated_at` le plus récent gagne ; les albums manquants au cloud sont envoyés ; le stockage invité est vidé après succès complet. |
| Configuration manquante | `enabled: true` avec config incomplète → état « Configuration Firebase incomplète », aucune simulation de compte, catalogue et stockage local temporaire clairement signalés. |
| Backend de test | Injection d'un backend simulé via `globalThis.__MARVEL_TEST_FIREBASE_BACKEND__` (crochet réservé aux tests, lu par `firebase.provider.js`). |

## 4. Architecture

```text
assets/js/
├── config/
│   ├── app.config.js              version → 0.3.0, phase → 3 ; le reste inchangé
│   └── firebase.config.js         (enabled=false par défaut ; config Web + adminEmails)
├── services/
│   ├── firebase.provider.js       NOUVEAU — validation config, import dynamique SDK,
│   │                              init App/Auth/Firestore, cache persistant, crochet test
│   ├── auth.service.js            RÉÉCRIT — démo locale OU Firebase Auth (Google),
│   │                              popup + repli redirect, custom claim admin, signOut
│   ├── session.service.js         NOUVEAU — cycle de vie de la session connectée :
│   │                              cache par uid, onSnapshot, migration, écritures
│   │                              optimistes, effacement, connectivité
│   └── sync.service.js            RÉÉCRIT — fabrique d'états honnêtes + transitions
├── data/
│   ├── personal.merge.js          NOUVEAU — fonctions pures de fusion/migration par album
│   ├── personal.remote.js         NOUVEAU — Firestore (profil, personal CRUD, onSnapshot,
│   │                              conversion ISO <-> Timestamp, cache local par uid)
│   ├── personal.repository.js     enrichi (scope invité, cache uid, clear/import)
│   └── admin.repository.js        inchangé (Phase 4 pour Firestore)
├── core/
│   ├── bootstrap.js               RÉÉCRIT — chargement catalogue + session/auth + perso
│   └── actions.js                 enrichi — écritures locales + distantes optimistes,
│                                  migration de connexion, effacement progression
├── components/
│   ├── layout.js                  chip sync + profil (états invité/connecté/hors-ligne)
│   └── profile-modal.js           RÉÉCRIT — bouton Google, déconnexion, états honnêtes,
│                                  effacement progression, guide de connexion
└── app.js                         init auth asynchrone, événements connexion/déconnexion,
                                   indicateur hors-ligne (online/offline)
```

### Interfaces

`firebase.provider.js` expose :

- `validateFirebaseConfig()` → `{ ok, missing[] }` (clés requises : `apiKey`, `authDomain`, `projectId`, `appId`, toutes non vides et non placeholder).
- `createFirebaseBackend()` → `Promise<Backend>` ; si `globalThis.__MARVEL_TEST_FIREBASE_BACKEND__` est une fonction, elle est appelée en priorité (tests uniquement).
- `Backend` :
  - `init()` → initialise SDK ;
  - `onAuthChange(cb)` → `unsubscribe` (cb reçoit `{ uid, displayName, email, photoURL }` ou `null`) ;
  - `getRedirectResult()` → résultat éventuel du retour de redirection ;
  - `signInWithGoogle()` → `Promise<user>` (popup, ou bascule redirect gérée par le service) ;
  - `signInWithRedirect()` → redirection ;
  - `signOut()` → `Promise<void>` ;
  - `isAdmin(user)` → `Promise<boolean>` (custom claim `admin === true` via `getIdTokenResult`) ;
  - `ensureProfile(user)` → crée/met à jour `users/{uid}` ;
  - `subscribePersonal(uid, { onData, onError })` → `unsubscribe` ; `onData({ records, fromCache, hasPendingWrites })` ;
  - `setPersonal(uid, comicId, record)` → `Promise<void>` ;
  - `deletePersonal(uid, comicId)` → `Promise<void>` ;
  - `deleteAllPersonal(uid, comicIds)` → `Promise<void>`.

L'adaptateur réel Firestore :

- utilise `initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })`, avec repli `getFirestore(app)` si IndexedDB indisponible ;
- convertit à l'écriture `owned_at`, `read_at`, `updated_at` (ISO string ou `null`) en `Timestamp | null` ; à la lecture, reconvertit en ISO string ;
- n'écrit que les clés autorisées par les règles (`status`, `owned_at`, `read_at`, `updated_at`, `note` optionnelle) ;
- `ensureProfile` écrit exactement `displayName`, `email`, `createdAt`, `updatedAt` (Timestamp), sans modifier `createdAt` d'un document existant ;
- `onSnapshot(collection(db, 'users', uid, 'personal'), { includeMetadataChanges: true })`.

## 5. Flux applicatifs

### 5.1 Démarrage

1. Le catalogue JSON et les données éditoriales se chargent comme en Phase 1.
2. Si `enabled === false` : comportement Phase 1 strictement inchangé (session démo, seed démo, admin locale, 14 tests verts).
3. Si `enabled === true` :
   - validation config ; si incomplète → `sync.mode = 'config-error'`, utilisateur invité technique, catalogue consultable, stockage local étiqueté « Configuration Firebase incomplète » ;
   - chargement SDK dynamique (état `initializing` / « Connexion au service… ») ; si échec (hors-ligne sans cache, blocage) → `sync.mode = 'sdk-unavailable'`, mode invité local avec message honnête ;
   - `onAuthStateChanged` détermine invité ou connecté ; en parallèle `getRedirectResult` gère le retour de redirection ;
   - invité : progression chargée depuis `personal:guest` (vide au départ, pas de seed démo) ; cache affiché immédiatement ;
   - connecté : cache `personal:cache:<uid>` affiché immédiatement (s'il existe), profil `users/{uid}` assuré, `subscribePersonal` branché ; au premier snapshot, la migration/fusion invité → cloud s'exécute si nécessaire ; les snapshots suivants mettent à jour le store et le cache local.

### 5.2 États de synchronisation (store `sync`)

| Contexte | `mode` | `label` | Icône Lucide | `detail` |
|---|---|---|---|---|
| Firebase off | `local` | Stockage local | CloudOff | Vos statuts sont enregistrés uniquement dans ce navigateur. |
| Config incomplète | `config-error` | Configuration Firebase incomplète | CloudAlert | Renseignez la configuration Web dans firebase.config.js. |
| Init SDK/Auth | `initializing` | Connexion au service… | RefreshCw | Chargement de la session Firebase. |
| SDK indisponible | `sdk-unavailable` | Synchronisation indisponible | CloudOff | Impossible de charger Firebase ; stockage local temporaire. |
| Invité | `guest` | Mode invité | CloudOff | Stockage local — connectez-vous pour synchroniser. |
| Écriture/en attente | `syncing` | Synchronisation… | RefreshCw | Échange en cours avec Firestore. |
| Connecté, à jour | `synced` | Synchronisé | CloudCheck | Votre progression est synchronisée avec votre compte. |
| Hors-ligne | `offline` | Hors ligne — en attente | CloudOff | Les modifications seront envoyées au retour du réseau. |
| Erreur | `error` | Synchronisation indisponible | CloudAlert | Détail de l'erreur + possibilité de réessayer. |

Les icônes utilisées (`CloudCheck`, `CloudAlert`, `RefreshCw`, `LogIn`, `LogOut`, `Trash2`, etc.) seront vérifiées dans `lucide.min.js` avant usage.

### 5.3 Connexion / déconnexion

- Depuis la modale de profil : bouton **« Se connecter avec Google »** (état désactivé + spinner pendant l'ouverture).
- `signInWithPopup` ; en cas de `auth/popup-blocked`, `auth/cancelled-popup-request` ou environnement non compatible popup → `signInWithRedirect`.
- Erreurs traduites explicitement : popup fermée par l'utilisateur (message neutre, pas d'erreur rouge), domaine non autorisé, fournisseur Google désactivé, réseau indisponible, erreur inconnue.
- Retour de redirection : `getRedirectResult` au démarrage (erreurs gérées de la même manière).
- Déconnexion : `signOut`, retour au mode invité ; la progression du compte reste dans Firestore (le cache local par uid n'est pas réutilisé comme progression invitée).

### 5.4 Modification de statut et écritures

- En mode connecté, une action de statut :
  1. applique la règle métier (`applyStatusChange`) et met à jour le store + cache local immédiatement (optimiste) ;
  2. passe l'état de synchronisation en `syncing` s'il ne l'est pas déjà ;
  3. écrit `setPersonal(uid, comicId, record)` dans Firestore ;
  4. en cas de succès, l'état réel est dérivé du snapshot (`synced`, ou `offline`/`syncing` selon métadonnées + `navigator.onLine`) ;
  5. en cas d'échec : toast d'erreur explicite, état `error` avec détail, le cache local conserve la dernière intention pour le prochain snapshot/tentative ; aucun message mensonger de succès synchronisé.
- En mode invité : comportement actuel (localStorage), libellés adaptés.

### 5.5 Migration / fusion invité → compte

Fonction pure `mergePersonal(localItems, cloudItems)` dans `personal.merge.js` :

- entrée : deux dictionnaires `{[comicId]: record}` au format local (dates ISO) ;
- sortie : `{ merged, toUpload: {comicId: record}[], stats: { localOnly, cloudOnly, conflictsLocalWins, conflictsCloudWins } }` ;
- règles :
  - album présent d'un seul côté → conservé et envoyé au cloud s'il vient du local ;
  - album présent des deux côtés → on garde celui dont `updated_at` est le plus récent (égalité → cloud conservé, rien à envoyer) ;
  - les enregistrements envoyés sont nettoyés par `sanitizeRecord`.
- Exécution :
  - si cloud vide et local non vide → envoi de tous les albums locaux ;
  - si `toUpload` non vide → écritures séquentielles/par lot via `setPersonal` ; en cas d'échec partiel, le stockage invité n'est **pas** vidé et un message honnête indique que l'import est incomplet ;
  - après succès complet : `clearPersonal('guest')` + toast « N album(s) importé(s) dans votre compte » ;
  - aucun envoi si rien à importer.
- Pendant la migration, l'état de synchronisation affiche `syncing`.

### 5.6 Effacement de progression

- Mode démo (Firebase off) : « Réinitialiser la progression de démonstration » inchangé.
- Mode Firebase invité : « Effacer ma progression locale » (supprime `personal:guest`).
- Mode Firebase connecté : « Effacer ma progression du compte » → confirmation explicite → `deleteAllPersonal` + cache uid vidé + store vidé ; en cas d'échec, l'état local n'est pas supprimé silencieusement et l'erreur est affichée.

## 6. Interface

- **Coquille** :
  - chip de synchronisation (topbar) et bloc sidebar utilisent les libellés/icônes réels de la table §5.2 ; le détail reste en `title`/`aria-label`.
  - chip profil : invité (« Mode invité » / « Session locale »), connecté (nom + « Compte Google »), initiales depuis le nom/email ; photo Google non requise (avatar initiales conservé).
  - modale de profil : état clair de la session, bouton se connecter/se déconnecter, explication du stockage, statistiques, actions d'effacement adaptées.
- **Admin** : en mode Firebase activé, entrée de navigation masquée et route `#/admin` affiche un état « Administration partagée — Phase 4 » sans exposer de CRUD local trompeur.
- **Accessibilité** : boutons avec `aria-label`, focus visible, messages d'erreur en `role="alert"` via toasts existants, pas de débordement mobile 390 px.

## 7. Sécurité & règles Firestore

- `firestore.rules` ajustées :
  - `users/{uid}` : création/mise à jour propriétaire, clés strictes (`displayName`, `email`, `createdAt`, `updatedAt`), `createdAt` immuable, suppression interdite ;
  - `users/{uid}/personal/{comicId}` : propriétaire seul ; statuts valides ; `read` implique `owned_at` **et** `read_at` non nuls ; `owned` implique `read_at == null` ; `to_buy` implique les deux dates nulles ; `updated_at` Timestamp obligatoire ; `note` ≤ 1000 caractères ; clés strictes ;
  - `catalog_overrides` inchangé (préparé Phase 4) ;
  - refus par défaut conservé.
- Aucune clé privée dans le frontend ; la config Web Firebase est publique par nature.
- Le custom claim `admin` est lu via `getIdTokenResult(true)` et conservé dans `user.isAdmin`, mais l'interface admin reste hors périmètre Phase 3.

## 8. PWA & hors-ligne

- `service-worker.js` :
  - `CACHE_VERSION` incrémenté (v6 à ce jour) ;
  - précache ajouté : nouveaux modules JS (`firebase.provider.js`, `personal.remote.js`, `personal.merge.js`) ;
  - cache runtime des modules `https://www.gstatic.com/firebasejs/11.6.0/` (cache-first, URLs immuables), stockés dans `RUNTIME_CACHE` ; les autres requêtes cross-origin (Firebase Auth/Firestore, Google) restent non interceptées ;
  - stratégies existantes conservées (navigation, JSON, statiques).
- Événements `window.addEventListener('online'/'offline')` : mise à jour de l'état de synchronisation et du détail.
- Premier chargement hors-ligne sans SDK en cache → `sdk-unavailable` honnête, catalogue + invité local fonctionnels via shell précaché.

## 9. Documentation

- `docs/FIREBASE-SETUP.md` réécrit en guide pas à pas :
  1. créer le projet Firebase ;
  2. activer Authentication → Google ;
  3. créer Cloud Firestore (mode production, région conseillée) ;
  4. enregistrer l'application Web et copier la config dans `assets/js/config/firebase.config.js` + passer `enabled: true` ;
  5. ajouter le domaine autorisé (Netlify/localhost) ;
  6. attribuer le custom claim admin (script Node `firebase-admin` fourni en exemple) ;
  7. déployer les règles/index (`firebase deploy --only firestore:rules,firestore:indexes`), alternative Netlify ;
  8. checklist de validation manuelle (connexion, migration, multi-appareils, hors-ligne, déconnexion, effacement).
- `README.md`, `docs/ARCHITECTURE.md`, `docs/DATA-MODEL.md` mis à jour avec les nouveaux modules, le modèle Firestore réel, les états de synchro et le statut Phase 3 (validée en réel le 19/12/2026).

## 10. Tests & validation

1. **Non-régression Phase 1** : `tests/e2e_phase1.py` → 14/14 suites (mode démo forcé par interception de `firebase.config.js`, même si la config locale est activée).
2. **Tests unitaires Node** (`tests/unit_personal_merge.test.mjs`, exécutés avec `node --test`) :
   - cloud vide / local plein ;
   - local vide ;
   - conflit même album : local plus récent, cloud plus récent, égalité ;
   - albums présents d'un seul côté ;
   - nettoyage `sanitizeRecord` et notes.
3. **E2E Phase 3** (`tests/e2e_phase3.py`, Playwright) avec backend simulé injecté avant chargement + config Firebase activée via interception de `firebase.config.js` :
   - mode invité : chip « Mode invité », catalogue OK, progression locale persistante, pas de seed démo ;
   - connexion via bouton (mock) : profil, email, chip « Synchronisé », profil Firestore assuré ;
   - changement de statut : état `syncing` → `synced`, écriture reçue par le backend mock, cache local mis à jour, persistance après rechargement ;
   - mise à jour distante (`onData`) : l'UI reflète le changement ;
   - migration : cloud vide → import local + vidage invité ; conflit → plus récent conservé ; échec partiel → invité conservé ;
   - erreur d'écriture → toast + état `error` honnête ;
   - hors-ligne (`context.set_offline` / événement offline) → état `offline` ;
   - SDK indisponible (backend mock qui rejette) → état `sdk-unavailable` + mode invité local ;
   - config incomplète → `config-error` ;
   - déconnexion → mode invité, données du compte non réutilisées en invité ;
   - effacement progression (invité et connecté) ;
   - admin masquée en mode Firebase ;
   - popup bloquée → bascule redirect (mock) ;
   - mobile 390 px sans débordement, 0 erreur console.
4. **Validation réelle** : effectuée avec succès par l'utilisateur le **19/12/2026** sur son projet Firebase (Google Auth, règles `firestore.rules` publiées via la console, écriture/lecture Firestore, persistance au rechargement, migration invité → compte, hors-ligne, multi-appareils, déconnexion, effacement). Les règles ne sont pas testées sur émulateur (Phase 5).
5. Captures régénérées dans `tests/screenshots/` (mode démo + captures Phase 3 simulées).

## 11. Risques & points d'attention

- **SDK dynamique hors-ligne** : si l'utilisateur n'a jamais chargé l'app en ligne après activation de Firebase, le SDK n'est pas en cache → état `sdk-unavailable` assumé.
- **Timestamps Firestore** : toute divergence entre dates ISO locales et `Timestamp` Firestore casserait les règles ; conversion centralisée dans `personal.remote.js` et testée.
- **Cache local ≠ source de vérité connecté** : le cache `personal:cache:<uid>` ne doit jamais être réinjecté comme invité ni écraser le cloud sans comparaison.
- **Mode démo** : ne pas régresser les 14 suites existantes ; `enabled: false` doit garder les chemins de code Phase 1 inchangés.
- **Popup Google** : nécessite le domaine autorisé dans Firebase Console ; erreur explicite si le domaine n'est pas autorisé.
- **Règles Firestore** : publiées sur le projet réel via la console et validées par l'usage ; tests automatisés sur émulateur restant à faire (Phase 5).
