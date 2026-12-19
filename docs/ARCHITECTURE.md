# Architecture — MARVEL ARCHIVE (Phase 3)

## 1. Principes directeurs

1. **Zéro dépendance de build** : HTML, CSS et modules ES natifs servis tels quels. Le SDK Firebase est chargé par import dynamique depuis le CDN officiel gstatic, version épinglée `11.6.0`, puis mis en cache par le service worker.
2. **Une seule source de vérité à l'exécution** : un store minimaliste (`assets/js/core/store.js`) notifie ses abonnés à chaque mutation ; l'interface se re-rend à partir de l'état.
3. **Séparation stricte catalogue / personnel** :
   - catalogue éditorial immuable dans des JSON ;
   - surcharges d'administration locales dans `localStorage` (mode démo) ;
   - progression personnelle dans `localStorage` (démo, invité, cache de compte) et, pour un compte connecté, dans Cloud Firestore (`users/{uid}/personal`).
4. **Honnêteté de l'interface** : pas de fausse synchronisation, pas de statistiques fictives quand le catalogue est vide, état d'erreur explicite avec réessai. « Synchronisé » n'apparaît qu'après un snapshot serveur sans écriture en attente.
5. **Mode démo strictement préservé** : `FIREBASE_CONFIG.enabled === false` conserve la séquence de démarrage synchrone, le seed de démonstration, l'administration locale et les 14 suites Phase 1.
6. **Accessibilité et responsive dès le socle** : navigation clavier, skip link, focus visible, modales piégées, sidebar desktop et barre de navigation mobile.
7. **Design éditorial original** : direction « Dark Editorial Codex », police unique auto-hébergée Inter (droite, sans italique), couvertures SVG procédurales, aucun visuel officiel embarqué.

---

## 2. Vue d'ensemble des couches

```text
index.html
  └── assets/js/app.js                  point d'entrée (init démo sync / Firebase async)
        ├── config/                     configuration d'app et Firebase
        ├── core/                       store, router, bootstrap, actions, storage, constantes
        ├── data/                       sélecteurs dérivés + repositories (personnel, fusion, cache distant, admin)
        ├── services/                   auth, firebase.provider, session, sync, cover, search, modal, toast
        ├── components/                 briques d'interface réutilisables
        ├── pages/                      vues par route
        └── utils/                      helpers DOM et formatage
```

| Dossier / fichier | Rôle |
|---|---|
| `index.html` | Coquille unique : skip link, sidebar, topbar, `<main id="page-root">`, footer (`#app-footer-note`), nav mobile, `#overlay-root`, `#toast-root`. Charge `lucide.min.js` en script classique puis `app.js` en module. |
| `assets/js/app.js` | Initialise session et sync (branche démo synchrone ou branche Firebase asynchrone), événements globaux (délégation), routeur, bootstrap, service worker, écouteurs `online`/`offline`, fermeture de modale au changement d'identité. Rend la page courante dans `#page-root`. |
| `config/app.config.js` | Paramètres applicatifs : `version: '0.3.0'`, `phase: 3`, chemins de données, préfixe de stockage, couverture, recherche, PWA. |
| `config/firebase.config.js` | Configuration Web Firebase (`enabled: true` sur le projet réel validé ; `false` = mode démo), `adminEmails`. |
| `core/store.js` | État global + `setState`, `updateUi`, `subscribe`. |
| `core/router.js` | Routage par hash (`resolveRoute`, `startRouter`, `navigate`). |
| `core/bootstrap.js` | Charge les JSON en parallèle, fusionne les overrides, charge les données personnelles du scope courant (`guest` si Firebase activé, seed démo uniquement si `user.isDemo`). |
| `core/actions.js` | Actions métier centralisées : statut personnel (persistance locale immédiate + push Firestore optimiste si connecté), effacement progression (démo / invité / compte), connexion/déconnexion Google, CRUD catalogue local (démo). |
| `core/storage.js` | Accès sûr à `localStorage` avec préfixe de version et retours `{ ok, error }`. |
| `core/constants.js` | Statuts, importance, types d'édition, statuts de données, helpers de normalisation. |
| `data/catalog.service.js` | Sélecteurs purs : statuts, parcours, ères, prochaine lecture, statistiques, filtres/tris, relations. |
| `data/personal.repository.js` | Nettoyage (`sanitizeRecord`) et persistance locale des enregistrements personnels par scope (`demo-local`, `guest`, `cache:<uid>`), invariants, `peekPersonal` (lecture sans effet de bord), seed démo. |
| `data/personal.merge.js` | Fonction pure `mergePersonal(localItems, cloudItems)` : fusion album par album, `toUpload`, statistiques. |
| `data/personal.remote.js` | Cache local par uid (`personal:cache:<uid>`), `migrateGuestToCloud` (écrit les albums locaux manquants/plus récents, vide l'invité seulement après succès complet), `formatSyncError`. |
| `data/admin.repository.js` | Overrides locaux (création, mise à jour, tombstone), fusion avec le catalogue de base, reset (mode démo uniquement). |
| `services/firebase.provider.js` | Validation de config Web, import dynamique du SDK `11.6.0` depuis gstatic, initialisation App/Auth/Firestore avec cache persistant, backend réel (contrat documenté §4), hook de test `globalThis.__MARVEL_TEST_FIREBASE_BACKEND__`. |
| `services/auth.service.js` | Démo locale (`DEMO_USER`) ou Firebase Auth (`GUEST_USER` en attente puis utilisateur Google), `onAuthChange`, connexion popup + repli redirection, déconnexion, custom claim `admin`, traduction des erreurs, guard `canAccessAdmin` (inchangé). |
| `services/session.service.js` | Cycle de vie de la session connectée : restauration, cache local par uid, abonnement `onSnapshot`, migration au premier snapshot, écritures optimistes (`pushPersonalRecord`), effacement du compte (`eraseAccountProgress`), connectivité (`refreshConnectivity`), garde-fous de course par `activeUid`. |
| `services/sync.service.js` | Fabrique d'états honnêtes (`SYNC_STATES`, `getSyncState`, `deriveConnectedSync`). |
| `services/cover.service.js` | Génération de couvertures SVG déterministes + fallback image cassée. |
| `services/search.service.js` | Recherche normalisée (accents/casse) et suggestions rapides. |
| `services/modal.service.js` | Modale accessible réutilisable (focus trap, Échap, clic fond, focus restitué). |
| `services/toast.service.js` | Notifications éphémères. |
| `components/` | `layout.js` (coquille, nav admin masquée en mode Firebase, chip sync), `ui.js`, `comic-card.js`, `status-control.js`, `search-overlay.js`, `profile-modal.js` (branche démo inchangée + branche Firebase invité/connecté). |
| `pages/` | Une vue par route : `dashboard`, `parcours`, `library`, `category`, `collection`, `comic`, `admin` (Phase 4 en mode Firebase), `state` (chargement, erreur, 404). |
| `utils/` | `dom.js` (échappement HTML, icônes Lucide, styles de catégorie), `format.js` (normalisation, années, pluriels). |

### Pourquoi des modules ES natifs ?

Le projet reste lisible, déployable sur n'importe quel hébergement statique et sans chaîne d'outils. La contrepartie est l'absence de compilation TypeScript et de minification ; elle est acceptable à cette échelle.

---

## 3. Démarrage et cycle de vie d'un rendu

### Mode démo (`FIREBASE_CONFIG.enabled === false`) — inchangé Phase 1

```text
1. init() (synchrone)
   ├── setState({ user: authService.init() [DEMO_USER], sync: getSyncState() ['local'] }, notify:false)
   ├── setupGlobalEvents()                  → délégation d'événements
   ├── subscribe(renderCurrentRoute)
   ├── startRouter(route => ...)            → premier rendu synchrone en état « loading »
   ├── bootstrapData()                      → fetch JSON → fusion → seed demo (13 entrées) → setState('ready')
   └── registerServiceWorker()
2. mutation du store (setState)
   └── renderCurrentRoute()                 → innerHTML → refreshIcons → renderChrome → onMount
```

### Mode Firebase (`FIREBASE_CONFIG.enabled === true`)

```text
1. init() (async)
   ├── setState({ user: GUEST_USER, sync: 'initializing' }, notify:false)
   ├── setupGlobalEvents(), subscribe(renderCurrentRoute), startRouter(), registerServiceWorker()
   ├── écoute window online/offline → refreshConnectivity(true/false)
   ├── await bootstrapData()               → catalogue + personal:guest (aucun seed démo, scope 'guest')
   └── await startFirebaseSession()
         ├── authService.onChange(handleAuthUser)
         ├── await authService.start()
         │     ├── validateFirebaseConfig() → si invalide : guest + sync 'config-error'
         │     ├── createFirebaseBackend() + backend.init() → si échec : guest + sync 'sdk-unavailable'
         │     ├── backend.onAuthChange(raw → utilisateur applicatif avec custom claim admin)
         │     └── backend.getRedirectResult() → retour de redirection Google
         └── si utilisateur connecté : handleAuthUser
               ├── cleanupPersonal(), activeUid = uid, migrationAttempted = false
               ├── charge le cache local du compte (personal:cache:<uid>) → état 'syncing'
               ├── ensureProfile(user) (asynchrone, erreurs journalisées)
               └── subscribePersonal(uid, { onData, onError })
2. Premier snapshot (handleRemoteSnapshot)
   ├── met à jour personal + cache local du compte, lastSnapshotMeta
   ├── si invité non vide et migration non tentée → runMigration (fusion, push, vidage invité si succès complet)
   └── sinon → dérive l'état connecté (online + meta + erreur)
3. Mutation du store → renderCurrentRoute() → innerHTML → refreshIcons → renderChrome → onMount
```

Points importants :

- **Rendu par chaîne HTML** : chaque page retourne `{ title, label, html, onMount? }`. Pas de virtual DOM ; les gestionnaires sont attachés dans `onMount` sur les éléments recréés.
- **Délégation d'événements globaux** dans `app.js` : changement de statut via `select[data-status-select]` (compatible retour booléen démo et Promise Firebase), boutons `[data-set-status]`, recherche, profil, réessai, skip link, fallback d'image cassée.
- **Écouteurs locaux** : les pages `collection` et `admin` attachent leurs écouteurs sur leur conteneur recréé à chaque rendu, jamais sur `#page-root`.
- **Focus** : après un changement de statut via `<select>`, le focus est restauré sur le contrôle équivalent après réaffichage.
- **Modale au changement d'identité** : `subscribeStore` compare une clé d'identité (`uid` + type démo/invité/compte) ; si elle change et qu'une modale est ouverte, elle est fermée pour ne jamais montrer un état de session périmé.
- **Cohérence des courses** : chaque callback asynchrone (`onData`, `onError`, promesses) vérifie `uid === activeUid` avant de modifier le store ; se désabonner fait partie de `cleanupPersonal()`.

---

## 4. Contrat du backend Firebase (`firebase.provider.js`)

`createFirebaseBackend()` retourne un objet (backend réel ou simulé en test) exposant :

| Méthode | Rôle |
|---|---|
| `init()` | Initialise / vérifie le SDK et les écouteurs réseau. |
| `onAuthChange(cb)` | Abonne `onAuthStateChanged` ; transmet un utilisateur brut mappé (`uid`, `displayName`, `email`, `photoURL`) ou `null` ; retourne un désabonnement. |
| `getRedirectResult()` | Retourne l'utilisateur issu d'une redirection Google ou `null`. |
| `signInWithGoogle()` | `signInWithPopup(GoogleAuthProvider)`, retourne l'utilisateur. |
| `signInWithRedirect()` | `signInWithRedirect(GoogleAuthProvider)`. |
| `signOut()` | Déconnecte l'utilisateur Firebase. |
| `isAdmin(raw)` | Lit le custom claim `admin === true` dans le jeton (`getIdTokenResult(..., true)`), `false` en cas d'erreur. |
| `ensureProfile(user)` | Lit `users/{uid}` puis écrit `{ displayName, email, createdAt, updatedAt }` (Timestamps, `createdAt` conservé). |
| `subscribePersonal(uid, { onData, onError })` | `onSnapshot` sur `users/{uid}/personal` avec `includeMetadataChanges: true` ; transmet `{ records, fromCache, hasPendingWrites }` ; retourne un désabonnement. |
| `setPersonal(uid, comicId, record)` | `setDoc` de `{ status, owned_at, read_at, updated_at, note? }` avec dates converties en `Timestamp` (`null` si absent). |
| `deletePersonal(uid, comicId)` | `deleteDoc`. |
| `deleteAllPersonal(uid, comicIds)` | `writeBatch` par lots ≤ 450, aucun appel si liste vide. |

- **Hook de test** : si `globalThis.__MARVEL_TEST_FIREBASE_BACKEND__` est une fonction, elle est appelée avant tout import réseau. Réservé aux tests (`tests/mock_firebase_backend.js`).
- **SDK réel** : imports dynamiques `https://www.gstatic.com/firebasejs/11.6.0/firebase-{app,auth,firestore}.js`. Firestore initialisé avec `persistentLocalCache({ tabManager: persistentMultipleTabManager() })`, repli `getFirestore` si IndexedDB indisponible.
- **Conversion des dates** : ISO (localStorage) ↔ `Timestamp` (Firestore), centralisée dans le provider.

---

## 5. États de synchronisation (`sync.service.js`)

| `mode` | `label` | Icône | `detail` |
|---|---|---|---|
| `local` | Stockage local | `CloudOff` | Firebase n'est pas configuré : enregistrement dans ce navigateur uniquement. |
| `config-error` | Configuration Firebase incomplète | `CloudAlert` | Renseigner `firebase.config.js` puis recharger. |
| `initializing` | Connexion au service… | `RefreshCw` | Chargement de la session Firebase. |
| `sdk-unavailable` | Synchronisation indisponible | `CloudOff` | SDK impossible à charger ; progression stockée dans ce navigateur. |
| `guest` | Mode invité | `CloudOff` | Stockage local — connexion Google pour synchroniser. |
| `syncing` | Synchronisation… | `RefreshCw` | Échange en cours avec Cloud Firestore. |
| `synced` | Synchronisé | `CloudCheck` | Progression synchronisée avec le compte. |
| `offline` | Hors ligne — en attente | `CloudOff` | Modifications envoyées au retour du réseau. |
| `error` | Synchronisation indisponible | `CloudAlert` | Détail réel de l'erreur (`formatSyncError`). |

`deriveConnectedSync({ online, fromCache, hasPendingWrites, error })` :

1. `error` → `error` (détail = message réel) ;
2. `online === false` → `offline` ;
3. `hasPendingWrites || fromCache` → `syncing` ;
4. sinon → `synced`.

Pendant une migration invité → compte (`migrationInFlight`), l'état reste `syncing` même si un snapshot intermédiaire arrive : impossible d'afficher « Synchronisé » avant la fin complète de l'import.

La sidebar (`layout.js`) affiche un sous-texte court selon l'état (`Sans synchronisation`, `Stockage local invité`, `Compte synchronisé`, `En attente de réseau`, etc.) et le pied de page `v0.3.0 · Phase 3 · <label>`.

---

## 6. État applicatif (`store`)

```js
{
  status: 'loading' | 'ready' | 'error',
  error: { message } | null,

  meta: {},                 // métadonnées catalog.json
  baseComics: [],           // JSON de base non modifié
  baseIds: [],              // ids du JSON de base
  overrides: { created, updated, deleted },
  catalog: [],              // fusion base + overrides, triée par ordre de lecture
  categories: [],
  eras: [],

  personal: {},             // { [comicId]: { status, owned_at, read_at, updated_at, note? } }
  personalSource: 'stored' | 'demo-seed' | 'empty' | 'cache' | 'remote',
  demoSeed: {},

  user: { uid, displayName, email, initials, isAdmin, provider, isDemo, isGuest, pending },
  sync: { mode, label, shortLabel, icon, available, detail },

  ui: {                     // état d'interface en mémoire (non persisté)
    collection: { q, status, category, sort, view },
    parcours: { filter },
    admin: { q }
  }
}
```

### Mutations

- `setState(patch)` : fusion superficielle + notification → re-rendu complet de la page et de la coquille.
- `updateUi(section, patch, { notify })` : modifie une section d'UI. Appelé avec `notify: false` pendant la saisie pour ne pas recréer le champ et perdre le focus.
- Les **actions** (`core/actions.js`) persistent d'abord localement (cache immédiat), puis mettent à jour le store ; en mode connecté, l'écriture Firestore suit de façon optimiste et un échec est signalé par un toast + l'état `error` (sans perdre l'intention locale).

### Portées de stockage personnel

| Situation | Scope localStorage (clé `marvel_archive_v1:personal:<scope>`) |
|---|---|
| Firebase désactivé (démo) | `demo-local` |
| Firebase activé, aucun compte | `guest` |
| Firebase activé, compte connecté (cache d'affichage) | `cache:<uid>` |

Le cache d'un compte n'est jamais chargé comme progression invitée après déconnexion.

---

## 7. Routage

Routage par hash, sans réécriture serveur :

| Hash | Page | Nav active |
|---|---|---|
| `#/` | Tableau de bord | Accueil |
| `#/parcours` | Mon parcours | Mon parcours |
| `#/bibliotheque` | Bibliothèque (collections) | Bibliothèque |
| `#/bibliotheque/:slug` | Collection éditoriale | Bibliothèque |
| `#/collection` | Ma collection | Ma collection |
| `#/comic/:id` | Fiche album | Bibliothèque |
| `#/admin` | Administration (démo) / écran Phase 4 (Firebase) | Administration (démo uniquement) |
| autre | 404 | — |

Le routeur découpe aussi d'éventuels paramètres de requête (`?clé=valeur`). Toute route inconnue devient `not-found` sans lever d'erreur.

**Administration** : en mode démo, `render()` vérifie `canAccessAdmin` puis affiche le CRUD local (bannière « Phase 1 »). En mode Firebase, `render()` retourne d'abord l'écran `renderAdminPhase4()` : la navigation « Administration » est masquée (`layout.js`), même si l'utilisateur possède le custom claim `admin`, car l'écriture partagée arrive en Phase 4.

---

## 8. Design system & interface

- **Tokens** (`assets/css/tokens.css`) : fond `#090B10`, sidebar `#0D1017`, cartes `#141923`, bordures `#252D3A`, textes `#F1F4F9` / `#929BAA`, accent rouge `#E63946`. Police locale unique `Inter` (variable, auto-hébergée) pour titres et interface — droite, sans italique.
- **Feuilles** : `base.css`, `layout.css`, `components.css`, `pages.css`.
- **Couleurs éditoriales** : chaque collection définit `accent`, `accent_secondary`, `deep`, injectés en variables CSS inline sur les cartes et en-têtes.
- **Icônes** : `lucide.min.js` vendorisé (`window.lucide`), remplacement via `<i data-lucide="...">` et `refreshIcons(root)`.
- **Couvertures** (`cover.service.js`) : six motifs SVG procéduraux déterministes ; fallback `.cover.is-fallback` en cas d'échec de chargement.
- **Responsive** : sidebar fixe au-dessus de 980 px ; barre de navigation basse à 980 px et moins. Aucun débordement horizontal vérifié à 390 px.
- **Modales** (`modal.service.js`) : focus piégé, fermeture Échap / clic fond / bouton, verrouillage du scroll, restitution du focus.
- **Modale profil** (`profile-modal.js`) : conserve la branche démo Phase 1 à l'identique (réinitialisation du profil de démonstration). En mode Firebase : identité, email, badge, faits de stockage, état de synchronisation réel, bouton connexion Google (désactivé si `initializing` / `config-error` / `sdk-unavailable`, avec message associé) ou déconnexion, erreurs inline `role="alert"`, et effacement avec confirmation inline (`#profile-erase-btn`, `#profile-erase-confirm`, `#profile-erase-cancel`, `#profile-erase-confirm-btn`).

---

## 9. Couverture PWA

- `manifest.json` : `display: standalone`, `start_url: "./"`, icônes 192/512/maskable, raccourcis Parcours et Collection.
- `service-worker.js` (**v6**) :
  - **précache** exhaustif à l'installation (CSS, modules JS dont `personal.merge.js`, `personal.remote.js`, `firebase.provider.js`, `session.service.js`, JSON, police, Lucide, icônes PWA, `index.html`, `manifest.json`) ;
  - **navigation** : réseau d'abord, repli sur `index.html` précaché ;
  - **JSON** : réseau d'abord, repli sur le cache runtime puis les caches précachés ;
  - **`firebase.config.js`** : réseau d'abord (mise à jour immédiate de la config, repli cache hors-ligne) ;
  - **statiques same-origin** : stale-while-revalidate ;
  - **SDK Firebase gstatic** (`https://www.gstatic.com/firebasejs/11.6.0/…`) : cache-first dans le cache runtime (URLs immuables par version) ;
  - requêtes non `GET` et autres cross-origin (Auth/Firestore, Google…) : non interceptées ;
  - `skipWaiting` + `clients.claim` + purge des anciens caches à l'activation.
- `CACHE_VERSION` est à incrémenter à chaque modification des fichiers précachés.

---

## 10. Sécurité

- **Guard d'accès** : `canAccessAdmin(user)` dans `auth.service.js` — en démo (`isDemo`), autorisé si `APP_CONFIG.admin.demoUnlocked && !FIREBASE_CONFIG.enabled` ; sinon autorisé seulement si `user.isAdmin === true`, valeur dérivée du **custom claim** Firebase `admin` (lue via `getIdTokenResult(..., true)`).
- **Pas de secret dans le frontend** : la configuration Web Firebase est publique par nature ; la sécurité repose sur les règles Firestore et les custom claims.
- **Règles Firestore fournies** (`firestore.rules`) :
  - `catalog_overrides/{comicId}` : lecture publique, écriture réservée au custom claim `admin == true` ;
  - `users/{uid}` : propriétaire uniquement, clés strictes, `createdAt`/`updatedAt` Timestamps, `createdAt` immuable ;
  - `users/{uid}/personal/{comicId}` : propriétaire uniquement, clés strictes ; `status ∈ {to_buy, owned, read}` ; `updated_at` Timestamp ; `to_buy` ⇒ dates nulles ; `owned` ⇒ `owned_at` Timestamp non nul et `read_at` nul ; `read` ⇒ `owned_at` et `read_at` Timestamps non nuls ; `note` ≤ 1000 caractères ;
  - `users/{uid}/settings/{settingId}` : propriétaire uniquement ; refus par défaut.
- **État réel** : ces règles ont été **publiées sur le projet réel via la console** (validées par l'usage propriétaire) et `firebase.json` n'a pas été utilisé pour un déploiement CLI. Les règles n'ont **pas** été testées sur émulateur ; la procédure de validation et les tests restants sont décrits dans `docs/FIREBASE-SETUP.md`.
- **Honnêteté de synchronisation** : `synced` exige `online !== false`, `fromCache === false`, `hasPendingWrites === false` et aucune erreur en attente ; un échec d'écriture laisse le cache local intact et affiche l'erreur.
- **Déploiement** : le dépôt GitHub [`DjoAHP/marvel-archive`](https://github.com/DjoAHP/marvel-archive) est relié au site Netlify [`marvel-archive-app`](https://marvel-archive-app.netlify.app) (déploiement continu sur push `main`, clé de déploiement en lecture seule et webhook GitHub). `netlify.toml` publie la racine (`publish = "."`) sans build ; le routage par hash ne demande aucune réécriture. Le domaine Netlify doit être ajouté aux *Authorized domains* Firebase pour la connexion Google.

---

## 11. Évolution prévue

- **Phase 4** : brancher `admin.repository` sur `catalog_overrides` (lecture publique, écriture admin via custom claim), réintroduire l'entrée de navigation Administration pour les admins en mode Firebase, journal d'audit optionnel, stockage des couvertures.
- **Phase 2** : vérification éditoriale du catalogue.
- **Phase 5** : tests des règles sur émulateur, E2E avec compte réel, monitoring.
- **Déploiement déjà en place** : GitHub (`main`) → Netlify (`marvel-archive-app.netlify.app`), validé par push réel (webhook 204, déploiement `ready` en ~5 s). Reste à ajouter le domaine Netlify aux *Authorized domains* Firebase pour y tester Google.
