# Plan d'implémentation — Phase 4 : administration partagée du catalogue (Firestore)

**Date** : 2026-12-19
**Spécification de référence** : `docs/superpowers/specs/2026-12-19-phase4-admin-shared-design.md` (validée par l'utilisateur)
**Objectif** : permettre à un administrateur (`custom claim admin === true`) de créer, modifier, supprimer, restaurer et réinitialiser des surcharges du catalogue dans Cloud Firestore (`catalog_overrides/{comicId}`), lues publiquement en temps réel par tous les visiteurs et fusionnées avec le JSON de base immuable, avec métadonnées auteur/date, états honnêtes et **zéro régression** du mode démo Phase 1 / de la Phase 3.

> **Contexte projet** : HTML5/CSS3/JS Vanilla, modules ES natifs, aucun build, aucun npm. Dépôt git `main` suivi par `origin` (`DjoAHP/marvel-archive`) ; push sur `main` ⇒ déploiement automatique Netlify (`https://marvel-archive-app.netlify.app`). Le serveur de test local tourne sur `http://127.0.0.1:4173/`.
>
> **Honnêteté** : les tests automatisés utilisent le backend simulé (`tests/mock_firebase_backend.js`) et des tests unitaires Node. Les règles `firestore.rules` ne sont **pas** testées sur émulateur (Java/Firebase CLI absents) : elles sont relues, puis publiées et vérifiées par l'utilisateur en réel. Ne jamais présenter la validation réelle comme acquise.

---

## 0. Commandes de référence

```bash
# Racine du projet (WSL)
cd /mnt/c/dev/14_MARVEL_archive/MARVEL_archive_app

# Serveur local (vérifier d'abord s'il tourne déjà)
curl -sI http://127.0.0.1:4173/ | head -1
# sinon :
nohup python3 -m http.server 4173 --bind 127.0.0.1 >/tmp/opencode/marvel_http.log 2>&1 &

# Tests unitaires existants (attendu 11/11)
node --test tests/unit_personal_merge.test.mjs
# Nouveaux tests unitaires Phase 4
node --test tests/unit_phase4_admin_remote.test.mjs

# Non-régression démo (Firebase désactivé) — attendu 14/14
python3 -u tests/e2e_phase1.py
# E2E Phase 3 (backend simulé) — attendu 17/17
python3 -u tests/e2e_phase3.py
# E2E Phase 4 (backend simulé) — toutes suites vertes
python3 -u tests/e2e_phase4.py

# Vérifier le précache du service worker contre les fichiers réels
python3 - <<'PY'
import re, os
s = open('service-worker.js').read()
m = re.search(r'const PRECACHE_URLS = \[(.*?)\];', s, re.S)
urls = re.findall(r"^\s*'(\.[^']+)'", m.group(1), re.M)
print('precache', len(urls), 'manquants', [u for u in urls if not os.path.exists(u[2:] or 'index.html')])
PY

# Vérification syntaxique rapide des modules modifiés/créés
for f in assets/js/data/admin.remote.js assets/js/services/catalog-sync.service.js assets/js/components/admin-form.js assets/js/pages/admin-shared.page.js; do node --check "$f" || exit 1; done
```

Pièges connus :
- Ne jamais faire `pkill -f "http.server 4173"` (tue le shell courant) : utiliser `ps aux | grep "[h]ttp.server"` puis `kill <pid>`.
- Les tests E2E bloquent le service worker (`service_workers: 'block'`) ; le test PWA dédié reste dans `e2e_phase1.py`.
- Après toute modification d'un fichier précaché, incrémenter `CACHE_VERSION` et vérifier `PRECACHE_URLS`.
- Ne jamais modifier `firebase.config.js` ni afficher ses valeurs dans la synthèse ; les tests remplacent la config par route Playwright.

---

## 1. Architecture cible et fichiers

### Nouveaux fichiers

| Fichier | Rôle |
|---|---|
| `assets/js/data/admin.remote.js` | Fonctions pures : `normalizeOverrideDocs`, `buildOverrideDocument`, `estimateOverrideBytes`, `MAX_OVERRIDE_DOCUMENT_BYTES`, `deriveCatalogSync`, `translateCatalogError`. Aucun import navigateur (testable sous Node). |
| `assets/js/services/catalog-sync.service.js` | Abonnement public temps réel aux surcharges (`startCatalogSync`, `retryCatalogSync`, `refreshCatalogConnectivity`, `reportCatalogError`), fusion avec `mergeCatalog`, état `catalogSync`. |
| `assets/js/components/admin-form.js` | Formulaire d'album extrait et partagé (`openComicForm({ comic, mode: 'local'|'shared', onSave })`), IDs/classes/validations locales conservés. |
| `assets/js/pages/admin-shared.page.js` | Écran « Administration partagée » (bandeau, statut réel, stats, tableau, albums masqués, actions, modales de suppression/restauration/reset renforcé). |
| `tests/unit_phase4_admin_remote.test.mjs` | Tests unitaires Node (`node:test`) des fonctions pures + `deriveCatalogSync`. |
| `tests/e2e_phase4.py` | 15 suites E2E Playwright avec backend simulé étendu (voir Tâche 11). |
| `docs/superpowers/plans/2026-12-19-phase4-admin-shared.md` | Ce plan. |

### Fichiers modifiés

| Fichier | Modification |
|---|---|
| `assets/js/config/app.config.js` | `version: '0.4.0'`, `phase: 4` ; `cover.maxUploadBytesRemote: 420 * 1024`, `cover.maxDataUrlChars: 600000`, `admin.maxOverrideDocumentBytes: 900 * 1024`. |
| `assets/js/core/constants.js` | `DATA_STATUS.shared = { label: 'Ajout partagé', tone: 'info' }`. |
| `assets/js/core/store.js` | `overrideMeta: {}`, `catalogSync: { status:'idle', fromCache:false, hasPendingWrites:false, hasSnapshot:false, error:null }`, `ui.admin.showHidden: false`. |
| `assets/js/core/bootstrap.js` | Mode Firebase : ne lit plus `loadOverrides()` ; `overrides` vide, `overrideMeta: {}`, `catalog = mergeCatalog(baseComics, vide)`. Mode démo inchangé. |
| `assets/js/services/firebase.provider.js` | Backend réel + contrat étendu : `subscribeCatalogOverrides`, `setCatalogOverride`, `deleteCatalogOverride`, `deleteCatalogOverrides`. |
| `assets/js/core/actions.js` | Actions locales inchangées + `saveSharedComic`, `deleteSharedComic`, `restoreSharedComic`, `resetSharedCatalog` (garde admin, taille, en ligne/hors-ligne, erreurs traduites, reset renforcé). |
| `assets/js/services/catalog-sync.service.js` | Voir ci-dessus. |
| `assets/js/core/actions.js` | Voir ci-dessus. |
| `assets/js/components/admin-form.js` | Voir ci-dessus. |
| `assets/js/pages/admin.page.js` | Suppression du placeholder `renderAdminPhase4` ; aiguillage Firebase (vérification droits / accès restreint adapté / écran partagé) ; branche démo inchangée ; utilise `openComicForm` extrait. |
| `assets/js/pages/admin-shared.page.js` | Voir ci-dessus. |
| `assets/js/app.js` | Appel `startCatalogSync()` après la tentative de session Firebase (import depuis `services/catalog-sync.service.js`). |
| `assets/js/components/layout.js` | Nav « Administration » visible dès `canAccessAdmin(state.user)` même en Firebase (`adminEnabled = isAdmin`). |
| `assets/js/components/profile-modal.js` | Branche Firebase : lien « Administration partagée » si admin, texte catalogue adapté ; branche démo **inchangée**. |
| `assets/js/pages/comic.page.js` | Encart `data_status === 'shared'` honnête ; `demo`/`local` inchangés. |
| `assets/js/services/cover.service.js` | Mention `PARTAGÉ` pour `data_status === 'shared'`. |
| `assets/js/utils/dom.js` | Aucun changement prévu. |
| `assets/css/pages.css` | Styles complémentaires : bannière partagée, `.admin-sync` (badge statut + bouton retry), `.admin-origin__meta`, `.admin-origin` en colonne, `.admin-hidden-toggle`, lignes masquées `.admin-row--hidden`, `.reset-confirm` (champ de confirmation + erreurs), adaptations mobile 390 px. |
| `service-worker.js` | `CACHE_VERSION = 'v7'` + précache des 4 nouveaux modules. |
| `firestore.rules` | Bloc `catalog_overrides` durci (validation stricte) ; `users/{uid}` inchangé. |
| `tests/mock_firebase_backend.js` | Stockage `mock_fb:overrides` + outbox `mock_fb:catalogOutbox`, méthodes catalogue partagé, flags, API `__MARVEL_MOCK__` étendue, compatibilité totale Phase 3. |
| `tests/e2e_phase3.py` | Mise à jour des assertions placeholder « Phase 4 » (accès invité, admin partagée) ; reste vert. |
| `tests/e2e_phase1.py` | **Aucune modification.** Doit rester 14/14. |
| `README.md`, `docs/ARCHITECTURE.md`, `docs/DATA-MODEL.md`, `docs/FIREBASE-SETUP.md` | Statut et documentation Phase 4. |

---

## 2. Contrats clés

### 2.1 `assets/js/data/admin.remote.js` (fonctions pures)

```js
export const OVERRIDE_KINDS = ['created', 'updated', 'deleted'];
export const MAX_OVERRIDE_DOCUMENT_BYTES = 900 * 1024;

/** Surcharges vides compatibles mergeCatalog. */
export function emptyOverrides() // { created: {}, updated: {}, deleted: [] }

/**
 * Normalise les documents Firestore `catalog_overrides` (objet { [comicId]: doc }).
 * doc = { id, kind, comic, updated_at (ISO|null), updated_by, updated_by_name }
 * - doc inconnu / kind hors enum / created|updated sans comic valide (objet + comic.id === id) → ignoré (console.warn) ;
 * - deleted → ajoute l'id à deleted (dédupliqué, trié localeCompare pour déterminisme) ;
 * - meta[id] = { kind, updated_at, updated_by, updated_by_name } pour chaque doc valide ;
 * @returns {{ overrides: { created: object, updated: object, deleted: string[] }, meta: object }}
 */
export function normalizeOverrideDocs(docs = {})

/**
 * Construit le document Firestore complet à écrire.
 * { comicId, kind, comic = null, user, now = new Date().toISOString() }
 * - kind invalide → throw Error ;
 * - user sans uid → throw Error('Administrateur non identifié.') ;
 * - created/updated : comic doit être un objet avec comic.id === comicId, sinon throw Error ;
 * - deleted : force comic = null ;
 * - updated_by_name = (user.displayName || user.email || 'Administrateur').trim().slice(0, 80) || 'Administrateur'.
 * @returns {{ id, kind, comic, updated_at, updated_by, updated_by_name }}
 */
export function buildOverrideDocument({ comicId, kind, comic = null, user, now })

/** Taille UTF-8 réelle du document sérialisé (TextEncoder). */
export function estimateOverrideBytes(doc)

/**
 * Dérive l'état d'affichage des surcharges partagées selon les priorités validées :
 * 1. error → status 'error', label 'Surcharges partagées inaccessibles', detail = translateCatalogError(error)
 * 2. online === false && hasSnapshot → 'offline' / 'Hors ligne — surcharges en cache'
 * 3. online === false && !hasSnapshot → 'offline' / 'Hors ligne — catalogue de base affiché'
 * 4. hasPendingWrites → 'syncing' / 'En attente de confirmation…'
 * 5. fromCache → 'syncing' / 'Chargement des surcharges…'
 * 6. sinon → 'synced' / 'Surcharges synchronisées'
 * @returns {{ status: 'error'|'offline'|'syncing'|'synced', label: string, detail: string }}
 */
export function deriveCatalogSync({ online = true, fromCache = false, hasPendingWrites = false, error = null, hasSnapshot = false } = {})

/**
 * Traduit une erreur Firestore en message français explicite :
 * permission-denied → « Droits administrateur requis (custom claim admin) ou règle Firestore refusée. »
 * unavailable / deadline-exceeded → « Cloud Firestore est momentanément injoignable. Vérifiez le réseau puis réessayez. »
 * invalid-argument → « Document refusé par les règles de validation Firestore (champs ou taille invalides). »
 * resource-exhausted → « Limite de taille ou de quota Firestore atteinte pour ce document. »
 * unauthenticated → « Session Firebase absente ou expirée : reconnectez-vous avec un compte administrateur. »
 * défaut → `Écriture Firestore impossible (${code || error?.message || 'erreur inconnue'}).`
 */
export function translateCatalogError(error)
```

Notes d'implémentation :
- `normalizeOverrideDocs` clone les fiches (`JSON.parse(JSON.stringify(...))`) pour qu'aucune référence partagée ne soit mutée par le store.
- `buildOverrideDocument` clone aussi `comic` ; ne laisse jamais de clé `undefined` (Firestore les rejette).
- `deleted` est un tableau trié d'ids uniques ; `mergeCatalog` accepte cette forme telle quelle.
- `deriveCatalogSync` retourne aussi `detail` pour l'interface ; les statuts `idle` et `unavailable` sont gérés par le service/store, pas par cette dérivation.

### 2.2 `assets/js/services/catalog-sync.service.js`

État module : `unsubscribeCatalog = null`, `generation = 0`, `started = false`, `onlineBound = false`, `lastMeta = { fromCache: false, hasPendingWrites: false }`, `hasSnapshot = false`, `lastError = null`.

```js
export function startCatalogSync()      // idempotent ; no-op si !FIREBASE_CONFIG.enabled
export function retryCatalogSync()      // désabonne puis réabonne ; statut 'syncing' bref
export function refreshCatalogConnectivity(online = navigator.onLine !== false)
export function reportCatalogError(error) // statut 'error' temporaire (rejet d'écriture en arrière-plan) ; effacé au prochain snapshot
```

Comportement :
1. `startCatalogSync()` :
   - si `!FIREBASE_CONFIG.enabled` ou déjà `started` → return ;
   - `started = true` ; lie une seule fois `window.addEventListener('online', () => refreshCatalogConnectivity(true))` et `offline` (false) ;
   - `backend = authService.getBackend()`. Si absent ou `state.sync?.mode` ∈ `['config-error','sdk-unavailable']` → `setState({ catalogSync: { status:'unavailable', fromCache:false, hasPendingWrites:false, hasSnapshot:false, error:null } })` (aucun abonnement, aucun `console.error`).
   - sinon `connect()`.
2. `connect()` : `generation += 1` ; `const gen = generation` ; `setState({ catalogSync: { ...current, status:'syncing', error:null } })` (label « Chargement des surcharges… ») ; `unsubscribeCatalog = backend.subscribeCatalogOverrides({ onData, onError })` où les callbacks ignorent si `gen !== generation`.
3. `onData(snapshot)` :
   - `lastMeta = { fromCache: Boolean(snapshot.fromCache), hasPendingWrites: Boolean(snapshot.hasPendingWrites) }` ; `hasSnapshot = true` ; `lastError = null` ;
   - `const { overrides, meta } = normalizeOverrideDocs(snapshot.docs)` ;
   - `const state = getState()` ; `const catalog = mergeCatalog(state.baseComics, overrides)` ;
   - `const status = deriveCatalogSync({ online: navigator.onLine !== false, ...lastMeta, hasSnapshot: true })` ;
   - `setState({ overrides, overrideMeta: meta, catalog, catalogSync: { status: status.status, fromCache: lastMeta.fromCache, hasPendingWrites: lastMeta.hasPendingWrites, hasSnapshot: true, error: null } })`.
4. `onError(error)` : `lastError = error` ; garder `overrides/catalog` inchangés (dernier état confirmé) ; `setState({ catalogSync: { ...current, status:'error', error } })` (aucun `console.error` non maîtrisé).
5. `retryCatalogSync()` : si non `started` ou backend absent → return ; `stopSubscription()` ; `lastError = null` ; `connect()`.
6. `refreshCatalogConnectivity(online)` : ne rien faire si `!started` ou statut `unavailable`/`idle` ; recalculer `deriveCatalogSync({ online, ...lastMeta, error: lastError, hasSnapshot })` et mettre à jour `catalogSync` (conserver les flags et `error: lastError`).
7. `reportCatalogError(error)` : si `!started` → return ; `lastError = error` ; passer `catalogSync.status = 'error'`, `error` ; les snapshots suivants remettent l'état réel.

Ne jamais toucher `state.overrides` en mode démo ; ne jamais écrire dans `localStorage`.

### 2.3 `assets/js/services/firebase.provider.js` — ajouts au backend réel

Helper interne `toIsoDate` déjà présent (gère Timestamp, chaîne ISO, Date).

- `fromFirestoreOverride(id, data)` : `{ id, kind: raw.kind || '', comic: raw.comic ?? null, updated_at: toIsoDate(raw.updated_at), updated_by: raw.updated_by || '', updated_by_name: raw.updated_by_name || '' }`.
- `toFirestoreOverride(doc)` : `{ id: doc.id, kind: doc.kind, comic: doc.comic ? JSON.parse(JSON.stringify(doc.comic)) : null, updated_at: timestamp(doc.updated_at), updated_by: doc.updated_by, updated_by_name: doc.updated_by_name }` ; `updated_at` non convertible → `fsMod.Timestamp.now()`.
- `subscribeCatalogOverrides({ onData, onError } = {})` :
  ```js
  const colRef = fsMod.collection(db, 'catalog_overrides');
  return fsMod.onSnapshot(
    colRef,
    { includeMetadataChanges: true },
    (snapshot) => {
      const docs = {};
      snapshot.forEach((docSnap) => { docs[docSnap.id] = fromFirestoreOverride(docSnap.id, docSnap.data()); });
      if (typeof onData === 'function') {
        onData({
          docs,
          fromCache: Boolean(snapshot.metadata?.fromCache),
          hasPendingWrites: Boolean(snapshot.metadata?.hasPendingWrites)
        });
      }
    },
    (error) => { if (typeof onError === 'function') onError(error); }
  );
  ```
- `setCatalogOverride(comicId, doc)` → `await fsMod.setDoc(fsMod.doc(db, 'catalog_overrides', comicId), toFirestoreOverride(doc));`.
- `deleteCatalogOverride(comicId)` → `await fsMod.deleteDoc(fsMod.doc(db, 'catalog_overrides', comicId));`.
- `deleteCatalogOverrides(comicIds = [])` : ids uniques non vides ; `return` si vide ; boucle par lots de 450 avec `fsMod.writeBatch(db)`, `batch.delete(fsMod.doc(db, 'catalog_overrides', id))`, `await batch.commit()` (rejette à la première erreur ; les lots précédents restent supprimés).

### 2.4 `assets/js/core/store.js`

Ajouts à l'état initial (rien d'autre ne change) :

```js
overrideMeta: {},            // { [comicId]: { kind, updated_at, updated_by, updated_by_name } }
catalogSync: {
  status: 'idle',            // idle | syncing | synced | offline | error | unavailable
  fromCache: false,
  hasPendingWrites: false,
  hasSnapshot: false,
  error: null
},
ui: { ..., admin: { q: '', showHidden: false } }
```

### 2.5 `assets/js/core/bootstrap.js`

```js
// Mode Firebase : le JSON de base est la seule source au démarrage ; les
// surcharges Firestore arrivent par l'abonnement public (catalog-sync).
// Les overrides localStorage ne sont ni lus ni modifiés dans ce mode.
const overrides = FIREBASE_CONFIG.enabled
  ? { created: {}, updated: {}, deleted: [] }
  : loadOverrides();
const catalog = mergeCatalog(baseComics, overrides);
```

`setState` ajoute `overrideMeta: {}`. Le reste (chargement `personal`, scope, seed démo) est inchangé. Vérifier que `loadOverrides` n'est jamais appelé en Firebase (test E2E : pré-seeder `marvel_archive_v1:admin_overrides` et vérifier que le catalogue reste les 37 albums de base).

### 2.6 `assets/js/core/actions.js` — actions partagées (ajout, locales inchangées)

Helpers internes :
- `isOnline()` → `typeof navigator === 'undefined' ? true : navigator.onLine !== false`.
- `sharedAdminGuard()` → `if (!FIREBASE_CONFIG.enabled || !canAccessAdmin(getState().user)) return { ok:false, error: new Error('Droits administrateur requis (custom claim admin).'), code:'permission-denied' }` ; vérifie aussi `authService.getBackend()` (sinon `{ ok:false, message:'Service Firebase indisponible.' }`).
- `overrideIdsFromState(state)` → union unique de `Object.keys(overrides.created)`, `Object.keys(overrides.updated)`, `overrides.deleted`, `Object.keys(overrideMeta)`.
- `runSharedWrite(startWrite, successMessage)` : factorise l'en ligne/hors-ligne honnête :
  - si `!isOnline()` au départ : lancer `const promise = startWrite()` ; attacher `promise.then(() => toast(successMessage))` et `promise.catch((error) => { reportCatalogError(error); toast(translateCatalogError(error), { type:'error' }); })` ; `toast('Hors-ligne : modification en attente de synchronisation.', { type:'info' })` ; retourner `Promise.resolve({ ok:true, pending:true })`.
  - en ligne : `const promise = startWrite()` ; course avec un écouteur `window.addEventListener('offline', onOffline, { once:true })` :
    - offline pendant l'attente → même traitement d'arrière-plan que ci-dessus + toast d'attente, résoudre `{ ok:true, pending:true }` ;
    - résolution → retirer l'écouteur, `toast(successMessage)`, retourner `{ ok:true }` ;
    - rejet → retirer l'écouteur, `reportCatalogError(error)`, retourner `{ ok:false, error, code: error?.code }` (pas de toast ici : le formulaire/modal affiche l'erreur inline ; pour les actions sans modale, l'appelant/UI affiche le message).

Actions exportées :

| Action | Comportement |
|---|---|
| `saveSharedComic(comic)` | Garde ; `kind = state.baseIds.includes(comic.id) ? 'updated' : 'created'` ; `doc = buildOverrideDocument({ comicId: comic.id, kind, comic, user: state.user })` ; si `estimateOverrideBytes(doc) > MAX_OVERRIDE_DOCUMENT_BYTES` → `{ ok:false, error: new Error('Document trop volumineux (limite 900 Ko) : réduisez la couverture ou le texte.'), code:'too-large' }` sans appel réseau ; sinon `runSharedWrite(() => backend.setCatalogOverride(comic.id, doc), isNew ? 'Album ajouté au catalogue partagé.' : 'Album enregistré dans le catalogue partagé.')` (`isNew = kind === 'created'`). |
| `deleteSharedComic(comicId)` | Garde ; `isBase = state.baseIds.includes(comicId)` ; si base → doc tombstone `buildOverrideDocument({ comicId, kind:'deleted', comic:null, user })` puis `setCatalogOverride` ; sinon `deleteCatalogOverride(comicId)` ; message succès base : `Album masqué pour tous les visiteurs.`, créé : `Album retiré du catalogue partagé.` |
| `restoreSharedComic(comicId)` | Garde ; `deleteCatalogOverride(comicId)` ; message : `Album restauré pour tous les visiteurs.` |
| `resetSharedCatalog()` | Garde ; si `!isOnline()` → `{ ok:false, error: new Error('Réinitialisation indisponible hors-ligne : reconnectez-vous pour éviter une file de suppressions ambiguë.') }` ; `ids = overrideIdsFromState(state)` ; si vide → `{ ok:true }` ; `await backend.deleteCatalogOverrides(ids)` ; succès → toast `Surcharges partagées réinitialisées : catalogue JSON de base restauré.` et `{ ok:true }` ; échec → `reportCatalogError(error)` et `{ ok:false, error, remaining: ids.length }` (pas de toast de succès). |

Les actions locales `saveCatalogComic`, `deleteCatalogComic`, `restoreCatalogComic`, `resetCatalogOverrides` restent **strictement inchangées**.

### 2.7 `assets/js/components/admin-form.js` (extraction)

Export : `openComicForm({ comic = null, mode = 'local', onSave })`.

- Contenu déplacé depuis `admin.page.js` : `textField`, `textareaField`, `selectField`, `escapeCoverPreview`, `formMarkup`, `splitList`, `splitLines`, `resolveEra`, `fileToResizedDataUrl`, `openComicForm` → `openComicForm` paramétré.
- IDs, noms de champs, classes et validations **identiques** : `#comic-form`, `#comic-form-errors`, `#comic-cover-file`, `#comic-cover-remove`, `#comic-cover-preview`, `#comic-form-title`, `input[name="cover"]`, `select[name="edition_type"]`, etc.
- `mode === 'local'` :
  - textes strictement conservés (`form__lede` : « Les champs marqués d'un astérisque sont obligatoires. En Phase 1, les modifications sont enregistrées dans ce navigateur uniquement. ») ;
  - limite d'upload `APP_CONFIG.cover.maxUploadBytes` (900 Ko), pas de contrôle `maxDataUrlChars` ;
  - `data_status: comic?.data_status || 'local'` ;
  - `onSave(payload)` synchrone (retour `{ ok, error }`) ; comportement et messages identiques (quota, stockage, `closeModal('saved')`).
- `mode === 'shared'` :
  - `form__lede` : « Enregistré dans Firestore et publié pour tous les visiteurs. Le JSON d’origine reste intact : une surcharge partagée est créée. » ; en édition d'une fiche de base (`comic && !comic._origin !== 'local'` → utiliser `comic._origin === 'base'`) : mention « La fiche JSON d’origine reste intacte ; votre modification devient une surcharge partagée visible par tous. » ;
  - hint couverture : image redimensionnée à 640 px max, limite `420 Ko` (valeur calculée depuis `maxUploadBytesRemote`), « publiée pour tous les visiteurs » ;
  - upload : rejeter si octets estimés > `maxUploadBytesRemote` **ou** si `dataUrl.length > maxDataUrlChars` (message : « La couverture dépasse la limite de publication partagée (420 Ko / 600 000 caractères). Choisissez une image plus légère. ») ;
  - validation identique ; payload `data_status: comic?.data_status || 'shared'` ;
  - soumission : `event.preventDefault()` ; bouton submit désactivé, libellé « Enregistrement… » ; `let result; try { result = await onSave(payload); } catch (error) { result = { ok:false, error }; }` ; `result.ok` (y compris `pending: true`) → `closeModal('saved')` ; échec → réactiver le bouton (libellé d'origine), afficher l'erreur traduite (`result.error?.code ? translateCatalogError(result.error) : result.error?.message || "Impossible d'enregistrer l'album."`) dans `#comic-form-errors` via `showErrors([...])`, modale maintenue ouverte ; aucun succès mensonger.
  - taille finale du document : le contrôle `estimateOverrideBytes` est fait avant l'appel par `saveSharedComic` ; en cas de `too-large`, le message d'erreur du formulaire est affiché (`result.error.message`).

`admin.page.js` importe `openComicForm` et supprime le code déplacé ; la branche locale appelle `openComicForm({ comic, mode: 'local', onSave: (payload) => { const res = saveCatalogComic(payload); if (res.ok) closeModal('saved'); return res; } })` (ou laisse `openComicForm` fermer la modale sur `ok`, avec gestion du quota local identique).

### 2.8 `assets/js/pages/admin.page.js` — aiguillage

```js
export function render() {
  const state = getState();
  if (FIREBASE_CONFIG.enabled) {
    if (state.sync?.mode === 'initializing' || state.user?.pending) {
      return renderAdminChecking(); // état « Vérification des droits d'administration… »
    }
    if (!canAccessAdmin(state.user)) return renderFirebaseAccessDenied(state.user);
    return renderSharedAdmin(); // import { render as renderSharedAdmin } from './admin-shared.page.js'
  }
  if (!canAccessAdmin(state.user)) return renderAccessDenied();
  // ... branche locale Phase 1 inchangée ...
}
```

- Supprimer `renderAdminPhase4()` (placeholder).
- `renderAdminChecking()` : `title: 'Administration'`, `label: 'Administration'`, `.state-view` avec icône `ShieldCheck` ou `RefreshCw`, kicker « Administration », titre `Vérification des <em>droits…</em>`, texte « La session Firebase est en cours de chargement. », `role="status"`.
- `renderFirebaseAccessDenied(user)` : réutiliser `.access-denied` avec texte adapté :
  - invité (`user?.isGuest || !user?.uid || user.uid === 'guest'`) : « Cette interface est réservée aux administrateurs. Connectez-vous avec un compte Google disposant du custom claim admin. » ;
  - compte sans claim : « Votre compte connecté ne dispose pas du droit d'administration (custom claim admin requis). » ;
  - conserver le bouton `Retour à l'accueil`.
- `renderAccessDenied()` (démo) inchangé.

### 2.9 `assets/js/pages/admin-shared.page.js`

Imports : `getState, updateUi`, `canAccessAdmin`, `getOverrideStats`, actions partagées, `openModal, closeModal`, `renderCover`, `openComicForm`, `pageHeading, emptyState, dataStatusBadge`, `escapeHtml, escapeAttr, icon, categoryStyle, refreshIcons`, `formatDate, formatYear, normalizeText`, `retryCatalogSync`, `deriveCatalogSync, translateCatalogError`, `DATA_STATUS` via badge, `FIREBASE_CONFIG`.

Structure HTML :
- `pageHeading` : kicker `Administration partagée · Firestore`, titre `Gérer le <em>catalogue partagé.</em>`, lede « Ajoutez, modifiez, masquez ou restaurez des albums publiés pour tous les visiteurs via Cloud Firestore. Le JSON de base reste intact. », aside bouton `data-admin-add` « Ajouter un album ».
- Bandeau `.admin-banner.admin-banner--shared` :
  - icône `Cloud`/`Database` ; strong `Administration partagée — Cloud Firestore` ;
  - paragraphe : « Chaque modification est publiée pour tous les visiteurs. Le catalogue JSON de base reste intact : les surcharges sont fusionnées à l’affichage. » ;
  - identité : `Vous : <strong>${escapeHtml(user.displayName)}</strong>${user.email ? ` (${escapeHtml(user.email)})` : ''}` ;
  - badge statut : `.admin-sync` avec `data-sync-status="${syncView.status}"`, icône selon statut (`CloudCheck`/`RefreshCw`/`CloudOff`/`CloudAlert`/`Cloud`), texte `syncView.label`, détail `syncView.detail` ; bouton `[data-admin-retry]` « Réessayer » si `status === 'error'` ou `'unavailable'` (unavailable : réessayer relance aussi si backend revenu ? dans ce cas appeler `retryCatalogSync()` qui tentera `authService.getBackend()` — si toujours absent, retour à unavailable) ;
  - bouton `[data-admin-reset]` « Réinitialiser les surcharges » : désactivé si `!hasOverrides || !online` ; `title` explicatif (`Connexion requise pour réinitialiser` / `Aucune surcharge partagée`).
- `syncView = deriveCatalogSync({ online, fromCache: catalogSync.fromCache, hasPendingWrites: catalogSync.hasPendingWrites, error: catalogSync.error, hasSnapshot: catalogSync.hasSnapshot })` ; si `status === 'unavailable'` → label « Service Firebase indisponible », detail « Le catalogue JSON de base est affiché ; l’administration partagée nécessite Firebase. » ; si `status === 'idle'` → label « Chargement des surcharges… », detail « En attente de l’abonnement Firestore. »
- Stats : `Catalogue actuel` (`state.catalog.length`, small `dont ${state.baseComics.length} dans le JSON de base`), `Ajouts partagés` (`stats.created`, small `albums créés dans Firestore`), `Fiches modifiées` (`stats.updated`, small `surcharges de fiches de base`), `Albums masqués` (`stats.deleted`, small `tombstones réversibles`).
- Toolbar : titre `Tous les albums`, recherche `#admin-search` (même placeholder), bouton bascule `[data-admin-toggle-hidden]` uniquement si `stats.deleted > 0` : texte `Afficher les albums masqués (${stats.deleted})` ou `Masquer les albums masqués (${stats.deleted})`, `aria-pressed`.
- Liste `#admin-list` : `adminSharedListMarkup(state, query)` :
  - lignes visibles = `filteredComics(state, query)` ; si `showHidden`, ajouter les albums de base masqués (`state.baseComics.filter(b => state.overrideMeta[b.id]?.kind === 'deleted' && !state.catalog.some(c => c.id === b.id))`, complétés par `{ ...b, _origin: 'base', _deletedOverride: true }`) qui matchent la recherche ;
  - si aucune ligne → état vide adapté (toujours bouton ajouter) ;
  - colonnes identiques à l'admin locale ; Origine :
    - `meta?.kind === 'deleted' || comic._deletedOverride` → badge `Masqué` (warning/danger), ligne masquée `class="admin-row--hidden"` ;
    - `meta?.kind === 'created' || comic._origin === 'local'` → badge `Ajout partagé` (info, ton `info`) ;
    - `meta?.kind === 'updated' || comic._edited` → badge `Modifié` (warning) ;
    - sinon badge `Catalogue JSON` (muted) ;
    - + `dataStatusBadge(comic)` ;
    - si `meta` : `<span class="admin-origin__meta">par ${escapeHtml(meta.updated_by_name || meta.updated_by || 'Administrateur')} · ${escapeHtml(formatDate(meta.updated_at) || 'date inconnue')}</span>` ;
  - actions :
    - ligne non masquée : Modifier `[data-admin-edit]` ; si `meta?.kind === 'updated'` → bouton icône `[data-admin-restore]` title/aria « Restaurer l’original » ; Supprimer `[data-admin-delete]` ;
    - ligne masquée : bouton `[data-admin-restore]` avec texte « Restaurer » (`btn btn--soft btn--sm` + icône RotateCcw) et aria-label ;
  - pied : `<p class="admin-table__foot">${total} surcharge${total > 1 ? 's' : ''} partagée${total > 1 ? 's' : ''} · ${list.length} ligne${list.length > 1 ? 's' : ''}</p>`.
- `onMount(root)` :
  - recherche `input` → `updateUi('admin', { q: value }, { notify:false })`, re-rend seulement `#admin-list` + `refreshIcons`.
  - clic délégué sur `.admin-view` :
    - `[data-admin-add]` → `openComicForm({ comic: null, mode: 'shared', onSave: saveSharedComic })` ;
    - `[data-admin-edit]` → trouver dans `getState().catalog`, `openComicForm({ comic, mode: 'shared', onSave: saveSharedComic })` ;
    - `[data-admin-toggle-hidden]` → `updateUi('admin', { showHidden: !showHidden }, { notify:false })` puis re-rend la liste et met à jour le bouton (texte + aria-pressed) sans recharger la page ;
    - `[data-admin-retry]` → `retryCatalogSync()` ;
    - `[data-admin-reset]` → si non désactivé, ouvrir la modale de reset renforcé ;
    - `[data-admin-delete]` → ouvrir la confirmation de suppression adaptée ;
    - `[data-admin-restore]` → ouvrir la confirmation de restauration adaptée.

Modales :
- **Suppression** (`openSharedDeleteConfirm(comic, meta)`) : titre « Supprimer cet album ? » ; textes :
  - album créé (`!state.baseIds.includes(id)`) : « <strong>titre</strong> sera définitivement retiré du catalogue partagé pour tous les visiteurs. Les statuts personnels des lecteurs ne sont pas modifiés. » ;
  - album de base déjà modifié (`meta?.kind === 'updated'`) : « <strong>titre</strong> sera masqué pour tous les visiteurs ; la surcharge de modification est remplacée par une suppression réversible via les albums masqués. » ;
  - album de base : « <strong>titre</strong> sera masqué pour tous les visiteurs. Le JSON de base reste intact ; la suppression est réversible via les albums masqués. ».
  - bouton `#confirm-delete-btn` async : disable + label « Suppression… » ; `await deleteSharedComic(id)` ; `ok` → `closeModal('deleted')` ; échec → erreur inline `role="alert"` dans la modale (traduite via `translateCatalogError`), bouton réactivé.
- **Restauration** (`openSharedRestoreConfirm(comic, meta)`) : titre « Restaurer cet album ? » ; si masqué : « <strong>titre</strong> réapparaîtra pour tous les visiteurs avec la fiche JSON d’origine. » ; sinon (surcharge `updated`) : « La fiche JSON d’origine redeviendra la référence pour tous les visiteurs. » ; bouton `#confirm-restore-btn` async même modèle, libellé « Restauration… », action `restoreSharedComic(id)`.
- **Reset renforcé** (`openSharedResetConfirm()`) :
  - titre « Réinitialiser toutes les surcharges ? » ; kicker « Administration partagée » ; texte avec count : « ${total} surcharge(s) partagée(s) seront supprimées de Cloud Firestore. Tous les visiteurs reverront le catalogue JSON de base. Votre progression personnelle n’est pas affectée. » ;
  - champ `#reset-confirm-input` (label « Saisissez RÉINITIALISER pour confirmer », placeholder `RÉINITIALISER`, autocomplete off) ; bouton danger `#confirm-reset-btn` initialement `disabled` ;
  - écoute `input` : normaliser `value.trim().toUpperCase() === 'RÉINITIALISER'` → active/désactive le bouton (si pas en cours) ;
  - zone `#reset-confirm-errors` `role="alert" hidden` ;
  - clic : si désactivé/ hors-ligne → return ; disable les deux contrôles, label « Réinitialisation… » ; `const res = await resetSharedCatalog()` ; `res.ok` → `closeModal('reset')` ; échec → afficher dans `#reset-confirm-errors` : si `res.remaining` : « Réinitialisation interrompue : ${res.remaining} surcharge(s) restent présentes (dernier état connu). Réessayez. » + détail traduit ; sinon message traduit ; réactiver le bouton seulement si la saisie reste valide ; ne pas fermer la modale.
- Toutes les erreurs utilisent `role="alert"` ; boutons désactivés pendant l'attente ; jamais de fermeture optimiste sur échec.

### 2.10 Autres modules

- `assets/js/core/constants.js` : `shared: { label: 'Ajout partagé', tone: 'info' }` dans `DATA_STATUS`.
- `assets/js/services/cover.service.js` : `statusMark` : `shared` → `'PARTAGÉ'` ; conserver `local` → `'LOCAL'`, `verified` → `'ARCHIVE'`, défaut `'DÉMO'`.
- `assets/js/pages/comic.page.js` : `statusNotice` ajoute avant `local` (ou après, ordre libre) :
  ```js
  comic.data_status === 'shared'
    ? `<div class="notice notice--info detail-notice">${icon('CloudUpload', 16)}
        <p><strong>Album ajouté par un administrateur.</strong> Cette fiche est publiée via Firestore pour tous les visiteurs ; le catalogue JSON de base reste intact.</p>
      </div>`
  ```
- `assets/js/components/layout.js` : retirer `&& !FIREBASE_CONFIG.enabled` de `adminEnabled` ; commentaire mis à jour ; conserver le libellé de nav « Administration » et le reste intact.
- `assets/js/components/profile-modal.js` (branche Firebase uniquement, `openFirebaseProfileModal`) :
  - footer : `${canAccessAdmin(user) ? `<a class="btn btn--soft" href="#/admin">${icon('Settings2', 15)} Administration partagée</a>` : ''}` avant « Fermer » ;
  - fait Catalogue : « Les albums éditoriaux viennent de fichiers JSON (<code>assets/data/</code>) et restent consultables sans compte. Les surcharges d’administration sont publiées dans Cloud Firestore pour tous les visiteurs. » (adapter le texte, sans toucher la branche démo).
- `assets/js/app.js` : importer `startCatalogSync` ; à la fin de `init()` (branche Firebase), après le `try/catch` `startFirebaseSession()`, appeler `startCatalogSync()` (dans tous les cas : si backend absent, état `unavailable`). En cas d'exception `sdk-unavailable`, l'état sync est posé puis `startCatalogSync()` posera `catalogSync unavailable`.

### 2.11 `tests/mock_firebase_backend.js` — extension

Stockage localStorage (préfixe `mock_fb:`) :
- `mock_fb:overrides` : `{ [comicId]: doc }` (doc = `{ id, kind, comic, updated_at: ISO, updated_by, updated_by_name }`).
- `mock_fb:catalogOutbox` : `{ [comicId]: { op: 'set', doc } | { op: 'delete' } }`.

Flags ajoutés à `defaultFlags()` : `catalogReadDenied: false`, `failNextCatalogWrite: false`, `failNextCatalogDelete: false`, `failCatalogResetAfter: null` (nombre de suppressions réussies avant échec).

Comportement :
- Admin simulé : `currentAuthUid()` = `readJson('mock_fb:auth', null)?.uid || null` ; admin si `currentAuthUid()` dans `readJson('mock_fb:admins', [])`.
- `effectiveOverrides()` : applique l'outbox sur le stockage serveur (set → remplace, delete → supprime).
- `emitCatalog({ fromCache = false, hasPendingWrites = false } = {})` : pour chaque abonné catalogue, `onData({ docs: clone(effectiveOverrides()), fromCache, hasPendingWrites })`.
- `subscribeCatalogOverrides({ onData, onError })` :
  - ajouter l'abonné à un Set `catalogSubscribers` ;
  - `setTimeout(0)` : si `catalogReadDenied` → `onError(Object.assign(new Error('Lecture catalog_overrides refusée (simulation).'), { code: 'permission-denied' }))` ; sinon `onData({ docs: clone(effectiveOverrides()), fromCache: navigator.onLine === false, hasPendingWrites: catalogPendingCount() > 0 })` ;
  - retourne désabonnement.
- `requireCatalogAdmin()` : si non admin → `throw` erreur `code = 'permission-denied'`, message « Droits administrateur requis (simulation). ».
- `setCatalogOverride(comicId, doc)` :
  - `requireCatalogAdmin()` ; si `failNextCatalogWrite` → consommer le flag et throw erreur (`code: 'unavailable'` ou message générique) **avant** tout snapshot/outbox ;
  - cloner doc avec `id: comicId` ;
  - si hors-ligne : outbox[comicId] = `{ op:'set', doc }` ; `emitCatalog({ fromCache: true, hasPendingWrites: true })` ; retourner une promesse stockée dans des résolveurs/rejets par uid (résolue au flush réussi, rejetée si claim perdu au flush) ;
  - si en ligne : outbox[comicId] = `{ op:'set', doc }` ; `emitCatalog({ fromCache:false, hasPendingWrites:true })` ; `await delay(flags.delayMs)` ; commit outbox → serveur ; `emitCatalog({ fromCache:false, hasPendingWrites: catalogPendingCount() > 0 })` ; résoudre.
- `deleteCatalogOverride(comicId)` : même mécanique avec `op:'delete'`, flag `failNextCatalogDelete` (vérifié avant tout changement) ; en ligne : pending snapshot, delay, commit, serveur snapshot.
- `deleteCatalogOverrides(comicIds = [])` :
  - `requireCatalogAdmin()` ;
  - ids uniques ; si vide return ;
  - pour chaque lot de 450 : `emitCatalog({ fromCache:false, hasPendingWrites:true })` puis `await delay(flags.delayMs)` ; supprimer les ids du stockage serveur (et outbox) un par un ; si `failCatalogResetAfter` est un nombre et que le compteur de suppressions atteint cette valeur → faire échouer APRÈS ce nombre (jeter erreur `code:'unavailable'`) : les suppressions déjà faites restent dans le stockage serveur ; émettre snapshot serveur ; throw.
  - succès complet : `emitCatalog({ fromCache:false, hasPendingWrites: catalogPendingCount() > 0 })`.
  - Les erreurs de reset ne doivent pas mettre d'écritures dans l'outbox : suppression directe serveur (pas de file hors-ligne, reset interdit hors-ligne côté client).
- `flushCatalogOutbox()` (appelé par l'écouteur `online` déjà branché dans `mockBackend.init`, à côté de `flushAll`) :
  - si `navigator.onLine === false` ou vide → return ;
  - prendre une copie de l'outbox ; vérifier admin courant : si non admin → vider l'outbox, émettre snapshot serveur (`fromCache:false, hasPendingWrites:false`), rejeter les promesses en attente avec `permission-denied` ; **ne pas** appliquer au serveur (rollback visible) ;
  - sinon : `emitCatalog({ fromCache:false, hasPendingWrites:true })` ; `setTimeout(delayMs)` → appliquer chaque op au stockage serveur, vider l'outbox, émettre snapshot serveur, résoudre les promesses en attente.
  - En ligne, une écriture directe ne passe pas par la file de flush (elle a sa propre séquence) mais partage l'outbox comme buffer pending ; ne pas l'écraser pendant un flush (tests séquentiels).
- `window.__MARVEL_MOCK__` ajouts :
  - `getOverrides()` → overrides serveur stockés ;
  - `getCatalogOutbox()` → outbox courante ;
  - `seedOverrides(map)` → écrit `mock_fb:overrides` (sans émettre ; utilisé avant chargement) ;
  - `pushCatalogRemote(doc)` → applique/remplace `doc` dans le stockage serveur (doc.id) et émet un snapshot serveur (l'abonnement public le reçoit) ;
  - `removeCatalogRemote(comicId)` → supprime du stockage serveur + émet ;
  - `flushCatalog()` → force `flushCatalogOutbox()` (retour réseau simulé) ;
  - `catalogSubscriberCount()`.
- Compatibilité : ne modifier aucune méthode personnelle existante ; `flushAll()` (personnel) continue de fonctionner ; les nouveaux écouteurs `online` n'interfèrent pas.

### 2.12 `firestore.rules` — bloc `catalog_overrides` durci

Conserver `isSignedIn`, `isOwner`, `isAdmin` (utiliser `isSignedIn() && request.auth.token.get('admin', false) == true` ou `request.auth.token.admin == true` — conserver la forme existante), `isValidStatus`, `isValidPersonalRecord`, tout le bloc `users/{userId}` et le refus par défaut. Remplacer le bloc `catalog_overrides` par les helpers et règles ci-dessous (vérifier les primitives `matches`, `join`, `hasOnly`, `hasAll`, `size`, `is int`, `is timestamp` sur la documentation officielle Firestore avant publication — la publication reste manuelle par l'utilisateur) :

```rules
    // --- Catalogue : surcharges d'administration --------------------------
    // Lecture publique (catalogue consultable sans compte).
    // Écriture réservée aux administrateurs (custom claim `admin`).
    // Modèle : catalog_overrides/{comicId} = {
    //   id, kind: 'created'|'updated'|'deleted', comic (fiche complète ou null),
    //   updated_at: Timestamp, updated_by: request.auth.uid, updated_by_name
    // }

    function isValidOverrideId(comicId) {
      return comicId.matches('^[a-z0-9][a-z0-9-]{0,79}$');
    }

    function isBoundedString(value, minSize, maxSize) {
      return value is string && value.size() >= minSize && value.size() <= maxSize;
    }

    function isBoundedList(value, minItems, maxItems, maxChars) {
      return value is list
        && value.size() >= minItems
        && value.size() <= maxItems
        && value.join('').size() <= maxChars;
    }

    function isValidCover(cover) {
      return cover == ''
        || (cover is string
          && cover.size() <= 600000
          && cover.matches('^(data:image/|\\./|/|assets/|https?://).*'));
    }

    function isValidComic(comic, comicId) {
      return comic is map
        && comic.keys().hasOnly([
          'id', 'title_fr', 'title_original', 'cover_title', 'cover_subtitle',
          'cover_template', 'author', 'artist', 'original_year', 'publisher_fr',
          'french_collection', 'cover', 'issues', 'episode_count', 'summary',
          'impact', 'importance', 'categories', 'reading_order', 'in_reading_path',
          'era', 'edition_type', 'collects_ids', 'duplicates', 'notes', 'data_status'
        ])
        && comic.keys().hasAll([
          'id', 'title_fr', 'title_original', 'cover_title', 'cover_subtitle',
          'cover_template', 'author', 'artist', 'original_year', 'publisher_fr',
          'french_collection', 'cover', 'issues', 'episode_count', 'summary',
          'impact', 'importance', 'categories', 'reading_order', 'in_reading_path',
          'era', 'edition_type', 'collects_ids', 'duplicates', 'notes', 'data_status'
        ])
        && comic.id == comicId
        && isBoundedString(comic.title_fr, 1, 200)
        && isBoundedString(comic.title_original, 0, 300)
        && isBoundedString(comic.cover_title, 0, 120)
        && isBoundedString(comic.cover_subtitle, 0, 160)
        && comic.cover_template in ['', 'orbit', 'rays', 'columns', 'halftone', 'split', 'grid']
        && isBoundedList(comic.author, 0, 20, 2200)
        && isBoundedList(comic.artist, 0, 20, 2200)
        && comic.original_year is int
        && comic.original_year >= 1900 && comic.original_year <= 2100
        && isBoundedString(comic.publisher_fr, 0, 120)
        && isBoundedString(comic.french_collection, 0, 120)
        && isValidCover(comic.cover)
        && isBoundedList(comic.issues, 0, 200, 20000)
        && (comic.episode_count == null
          || (comic.episode_count is int && comic.episode_count >= 0 && comic.episode_count <= 10000))
        && isBoundedString(comic.summary, 0, 3000)
        && isBoundedString(comic.impact, 0, 3000)
        && comic.importance in ['essential', 'high', 'medium', 'low']
        && isBoundedList(comic.categories, 1, 20, 800)
        && (comic.reading_order == null
          || (comic.reading_order is int && comic.reading_order >= 0 && comic.reading_order <= 100000))
        && comic.in_reading_path is bool
        && (comic.era == null || isBoundedString(comic.era, 0, 40))
        && comic.edition_type in ['original_arc', 'event', 'classic', 'one_shot', 'french_edition']
        && isBoundedList(comic.collects_ids, 0, 50, 4000)
        && isBoundedList(comic.duplicates, 0, 50, 4000)
        && isBoundedString(comic.notes, 0, 3000)
        && comic.data_status in ['demo', 'local', 'verified', 'shared'];
    }

    function isValidOverride(data, comicId) {
      return data.keys().hasOnly(['id', 'kind', 'comic', 'updated_at', 'updated_by', 'updated_by_name'])
        && data.keys().hasAll(['id', 'kind', 'comic', 'updated_at', 'updated_by', 'updated_by_name'])
        && data.id == comicId
        && data.kind in ['created', 'updated', 'deleted']
        && data.updated_at is timestamp
        && data.updated_by == request.auth.uid
        && isBoundedString(data.updated_by_name, 0, 80)
        && (data.kind == 'deleted'
          ? data.comic == null
          : isValidComic(data.comic, comicId));
    }

    match /catalog_overrides/{comicId} {
      allow read: if true;
      allow create, update: if isAdmin()
        && isValidOverrideId(comicId)
        && isValidOverride(request.resource.data, comicId);
      allow delete: if isAdmin();
    }
```

> Vérifier que `isValidOverrideId` (regex `matches`), `join('')`, `is int` et `keys().hasOnly/hasAll` sont acceptés par le compilateur de règles lors de la publication (console Firebase) ; en cas de rejet de syntaxe, corriger uniquement la primitive concernée sans relâcher les bornes. Ne jamais publier sans test d'écriture réel immédiat ensuite.

### 2.13 `service-worker.js`

- `CACHE_VERSION = 'v7'`.
- Ajouter à `PRECACHE_URLS` : `./assets/js/data/admin.remote.js`, `./assets/js/services/catalog-sync.service.js`, `./assets/js/components/admin-form.js`, `./assets/js/pages/admin-shared.page.js`.
- Le reste (stratégies, CDN Firebase, `firebase.config.js` réseau d'abord) inchangé.

### 2.14 CSS (`assets/css/pages.css`)

Ajouter après les styles admin existants (~ligne 2660) :
- `.admin-banner--shared` : bordure/fond accent info ou neutre cohérent avec le thème (ne pas réutiliser le jaune « démo ») ;
- `.admin-banner__identity` : petite ligne identité ;
- `.admin-sync` : conteneur flex wrap avec badge `.admin-sync__badge` (tone par `[data-sync-status="error"]` → rouge/danger, `offline` → muted, `syncing` → warning, `synced` → success) + `.admin-sync__detail` (petit texte) ;
- `.admin-origin` : passer en `flex-direction: column; align-items: flex-start; gap: 5px;` (ou classe `.admin-origin--shared`) ;
- `.admin-origin__meta` : `font-size: 11px; color: var(--text-3); line-height: 1.4;` ;
- `.admin-toolbar` : permettre le wrap (déjà flex) ; `.admin-hidden-toggle` : bouton discret aligné ;
- `.admin-row--hidden` : opacité réduite (`opacity: .72`), badge « Masqué » + texte (pas uniquement la couleur) ;
- `.admin-table__foot` : petit texte muted sous le tableau ;
- `.reset-confirm` / `.reset-confirm__input` / `.reset-confirm__errors` : champ de saisie, aide, erreurs `role=alert` ;
- `.confirm__error` : zone d'erreur inline des modales suppression/restauration ;
- Media query ≤ 700/480 px : vérifier `.admin-sync`, `.admin-banner` wrap, `.admin-table` (déjà en cartes), modale reset (champ pleine largeur), aucun débordement horizontal à 390 px.

---

## 3. Tâches d'implémentation (TDD, dans l'ordre, avec commits)

> Chaque tâche se termine par ses tests ciblés et un commit local (messages impératifs en anglais, corps ≤ 72 colonnes). Pousser sur `main` aux jalons indiqués (chaque push redéploie Netlify). En cas de découverte contredisant la spec, mettre à jour la spec avant le code.

### Tâche 1 — Configuration, constante `shared` et fonctions pures `admin.remote.js` (TDD)

**Fichiers** : `assets/js/config/app.config.js`, `assets/js/core/constants.js`, `assets/js/data/admin.remote.js`, `tests/unit_phase4_admin_remote.test.mjs`.

1. Écrire d'abord `tests/unit_phase4_admin_remote.test.mjs` (imports depuis `../assets/js/data/admin.remote.js`) couvrant :
   - `normalizeOverrideDocs` : vide/null → overrides vides + meta `{}` ; `created`/`updated`/`deleted` mélangés ; `deleted` trié et dédupliqué ; doc `kind` inconnu ignoré ; doc `created` sans `comic` ou `comic.id !== id` ignoré ; `meta` reprend `updated_at`, `updated_by`, `updated_by_name` ; les objets retournés ne partagent pas de référence avec l'entrée (mutation test) ; clé `comic` absente/null pour un doc invalide sans casser les autres.
   - `buildOverrideDocument` : `created`/`updated` conservent la fiche complète copiée + `id`, `kind`, `updated_by = user.uid`, `updated_by_name` ; `deleted` force `comic: null` même si fourni ; nom > 80 caractères tronqué à 80 ; sans `displayName` → `email` ; sans les deux → `'Administrateur'` ; `kind` inconnu → throw ; `comic.id !== comicId` ou `comic` absent pour `created`/`updated` → throw ; `user.uid` absent → throw ; `now` par défaut ISO parsable (`!Number.isNaN(Date.parse(doc.updated_at))`).
   - `estimateOverrideBytes` : croît avec le contenu ; un document de ~901 Kio dépasse `MAX_OVERRIDE_DOCUMENT_BYTES` (900 * 1024) ; un petit document est en dessous ; sérialisation UTF-8 (accents : `« é »` compte 2 octets).
   - `deriveCatalogSync` : priorité `error` > hors-ligne > pending > cache > synced ; `online:false, hasSnapshot:false` → label « Hors ligne — catalogue de base affiché » ; `online:false, hasSnapshot:true` → « Hors ligne — surcharges en cache » ; `hasPendingWrites:true, online:true` → « En attente de confirmation… » ; `fromCache:true` en ligne → « Chargement des surcharges… » ; cas nominal → `synced` / « Surcharges synchronisées » ; `error` → detail traduit (permission-denied).
   - `translateCatalogError` : chaque code (permission-denied, unavailable, deadline-exceeded, invalid-argument, resource-exhausted, unauthenticated) + défaut avec code inconnu et sans code.
2. Lancer `node --test tests/unit_phase4_admin_remote.test.mjs` (échec attendu : module absent).
3. Créer `assets/js/data/admin.remote.js` selon §2.1.
4. `APP_CONFIG.version = '0.4.0'`, `phase = 4`, `admin.maxOverrideDocumentBytes = 900 * 1024`, `cover.maxUploadBytesRemote = 420 * 1024`, `cover.maxDataUrlChars = 600000` (conserver `maxUploadWidth`, `maxUploadBytes`).
5. `DATA_STATUS.shared = { label: 'Ajout partagé', tone: 'info' }`.
6. Vérifier `node --test tests/unit_phase4_admin_remote.test.mjs` **et** `node --test tests/unit_personal_merge.test.mjs` (11/11).
7. Commit : `Add Phase 4 remote override helpers and unit tests`.

### Tâche 2 — Backend Firebase réel : surcharges catalogue

**Fichier** : `assets/js/services/firebase.provider.js`.

1. Ajouter les helpers et les 4 méthodes au backend réel selon §2.3 (retournées par `createRealBackend`).
2. Vérifier `node --check assets/js/services/firebase.provider.js`.
3. Commit : `Add Firestore catalog override backend primitives`.

### Tâche 3 — Backend simulé étendu + API de test

**Fichier** : `tests/mock_firebase_backend.js`.

1. Implémenter §2.11 intégralement (stockage, flags, abonnement, écritures en ligne/hors-ligne, file, reset, rejet claim perdu, API `__MARVEL_MOCK__`).
2. Non-régression immédiate : `node --check tests/mock_firebase_backend.js` puis `python3 -u tests/e2e_phase3.py` (le code applicatif n'a pas encore changé hors config/constante : **17/17** doit rester vert).
3. Commit : `Extend mock Firebase backend for shared catalog overrides`.

### Tâche 4 — Store, bootstrap, service de synchronisation et démarrage app

**Fichiers** : `assets/js/core/store.js`, `assets/js/core/bootstrap.js`, `assets/js/services/catalog-sync.service.js`, `assets/js/app.js`.

1. Store : ajouter `overrideMeta`, `catalogSync`, `ui.admin.showHidden` (§2.4).
2. Bootstrap : §2.5 (mode Firebase ne lit plus les overrides locaux ; `overrideMeta: {}`).
3. Créer `assets/js/services/catalog-sync.service.js` selon §2.2 (`deriveCatalogSync`/`translateCatalogError` importés de `admin.remote.js` ; `normalizeOverrideDocs` ; `mergeCatalog` de `admin.repository.js`).
4. `app.js` : importer `startCatalogSync` et l'appeler après le `try/catch` de `startFirebaseSession()` dans la branche Firebase ; branche démo strictement inchangée.
5. Vérifier : `node --check` sur les 4 fichiers ; `node --test tests/unit_phase4_admin_remote.test.mjs tests/unit_personal_merge.test.mjs` ; `python3 -u tests/e2e_phase1.py` (**14/14** : Firebase désactivé → aucun changement de séquence).
6. Commit : `Start public real-time catalog override sync`.

### Tâche 5 — Actions partagées

**Fichier** : `assets/js/core/actions.js`.

1. Ajouter les helpers et les 4 actions exportées selon §2.6, sans modifier les actions locales existantes. Imports : `canAccessAdmin` depuis `../services/auth.service.js`, `buildOverrideDocument, estimateOverrideBytes, MAX_OVERRIDE_DOCUMENT_BYTES, translateCatalogError` depuis `../data/admin.remote.js`, `reportCatalogError` depuis `../services/catalog-sync.service.js`.
2. Vérifier `node --check assets/js/core/actions.js` et absence de cycle d'import bloquant (catalog-sync n'importe pas actions).
3. Commit : `Add shared catalog admin actions with offline handling`.

### Tâche 6 — Extraction du formulaire d'album partagé (`admin-form.js`)

**Fichiers** : `assets/js/components/admin-form.js` (nouveau), `assets/js/pages/admin.page.js`.

1. Créer `admin-form.js` selon §2.7 en déplaçant le code du formulaire local (IDs/classes/validations/textes locaux à l'identique) et en ajoutant la variante `shared` (limites 420 Kio / 600 000 chars, `data_status: 'shared'`, soumission asynchrone, erreurs inline).
2. `admin.page.js` : importer `openComicForm` et supprimer les helpers/formulaire déplacés ; la branche démo appelle le formulaire extrait avec `mode: 'local'` et le callback local (`saveCatalogComic`), en conservant exactement les messages d'erreur quota/stockage.
3. Vérifier `node --check` puis **non-régression démo immédiate** : `python3 -u tests/e2e_phase1.py` → **14/14** (en particulier la suite admin locale : formulaire, erreurs, upload, ajout, modification, suppression, reset, bannière Phase 1).
4. Commit : `Extract shared comic admin form component`.

### Tâche 7 — Écran d'administration partagée, aiguillage, visibilité nav/profil, fiche/couverture `shared`, CSS

**Fichiers** : `assets/js/pages/admin-shared.page.js` (nouveau), `assets/js/pages/admin.page.js`, `assets/js/components/layout.js`, `assets/js/components/profile-modal.js`, `assets/js/pages/comic.page.js`, `assets/js/services/cover.service.js`, `assets/css/pages.css`.

1. Créer `admin-shared.page.js` selon §2.9 (bandeau, statut dérivé, stats, tableau, bascule albums masqués, actions async, modales suppression/restauration/reset renforcé).
2. `admin.page.js` : retirer `renderAdminPhase4`, ajouter `renderAdminChecking`, `renderFirebaseAccessDenied`, aiguillage §2.8 ; importer `render` de `admin-shared.page.js` (nom local `renderSharedAdmin` pour éviter la collision) ; branche locale inchangée.
3. `layout.js` : `adminEnabled = isAdmin`.
4. `profile-modal.js` branche Firebase : lien « Administration partagée » si admin + fait Catalogue adapté ; branche démo intacte.
5. `comic.page.js` : encart `shared` ; `cover.service.js` : `'PARTAGÉ'` pour `shared` ; `constants.js` déjà fait.
6. `pages.css` : styles §2.14.
7. Vérifier : `node --check` sur les fichiers JS modifiés/créés ; `python3 -u tests/e2e_phase1.py` → **14/14** ; `node --test tests/unit_personal_merge.test.mjs tests/unit_phase4_admin_remote.test.mjs` verts.
8. Commit : `Render shared admin page and status-aware availability`.

### Tâche 8 — Règles Firestore durcies

**Fichier** : `firestore.rules`.

1. Remplacer le bloc `catalog_overrides` et ajouter les helpers selon §2.12 (bloc `users` inchangé, refus par défaut inchangé).
2. Relire ligne à ligne : clés strictes (26 clés comic), `updated_by == request.auth.uid`, `updated_at is timestamp`, `deleted` ⇒ `comic == null`, bornes de chaînes/listes, préfixes de couverture, enums, `data_status` incluant `shared`.
3. Vérifier la cohérence avec le payload client (`admin-form.js` + `buildOverrideDocument`) : chaque fiche produite par le formulaire respecte toutes les bornes (notamment `categories` ≥ 1, `original_year` int 1900–2100, `book.cover` vide ou data URL ≤ 600 000 chars, `updated_by_name` ≤ 80).
4. Aucun test émulateur possible (Java/CLI absents) : le noter honnêtement. Commit : `Harden Firestore rules for catalog overrides`.

### Tâche 9 — Service worker v7 et précache

**Fichier** : `service-worker.js`.

1. Passer `CACHE_VERSION` à `'v7'` et ajouter les 4 nouveaux modules à `PRECACHE_URLS` (§2.13).
2. Lancer le script de vérification du précache (§0) : `precache N manquants []`.
3. Commit : `Bump service worker cache for Phase 4 modules`.

### Tâche 10 — E2E Phase 4 (`tests/e2e_phase4.py`) et mise à jour E2E Phase 3

**Fichiers** : `tests/e2e_phase4.py` (nouveau), `tests/e2e_phase3.py` (ajustements ciblés).

Structure de `e2e_phase4.py` (calquée sur `e2e_phase3.py`) :
- `VALID_CONFIG_JS` avec `enabled: true` et fausse config ; `MOCK_SCRIPT` ; `BASE_URL` ; `SHOTS`.
- `seed_context(ctx, flags=None, storage=None)` avec sentinelle anti-écrasement ; `build_ctx(browser, flags=None, storage=None, viewport=None)` (route config + `add_init_script(path=MOCK_SCRIPT)` + seed) ; `new_page(ctx)` collecte `pageerror` et `console.error` ; `run_test(name, fn, browser, ...)` vérifie `not errors`.
- Helpers : `wait_ready`, `sync_label`, `wait_sync`, `chip_name`, `wait_chip`, `storage_items`, `has_key`, `open_profile`, `wait_modal_closed`, `wait_toast(page, text)`, `connect_admin(page)` :
  - `page.evaluate("window.__MARVEL_MOCK__.setAdmins(['google-uid-1'])")` (ou seed `mock_fb:admins` avant chargement) ;
  - `open_profile(page)` → `#profile-signin-btn` click → `wait_sync(page, 'Synchronisé')` → `wait_chip(page, 'Alex Lecteur')` → `wait_modal_closed(page)` ;
  - attendre que les surcharges soient chargées : `wait_for_function` sur le badge admin ou `.admin-sync[data-sync-status="synced"]` après navigation `#/admin` (`wait_ready(page)` + `wait_sync`).
- Helpers formulaire : `open_add_form(page)` (bouton `[data-admin-add]`), `fill_comic_form(page, { title, year, category, ... })` (remplir `input[name="title_fr"]`, `input[name="original_year"]`, cocher une `input[name="categories"]`, éventuellement `reading_order`/switch), `submit_form(page)` (`#comic-form button[type="submit"]`), `wait_form_closed(page)` (modale absente).
- Suites (chacune avec contexte neuf, 0 erreur console/page) :
  1. **Accès invité / non-admin** : sans connexion, nav sans « Administration » ; `#/admin` → `.access-denied` contenant « Accès restreint » et « compte Google »/« administrateur » ; aucun `#comic-form`, aucun `.admin-table`. Puis connexion d'un compte non admin (`setAdmins([])`) → nav sans Administration, `#/admin` → accès restreint mentionnant l'absence de droit d'administration ; captures desktop.
  2. **Admin & chargement** : pré-seeder `marvel_archive_v1:admin_overrides` avec un override local (ex. `updated` sur `CID_B`) et `mock_fb:overrides` vide ou avec une surcharge ; connexion admin → nav « Administration » visible, modale profil avec lien « Administration partagée » ; `#/admin` : bannière partagée, stats, badge « Surcharges synchronisées », tableau 37 lignes sans l'override local (l'override localStorage est ignoré et intact dans localStorage) ; capture.
  3. **Création partagée** : formulaire d'ajout → remplir titre « Album Partagé Test », année 2024, cocher une collection ; soumettre → modale fermée + toast « Album ajouté au catalogue partagé. » ; `getOverrides()['album-partage-test']` : `kind: 'created'`, `updated_by: 'google-uid-1'`, `updated_by_name: 'Alex Lecteur'`, `updated_at` ISO parsable, `comic.data_status === 'shared'`, `comic.id === 'album-partage-test'` ; ligne tableau badge « Ajout partagé » + « par Alex Lecteur · date » ; fiche `#/comic/album-partage-test` : encart « Album ajouté par un administrateur » et couverture générée contenant `PARTAGÉ` (ou texte présent dans le DOM/SVG) ; rechargement → album toujours là, `catalog_overrides` rechargé.
  4. **Modification base + métadonnées + temps réel public** : ouvrir un second contexte invité (non admin) sur `#/comic/<CID_B>` ou `#/collection` → 37 albums. Dans le contexte admin : modifier la fiche `CID_B` (changer `title_fr`), soumettre → toast « Album enregistré dans le catalogue partagé. » ; `getOverrides()[CID_B]` : `kind: 'updated'`, auteur/date ; badge « Modifié » + méta dans le tableau ; le contexte public voit le nouveau titre sans rechargement (`wait_for_function` ou expect Playwright) ; bouton `[data-admin-restore]` → confirmation « La fiche JSON d’origine redeviendra la référence pour tous les visiteurs. » → confirmer → surcharge supprimée, titre d'origine revient chez l'admin et chez le visiteur public.
  5. **Suppression base + albums masqués** : supprimer un album de base (confirmation contient « masqué pour tous les visiteurs » et « JSON de base reste intact ») → doc `kind: 'deleted'`, `comic: null` ; album absent du catalogue admin et public (36 albums) ; bouton bascule « Afficher les albums masqués (1) » visible ; activer → ligne grisée `.admin-row--hidden` avec badge « Masqué » et bouton « Restaurer » ; cliquer « Restaurer » → confirmation « réapparaîtra pour tous les visiteurs » → doc supprimé, album de retour, bascule disparue.
  6. **Suppression d'un ajout partagé** : pré-seeder une surcharge `created` (ou la créer) ; supprimer via l'admin → confirmation « définitivement retiré du catalogue partagé pour tous les visiteurs » + « statuts personnels des lecteurs ne sont pas modifiés » ; doc supprimé de `getOverrides()` ; album absent partout ; un éventuel statut personnel du visiteur reste intact dans `personal:guest`/compte.
  7. **Reset global renforcé** : pré-seeder 3 surcharges (`created`, `updated`, `deleted`) ; bouton `[data-admin-reset]` actif ; clic → modale ; `#confirm-reset-btn` désactivé pour `''`, `'reinitialiser'` (sans accent), `'RÉINITIALISER '` ? (le trim accepte l'espace final — tester plutôt `'REINITIALISER'`/`'RÉINITIALISERX'` restent désactivés) ; saisir `RÉINITIALISER` → bouton actif → clic → modale fermée, `getOverrides()` vide, catalogue de base 37 restauré ; puis cas échec partiel : pré-seeder 2 surcharges, flag `failCatalogResetAfter: 1`, saisir et confirmer → modale reste ouverte, message « Réinitialisation interrompue : 2 surcharge(s) restent présentes (dernier état connu). Réessayez. » (ou compteur restant réel), 1 surcharge encore dans `getOverrides()`, aucun toast de succès ; retirer le flag et reconfirmer → succès.
  8. **Validation & taille** : soumettre formulaire vide → erreurs françaises (« titre français », « année originale », « collection ») et aucune écriture ; couverture : upload d'un fichier > limite ou data URL trop longue → erreur de limite partagée, aucune écriture (utiliser un fichier PNG généré localement ou `set_input_files` avec buffer PNG/JPEG volumineux ; à défaut tester le rejet de taille via `DataTransfer`/canvas ou un data URL > 600 000 chars injecté dans l'input hidden + soumission → le contrôle `estimateOverrideBytes` / `isValidCover` client refuse ; vérifier `getOverrides()` inchangé). Tester aussi le refus document > 900 Kio (remplir `summary`/`notes` très longs au-delà des limites de champs ou simuler via plusieurs gros champs ? `summary` borné 3000 → un document > 900 Kio vient de la couverture ; vérifier le message de rejet sans écriture).
  9. **Refus d'écriture / claim perdu** : flag `failNextCatalogWrite` → soumission d'ajout → modale reste ouverte, `#comic-form-errors` visible avec message traduit, bouton réactivé, `getOverrides()` inchangé, toast d'erreur/état cohérent ; retirer le flag et resoumettre → succès. Variante : `setAdmins([])` avant soumission → refus `permission-denied`, message « Droits administrateur requis… », catalogue inchangé.
  10. **Hors-ligne puis reconnexion** : admin connecté/synchronisé ; `ctx.set_offline(True)` → badge statut hors-ligne (« Hors ligne — surcharges en cache ») ; bouton reset désactivé (`title` explicatif) ; modifier un album (ou en créer un) hors-ligne : modale se ferme, toast « Hors-ligne : modification en attente de synchronisation. », snapshot pending visible (album modifié/ajouté dans le catalogue), badge avec écriture en attente ; `ctx.set_offline(False)` → flush, toast de confirmation, badge « Surcharges synchronisées », `getOverrides()` contient la modification, outbox vide. Variante rejet au retour réseau : hors-ligne, écrire, puis `setAdmins([])` avant `set_offline(False)` → toast d'erreur « Droits administrateur requis… » (traduit), badge/état erreur puis snapshot serveur, catalogue revient à l'état confirmé (rollback), aucune donnée serveur modifiée. Vérifier aussi reset interdit hors-ligne.
  11. **Lecture impossible + Réessayer** : flag `catalogReadDenied: true`, connexion admin, `#/admin` → catalogue toujours consultable (37 albums de base sur `#/collection`), bandeau admin « Surcharges partagées inaccessibles » + détail + bouton « Réessayer » ; retirer le flag, cliquer `[data-admin-retry]` → snapshot reçu, badge « Surcharges synchronisées », surcharges affichées. Cas visiteur public avec lecture refusée : catalogue de base affiché, aucune erreur console/page non maîtrisée.
  12. **Temps réel multi-admin** : deux contextes admin (même uid ou uids distincts ajoutés à `mock_fb:admins` via `pushCatalogRemote`/deux sessions) ; admin A crée/modifie → admin B voit la ligne/le titre sans rechargement ; B modifie à son tour → A voit la version de B (dernier écrivain gagne), métadonnées mises à jour.
  13. **Visiteur public** : contexte sans compte, pré-seed `mock_fb:overrides` avec `updated`/`created`/`deleted` via `seed_context` ou `pushCatalogRemote` après chargement → surcharges appliquées en direct sans rechargement, 37 albums de base modifiés le cas échéant ; premier chargement hors-ligne (`ctx.set_offline(True)` avant goto) → catalogue JSON de base affiché, aucune erreur ; aucun lien admin.
  14. **Mobile 390 px** : contexte admin viewport 390×844 ; `#/admin` sans débordement (`scrollWidth - innerWidth <= 0`), tableau en cartes, métadonnées visibles, bascule albums masqués dans l'écran, modale reset sans débordement, captures `tests/screenshots/e2e-phase4-mobile-*.png` ; vérifier aussi la modale formulaire et la confirmation renforcée.
  15. **Non-régression** : à la fin du fichier, lancer `tests/e2e_phase1.py` (14/14) et `tests/e2e_phase3.py` (17/17) en sous-processus ou via la validation finale documentée.

Mise à jour `tests/e2e_phase3.py` :
- Suite 3 (invité) : remplacer les assertions « Phase 4 » par l'accès restreint :
  - `test_guest_nominal` : `#/admin` → `#page-root` contient « Accès restreint » et « administrateur » ; `admin-table` et `#comic-form` absents ; capture renommée ou conservée `e2e-phase3-admin-access-1440.png`.
- Suite 4 (`test_signin_popup`) : le compte connecté avec `setAdmins(['google-uid-1'])` est maintenant admin :
  - après connexion, `labels` contient « Administration » ;
  - modale connecté : lien `.profile-modal a[href="#/admin"]` présent avec texte « Administration partagée » ;
  - `#/admin` : écran partagé (`.admin-banner--shared`, `.admin-table` 37 lignes, pas de « Phase 4 ») ; vérifier sans erreur console (le mock étendu fournit `subscribeCatalogOverrides`).
- Suite mobile : `#/admin` en admin → écran partagé sans débordement ; capture `e2e-phase4-mobile-admin-390.png` ou conserver le nom existant.
- Vérifier qu'aucune autre suite Phase 3 ne dépend d'un comportement admin masqué.

Commit : `Add Phase 4 end-to-end tests and update Phase 3 expectations`.

### Tâche 11 — Documentation et captures

**Fichiers** : `README.md`, `docs/ARCHITECTURE.md`, `docs/DATA-MODEL.md`, `docs/FIREBASE-SETUP.md`, `docs/superpowers/specs/2026-12-19-phase4-admin-shared-design.md` (statut final uniquement après validation réelle ou préciser « implémenté, validé en simulé ; validation réelle à faire »).

1. `README.md` : Phase 4 livrée (implémentée + testée backend simulé), tableau de statut (`Administration partagée Firestore` → livrée/testée simulée, validation réelle à cocher par l'utilisateur), fonctionnalités admin partagée, commandes de test, limites honnêtes (dernier écrivain, pas d'historique, règles non testées émulateur, domaine Netlify à autoriser).
2. `docs/ARCHITECTURE.md` : titre Phase 4, arborescence avec `admin.remote.js`, `catalog-sync.service.js`, `admin-form.js`, `admin-shared.page.js` ; flux lecture temps réel / écriture en ligne/hors-ligne / rollback ; tableau des états `catalogSync` (priorités) ; garde admin en mode Firebase (nav visible, route `#/admin`, claim vérifié par règles) ; SW v7.
3. `docs/DATA-MODEL.md` : collection `catalog_overrides/{comicId}` (doc complète, tombstone), métadonnées, correspondance overrides locaux, `data_status: 'shared'`, règles de taille (420 Kio brut / 600 000 chars data URL / 900 Kio doc), note sur les statuts personnels orphelins non supprimés.
4. `docs/FIREBASE-SETUP.md` : statut Phase 4 ; section « Publier les règles renforcées » (console ou `firebase deploy --only firestore:rules`) ; script d'attribution du custom claim `admin: true` (Admin SDK, hors application, jamais dans le dépôt avec clé) ; rappel domaine `marvel-archive-app.netlify.app` dans Authentication → Settings → Authorized domains ; checklist de validation réelle Phase 4 (connexion admin, création/modification/suppression/restauration/reset renforcé, métadonnées, deux appareils temps réel, hors-ligne puis retour, compte sans claim refusé, progression personnelle intacte, test d'écriture immédiat après publication des règles) ; honnêteté sur l'absence de test émulateur.
5. Captures : générer/inspecter plusieurs captures Phase 4 desktop (admin, formulaire, modale reset, albums masqués), mobile 390 (admin, modale reset) dans `tests/screenshots/` ; vérifier visuellement avec l'outil de lecture d'image (pas de débordement, thème « Dark Editorial Codex », badge lisible).
6. Commit : `Document Phase 4 shared catalog administration`.

### Tâche 12 — Validation finale complète et livraison

1. Exécuter dans l'ordre :
   - `node --test tests/unit_personal_merge.test.mjs` → **11/11** ;
   - `node --test tests/unit_phase4_admin_remote.test.mjs` → tout vert ;
   - `python3 -u tests/e2e_phase1.py` → **14/14** ;
   - `python3 -u tests/e2e_phase3.py` → **17/17** ;
   - `python3 -u tests/e2e_phase4.py` → toutes suites vertes, 0 erreur console/page ;
   - script de vérification du précache → `manquants []` ;
   - `grep` d'hygiène : supprimer toute mention « Phase 4 » en attente / placeholder dans le code utilisateur ; vérifier qu'aucun secret n'est dans le dépôt ; vérifier `git status` propre après commits.
2. Vérifier que `firebase.config.js` n'a pas été modifié (`git diff` vide sur ce fichier).
3. Captures inspectées ; arrêter le serveur de test si lancé pour ce travail (PID, jamais `pkill -f`).
4. Pousser `main` (`git push origin main`) → attente du déploiement Netlify (~5 s) ; inspection HTTP du site : `curl -sI https://marvel-archive-app.netlify.app | head -1`, vérification que `service-worker.js` servi contient `v7` et que les nouveaux modules répondent 200.
5. Livraison honnête à l'utilisateur :
   - **validé** : tests unitaires Node, E2E simulés Phase 4, non-régression Phase 1 (14/14) et Phase 3 (17/17), build/déploiement statique ;
   - **à faire par l'utilisateur en réel** : republier `firestore.rules` dans la console Firebase, attribuer le custom claim `admin: true` via le script Admin SDK, s'assurer que `marvel-archive-app.netlify.app` est dans les domaines autorisés Firebase Auth, se reconnecter/recharger, exécuter la checklist de validation réelle (`docs/FIREBASE-SETUP.md`), notamment un test d'écriture réel immédiat après publication des règles ; signaler que les règles ne sont toujours pas testées sur émulateur (Phase 5).
6. Ne jamais prétendre que la validation réelle est faite sans confirmation/preuve de l'utilisateur.

---

## 4. Points de vigilance transverses

- **Honnêteté avant tout** : aucun succès de modale sans confirmation serveur en ligne ; en hors-ligne, la fermeture est accompagnée du toast explicite d'attente et le suivi d'erreur/rollback est garanti. Badge admin toujours dérivé des métadonnées réelles (`fromCache`, `hasPendingWrites`, `online`, `error`). Un échec de lecture laisse le dernier catalogue confirmé et propose « Réessayer ».
- **Séparation stockage** : en mode Firebase, ne jamais lire/appliquer `admin_overrides` localStorage (les tests pré-seed le prouvent) ; ne jamais écrire dans `users/{uid}` depuis les actions admin ; ne pas toucher aux données personnelles à la suppression/restauration.
- **Garde admin** : `canAccessAdmin` inchangé ; la sécurité réelle repose sur les règles Firestore (`admin == true`), la garde UI est une défense en profondeur. Un claim retiré en cours de session entraîne le refus des écritures et le rollback au snapshot serveur.
- **Phase 1 non-régression** : zones sensibles = extraction du formulaire (IDs/classes/textes/messages), branche admin démo (`render`, bannière « Phase 1 », actions locales), branche démo de `profile-modal.js`, ordre de démarrage synchrone, CSS admin mobile. Les tests `e2e_phase1.py` ne doivent pas être modifiés.
- **Phase 3 non-régression** : le mock doit rester 100 % compatible avec les méthodes personnelles ; `catalogSync` ne doit pas interférer avec `state.sync` ni fermer les modales personnelles ; ne pas modifier `firebase.config.js`.
- **Règles Firestore** : primitives à vérifier contre la doc officielle avant publication ; bornes cumulées sous 1 Mio ; risque de blocage total des écritures si syntaxe invalide → publication et test d'écriture par l'utilisateur uniquement ; ne jamais livrer de clé privée.
- **Taille des documents** : contrôle client 420 Kio brut (upload), 600 000 chars de data URL, 900 Kio de document final ; refus immédiat avec message clair, aucune écriture.
- **Temps réel** : abonnement public démarré après la session Firebase, indépendant du claim ; callbacks protégés par une génération pour éviter les snapshots tardifs après désabonnement/retry ; désabonnement propre dans `retryCatalogSync`.
- **Service worker** : bump `v7` obligatoire, nouveaux modules précachés listés exactement ; penser à vérifier le précache avant tout push.
- **Dates** : `updated_at` ISO dans le store/mock, converti en `Timestamp` Firestore par `toFirestoreOverride` et inversement par `toIsoDate` ; l'affichage utilise `formatDate` (fr-FR).
- **Tests Playwright** : attendre les états réels (`wait_for_function` sur badge/texte/modal) plutôt que des `sleep` arbitraires ; vider les toasts/écouter `online`/`offline` correctement ; `ctx.set_offline(True/False)` déclenche les événements réseau ; s'assurer que chaque test ferme son second contexte éventuel.

---

## 5. Checklist de sortie

- [x] `admin.remote.js` + `tests/unit_phase4_admin_remote.test.mjs` verts (14/14 : normalisation, doc, taille, sync dérivée, erreurs)
- [x] `firebase.provider.js` : `subscribeCatalogOverrides`, `setCatalogOverride`, `deleteCatalogOverride`, `deleteCatalogOverrides`
- [x] `mock_firebase_backend.js` étendu (overrides, outbox catalogue, admin simulé, flags, API) + Phase 3 toujours 17/17 avant bascule UI
- [x] Store / bootstrap / `catalog-sync.service.js` / `app.js` : lecture publique temps réel, overrides locaux ignorés en Firebase, retry, connectivité
- [x] Actions partagées : garde admin, validation taille, en ligne/hors-ligne, rollback, reset renforcé en ligne uniquement
- [x] `admin-form.js` extrait (modes `local`/`shared`, IDs conservés, limites 420 Kio / 600 000 chars)
- [x] `admin-shared.page.js` + `admin.page.js` : aiguillage, accès restreint, vérification droits, stats, tableau, bascule albums masqués, métadonnées, modales async et reset par saisie `RÉINITIALISER`
- [x] `layout.js`, `profile-modal.js`, `comic.page.js`, `cover.service.js`, `constants.js`, `pages.css` : nav admin visible, lien « Administration partagée », encart et marque `shared`, styles desktop/mobile
- [x] `firestore.rules` durcies (non déployées, non testées émulateur — publication par l'utilisateur avant la validation réelle)
- [x] `service-worker.js` **v8** (bump final après ajout CSS/modules) + 4 modules Phase 4 précachés, vérification précache 61 URLs sans manquant
- [x] `tests/e2e_phase4.py` **16 suites** vertes (0 erreur console) ; `tests/e2e_phase3.py` mis à jour 17/17 (bandeau partagé + tableau 37 lignes + mobile admin) ; `tests/e2e_phase1.py` 14/14 ; unitaires 11/11 + 14/14 Phase 4
- [x] captures desktop/mobile Phase 4 générées (`tests/screenshots/e2e-phase4-*.png` : accès, admin, formulaire, fiche partagée, masqués, reset, mobile 390 px)
- [x] docs (`README.md`, `ARCHITECTURE.md`, `DATA-MODEL.md`, `FIREBASE-SETUP.md`, spec) à jour : « implémenté, validé en simulé » puis **validé en réel le 20/12/2026** (accès administration confirmé)
- [ ] commits poussés sur `main`, site Netlify en ligne en v0.4.0 (SW v8) — **Tâche 12**
- [x] synthèse honnête : validé en simulé le 19/12/2026, puis validé en réel le 20/12/2026 (règles durcies republiées, claim admin via `set-admin.js`, domaine Netlify autorisé, 5 vérifications guidées §6 bis confirmées : visiteur, masquage/restauration, refus sans droit, hors-ligne, reset) ; points restants §6 bis et refus côté règles couverts en Phase 5 — **Tâche 12**
