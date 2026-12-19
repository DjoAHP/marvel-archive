# Plan d'implémentation — Phase 3 : Firebase Auth + synchronisation Firestore

**Date** : 2026-12-19
**Spécification de référence** : `docs/superpowers/specs/2026-12-19-phase3-firebase-design.md`
**Objectif** : connexion Google réelle (Firebase Authentication) + synchronisation en temps réel de la progression personnelle dans Cloud Firestore, avec états honnêtes, migration/fusion invité → compte, hors-ligne PWA, et **zéro régression** des 14 suites Phase 1 tant que `FIREBASE_CONFIG.enabled === false`.

> **Contexte projet** : HTML5/CSS3/JS Vanilla, modules ES natifs, aucun build, aucun npm. Le dossier n'est **pas** un dépôt Git : chaque tâche se termine par une vérification (tests ciblés) et non par un commit.
> **Honnêteté** : sans projet Firebase configuré par l'utilisateur, la validation réelle Google + Firestore est **impossible**. Tout le code Firebase est validé avec un **backend simulé** (Playwright) + tests unitaires. Les règles `firestore.rules` sont fournies mais non déployées ni testées sur émulateur (Java absent). Ne jamais présenter ces points comme validés en réel.

---

## 0. Commandes de référence

```bash
# Racine du projet
cd /mnt/c/dev/14_MARVEL_archive/MARVEL_archive_app

# Serveur de test (à démarrer dans un shell séparé ou en arrière-plan)
python3 -m http.server 4173 --bind 127.0.0.1

# Non-régression Phase 1 (Firebase désactivé) — attendu 14/14
python3 -u tests/e2e_phase1.py

# Tests unitaires Node (fusion + états de synchro) — Node v24 présent
node --test tests/unit_personal_merge.test.mjs

# E2E Phase 3 (backend Firebase simulé) — attendu : toutes suites vertes
python3 -u tests/e2e_phase3.py

# Vérifier le précache SW contre les fichiers réels (script ponctuel)
python3 - <<'PY'
import re, os
s = open('service-worker.js').read()
m = re.search(r'const PRECACHE_URLS = \[(.*?)\];', s, re.S)
urls = re.findall(r"^\s*'(\.[^']+)'", m.group(1), re.M)
print('precache', len(urls), 'manquants', [u for u in urls if not os.path.exists(u[2:] or 'index.html')])
PY
```

Pièges d'environnement connus :
- Ne pas utiliser `pkill -f "http.server 4173"` dans une commande shell (le motif tue le shell courant) : utiliser `ps aux | grep "[h]ttp.server"` puis `kill <pid>`.
- Playwright Python + PIL sont disponibles. Les tests E2E bloquent le service worker (`service_workers: 'block'`) sauf le test PWA dédié.
- Après modification d'un fichier précaché, incrémenter `CACHE_VERSION` et vérifier que `PRECACHE_URLS` couvre tous les nouveaux modules JS.

---

## 1. Architecture cible et fichiers

### Nouveaux fichiers

| Fichier | Rôle |
|---|---|
| `assets/js/data/personal.merge.js` | Fonction pure `mergePersonal(localItems, cloudItems)` : fusion album par album (conflits par `updated_at` le plus récent), `toUpload`, statistiques. |
| `assets/js/data/personal.remote.js` | Cache local par uid (`personal:cache:<uid>`), exécution de la migration/fusion invité → cloud (`migrateGuestToCloud`), formatage d'erreur de synchro. |
| `assets/js/services/firebase.provider.js` | Validation config Web, import dynamique du SDK Firebase `11.6.0` depuis gstatic, création du backend réel OU du backend de test (`globalThis.__MARVEL_TEST_FIREBASE_BACKEND__`). |
| `assets/js/services/session.service.js` | Cycle de vie de la session Firebase : démarrage, restauration auth, abonnement `onSnapshot`, migration au premier snapshot, écritures optimistes, effacement compte, connectivité online/offline. |
| `tests/unit_personal_merge.test.mjs` | Tests unitaires Node (`node:test`) de `mergePersonal` + états de synchro purs. |
| `tests/mock_firebase_backend.js` | Backend Firebase simulé injecté via `add_init_script` pour Playwright (auth Google, Firestore, flags d'échec, outbox hors-ligne, contrôles `window.__MARVEL_MOCK__`). |
| `tests/e2e_phase3.py` | Suites E2E Phase 3 avec config Firebase interceptée (`enabled: true`, fausse config) + backend simulé. |
| `docs/superpowers/plans/2026-12-19-phase3-firebase.md` | Ce plan. |

### Fichiers modifiés

| Fichier | Modification |
|---|---|
| `assets/js/config/app.config.js` | `version: '0.3.0'`, `phase: 3`, commentaire `demoMode` ; `storage` inchangé (`prefix`, `personal`, `ui` existants). |
| `assets/js/config/firebase.config.js` | Commentaires de mode d'emploi mis à jour ; `enabled` reste **`false` par défaut**, config vide. |
| `assets/js/services/sync.service.js` | Remplacé par une fabrique d'états honnêtes (`SYNC_STATES`, `getSyncState(mode, opts)`, `deriveConnectedSync(meta)`). |
| `assets/js/services/auth.service.js` | Réécrit : mode démo inchangé + Firebase Auth (start, changement d'état, custom claim admin, connexion popup/redirect, déconnexion, traduction d'erreurs). |
| `assets/js/data/personal.repository.js` | Ajout de `peekPersonal(scope)` (lecture sans écriture) et `clearPersonal` conservé ; sanitize inchangé. |
| `assets/js/core/bootstrap.js` | Scope initial : `state.user?.uid || 'guest'` (au lieu de `'demo-local'`) ; seed uniquement si `user.isDemo`. |
| `assets/js/core/actions.js` | Scope de stockage (`demo-local` / `guest` / `cache:<uid>`), `setComicStatus` optimiste + écriture distante, `erasePersonalProgress`, `signInWithGoogleAccount`, `signOutAccount`. |
| `assets/js/app.js` | Init asynchrone : chemin démo strictement identique quand Firebase off ; chemin Firebase (`initializing` → `bootstrapData` → `startFirebaseSession`), écoute `online`/`offline`, fermeture de modale au changement d'identité. |
| `assets/js/components/layout.js` | Masquage nav admin en mode Firebase ; sous-texte sidebar selon l'état de synchro ; chip profil invité/connecté ; note de pied de page dynamique. |
| `assets/js/components/profile-modal.js` | Branche démo **préservée à l'identique** ; branche Firebase : invité (connexion Google, effacement local), connecté (email, déconnexion, effacement compte), états sync honnêtes, erreurs inline `role="alert"`. |
| `assets/js/pages/admin.page.js` | En mode Firebase activé, `render()` retourne un écran « Administration partagée — Phase 4 » (pas de CRUD local). Branche démo inchangée (bannière « Phase 1 » conservée). |
| `assets/css/components.css` | Styles de la modale profil Firebase (`.profile-auth`, `.profile-error`, `.profile-actions`, bloc d'effacement réutilisant `.profile-reset`). |
| `index.html` | Meta description sans « Phase 1 », pied de page avec `<span id="app-footer-note">`, préloads inchangés (Inter uniquement). |
| `service-worker.js` | `CACHE_VERSION = 'v4'`, précache des nouveaux modules, cache runtime cache-first pour `https://www.gstatic.com/firebasejs/11.6.0/`. |
| `firestore.rules` | Invariants renforcés (statuts/dates, `read` ⇒ `owned_at` + `read_at`, `owned` ⇒ `owned_at` non nul, types Timestamp du profil). |
| `docs/FIREBASE-SETUP.md` | Réécrit en guide pas-à-pas (création projet, Auth Google, Firestore, config, claim admin, déploiement, checklist de validation réelle). |
| `README.md`, `docs/ARCHITECTURE.md`, `docs/DATA-MODEL.md` | Statut Phase 3, nouveaux modules, états de synchro, modèle Firestore réel, commandes de test. |
| `docs/superpowers/specs/2026-12-19-phase3-firebase-design.md` | Ajout de `session.service.js` dans l'arborescence (détail d'implémentation) sans changer le comportement validé. |

---

## 2. Contrats clés (à respecter par toutes les tâches)

### 2.1 États de synchronisation (`sync.service.js`)

| Clé `mode` | `label` | `shortLabel` | `icon` | `detail` |
|---|---|---|---|---|
| `local` | Stockage local | Local | `CloudOff` | Firebase n'est pas configuré : vos statuts et modifications sont enregistrés uniquement dans ce navigateur. |
| `config-error` | Configuration Firebase incomplète | Config | `CloudAlert` | Renseignez la configuration Web dans `assets/js/config/firebase.config.js`, puis rechargez la page. |
| `initializing` | Connexion au service… | Connexion | `RefreshCw` | Chargement de la session Firebase. |
| `sdk-unavailable` | Synchronisation indisponible | Indisponible | `CloudOff` | Impossible de charger Firebase hors-ligne. La progression reste stockée dans ce navigateur. |
| `guest` | Mode invité | Invité | `CloudOff` | Stockage local — connectez-vous avec Google pour synchroniser votre progression. |
| `syncing` | Synchronisation… | Synchro… | `RefreshCw` | Échange en cours avec Cloud Firestore. |
| `synced` | Synchronisé | Synchronisé | `CloudCheck` | Votre progression est synchronisée avec votre compte. |
| `offline` | Hors ligne — en attente | Hors ligne | `CloudOff` | Les modifications seront envoyées au retour du réseau. |
| `error` | Synchronisation indisponible | Erreur | `CloudAlert` | Détail de l'erreur (via `detail` surchargé). |

Chaque état retourné : `{ mode, label, shortLabel, icon, available: mode === 'synced' || mode === 'syncing', detail }`.

`deriveConnectedSync({ online, fromCache, hasPendingWrites, error })` :
1. `error` → `error` (detail = `formatSyncError(error)`).
2. `online === false` → `offline`.
3. `hasPendingWrites || fromCache` → `syncing`.
4. sinon → `synced`.

### 2.2 Backend (`firebase.provider.js`)

```js
export const FIREBASE_SDK_VERSION = '11.6.0';
export function validateFirebaseConfig(config = FIREBASE_CONFIG.config) -> { ok: boolean, missing: string[] }
export async function createFirebaseBackend() -> Backend
```

- Clés requises : `apiKey`, `authDomain`, `projectId`, `appId` (chaîne non vide, sans placeholder `…`, `VOTRE_`, `YOUR_`). `storageBucket`/`messagingSenderId` non bloquants.
- Si `typeof globalThis.__MARVEL_TEST_FIREBASE_BACKEND__ === 'function'` → `return await globalThis.__MARVEL_TEST_FIREBASE_BACKEND__()` **avant** tout import réseau (et avant la validation ? non : `auth.service` valide d'abord ; le mock reçoit donc une config valide).
- Sinon, import dynamique :
  ```js
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`)
  ]);
  ```
- Backend réel :
  - `app = appMod.initializeApp(config)` ; `auth = authMod.getAuth(app)` ;
  - `db = fsMod.initializeFirestore(app, { localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }) })`, repli `fsMod.getFirestore(app)` si IndexedDB indisponible.
  - `init()` → résout quand prêt (le travail se fait dans `createFirebaseBackend`) ; méthode présente pour le contrat/mock.
  - `onAuthChange(cb)` → `onAuthStateChanged(auth, u => cb(u ? { uid, displayName, email, photoURL } : null))`, retourne le désabonnement.
  - `isAdmin()` → `getIdTokenResult(auth.currentUser, true)` puis `claims.admin === true` (erreur → `false`).
  - `signInWithGoogle()` → `signInWithPopup(auth, new GoogleAuthProvider())`, retourne l'utilisateur mappé.
  - `signInWithRedirect()` → `signInWithRedirect(auth, new GoogleAuthProvider())`.
  - `getRedirectResult()` → `getRedirectResult(auth)` ; retourne l'utilisateur mappé ou `null`.
  - `signOut()` → `signOut(auth)`.
  - `ensureProfile({ uid, displayName, email })` → `getDoc(users/uid)` puis `setDoc` avec **exactement** `{ displayName, email, createdAt, updatedAt }` (Timestamps ; `createdAt` conservé si le document existe).
  - `subscribePersonal(uid, { onData, onError })` → `onSnapshot(collection(db,'users',uid,'personal'), { includeMetadataChanges: true }, ...)` ; chaque document : `{ status, owned_at: ISO|null, read_at: ISO|null, updated_at: ISO, note? }` ; `onData({ records, fromCache: snap.metadata.fromCache, hasPendingWrites: snap.metadata.hasPendingWrites })` ; retourne le désabonnement.
  - `setPersonal(uid, comicId, record)` → `setDoc(doc(db,'users',uid,'personal',comicId), toFirestoreRecord(record))` ; seules les clés `status, owned_at, read_at, updated_at, note?` ; dates converties en `Timestamp.fromDate(new Date(iso))` ou `null` ; `note` omise si vide.
  - `deleteAllPersonal(uid, comicIds)` → `writeBatch` par lots de ≤ 450 `batch.delete(...)` + `commit()` (aucun appel si liste vide).
  - `deletePersonal(uid, comicId)` → `deleteDoc(...)` (contrat complet, utilisé si besoin).

### 2.3 Authentification (`auth.service.js`)

- `DEMO_USER` inchangé (`uid: 'demo-local'`, `isDemo: true`, `isAdmin: APP_CONFIG.admin.demoUnlocked`).
- `GUEST_USER` : `{ uid: 'guest', displayName: 'Invité', email: null, initials: initials('Invité'), isAdmin: false, provider: 'guest', isDemo: false, isGuest: true, pending: false }`.
- `authService.init()` : sync ; `!FIREBASE_CONFIG.enabled` → `{ ...DEMO_USER }` ; sinon → `{ ...GUEST_USER }` (état d'attente avant `start()`).
- `authService.onChange(cb)` : enregistre un abonné recevant `user` (objet application) ou `null` (déconnecté) ; retourne désabonnement.
- `authService.start()` :
  1. si mode démo → `{ ok: true, skipped: true }` ;
  2. `validateFirebaseConfig()` → si `!ok` : `{ ok: false, reason: 'config', missing }` ;
  3. `backend = await createFirebaseBackend(); await backend.init();`
  4. `backend.onAuthChange(async raw => { if (!raw) emit(null); else emit({ uid, displayName: raw.displayName || 'Lecteur', email, initials: initials(raw.displayName || raw.email || 'Lecteur'), isAdmin: await backend.isAdmin(raw), provider: 'google', isDemo: false, isGuest: false, pending: false }); })`
  5. `getRedirectResult()` : si erreur → retour `{ ok: false, reason: 'auth', error }` (callback auth déjà enregistré) ; sinon `{ ok: true }`.
  6. échec chargement SDK/init → `backend = null`, `{ ok: false, reason: 'sdk', error }`.
- `authService.signInWithGoogle()` : si démo `{ ok:false, reason:'demo' }` ; si backend absent `{ ok:false, reason:'sdk', message: ... }` ; `await backend.signInWithGoogle()` → `{ ok:true }` ; codes `auth/popup-blocked`, `auth/operation-not-supported-in-this-environment`, `auth/cancelled-popup-request` → tenter `backend.signInWithRedirect()` → `{ ok:true, redirecting:true }` (si échec → erreur traduite). `auth/popup-closed-by-user`, `auth/user-cancelled` → `{ ok:false, cancelled:true, message:'Connexion annulée.' }`. Autres → `{ ok:false, message: translateAuthError(error), code }`.
- `authService.signOut()` : démo → `{ ok:false, reason:'demo' }` ; sinon `await backend.signOut()` → `{ ok:true }` (erreur traduite).
- `authService.getBackend()` → backend courant (ou `null`).
- `translateAuthError(error)` : messages français explicites :
  - `auth/unauthorized-domain` → domaine non autorisé (Authentication → Authorized domains) ;
  - `auth/operation-not-allowed` → fournisseur Google désactivé dans Firebase Authentication ;
  - `auth/network-request-failed` → réseau indisponible ;
  - `auth/popup-blocked` / `auth/operation-not-supported-in-this-environment` → popup bloquée / redirection ;
  - `auth/too-many-requests` → trop de tentatives ;
  - défaut → `La connexion Google a échoué (${code || 'erreur inconnue'}).`
- `canAccessAdmin(user)` : **inchangé** (`isDemo` → `demoUnlocked && !enabled` ; sinon `isAdmin === true`).

### 2.4 Migration / fusion (`personal.merge.js`, `personal.remote.js`)

`mergePersonal(localItems = {}, cloudItems = {})` :
- Nettoie chaque enregistrement via `sanitizeRecord`.
- IDs présents d'un seul côté : conservé ; s'il vient du local → ajouté à `toUpload` (`stats.localOnly++`).
- Présent des deux côtés : comparer `Date.parse(updated_at)` ; si local strictement plus récent → local conservé + `toUpload[id] = local` (`stats.conflictsLocalWins++`) ; sinon (cloud plus récent **ou égalité**) → cloud conservé (`stats.conflictsCloudWins++`).
- Retour : `{ merged, toUpload, stats: { localOnly, cloudOnly, conflictsLocalWins, conflictsCloudWins } }`.

`personal.remote.js` :
- `remoteCacheScope(uid) = 'cache:' + uid` ; le stockage réel est `marvel_archive_v1:personal:cache:<uid>`.
- `loadRemoteCache(uid)` → `{ items, exists }` via `readJson` sans créer de clé si absent ; `saveRemoteCache(uid, items)` ; `clearRemoteCache(uid)`.
- `migrateGuestToCloud({ backend, uid, cloudRecords, guestItems })` :
  - aucun invité → `{ ran:false, clearedGuest:false, imported:[], stats zéro }` ;
  - `mergePersonal(guestItems, cloudRecords)` ;
  - écrit chaque `toUpload` via `await backend.setPersonal(uid, comicId, record)` ; en cas d'échec → `{ ran:true, ok:false, error, imported, clearedGuest:false }` (stockage invité **jamais** vidé) ;
  - succès complet → `clearPersonal('guest')` → `{ ran:true, ok:true, imported, merged, stats, clearedGuest:true }`.

### 2.5 Session (`session.service.js`)

État module : `activeUid`, `unsubscribePersonal`, `migrationAttempted`, `lastSnapshotMeta = { fromCache, hasPendingWrites }`, `lastError = null`.

- `startFirebaseSession()` : (appelé seulement si `enabled`) enregistre l'abonné `authService.onChange(handleAuthUser)` puis `const res = await authService.start()`.
  - `reason === 'config'` → `setState({ sync: getSyncState('config-error'), user: GUEST_USER, personal: loadPersonal({ scope: 'guest' }).items, personalSource: 'stored'|'empty' })`.
  - `reason === 'sdk'` → idem avec `sdk-unavailable` + `console.warn`.
  - `reason === 'auth'` → reste invité + toast erreur traduite.
  - `res.ok` : les callbacks auth pilotent l'état.
- `handleAuthUser(user)` :
  - `null` → `cleanupPersonal()` ; `activeUid = null` ; recharge **le stockage invité** (`personal:guest`, jamais le cache d'un compte) ; `setState({ user: GUEST_USER, personal: guest.items, personalSource: guest.source, sync: getSyncState('guest') })`. (Si l'init Firebase échoue ensuite, `startFirebaseSession` surcharge sync en config-error/sdk-unavailable.)
  - utilisateur connecté → `cleanupPersonal()` ; `activeUid = user.uid` ; `migrationAttempted = false` ; `lastError = null` ; charge `loadRemoteCache(uid)` → `setState({ user, personal: cache.items, personalSource: cache.exists ? 'cache' : 'empty', sync: getSyncState('syncing') }, { notify: false })` puis notification explicite (ou `notify:true`), `ensureProfile(user).catch(console.warn)`, puis `backend.subscribePersonal(uid, { onData, onError })`.
- `handleRemoteSnapshot(uid, snapshot)` (ignore si `uid !== activeUid`) :
  - met à jour `lastSnapshotMeta`, `lastError = null` ; `setState({ personal: snapshot.records, personalSource: snapshot.fromCache ? 'cache' : 'remote' })` ; `saveRemoteCache(uid, snapshot.records)`.
  - si `!migrationAttempted` : `migrationAttempted = true` ; `peekPersonal('guest')` ; s'il y a des enregistrements invités → `runMigration(uid, snapshot.records, guestItems)` et **ne pas** afficher `synced` tout de suite ; sinon dériver l'état connecté.
  - sinon `setState({ sync: deriveConnectedSync({ online: navigator.onLine, ...lastSnapshotMeta, error: lastError }) })`.
- `runMigration` : `sync: syncing` ; `await migrateGuestToCloud({...})` :
  - succès : toast `${imported.length} album(s) importé(s) dans votre compte.` si `imported.length > 0` ; si `activeUid === uid` et qu'aucune écriture n'a été émise (ex. `toUpload` vide) → appliquer `deriveConnectedSync` ; après des écritures, laisser les snapshots pending/server piloter l'état (au retour de `migrateGuestToCloud`, re-dériver avec le dernier `lastSnapshotMeta` connu).
  - échec : `lastError = error` ; `setState({ sync: getSyncState('error', { detail: formatSyncError(error) }) })` ; toast « Import incomplet : votre progression locale est conservée. » ; ne pas vider l'invité.
- `onPersonalError(uid, error)` : `lastError = error` ; état `error`.
- `pushPersonalRecord(comicId, record)` : si non connecté → `{ ok:false, skipped:true }` ; `setState({ sync: getSyncState('syncing') })` ; `await backend.setPersonal(uid, comicId, record)` ; succès → re-dériver avec `lastSnapshotMeta` (le snapshot pending/server fait foi) ; échec → `lastError = error`, état `error`, `{ ok:false, error }`.
- `refreshConnectivity(online)` : si mode Firebase et utilisateur connecté (non invité/démo) → `setState({ sync: deriveConnectedSync({ online, ...lastSnapshotMeta, error: lastError }) })`. En démo/invité/config-error/sdk-unavailable : ne rien changer.
- `eraseAccountProgress()` : si pas de compte connecté → `{ ok:false, reason:'guest' }` ; ids = union clés `state.personal` + cache uid ; `sync: syncing` ; `await backend.deleteAllPersonal(uid, ids)` ; succès → `clearRemoteCache(uid)`, `setState({ personal: {}, personalSource: 'remote' })`, re-dériver (le snapshot vide / l'absence de pending fait foi) ; échec → `lastError`, état `error`, cache conservé, `{ ok:false, error }`.
- `cleanupPersonal()` : désabonne `unsubscribePersonal`, remet `lastSnapshotMeta` par défaut, `activeUid` géré par l'appelant.

### 2.6 Actions (`core/actions.js`)

- `currentScope(state)` : `!user` → (`FIREBASE_CONFIG.enabled ? 'guest' : 'demo-local'`) ; `user.isDemo` → `'demo-local'` ; `user.isGuest` → `'guest'` ; sinon `` `cache:${user.uid}` ``.
- `setComicStatus(comicId, nextStatus, { silent })` :
  1. invariants et calcul comme aujourd'hui ;
  2. `savePersonal(personal, currentScope(state))` (cache local immédiat) ; échec stockage → toast + `false` ;
  3. `setState({ personal })` + toast comme aujourd'hui ;
  4. si connecté Firebase (mode activé, utilisateur non démo/non invité) → `await pushPersonalRecord(comicId, record)` ; en cas d'échec → toast « Enregistré dans ce navigateur, mais la synchronisation avec votre compte a échoué. » (type `error`) ; retourne `true` (l'intention locale est enregistrée, l'erreur est signalée par le toast + l'état `sync`) ; en mode invité/démo, retourne `true` immédiatement (comme avant).
- `erasePersonalProgress()` :
  - mode démo → `resetDemoProgress()` (inchangé) ;
  - invité Firebase → `clearPersonal('guest')` ; succès → `setState({ personal: {}, personalSource: 'empty' })` + toast « Progression locale effacée. » ; échec → toast erreur ;
  - connecté → `await eraseAccountProgress()` ; succès → toast « Progression du compte effacée. » ; échec → toast erreur ; retourne `boolean` (Promise en connecté).
- `signInWithGoogleAccount()` : `const res = await authService.signInWithGoogle()` ; succès non-redirect → toast « Connexion réussie. » ; `cancelled` → pas de toast error (la modale affiche le message neutre) ; autre échec → toast erreur ; retourne `res`.
- `signOutAccount()` : `const res = await authService.signOut()` ; succès → toast « Vous êtes déconnecté. » ; échec → toast erreur ; retourne `res`.
- Admin local : `deleteCatalogComic` continue d'utiliser `savePersonal(..., currentScope(state))` (non actif en mode Firebase puisque l'admin est masquée).

### 2.7 Démarrage (`app.js`, `bootstrap.js`)

- **Firebase off** : séquence Phase 1 strictement identique (mêmes états, mêmes toasts, mêmes timings fonctionnels) :
  `setState({ user: authService.init(), sync: getSyncState() }, { notify:false })` → événements globaux → subscribe → routeur → `bootstrapData()`.
- **Firebase on** :
  1. `setState({ user: authService.init(), sync: getSyncState('initializing') }, { notify:false })` ;
  2. événements globaux, subscribe (ferme la modale ouverte si la clé d'identité change : `uid` + invité/démo/compte), écoute `window.addEventListener('online', () => refreshConnectivity(true))` et `offline`, routeur, PWA ;
  3. `await bootstrapData()` (catalogue + `personal:guest`, sans seed démo) ;
  4. `await startFirebaseSession()`.
- `bootstrap.js` : `scope = state.user?.uid || 'guest'` ; `seedEnabled: Boolean(user?.isDemo)` (donc `false` en Firebase) ; le reste inchangé.
- Gestion `select[data-status-select]` : `Promise.resolve(setComicStatus(...)).then(ok => { ... focus / re-render ... })` pour rester compatible avec le retour booléen démo et le Promise Firebase.

---

## 3. Tâches d'implémentation (TDD, dans l'ordre)

### Tâche 1 — Version/phase + états de synchronisation purs + tests unitaires

**Fichiers** : `assets/js/config/app.config.js`, `assets/js/services/sync.service.js`, `tests/unit_personal_merge.test.mjs` (partie sync).

1. Mettre à jour `APP_CONFIG.version = '0.3.0'`, `phase = 3` (ne pas toucher `demoMode`, `storage`, `data`).
2. Réécrire `sync.service.js` selon §2.1. `getSyncState(mode)` sans argument : `FIREBASE_CONFIG.enabled ? 'initializing' : 'local'` (préserve le test Phase 1 « Stockage local »).
3. Créer `tests/unit_personal_merge.test.mjs` avec `node:test` + `assert/strict` :
   - `getSyncState('local')` → label « Stockage local », `getSyncState('synced')` → label « Synchronisé » ;
   - `deriveConnectedSync({ online:false, fromCache:false, hasPendingWrites:true })` → `offline` ;
   - `deriveConnectedSync({ online:true, fromCache:true })` → `syncing` ;
   - `deriveConnectedSync({ online:true, hasPendingWrites:true })` → `syncing` ;
   - `deriveConnectedSync({ online:true, hasPendingWrites:false, fromCache:false })` → `synced` ;
   - `deriveConnectedSync({ online:true, error: new Error('boom') })` → `error` avec détail.
4. Lancer `node --test tests/unit_personal_merge.test.mjs` (les tests fusion seront ajoutés tâche 2 ; peut être créé en deux temps).

### Tâche 2 — Fusion pure `personal.merge.js` + tests unitaires

**Fichiers** : `assets/js/data/personal.merge.js`, `tests/unit_personal_merge.test.mjs`.

1. Écrire les tests d'abord (import `../assets/js/data/personal.merge.js`) :
   - cloud vide + local plein → `toUpload` = tous les albums, `merged` les contient, `stats.localOnly = n` ;
   - local vide + cloud plein → `toUpload` vide, `merged = cloud`, `cleared` non géré ici ;
   - même album local plus récent → local gagne + `toUpload[id]`, `conflictsLocalWins = 1` ;
   - cloud plus récent → cloud gagne, `toUpload` vide, `conflictsCloudWins = 1` ;
   - dates `updated_at` égales → cloud conservé (égalité), `toUpload` vide ;
   - albums présents d'un seul côté des deux côtés ;
   - nettoyage : note > 1000 caractères tronquée, note vide supprimée, `read` sans `read_at` reçoit une date, `to_buy` sans dates, statut inconnu → `to_buy` ;
   - entrées `null`/undefined tolérées (objets vides).
2. Implémenter `mergePersonal` selon §2.4.
3. `node --test tests/unit_personal_merge.test.mjs` → tout vert.
   - *Note Node* : `personal.merge.js` importe `sanitizeRecord` depuis `personal.repository.js` (qui importe `storage.js` / `app.config.js` sans toucher `window` à l'import). Si la détection ESM de Node pose problème, vérifier avec `node --experimental-detect-module` ; ne pas ajouter de dépendance npm.

### Tâche 3 — `personal.remote.js` + petits ajouts `personal.repository.js`

**Fichiers** : `assets/js/data/personal.repository.js`, `assets/js/data/personal.remote.js`.

1. Dans `personal.repository.js`, ajouter :
   ```js
   /** Lecture seule d'un scope personnel : ne crée aucune clé si absent. */
   export function peekPersonal(scope = 'demo') {
     const stored = readJson(storageKey(scope), null);
     if (!stored || typeof stored !== 'object' || !stored.items || typeof stored.items !== 'object') {
       return { items: {}, source: 'empty' };
     }
     const items = {};
     for (const [id, record] of Object.entries(stored.items)) items[id] = sanitizeRecord(record);
     return { items, source: 'stored' };
   }
   ```
   Ne pas modifier `loadPersonal`, `savePersonal`, `clearPersonal`, `resetPersonalToDemo`, `applyStatusChange`.
2. Créer `personal.remote.js` :
   - `loadRemoteCache(uid)` JSON `{ version: 1, updated_at, items }` sous la clé logique `personal:cache:<uid>` via `readJson(`${APP_CONFIG.storage.personal}:cache:${uid}`)`, sanitize chaque item, retourne `{ items, exists }` ;
   - `saveRemoteCache(uid, items)` : même clé via `writeJson` ;
   - `clearRemoteCache(uid)` : `removeKey` ;
   - `formatSyncError(error)` : message lisible (ex. `error?.message` sinon « Erreur de synchronisation inconnue. ») ;
   - `migrateGuestToCloud({ backend, uid, cloudRecords, guestItems })` selon §2.4 (retourne toujours un objet, ne lève jamais).
3. Vérifier la syntaxe avec `node --check` sur les nouveaux modules ou un import Node ciblé.

### Tâche 4 — `firebase.provider.js`

**Fichier** : `assets/js/services/firebase.provider.js`.

1. Implémenter `FIREBASE_SDK_VERSION`, `validateFirebaseConfig`, `createFirebaseBackend` et le backend réel selon §2.2.
2. Points de vigilance :
   - Ne jamais appeler `initializeFirestore` sans `try/catch` (repli `getFirestore`) ;
   - `onAuthChange` mappe uniquement les champs utiles (pas de l'objet Firebase brut dans le store) ;
   - `subscribePersonal` convertit chaque date Firestore (`Timestamp.toDate().toISOString()`, ou chaîne ISO si le mock en fournit, ou `null`) ;
   - `setPersonal` n'envoie jamais de champ hors `status, owned_at, read_at, updated_at, note` ;
   - `deleteAllPersonal` découpe en lots ≤ 450 et ne crée pas de batch pour une liste vide ;
   - `ensureProfile` relit le document pour préserver `createdAt` ;
   - le hook de test `__MARVEL_TEST_FIREBASE_BACKEND__` est appelé avant tout import gstatic.
3. Vérification : `node --check assets/js/services/firebase.provider.js` + contrôle visuel des imports (les tests E2E Phase 3 valideront le reste via le mock).

### Tâche 5 — `auth.service.js`

**Fichier** : `assets/js/services/auth.service.js`.

1. Conserver `DEMO_USER` et `canAccessAdmin` à l'identique (contrat des tests Phase 1).
2. Implémenter `GUEST_USER`, `authService.init/onChange/start/signInWithGoogle/signOut/getBackend`, `translateAuthError` selon §2.3.
3. Vérifier qu'aucune fonctionnalité Firebase n'importe le SDK directement hors `firebase.provider.js`.
4. `node --check assets/js/services/auth.service.js`.

### Tâche 6 — `session.service.js`

**Fichier** : `assets/js/services/session.service.js`.

1. Implémenter selon §2.5 avec les imports :
   `FIREBASE_CONFIG`, `getState/setState`, `authService`, `getSyncState/deriveConnectedSync`, `loadPersonal/peekPersonal/clearPersonal`, `loadRemoteCache/saveRemoteCache/clearRemoteCache/migrateGuestToCloud/formatSyncError`, `toast`.
2. Vérifier les **garde-fous de course** :
   - tout callback `onData`/`onError`/promesse compare `uid === activeUid` avant de modifier le store ;
   - après déconnexion, aucun snapshot de l'ancien compte ne doit écraser la progression invitée ;
   - le cache d'un compte (`cache:<uid>`) n'est **jamais** chargé comme invité ;
   - `migrationAttempted` empêche une boucle de migration/rejeu sur chaque snapshot ; une nouvelle connexion (ou reconnexion après déconnexion) réinitialise l'état ;
   - un échec d'écriture met `lastError` et l'état `error` ; le snapshot suivant ou une écriture réussie le remet à `null` ;
   - ne jamais afficher `synced` tant que le snapshot serveur (`fromCache:false`, `hasPendingWrites:false`) n'a pas été reçu (ou qu'une écriture a été confirmée et re-dérivée sans pending).
3. `node --check assets/js/services/session.service.js`.

### Tâche 7 — Intégration `app.js`, `bootstrap.js`, `actions.js`

**Fichiers** : `assets/js/app.js`, `assets/js/core/bootstrap.js`, `assets/js/core/actions.js`.

1. `bootstrap.js` : scope invité (`state.user?.uid || 'guest'`) ; seed uniquement si `user?.isDemo`.
2. `actions.js` :
   - imports `FIREBASE_CONFIG`, `clearPersonal`, `authService`, `pushPersonalRecord`, `eraseAccountProgress` ;
   - `currentScope` selon §2.6 ;
   - `setComicStatus` optimiste + push distant + toast d'échec ;
   - `erasePersonalProgress`, `signInWithGoogleAccount`, `signOutAccount` ;
   - conserver toutes les fonctions admin locales inchangées.
3. `app.js` :
   - imports `FIREBASE_CONFIG`, `refreshConnectivity`/`startFirebaseSession`, `getSyncState` ;
   - `init()` scindé : branche démo identique, branche Firebase selon §2.7 ;
   - `lastAuthKey` pour fermer une modale ouverte quand l'identité change (invité → compte, compte → invité) ;
   - `renderChrome` met à jour la note de pied de page (`#app-footer-note`) avec `v${APP_CONFIG.version} · Phase ${APP_CONFIG.phase} · ${state.sync?.label}` si l'élément existe ;
   - événements `online`/`offline` → `refreshConnectivity(true/false)` ;
   - handler `select[data-status-select]` compatible Promise.
4. Ne pas casser le flux démo : lancer immédiatement `python3 -u tests/e2e_phase1.py` (serveur 4173 requis) → attendu **14/14** à ce stade (la modale profil et l'admin n'étant pas encore modifiées, elles restent Phase 1).

### Tâche 8 — UI : layout, modale profil, admin, CSS, `index.html`

**Fichiers** : `assets/js/components/layout.js`, `assets/js/components/profile-modal.js`, `assets/js/pages/admin.page.js`, `assets/css/components.css`, `assets/js/config/firebase.config.js` (commentaires), `index.html`.

1. **`layout.js`** :
   - importer `FIREBASE_CONFIG` ;
   - `manage = NAV_ITEMS.filter(item => item.group === 'manage' && isAdmin && !FIREBASE_CONFIG.enabled)` ;
   - sidebar : sous-texte `<small>` :
     - `sync.mode === 'local'` → `Sans synchronisation` (**obligatoire** pour `tests/e2e_phase1.py`, ligne du dashboard) ;
     - autres → libellé court honnête (`Stockage local invité`, `Connexion au service…`, `Hors ligne temporaire`, `Échange en cours…`, `Compte synchronisé`, `En attente de réseau`, `Erreur de synchronisation`, `Configuration requise`) ;
     - `title` contient `sync.detail`.
   - chip profil : `<small>` = `Session locale` (démo), `Mode invité` (invité), `Compte Google` (connecté) ; avatar initiales ; nom.
   - chip sync : libellé + icône + `title=detail` (inchangé, déjà piloté par `state.sync`) ; ajouter `aria-live="polite"` sur le texte ou le bouton sans casser le markup testé par Phase 1.
2. **`profile-modal.js`** :
   - Extraire `openDemoProfileModal(state)` = markup et comportement **actuels à l'identique** (IDs `#profile-reset-btn`, `#profile-reset-confirm`, `#profile-reset-cancel`, `#profile-reset-confirm-btn`, textes « Lecteur de démonstration », « Stockage local », mention Firestore/synchronisation, footer `Administration locale`). Les tests Phase 1 `test_profile` doivent rester verts sans modification.
   - Nouvelle branche `openFirebaseProfileModal(state)` (quand `FIREBASE_CONFIG.enabled`) :
     - **Invité** : en-tête « Invité », badge `Mode invité`, texte de session expliquant qu'aucun compte n'est connecté et que le catalogue reste consultable sans compte ; section « Où sont stockées vos données ? » (Session / Progression / Synchronisation / Catalogue) ; stats ; bouton `#profile-signin-btn` « Se connecter avec Google » (`icon('LogIn', 16)`) désactivé si `sync.mode` ∈ `initializing`, `config-error`, `sdk-unavailable` (message associé visible) ; clic → bouton désactivé + « Connexion en cours… », `const res = await signInWithGoogleAccount()` ; si `!res.ok` → afficher `res.message` dans `#profile-error` (`role="alert"`, `hidden` par défaut) et réactiver ; si `cancelled` → message neutre ; si `res.redirecting` → « Redirection vers Google… » rester désactivé ; si `ok` → fermer la modale (l'app la ferme aussi via changement d'identité) ;
     - **Connecté** : en-tête nom + email, badge `Compte connecté`, faits (Session « Connecté avec Google » + email, Progression, Synchronisation avec label + détail réels, Catalogue) ; bouton `#profile-signout-btn` « Se déconnecter » (`LogOut`) ; clic → `signOutAccount()` (ferme la modale via changement d'identité) ;
     - **Effacement** (mêmes IDs dans les deux états, libellés adaptés) : `#profile-erase-btn`, bloc de confirmation `#profile-erase-confirm` (`hidden`), `#profile-erase-cancel`, `#profile-erase-confirm-btn` ; libellés « Effacer ma progression locale » (invité) / « Effacer ma progression du compte » (connecté) ; confirmation explicite irréversible ; clic confirmer → désactive, `const ok = await erasePersonalProgress()` ; si `ok` → fermer la modale ; sinon afficher erreur dans `#profile-error` et réactiver ;
     - Pas de lien « Administration » en mode Firebase (Phase 4) ;
     - `getSessionSummary()` enrichi (`firebaseConfigured`, `firebaseReady: Boolean(authService.getBackend())`).
3. **`admin.page.js`** :
   - importer `FIREBASE_CONFIG` ;
   - ajouter `renderAdminPhase4()` : écran `.state-view` avec `<h1 class="page-title">Administration <em>partagée.</em></h1>`, texte clair : l'écriture partagée du catalogue dans Firestore (custom claim admin) arrive en **Phase 4**, aucune modification locale n'est proposée en mode Firebase ; bouton retour accueil ;
   - dans `render()` : `if (FIREBASE_CONFIG.enabled) return renderAdminPhase4();` **avant** le guard `canAccessAdmin` ; branche démo inchangée (bannière « Mode démonstration local — Phase 1 » conservée pour `tests/e2e_phase1.py`).
4. **`components.css`** : ajouter des styles sobres pour `.profile-modal__session`, `.profile-auth`, `.profile-error`, `.profile-actions`, `.profile-modal__hint--auth` ; réutiliser `.profile-reset`, `.profile-reset__confirm`, `.profile-reset__actions`, `.btn--primary/--ghost/--danger`, `.data-badge--info/--success/--warning` ; vérifier le rendu mobile 390 px (boutons pleine largeur, pas de débordement).
5. **`index.html`** : description sans « Phase 1 » ; footer :
   ```html
   <footer class="app-footer">
     <span><strong>MARVEL ARCHIVE</strong> · Bibliothèque personnelle</span>
     <span id="app-footer-note">Chargement…</span>
   </footer>
   ```
   (rempli par `renderChrome`).
6. **`firebase.config.js`** : compléter les commentaires (guide pas-à-pas vers `docs/FIREBASE-SETUP.md`), garder `enabled: false`, config vide, `adminEmails: []`.
7. Relancer `tests/e2e_phase1.py` → **14/14** (les tests profil/admin démo doivent passer sans adaptation).

### Tâche 9 — Service Worker v4 + règles Firestore

**Fichiers** : `service-worker.js`, `firestore.rules`.

1. `service-worker.js` :
   - `CACHE_VERSION = 'v4'` ;
   - ajouter à `PRECACHE_URLS` : `./assets/js/data/personal.merge.js`, `./assets/js/data/personal.remote.js`, `./assets/js/services/firebase.provider.js`, `./assets/js/services/session.service.js` (et tout autre module créé) ;
   - constante `FIREBASE_CDN_PREFIX = 'https://www.gstatic.com/firebasejs/11.6.0/'` ;
   - dans le handler `fetch`, **avant** `isCacheableRequest` :
     ```js
     if (request.method === 'GET' && request.url.startsWith(FIREBASE_CDN_PREFIX)) {
       event.respondWith(cacheFirst(request, RUNTIME_CACHE));
       return;
     }
     ```
   - `async function cacheFirst(request, cacheName)` : `caches.open(cacheName)` → `cache.match(request)` ; si présent retourner ; sinon `fetch(request)` ; si `response.ok` → `cache.put(request, response.clone())` ; retourner la réponse (laisser l'erreur réseau remonter pour que le provider passe en `sdk-unavailable`) ;
   - mettre à jour le commentaire d'en-tête (cache runtime gstatic versionné ; autres cross-origin non interceptés).
2. `firestore.rules` :
   - `isValidPersonalRecord(data)` :
     ```
     data.keys().hasOnly(['status','owned_at','read_at','updated_at','note'])
     && data.keys().hasAll(['status','owned_at','read_at','updated_at'])
     && isValidStatus(data.status)
     && data.updated_at is timestamp
     && (data.owned_at == null || data.owned_at is timestamp)
     && (data.read_at == null || data.read_at is timestamp)
     && (data.status == 'to_buy' ? (data.owned_at == null && data.read_at == null) : true)
     && (data.status == 'owned' ? (data.owned_at != null && data.read_at == null) : true)
     && (data.status == 'read' ? (data.owned_at != null && data.read_at != null) : true)
     && (!('note' in data) || (data.note is string && data.note.size() > 0 && data.note.size() <= 1000))
     ```
   - profil `users/{userId}` : création et update exigent aussi `request.resource.data.createdAt is timestamp && request.resource.data.updatedAt is timestamp` (et `createdAt` inchangé en update) ; clés strictes conservées ;
   - `catalog_overrides` inchangé ;
   - en-tête : statut « fournies pour la Phase 3/4, non déployées ni testées sur émulateur ».
3. Vérifier le précache via le script Python du §0 (aucun manquant) ; `node --check service-worker.js`.

### Tâche 10 — Backend simulé + E2E Phase 3

**Fichiers** : `tests/mock_firebase_backend.js`, `tests/e2e_phase3.py`.

#### `tests/mock_firebase_backend.js` (script classique chargé par `add_init_script`)

- Définit `window.__MARVEL_TEST_FIREBASE_BACKEND__ = async () => createMockBackend(...)` et expose `window.__MARVEL_MOCK__`.
- Persistance dans `localStorage` sous préfixe `mock_fb:` (survit aux rechargements) :
  - `mock_fb:auth` (utilisateur courant ou absent), `mock_fb:profiles:<uid>`, `mock_fb:personal:<uid>` (dictionnaire d'enregistrements ISO), `mock_fb:flags` (JSON : `sdkFail`, `failNextWrite`, `failWriteId`, `failDelete`, `popupMode` ∈ `normal|blocked|closed|unauthorized-domain`, `delayMs`, `redirectPending`, `pending:<uid>:<comicId>` pour l'outbox hors-ligne).
- Backend simulé (contrat §2.2) :
  - `init()` : rejette si `sdkFail` ; sinon prépare les écouteurs `online` (flush outbox) ;
  - `onAuthChange(cb)` : stocke le callback, l'appelle immédiatement avec l'utilisateur stocké ou `null` ; retourne désabonnement ;
  - `getRedirectResult()` : si `redirectPending` → consomme le flag, écrit l'utilisateur `mock_google_user` (uid `google-uid-1`, displayName `Alex Lecteur`, email `alex@example.test`), appelle le callback auth et retourne l'utilisateur ; sinon `null` ;
  - `signInWithGoogle()` : selon `popupMode` : `blocked` → rejette `{ code:'auth/popup-blocked' }` ; `closed` → rejette `{ code:'auth/popup-closed-by-user' }` ; `unauthorized-domain` → rejette `{ code:'auth/unauthorized-domain' }` ; `normal` → attend `delayMs`, stocke l'utilisateur, appelle le callback, retourne l'utilisateur ;
  - `signInWithRedirect()` : pose `redirectPending = true` (le test recharge la page pour simuler le retour) ;
  - `signOut()` : efface `mock_fb:auth`, appelle le callback `null` ;
  - `isAdmin(raw)` : `raw.uid` dans `mock_fb:admins` (liste, vide par défaut) ;
  - `ensureProfile(user)` : écrit/met à jour `mock_fb:profiles:<uid>` avec `createdAt` conservé, `updatedAt` ISO ;
  - `subscribePersonal(uid, { onData, onError })` : mémorise les handlers en mémoire ; émet immédiatement (asynchronique `setTimeout 0`) l'état stocké `{ records, fromCache: false, hasPendingWrites: false }` ; expose `emitSnapshot(uid, meta)` ;
  - `setPersonal(uid, comicId, record)` :
    - `failNextWrite` ou `failWriteId === comicId` → rejette `new Error('Écriture refusée par le backend simulé')` (et consomme `failNextWrite` seulement) ;
    - hors-ligne (`navigator.onLine === false`) → stocke l'écriture dans l'outbox, émet un snapshot `{ fromCache:true, hasPendingWrites:true }` avec le cache local simulé, retourne une Promise résolue au flush online ;
    - en ligne → écrit dans `mock_fb:personal:<uid>`, émet d'abord un snapshot pending (`hasPendingWrites:true, fromCache:false`) avec enregistrement inclus, puis après `delayMs` (`defaut 120 ms`) émet un snapshot serveur (`fromCache:false, hasPendingWrites:false`), résout la Promise après l'émission serveur ;
  - `deleteAllPersonal(uid, ids)` : si `failDelete` → rejette ; sinon vide les ids écrits et émet un snapshot vide serveur ;
  - `deletePersonal` : idem pour un album.
- Contrôles `window.__MARVEL_MOCK__` :
  - `setFlag(name, value)` / `clearFlags()` (stocke dans `mock_fb:flags`) ;
  - `pushRemote(uid, comicId, record | null)` : modifie `mock_fb:personal:<uid>` et émet un snapshot serveur (simule un autre appareil) ;
  - `getPersonal(uid)`, `getAuth()`, `getProfile(uid)`, `getFlags()`, `getSubscribeCounts()` (debug).

#### `tests/e2e_phase3.py`

Helpers :
- `FIREBASE_CONFIG_JS` : module JS `enabled: true` + config factice valide (`apiKey: 'test-key'`, `authDomain: 'test.firebaseapp.com'`, `projectId: 'test-project'`, `storageBucket: 'test.appspot.com'`, `messagingSenderId: '1'`, `appId: '1:1:web:1'`, `adminEmails: []`).
- `new_fb_context(browser, config_js=FIREBASE_CONFIG_JS, flags=None, seed=None, viewport=...)` : `browser.new_context(service_workers='block')` ; route `**/assets/js/config/firebase.config.js` → fulfill JS ; `add_init_script(path=mock_firebase_backend.js)` ; init script optionnel pour flags/seed (avec sentinelle pour ne pas réécraser au reload). `page.goto(BASE_URL + '#/')` puis `wait_ready` (attention : dans les états invité/Firebase, `wait_ready` doit attendre la fin de l'initialisation ; préférer attendre un marqueur stable : absence de « Connexion au service… » ou `#page-root` non vide + `wait_for_function` sur le libellé sync attendu / `window.__MARVEL_MOCK__`).
- Assertions console : 0 erreur console/page (les erreurs réseau simulées côté mock ne doivent pas produire de `console.error` non maîtrisé ; si un scénario d'erreur attendu logue, utiliser le même mécanisme `allow_console_errors` que Phase 1 ou nettoyer après vérification).

Suites attendues :
1. **Config incomplète** (route config `enabled: true` + `apiKey: ''`) : chip/label « Configuration Firebase incomplète », invité, catalogue 37 albums, bouton connexion désactivé + message dans la modale, progression invité locale fonctionnelle.
2. **SDK indisponible** (flag `sdkFail`) : label « Synchronisation indisponible » + détail, invité, catalogue consultable, statut modifiable et persistant dans `personal:guest`.
3. **Invité nominal & admin masquée** : label « Mode invité », aucune `.nav-link` Administration, `#/admin` affiche « Phase 4 », modale profil invité (bouton connexion, pas de reset démo), aucune donnée seed démo (stats 0), changement de statut → `marvel_archive_v1:personal:guest` mis à jour, label toujours « Mode invité » (aucune fausse synchro).
4. **Connexion Google popup** : clic `#profile-signin-btn` → chip nom « Alex Lecteur », label « Synchronisé », profil simulé créé (`getProfile('google-uid-1')` avec email), nav admin toujours absente, modale fermée ou rouverte connectée (email, bouton déconnexion).
5. **Statuts connectés + persistance + rechargement** : changer un statut via `select[data-status-select]` → collecter les libellés du chip sync via `MutationObserver` (ou échantillonnage) : présence de « Synchronisation… » puis « Synchronisé » ; enregistrement dans `getPersonal('google-uid-1')` ; cache `marvel_archive_v1:personal:cache:google-uid-1` ; `page.reload()` → session restaurée connectée, cache/état OK, « Synchronisé ».
6. **Mise à jour distante** : `window.__MARVEL_MOCK__.pushRemote('google-uid-1', comicId, record)` → l'UI (dashboard/collection) reflète le nouveau statut sans rechargement, chip reste synchronisé.
7. **Migration cloud vide** : invité avec 2 statuts → connexion → cloud reçoit les 2, toast « 2 albums importés », `personal:guest` vidé, cache uid écrit, état « Synchronisé ».
8. **Migration avec conflits** : invité = A local plus récent, B local plus ancien, C local seul ; cloud = A plus ancien, B plus récent, D cloud seul → après connexion : cloud A = version locale, B = version cloud, C ajouté, D conservé ; 2 albums importés (A + C) ; `personal:guest` vidé.
9. **Migration en échec partiel** : invité 2 albums, flag `failWriteId` sur le 2e → cloud contient le 1er, pas le 2e ; `personal:guest` **conservé** avec les 2 ; état `error` + toast « Import incomplet » ; après suppression du flag et reconnexion (ou reload avec session) la migration se termine et vide l'invité.
10. **Erreur d'écriture** : connecté, flag `failNextWrite`, changement de statut → statut optimiste affiché + cache local mis à jour, toast d'échec, label « Synchronisation indisponible » (mode `error`), cloud inchangé ; écriture suivante réussie → « Synchronisé » et cloud à jour.
11. **Hors-ligne / retour réseau** : connecté et synchronisé → `ctx.set_offline(True)` (ou événement `offline` + `navigator.onLine` simulé si nécessaire) → label « Hors ligne — en attente » ; changement de statut hors-ligne → cache local à jour, label hors-ligne ; `ctx.set_offline(False)` → l'outbox mock est vidée, snapshots pending puis serveur, cloud à jour, label « Synchronisé ».
12. **Déconnexion** : connecté avec progression → clic `#profile-signout-btn` → chip « Mode invité », `getAuth()` null, la progression affichée est celle de l'invité (vide après migration), le cloud du compte est conservé, cache uid non chargé en invité.
13. **Effacement progression** : (a) invité : bouton local → confirmation annulée puis confirmée → `personal:guest` vide, stats 0 ; (b) connecté : bouton compte → annulation puis confirmation → cloud vide, cache uid supprimé, UI/stats à 0, label honnête ; (c) échec `failDelete` → toast erreur, état `error`, cloud/cache conservés.
14. **Popup bloquée → redirection** : flag `popupMode = 'blocked'` → clic connexion → `redirectPending` posé ; `page.reload()` → `getRedirectResult` consomme, session connectée restaurée, chip « Synchronisé ». **Popup fermée** : `popupMode='closed'` → message neutre « Connexion annulée. » dans `#profile-error`, aucun toast d'erreur, reste invité. **Domaine non autorisé** : `popupMode='unauthorized-domain'` → message français explicite.
15. **Admin cachée / route Phase 4** couverte en 3 ; **mobile 390 px** : invité + connecté + modale profil + écran admin Phase 4 sans débordement horizontal (`document.documentElement.scrollWidth <= innerWidth`), captures `tests/screenshots/e2e-phase3-*.png`.
16. **Non-régression Phase 1** : relancer `tests/e2e_phase1.py` → 14/14.

> Les tests doivent vérifier les textes/IDs exacts définis en Tâche 8. En cas de divergence de timing avec le mock, augmenter `delayMs` du mock (ex. 200 ms) plutôt que d'assouplir les assertions d'honnêteté (ex. ne jamais accepter « Synchronisé » avant le snapshot serveur).

### Tâche 11 — Captures, documentation, validation finale

1. Rafraîchir les captures `tests/screenshots/` desktop 1440 + mobile 390 :
   - mode démo inchangé (dashboard, bibliothèque, catégorie, fiche, collection, parcours, admin, 404, modale profil) ;
   - captures Phase 3 simulées : invité, modale invité, connecté/synchronisé, hors-ligne, erreur de synchro, migration, admin Phase 4, mobile.
   - Inspecter visuellement plusieurs captures clés (dashboard desktop/mobile, modale profil Firebase, admin Phase 4) avec l'outil de lecture d'image.
2. Réécrire `docs/FIREBASE-SETUP.md` (guide pas-à-pas) :
   - statut : code Phase 3 livré et testé avec backend simulé ; **pas encore validé avec un vrai projet Firebase** ;
   - étapes : créer le projet → activer Authentication Google → créer Firestore (production, région) → enregistrer l'app Web → coller la config dans `assets/js/config/firebase.config.js` → passer `enabled: true` → domaines autorisés (localhost + Netlify) → script Node `set-admin.js` pour custom claim `admin` (exemple hors application) → `firebase deploy --only firestore:rules,firestore:indexes` (ou copier-coller des règles dans la console) → checklist de validation réelle (connexion popup, migration, multi-appareils, hors-ligne, déconnexion, effacement, admin Phase 4 masquée) ;
   - rappels sécurité (config Web publique ≠ secret, jamais de clé privée, ne pas désactiver les règles, règles non testées sur émulateur).
3. Mettre à jour :
   - `README.md` : statut Phase 3 (Firebase optionnel désactivé par défaut), arborescence avec les nouveaux modules, commandes des tests unitaires + E2E Phase 3, étapes pour activer Firebase (lien guide), limites honnêtes ;
   - `docs/ARCHITECTURE.md` : couches session/auth/sync, flux de démarrage, tableau des états de synchro, SDK dynamique + cache SW, migration/fusion, admin Phase 4 ;
   - `docs/DATA-MODEL.md` : clés localStorage (`personal:demo-local`, `personal:guest`, `personal:cache:<uid>`), modèle Firestore réel (`users/{uid}`, `users/{uid}/personal/{comicId}` avec Timestamps), règles de fusion, conversion ISO ↔ Timestamp ;
   - spec : ajouter `session.service.js` à l'arborescence.
4. Validation finale complète :
   - `node --test tests/unit_personal_merge.test.mjs` → vert ;
   - `python3 -u tests/e2e_phase1.py` → **14/14** ;
   - `python3 -u tests/e2e_phase3.py` → toutes suites vertes, 0 erreur console (hors scénarios d'erreur explicitement maîtrisés) ;
   - script de vérification du précache → aucun manquant ;
   - grep d'hygiène : aucune mention « Phase 1 » trompeuse dans les textes utilisateur Firebase (sauf bannière admin locale démo et libellés historiques légitimes), aucune fausse promesse « synchronisé » hors états réels ;
   - arrêter le serveur de test proprement (PID, pas `pkill -f`).
5. Livraison : synthèse française honnête — ce qui est validé (démo 14/14, unitaires, E2E simulé), ce qui reste à valider par l'utilisateur (vrai projet Firebase, règles déployées, test Google réel), prochaine étape (Phase 4 administration partagée).

---

## 4. Points de vigilance transverses

- **Honnêteté avant tout** : « Synchronisé » uniquement après snapshot serveur sans écriture en attente ; « Configuration Firebase incomplète » et « Synchronisation indisponible » toujours explicites ; aucun seed démo en mode Firebase ; aucune donnée personnelle dans `catalog.json`.
- **Séparation des stockages** : invité = `personal:guest`, compte = `personal:cache:<uid>` (cache uniquement), démo = `personal:demo-local`. Le cache d'un compte ne doit jamais devenir la progression invitée après déconnexion.
- **Invariants métier** : `read` ⇒ `owned_at` + `read_at` non nuls ; `owned` ⇒ `owned_at` non nul, `read_at` nul ; `to_buy` ⇒ les deux nuls ; `updated_at` toujours présent. Le client (`sanitizeRecord`) et les règles Firestore les imposent tous les deux.
- **Races auth/snapshot** : toujours vérifier `uid === activeUid` avant tout `setState` déclenché par un callback asynchrone ; se désabonner avant de changer de compte ; ignorer les snapshots tardifs.
- **Dates** : stockage local en chaînes ISO ; Firestore en `Timestamp` ; conversion centralisée dans `firebase.provider.js` ; ne jamais envoyer de chaîne ISO brute aux règles qui exigent `is timestamp`.
- **Migration** : ne vider l'invité qu'après succès de **toutes** les écritures ; en cas d'échec partiel, conserver l'invité et signaler l'import incomplet.
- **Test hook** : `__MARVEL_TEST_FIREBASE_BACKEND__` réservé aux tests ; ne pas l'utiliser dans le code applicatif hors `firebase.provider.js`.
- **Phase 1 non-régression** : chemins `enabled: false` strictement inchangés (auth démo, seed démo, sync « Stockage local », admin locale, modale reset). Les tests Phase 1 ne doivent pas être modifiés, sauf nécessité absolue à documenter.
- **Pas de dépendance npm / build** : uniquement des imports dynamiques CDN épinglés `11.6.0`, précachés par le SW après première connexion.
- **Ne jamais prétendre** que Firebase réel, les règles ou l'émulateur sont validés : la validation réelle dépend de la création du projet Firebase par l'utilisateur (guide fourni).

---

## 5. Checklist de sortie

- [ ] `personal.merge.js` + tests unitaires fusion verts
- [ ] `sync.service.js` états honnêtes + tests unitaires verts
- [ ] `firebase.provider.js` (validation, SDK dynamique, backend réel, hook test)
- [ ] `auth.service.js` (Google popup/redirect, admin claim, erreurs traduites, `canAccessAdmin` intact)
- [ ] `personal.remote.js` + `session.service.js` (cache uid, migration/fusion, courses, hors-ligne)
- [ ] `actions.js` / `app.js` / `bootstrap.js` intégrés (démo inchangée, Firebase async)
- [ ] UI : layout (nav admin masquée, états sync), modale profil Firebase, admin Phase 4, CSS, footer
- [ ] `service-worker.js` v4 (nouveaux modules + cache-first gstatic) et précache vérifié
- [ ] `firestore.rules` renforcées (non déployées, non testées émulateur)
- [ ] `tests/mock_firebase_backend.js` + `tests/e2e_phase3.py` verts (tous scénarios §Tâche 10)
- [ ] `tests/e2e_phase1.py` 14/14
- [ ] captures desktop/mobile rafraîchies et inspectées
- [ ] docs (`FIREBASE-SETUP.md`, `README.md`, `ARCHITECTURE.md`, `DATA-MODEL.md`, spec) à jour
- [ ] synthèse finale honnête : validé simulé vs à valider en réel
