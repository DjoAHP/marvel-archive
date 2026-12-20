# Phase 4 — Administration partagée du catalogue (Firestore)

**Date** : 2026-12-19
**Statut** : **implémentée et validée en simulé le 19/12/2026** (16/16 suites E2E `tests/e2e_phase4.py`, 14 tests unitaires `tests/unit_phase4_admin_remote.test.mjs`, non-régression Phase 1 14/14 et Phase 3 17/17, 0 erreur console), **et validée en réel le 20/12/2026** : règles `firestore.rules` durcies republiées, custom claim `admin: true` posé via `~/marvel-admin-tools/set-admin.js`, accès à l'administration partagée confirmé par l'utilisateur. Domaine Netlify autorisé dans Firebase Auth ; **5 vérifications guidées de la checklist `docs/FIREBASE-SETUP.md` §6 bis confirmées par l'utilisateur le 20/12/2026** : création partagée visible par un visiteur sans compte, masquage/restauration, refus sans droit (garde client), hors-ligne/reconnexion, reset par saisie de `RÉINITIALISER`. **Checklist §6 bis clôturée le 20/12/2026** : les 4 vérifications réelles restantes ont été confirmées par l'utilisateur (modification de base vue visiteur, statut orphelin intact, limite > 420 Ko, écriture personnelle après règles durcies) ; rejet au retour réseau couvert en simulé (suite 10b) ; refus d'écriture côté règles et validation des surcharges couverts par la suite émulateur `tests/rules/` (16/16, Phase 5).
**Portée** : gestion partagée du catalogue éditorial via la collection Firestore `catalog_overrides`, réservée aux administrateurs disposant du custom claim `admin: true`. Suite directe de la Phase 3 (Firebase Auth + progression personnelle).

---

## 1. Objectifs

1. Permettre à un **administrateur** (custom claim `admin === true`) de créer, modifier, supprimer et restaurer des albums du catalogue depuis l'application, avec persistance partagée dans **Cloud Firestore**.
2. Conserver le **JSON de base immuable** (`assets/data/catalog.json`) : Firestore ne contient que les **surcharges** (`created`, `updated`, `deleted`), fusionnées via la logique `mergeCatalog` existante.
3. Diffuser les surcharges **publiquement et en temps réel** à tous les visiteurs (connectés ou non) ; le catalogue reste consultable sans compte.
4. Afficher des **métadonnées de traçabilité par surcharge** : auteur (`updated_by`, `updated_by_name`) et date (`updated_at`).
5. Offrir des actions de **restauration par album** et une **réinitialisation globale renforcée**.
6. **Ne jamais afficher fausse synchronisation ni faux succès** : états réels, file hors-ligne annoncée, rejets Firestore explicites, rollback visible.
7. Renforcer les **règles Firestore** (validation stricte des documents `catalog_overrides`) et conserver les règles personnelles inchangées.
8. Préserver **strictement** le mode démo Phase 1 (`FIREBASE_CONFIG.enabled === false`), y compris l'administration locale (14 suites E2E Phase 1 vertes) et la non-régression Phase 3.
9. Mettre à jour la version applicative (`0.4.0`, phase 4), le service worker et la documentation.

## 2. Hors périmètre / limites assumées

- **Pas de journal d'audit complet ni d'historique des versions** : uniquement les métadonnées auteur/date de la dernière surcharge par album (choix validé).
- **Pas de verrouillage collaboratif** : en cas d'édition simultanée d'une même fiche, le dernier écrivain gagne.
- **Pas de Firebase Storage** : couvertures en data URL (ou URL référence), avec limites de taille adaptées à Firestore.
- **Pas de suppression en cascade des statuts personnels** lors de la suppression d'un album partagé : les enregistrements personnels orphelins restent dans les comptes, sans impact visible.
- **Pas de test sur émulateur Firestore** (Java / Firebase CLI absents) : les règles sont validées par revue et par la validation réelle de l'utilisateur ; tests automatisés des règles reportés en Phase 5.
- **Pas de migration des overrides locaux** (`localStorage`) vers Firestore : en mode Firebase, seules les surcharges Firestore comptent ; les données locales existantes ne sont ni appliquées ni supprimées.
- **Synchronisation des préférences d'interface** : toujours hors périmètre.

## 3. Décisions validées

| Sujet | Décision |
|---|---|
| Approche | **A — Surcharges Firestore** `catalog_overrides/{comicId}` fusionnées avec le catalogue JSON de base |
| Traçabilité | **Métadonnées par surcharge** : `updated_at`, `updated_by` (UID), `updated_by_name` affiché dans le tableau admin |
| Restauration | **Par album + reset global** : restauration individuelle (suppression de la surcharge) et bouton « Réinitialiser les surcharges » avec confirmation renforcée (saisie `RÉINITIALISER`) |
| Accès écriture | Custom claim `admin === true` vérifié par les règles Firestore ; UI réservée aux admins |
| Lecture | Publique (catalogue consultable sans compte), temps réel via `onSnapshot` |
| Statut des albums créés | Nouveau `data_status: 'shared'` (« Ajout partagé ») pour éviter la mention trompeuse « enregistré dans ce navigateur uniquement » |
| Suppression d'un album de base | Tombstone `kind: 'deleted'` ; masqué par défaut, visible via la bascule « Afficher les albums masqués (N) » |
| Reset global | Suppression par lots des documents `catalog_overrides`, en ligne uniquement, échecs partiels signalés honnêtement |

## 4. Modèle de données Firestore

### 4.1 Collection `catalog_overrides/{comicId}`

```js
// Exemple : surcharge de modification d'un album de base
// catalog_overrides/hickman-secret-wars
{
  id: 'hickman-secret-wars',        // == comicId (vérifié par les règles)
  kind: 'updated',                  // 'created' | 'updated' | 'deleted'
  comic: { /* fiche complète (26 champs, voir §8.2) */ },
  updated_at: Timestamp,            // date de dernière modification (convertie en ISO côté client)
  updated_by: '<uid Firebase>',     // == request.auth.uid (vérifié par les règles)
  updated_by_name: 'Nom affiché'    // informatif, ≤ 80 caractères, échappé à l'affichage
}

// Album de base supprimé (tombstone)
// catalog_overrides/<comicId>
{
  id: '<comicId>',
  kind: 'deleted',
  comic: null,
  updated_at: Timestamp,
  updated_by: '<uid>',
  updated_by_name: '<nom>'
}
```

### 4.2 Correspondance avec les overrides locaux existants

| Document Firestore | Overrides normalisés | Effet sur `mergeCatalog(baseComics, overrides)` |
|---|---|---|
| `kind: 'created'` | `created[id] = comic` | Album ajouté au catalogue |
| `kind: 'updated'` | `updated[id] = comic` | Fiche de base remplacée par la surcharge (`_edited: true`) |
| `kind: 'deleted'` | `deleted.push(id)` | Album de base masqué du catalogue |
| aucun document | — | Album de base affiché tel quel |

- Un seul document par `comicId` : modifier puis supprimer un album de base remplace `updated` par `deleted` ; supprimer un album créé (`created`) supprime le document ; restaurer supprime le document.
- Les documents sont convertis en ISO côté provider (comme `personal`), puis normalisés en `{ overrides, meta }` :
  - `overrides` : forme strictement compatible avec `mergeCatalog` (`{ created: {}, updated: {}, deleted: [] }`) ;
  - `meta` : `{ [comicId]: { kind, updated_at, updated_by, updated_by_name } }` pour l'affichage admin.
- Le JSON de base reste la référence : aucune écriture dans `assets/data/catalog.json`.

## 5. Architecture et modules

```text
firestore.rules                          RÉÉCRIT (section catalog_overrides) : validation stricte

assets/js/
├── config/
│   └── app.config.js                    version 0.4.0, phase 4 ;
│                                        cover.maxUploadBytesRemote (420 Kio),
│                                        cover.maxDataUrlChars (600 000),
│                                        admin.maxOverrideDocumentBytes (900 Kio)
├── services/
│   ├── firebase.provider.js             étendu : primitives Firestore catalog_overrides
│   │                                    (lecture temps réel + écritures + lots)
│   └── catalog-sync.service.js          NOUVEAU — abonnement public temps réel aux surcharges,
│                                        fusion catalogue, état catalogSync, retry
├── data/
│   └── admin.remote.js                  NOUVEAU — fonctions pures : normalisation docs,
│                                        construction document, estimation taille,
│                                        traduction erreurs ; commandes distantes
├── core/
│   ├── bootstrap.js                     modifié : en mode Firebase, ne charge plus les overrides
│   │                                    localStorage (catalogue initial = JSON de base)
│   ├── store.js                         ajout overrideMeta, catalogSync, ui.admin.showHidden
│   └── actions.js                       actions locales inchangées ; ajout actions partagées
│                                        (save/delete/restore/reset) avec garde user.isAdmin
├── components/
│   ├── admin-form.js                    NOUVEAU — formulaire extrait et partagé
│   │                                    (modes 'local' et 'shared', IDs/classes conservés)
│   ├── layout.js                        entrée Administration visible si isAdmin (même en Firebase)
│   └── profile-modal.js                 lien et libellés adaptés (« Administration partagée »)
├── pages/
│   ├── admin.page.js                    aiguillage démo / Firebase, accès restreint, vérification
│   │                                    des droits ; suppression du placeholder Phase 4
│   ├── admin-shared.page.js             NOUVEAU — écran d'administration partagée
│   └── comic.page.js                    encart spécifique data_status 'shared'
├── core/constants.js                    DATA_STATUS.shared = { label: 'Ajout partagé', tone: 'info' }
├── services/cover.service.js            marquage 'PARTAGÉ' pour data_status 'shared'
└── app.js                               démarrage de catalog-sync après la session Firebase

assets/css/pages.css                     styles complémentaires (bannière partagée, métadonnées
                                         auteur/date, bascule albums masqués, confirmation renforcée)
service-worker.js                        CACHE_VERSION v7 + nouveaux modules au précache
docs/                                    README, ARCHITECTURE, DATA-MODEL, FIREBASE-SETUP, spec
tests/                                   unitaires + e2e_phase4.py + mock étendu + e2e_phase3 ajusté
```

### 5.1 Interfaces Backend (contrat commun réel + simulé)

Ajouts au backend (`firebase.provider.js`, implémentés aussi par `tests/mock_firebase_backend.js`) :

- `subscribeCatalogOverrides({ onData, onError }) → unsubscribe`
  - réel : `onSnapshot(collection(db, 'catalog_overrides'), { includeMetadataChanges: true }, …)` ; chaque document est converti en `{ id, kind, comic, updated_at: ISO|null, updated_by, updated_by_name }` ;
  - `onData({ docs, fromCache, hasPendingWrites })` où `docs` est un objet `{ [comicId]: document }` ;
  - `onError(error)` en cas d'échec de lecture (règles, réseau persistant, etc.).
- `setCatalogOverride(comicId, doc) → Promise<void>`
  - réel : `setDoc(doc(db, 'catalog_overrides', comicId), toFirestoreOverride(doc))` avec `updated_at` converti en `Timestamp` ;
  - la promesse se résout à la confirmation serveur, rejette en cas de refus/erreur.
- `deleteCatalogOverride(comicId) → Promise<void>` : `deleteDoc`.
- `deleteCatalogOverrides(comicIds) → Promise<void>` : suppression par lots de 450 identifiants via `writeBatch` ; rejette à la première erreur (les lots déjà validés restent supprimés).

`admin.remote.js` (fonctions pures, testables sous Node) :

- `normalizeOverrideDocs(docs)` → `{ overrides: { created, updated, deleted }, meta }` ; tolérant et défensif (documents inconnus ou `kind` invalide ignorés avec avertissement, sans casser le catalogue) ; `deleted` dédupliqué et trié pour déterminisme.
- `buildOverrideDocument({ comicId, kind, comic, user, now })` → document complet :
  - `kind` dans `created | updated | deleted` ;
  - `updated_by = user.uid` ;
  - `updated_by_name = (user.displayName || user.email || 'Administrateur').trim().slice(0, 80)` ;
  - `updated_at = now` (ISO par défaut `new Date().toISOString()`) ;
  - `comic = null` pour `deleted`, fiche complète pour `created`/`updated` avec vérification `comic.id === comicId`.
- `estimateOverrideBytes(doc)` → taille UTF-8 réelle (`TextEncoder`) et `MAX_OVERRIDE_DOCUMENT_BYTES = 900 * 1024`.
- `translateCatalogError(error)` → messages français explicites :
  - `permission-denied` : droits administrateur requis (custom claim `admin`) ou règle Firestore refusée ;
  - `unavailable` / `deadline-exceeded` : Firestore momentanément injoignable, réessayer ;
  - `invalid-argument` : document refusé par les règles de validation ;
  - `resource-exhausted` : limite Firestore atteinte ;
  - défaut : message générique avec code.

### 5.2 Store

Ajouts à l'état initial (`store.js`) :

```js
overrideMeta: {},          // { [comicId]: { kind, updated_at, updated_by, updated_by_name } }
catalogSync: {
  status: 'idle',          // 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'unavailable'
  fromCache: false,
  hasPendingWrites: false,
  hasSnapshot: false,
  error: null
},
ui: { …, admin: { q: '', showHidden: false } }
```

- En mode démo, `overrideMeta` reste `{}` et `catalogSync` n'est pas utilisé par l'admin locale (inchangée).
- `catalogSync` est mis à jour par `catalog-sync.service.js` à partir des métadonnées réelles des snapshots et de `navigator.onLine`.

## 6. Flux applicatifs

### 6.1 Démarrage et lecture temps réel

1. `bootstrapData()` charge les JSON (catalogue de base, catégories, parcours, démo).
2. Si Firebase est désactivé : chemin Phase 1 inchangé (`loadOverrides()` localStorage + fusion + session démo + admin locale).
3. Si Firebase est activé :
   - `bootstrapData()` **n'applique plus** les overrides locaux : `overrides = vide`, `overrideMeta = {}`, `catalog = baseComics` ; le localStorage `admin_overrides` n'est ni lu ni appliqué, ni supprimé ;
   - la session Firebase démarre (`startFirebaseSession`) ;
   - `startCatalogSync()` est appelé après la tentative de session : s'abonne à `catalog_overrides` (lecture publique, indépendante du claim) via le backend courant ; si le backend est indisponible (`config-error`, `sdk-unavailable`), `catalogSync.status = 'unavailable'` sans erreur console ;
   - chaque snapshot : `normalizeOverrideDocs` → `setState({ overrides, overrideMeta, catalog: mergeCatalog(baseComics, overrides), catalogSync })` ; le rendu réactif existant met à jour la page et la coquille ;
   - erreur de lecture : `catalogSync.status = 'error'` avec le message ; le catalogue affiché reste le dernier état confirmé (JSON de base ou dernier snapshot valide) ; l'admin affiche l'alerte + bouton « Réessayer » (`retryCatalogSync()` désabonne puis se réabonne).
4. **Visiteurs publics** (invité ou connecté, sans claim) : même abonnement public → les surcharges s'appliquent en direct sans rechargement. Aucun blocage du catalogue si les surcharges sont indisponibles.

### 6.2 Dérivation de l'état `catalogSync`

Fonction pure `deriveCatalogSync({ online, fromCache, hasPendingWrites, error, hasSnapshot })` :

| Priorité | Condition | `status` | Libellé admin |
|---|---|---|---|
| 1 | erreur de lecture/écriture signalée | `error` | Surcharges partagées inaccessibles — détail + Réessayer |
| 2 | `online === false` et snapshot en cache | `offline` | Hors ligne — surcharges en cache |
| 3 | `online === false` sans snapshot | `offline` | Hors ligne — catalogue de base affiché |
| 4 | `hasPendingWrites === true` | `syncing` | En attente de confirmation… |
| 5 | `fromCache === true` (en ligne) | `syncing` | Chargement des surcharges… |
| 6 | snapshot serveur à jour sans écriture en attente | `synced` | Surcharges synchronisées |

- Un événement `offline`/`online` met à jour l'état affiché (`refreshCatalogConnectivity`) sans attendre un snapshot.
- Un rejet d'écriture en arrière-plan (file hors-ligne refusée au retour réseau) déclenche un toast d'erreur explicite et met `error` brièvement, puis le snapshot serveur rétabli remet l'état réel.
- Avant le premier abonnement : `status = 'idle'`. Si le backend Firebase n'est pas disponible (`config-error` ou `sdk-unavailable`) : `status = 'unavailable'`, aucun abonnement tenté, catalogue JSON de base conservé ; l'admin n'est alors pas accessible (session non admin).

### 6.3 Écritures partagées

Toutes les actions partagées vivent dans `actions.js` (les actions locales restent inchangées) et vérifient en défense en profondeur `FIREBASE_CONFIG.enabled && canAccessAdmin(state.user)` avant d'appeler le backend. Chaque action renvoie une promesse `{ ok, error?, code?, pending? }` et affiche les toasts adaptés.

| Action | Écriture Firestore | Effet |
|---|---|---|
| Ajouter un album | `setCatalogOverride(newId, buildOverrideDocument({ kind: 'created', … }))` avec `data_status: 'shared'` | Album visible pour tous |
| Modifier un album de base | `setCatalogOverride(id, { kind: 'updated', comic: fiche complète })` | Surcharge `updated` |
| Modifier un album créé | `setCatalogOverride(id, { kind: 'created', comic: fiche complète })` | Mise à jour de l'ajout partagé |
| Supprimer un album de base | `setCatalogOverride(id, { kind: 'deleted', comic: null })` | Tombstone ; remplace une éventuelle surcharge `updated` |
| Supprimer un album créé | `deleteCatalogOverride(id)` | L'album disparaît pour tous |
| Restaurer l'original / Restaurer | `deleteCatalogOverride(id)` | La fiche JSON de base redevient visible |
| Réinitialiser toutes les surcharges | `deleteCatalogOverrides(ids)` (lots ≤ 450) | Catalogue de base restauré pour tous |

- **Avant écriture** : validation formulaire + `estimateOverrideBytes(doc) ≤ 900 Kio` ; en cas de dépassement, refus immédiat sans appel réseau avec message explicite.
- **En ligne** :
  1. bouton de soumission désactivé + libellé « Enregistrement… » ;
  2. `await` de l'écriture ;
  3. succès → fermeture de la modale + toast adapté (« Album ajouté au catalogue partagé. », etc.) ;
  4. échec → la modale reste ouverte, message traduit affiché dans la boîte d'erreurs (`role="alert"`), aucun succès mensonger ; le catalogue reste sur l'état confirmé par le serveur.
- **Hors-ligne** (réseau coupé au moment de la soumission ou pendant l'attente) :
  - Firestore met l'écriture en file ; le snapshot local avec `hasPendingWrites: true` met à jour l'aperçu du catalogue et le bandeau affiche « En attente de confirmation… » / « Hors ligne — en attente » ;
  - la modale se ferme avec un toast honnête « Hors ligne : modification en attente de synchronisation. » ; la promesse reste suivie en arrière-plan ;
  - au retour du réseau : si le serveur accepte → toast de confirmation ; si le serveur refuse (claim retiré, règle) → toast d'erreur explicite et le snapshot serveur rétablit l'état réel (rollback visible) ;
  - le **reset global est interdit hors-ligne** (bouton désactivé avec explication) pour éviter une file de suppressions massive ambiguë.
- **Reset global** : suppression séquentielle par lots ; si un lot échoue, message précis « Réinitialisation interrompue : N surcharge(s) restent présentes (dernier état connu). Réessayez. » — jamais de message de succès complet si partiel.

### 6.4 Accès et garde d'administration en mode Firebase

- `canAccessAdmin(user)` : inchangé (`user.isAdmin === true` pour un compte Firebase, démo locale quand Firebase désactivé).
- **Navigation** : l'entrée « Administration » (groupe Gestion) et le lien dans la modale de profil sont affichés dès que `canAccessAdmin(user)` est vrai, **même Firebase activé** ; le libellé du lien de la modale devient « Administration partagée » en mode Firebase (et « Administration locale » en mode démo). Les textes de la modale de profil sur le stockage des modifications d'administration s'adaptent au mode.
- **Route `#/admin`** en mode Firebase :
  - session en cours d'initialisation (`state.sync?.mode === 'initializing'` ou `user.pending`) → écran « Vérification des droits d'administration… » ;
  - utilisateur non admin (invité ou compte Google sans claim) → `renderAccessDenied()` adapté :
    - invité : invitation à se connecter avec un compte administrateur ;
    - compte sans claim : message indiquant que le compte ne dispose pas du droit d'administration ;
  - admin → écran d'administration partagée (même si `catalogSync` est en erreur/hors-ligne : l'écran s'affiche avec l'alerte réelle).
- **Changement de claim** : `getIdTokenResult(current, true)` force la lecture fraîche du jeton à chaque résolution de session ; après attribution du claim côté serveur, une reconnexion ou un rechargement suffit. Si le claim est retiré en cours de session, les écritures sont refusées par les règles, l'interface affiche les erreurs et le prochain rechargement masque l'administration.
- **Défense en profondeur** : la garde UI n'est jamais la sécurité ; seules les règles Firestore font foi.

### 6.5 Effet sur les pages publiques et les données personnelles

- Toutes les pages consomment `state.catalog` : ajout/modification/suppression/restauration sont immédiatement visibles (re-rendu existant via le store).
- Le tri de `mergeCatalog` et les invariants restent inchangés.
- Un album créé partagé possède `data_status: 'shared'` :
  - `DATA_STATUS.shared` = `{ label: 'Ajout partagé', tone: 'info' }` ;
  - la fiche album affiche un encart honnête : « Album ajouté par un administrateur — publié via Firestore » (au lieu du message « enregistré dans ce navigateur uniquement ») ;
  - la couverture générée porte la mention `PARTAGÉ` (au lieu de `LOCAL`).
- Les statuts personnels d'un album supprimé ne sont pas supprimés (orphelins silencieux) ; si l'album est restauré, chaque lecteur retrouve ses statuts intacts.
- Aucune action admin n'écrit dans `users/{uid}/...`.

### 6.6 Mode démo (Firebase désactivé)

- Comportement Phase 1 strictement inchangé : admin locale, bandeau « Phase 1 », stats locales, reset local, formulaire local, 14 suites E2E Phase 1 vertes.
- L'extraction du formulaire dans `admin-form.js` conserve les mêmes IDs, classes, textes et validations (`#comic-form`, `#comic-form-errors`, `#comic-cover-file`, `#comic-cover-remove`, etc.).

## 7. Interface d'administration partagée

### 7.1 Bandeau

- Kicker : « Administration partagée · Firestore ».
- Texte : chaque modification est publiée pour tous les visiteurs ; le JSON de base reste intact.
- Identité admin : nom affiché (et email si présent).
- **Badge d'état réel** `catalogSync` (libellés du §6.2) + bouton « Réessayer » si `status === 'error'`.
- Bouton **« Réinitialiser les surcharges »** :
  - désactivé si aucune surcharge ou si hors-ligne (avec `title` explicatif) ;
  - ouvre la confirmation renforcée (§7.4).

### 7.2 Statistiques

4 cartes calculées depuis l'état réel : Catalogue actuel (`state.catalog.length`), Ajouts partagés (`created`), Fiches modifiées (`updated`), Albums masqués (`deleted`). Sous-texte rappelant la base JSON (`state.baseComics.length`).

### 7.3 Tableau

- Mêmes colonnes que l'admin locale : Album, Collections, Année, Parcours, Origine, Actions.
- Colonne **Origine** enrichie :
  - album de base sans surcharge → badge « Catalogue JSON » ;
  - surcharge `updated` → badge « Modifié » ;
  - surcharge `created` → badge « Ajout partagé » ;
  - surcharge `deleted` (visible via la bascule) → badge « Masqué » ;
  - sous le badge, pour toute surcharge : ligne de métadonnées `par <updated_by_name ou uid tronqué> · <date formatée fr>` (échappée HTML) ;
  - `dataStatusBadge(comic)` conservé pour le statut de donnée (`shared`, `demo`, etc.).
- **Bascule « Afficher les albums masqués (N) »** dans la barre d'outils, visible seulement si N > 0 ; état dans `ui.admin.showHidden` ; lignes masquées grisées avec action « Restaurer ».
- **Actions** :
  - Modifier (toutes les lignes non masquées) ;
  - Restaurer l'original (surcharge `updated`) ;
  - Supprimer (album de base, album créé, ou album de base déjà modifié) ;
  - Restaurer (album masqué).
- Recherche : identique à l'admin locale (titre, titre original, id, auteurs, dessinateurs), s'applique aussi aux albums masqués affichés.
- Pied de tableau : nombre total de surcharges (état réel).

### 7.4 Modales

- **Formulaire album** (`admin-form.js`, mode `shared`) :
  - textes : « Enregistré dans Firestore et publié pour tous les visiteurs » ; en édition d'une fiche de base : mention que le JSON d'origine reste intact et qu'une surcharge sera créée ;
  - validation identique à l'admin locale ;
  - couverture : en mode partagé, limite `APP_CONFIG.cover.maxUploadBytesRemote` (420 Kio) et mention adaptée ; refus si data URL > `maxDataUrlChars` (600 000) ou document final > 900 Kio ;
  - soumission asynchrone : bouton désactivé « Enregistrement… », gestion des erreurs dans `#comic-form-errors` ;
  - en cas de succès : `closeModal('saved')`.
- **Confirmation de suppression** : texte adapté au type :
  - album de base : « masqué pour tous les visiteurs ; réversible via les albums masqués » ;
  - album créé : « définitivement retiré du catalogue partagé pour tous les visiteurs ; les statuts personnels des lecteurs ne sont pas modifiés » ;
  - album de base modifié : « masqué pour tous les visiteurs ; la surcharge de modification est remplacée par une suppression ».
- **Confirmation de restauration** : « la fiche JSON d'origine redeviendra la référence pour tous les visiteurs » / « l'album réapparaîtra pour tous les visiteurs ».
- **Reset global renforcé** : champ texte obligatoire, saisie exacte `RÉINITIALISER` (comparaison après `trim` et passage en majuscules) pour activer le bouton danger ; rappel du nombre de surcharges, de l'effet pour tous les visiteurs et de l'absence d'impact sur la progression personnelle ; erreur éventuelle affichée dans la modale / toast sans fermer si échec.
- **Boutons d'action asynchrones** : état désactivé + libellé pendant l'écriture, restauration de l'état à la fin ou en cas d'erreur.

### 7.5 Accessibilité et responsive

- `aria-label` sur les actions, focus visible, `role="alert"` pour les erreurs, bascule avec `aria-pressed` ou `aria-expanded` cohérent, lignes masquées distinguées par badge + texte (pas uniquement par la couleur).
- Tableau admin existant déjà responsive (cartes empilées à 390 px) ; s'assurer que les nouvelles lignes de métadonnées, la bascule et la confirmation renforcée ne débordent pas à 390 px.

## 8. Sécurité et règles Firestore

### 8.1 Principes

- Lecture publique de `catalog_overrides` (données éditoriales publiques, aucune donnée personnelle).
- Écriture (création, mise à jour, suppression) réservée à `request.auth.token.admin == true`.
- Règles `users/{uid}` et `users/{uid}/personal/{comicId}` **inchangées** ; refus par défaut conservé.
- Le client valide en amont pour l'ergonomie ; les règles revalident tout côté serveur.

### 8.2 Règles `catalog_overrides`

- Identifiant de document : `comicId.matches('^[a-z0-9][a-z0-9-]{0,79}$')` (compatible avec les 37 ids de base et `makeComicId`).
- Document : clés strictement `id`, `kind`, `comic`, `updated_at`, `updated_by`, `updated_by_name` (`hasOnly` + `hasAll`) :
  - `id == comicId` ;
  - `kind in ['created', 'updated', 'deleted']` ;
  - `updated_by == request.auth.uid` ;
  - `updated_at is timestamp` ;
  - `updated_by_name is string && size() <= 80` ;
  - `kind == 'deleted'` → `comic == null` ;
  - `kind in ['created', 'updated']` → `comic` est une map valide (§8.3).
- Suppression autorisée si `isAdmin()`.

### 8.3 Validation de la fiche `comic`

- Clés strictement autorisées (26, `hasOnly` + `hasAll`) : `id`, `title_fr`, `title_original`, `cover_title`, `cover_subtitle`, `cover_template`, `author`, `artist`, `original_year`, `publisher_fr`, `french_collection`, `cover`, `issues`, `episode_count`, `summary`, `impact`, `importance`, `categories`, `reading_order`, `in_reading_path`, `era`, `edition_type`, `collects_ids`, `duplicates`, `notes`, `data_status`.
- `comic.id == comicId`.
- Textes bornés : `title_fr` 1–200 ; `title_original` ≤ 300 ; `cover_title` ≤ 120 ; `cover_subtitle` ≤ 160 ; `publisher_fr` ≤ 120 ; `french_collection` ≤ 120 ; `summary`, `impact`, `notes` ≤ 3 000 chacun.
- Énumérations : `cover_template in ['', 'orbit', 'rays', 'columns', 'halftone', 'split', 'grid']` ; `importance in ['essential', 'high', 'medium', 'low']` ; `edition_type in ['original_arc', 'event', 'classic', 'one_shot', 'french_edition']` ; `data_status in ['demo', 'local', 'verified', 'shared']`.
- Nombres / booléens : `original_year` entier 1900–2100 ; `episode_count` nul ou entier 0–10 000 ; `reading_order` nul ou entier 0–100 000 ; `in_reading_path` booléen ; `era` nul ou chaîne ≤ 40.
- Listes bornées :
  - `author`, `artist` : ≤ 20 éléments, longueur totale jointe ≤ 2 200 ;
  - `issues` : ≤ 200 éléments, longueur totale jointe ≤ 20 000 ;
  - `categories` : 1 à 20 éléments, longueur totale jointe ≤ 800 ;
  - `collects_ids`, `duplicates` : ≤ 50 éléments, longueur totale jointe ≤ 4 000.
- `cover` : chaîne ≤ 600 000 caractères et préfixe autorisé (`data:image/`, `./`, `/`, `http://`, `https://`, `assets/`).
- Les bornes cumulées maintiennent le document sous la limite Firestore de 1 Mio ; le contrôle client (900 Kio) ajoute une marge de sécurité.
- Les primitives exactes des règles (`matches`, `join`, `size`, `hasOnly`, `hasAll`, listes) seront vérifiées contre la documentation officielle Firestore avant publication ; aucune règle ne sera publiée sans test d'écriture réel immédiat.

### 8.4 Déploiement des règles et du claim admin

- Les règles modifiées doivent être **republiées manuellement** par l'utilisateur (console Firebase ou `firebase deploy --only firestore:rules`).
- Le custom claim `admin: true` s'attribue hors application (Admin SDK / script fourni dans `docs/FIREBASE-SETUP.md`) ; jamais depuis le client.
- Rappel : le domaine `marvel-archive-app.netlify.app` doit être ajouté dans Firebase Authentication → Settings → Authorized domains pour la connexion Google en production.
- Aucune clé privée ni compte de service dans le dépôt public.

## 9. PWA, cache et déploiement

- `service-worker.js` : `CACHE_VERSION` passée à `v7` ; ajout au précache de `admin-form.js`, `admin-shared.page.js`, `admin.remote.js`, `catalog-sync.service.js` ; stratégies existantes conservées (Firestore/Auth cross-origin non interceptés, `firebase.config.js` réseau d'abord).
- `assets/js/config/app.config.js` : `version: '0.4.0'`, `phase: 4`, nouvelles limites de couverture/document ; le reste inchangé.
- Déploiement continu inchangé : push sur `main` GitHub → build Netlify automatique → site `https://marvel-archive-app.netlify.app`.
- Vérifier après déploiement : SW actif v7, absence d'erreur console, accès admin, temps réel entre deux navigateurs.

## 10. Documentation

- `README.md` : Phase 4 livrée, fonctionnalités d'administration partagée, limites connues, statut de validation.
- `docs/ARCHITECTURE.md` : nouveaux modules (`admin.remote.js`, `catalog-sync.service.js`, `admin-form.js`, `admin-shared.page.js`), flux temps réel, états `catalogSync`, garde admin.
- `docs/DATA-MODEL.md` : schéma complet `catalog_overrides`, métadonnées, correspondance overrides locaux, `data_status: 'shared'`.
- `docs/FIREBASE-SETUP.md` : script custom claim admin, publication des règles renforcées, rappel domaine autorisé, checklist de validation réelle Phase 4, statut d'honnêteté (règles non testées sur émulateur).
- `docs/superpowers/specs/2026-12-19-phase4-admin-shared-design.md` : statut final mis à jour après implémentation/validation.

## 11. Tests et validation

### 11.1 Tests unitaires Node (`node --test`)

Nouveau fichier `tests/unit_phase4_admin_remote.test.mjs` :

- `normalizeOverrideDocs` : created/updated/deleted, métadonnées, ordre déterministe, déduplication, documents invalides ignorés ;
- `buildOverrideDocument` : kinds, `updated_by`, nom tronqué à 80, `comic: null` pour `deleted`, refus si `comic.id !== comicId` ou kind inconnu ;
- `estimateOverrideBytes` et refus au-delà de 900 Kio ;
- `deriveCatalogSync` : toutes les priorités (erreur > hors-ligne > pending > cache > synced) ;
- `translateCatalogError` : codes principaux ;
- non-régression des tests unitaires existants (`tests/unit_personal_merge.test.mjs`).

### 11.2 Backend Firebase simulé étendu (`tests/mock_firebase_backend.js`)

- Stockage `mock_fb:overrides` (documents avec `updated_at` ISO) + file hors-ligne `mock_fb:catalogOutbox` ;
- `subscribeCatalogOverrides` : snapshot initial asynchrone (`fromCache` si hors-ligne), snapshots pending puis serveur, erreurs de lecture (`catalogReadDenied`), `onData`/`onError` ;
- `setCatalogOverride`, `deleteCatalogOverride`, `deleteCatalogOverrides` : contrôle des admins simulés (`mock_fb:admins`) → sinon erreur `permission-denied` ; flags `failNextCatalogWrite`, `failCatalogResetAfter` (échec partiel), `delayMs` ; sémantique hors-ligne alignée sur `personal` (promesse résolue au flush ou rejetée si claim retiré entre-temps) ;
- API de test `window.__MARVEL_MOCK__` : `getOverrides()`, `seedOverrides(map)`, `pushCatalogRemote(doc)`, `flushCatalog()` ;
- Compatibilité totale avec les tests Phase 3 existants (aucune méthode personnelle modifiée).

### 11.3 E2E Playwright (`tests/e2e_phase4.py`)

Config Firebase activée + backend simulé injecté ; nouvelles suites :

1. **Accès invité / non-admin** : nav masquée, `#/admin` → accès restreint adapté, aucun formulaire/tableau admin.
2. **Admin & chargement** : claim admin simulé → nav visible, bandeau/statuts, overrides `localStorage` pré-seedés ignorés, catalogue JSON de base.
3. **Création partagée** : formulaire → document `created` avec `updated_by`, `updated_by_name`, `updated_at` ; album visible, `data_status: 'shared'`, encart fiche correct, persistance au rechargement.
4. **Modification de fiche de base + métadonnées + temps réel** : surcharge `updated`, auteur/date affichés ; visiteur public dans un second contexte voit la modification en direct ; « Restaurer l'original » supprime la surcharge.
5. **Suppression de base + albums masqués** : tombstone `deleted`, album masqué du catalogue public, bascule « Afficher les albums masqués (N) », « Restaurer ».
6. **Suppression d'un ajout partagé** : document supprimé, album retiré pour tous, confirmation adaptée.
7. **Reset global renforcé** : bouton inactif tant que `RÉINITIALISER` n'est pas saisi ; supprime toutes les surcharges ; base restaurée ; cas d'échec partiel → message honnête (N restantes).
8. **Validation & taille** : champs obligatoires, couverture au-delà de la limite refusée, document > 900 Kio refusé, aucune écriture simulée.
9. **Refus d'écriture / claim perdu** : modale reste ouverte, erreur explicite, catalogue inchangé.
10. **Hors-ligne puis reconnexion** : écriture en attente, bandeau « Hors ligne — en attente » puis « Synchronisé » ; variante rejet au retour réseau → rollback + toast d'erreur ; reset désactivé hors-ligne.
11. **Lecture impossible + Réessayer** : `catalogReadDenied` → catalogue JSON de base toujours consultable, alerte admin + bouton Réessayer, reprise après levée du flag.
12. **Temps réel multi-admin** : deux sessions admin, création/modification visible chez l'autre ; dernier écrivain gagne.
13. **Visiteur public** : sans compte, reçoit les surcharges en temps réel ; si les surcharges sont illisibles ou indisponibles, le catalogue JSON de base reste affiché sans erreur bloquante.
14. **Mobile 390 px** : tableau/cartes, bascule masqués, modale reset, aucun débordement horizontal, captures.
15. **Non-régression** : `tests/e2e_phase1.py` 14/14 inchangé ; `tests/e2e_phase3.py` mis à jour pour les assertions devenues obsolètes (invité `#/admin` → accès restreint ; admin avec claim → interface partagée et entrée de navigation visibles) et toujours vert.

### 11.4 Validation réelle (par l'utilisateur, non automatisable ici)

1. Republier `firestore.rules` dans la console Firebase.
2. Attribuer le custom claim `admin: true` au compte Google administrateur (script fourni), se reconnecter/recharger.
3. Vérifier que le domaine Netlify est autorisé dans Firebase Authentication.
4. Tester en ligne : accès admin, création/modification/suppression/restauration/reset, métadonnées, temps réel sur deux appareils, hors-ligne puis retour réseau, accès refusé pour un compte sans claim, absence de régression de la progression personnelle.

**Honnêteté** : aucune validation réelle ni émulateur ne sera revendiquée sans preuve ; les tests automatiques ci-dessus utilisent le backend simulé.

## 12. Risques et points de vigilance

- **Règles Firestore** : une erreur de syntaxe ou une contrainte trop stricte bloquerait toutes les écritures ; les règles sont revues avec soin et publiées par l'utilisateur, avec un test d'écriture réel immédiat.
- **Limite de taille Firestore (1 Mio)** : couvertures volumineuses ; limites clientes (420 Kio brut, data URL ≤ 600 000 chars, doc ≤ 900 Kio) + bornes serveur.
- **Régression Phase 1** : l'extraction du formulaire et l'aiguillage admin doivent préserver IDs, classes, textes et comportements ; les 14 suites E2E Phase 1 doivent rester vertes.
- **Cache service worker** : bump `v7` obligatoire et ajout des nouveaux modules au précache, sinon anciens modules servis hors-ligne.
- **Cache local des overrides** : en mode Firebase, ne jamais relire `localStorage` `admin_overrides` pour ne pas mélanger démo et partagé.
- **Synchronisation honnête** : ne jamais fermer une modale avec un succès sans confirmation serveur (sauf file hors-ligne explicitement annoncée avec suivi du rejet).
- **Temps réel et édition concurrente** : le dernier écrivain gagne, aucun verrou ; documenté comme limite assumée.
- **Tests d'émulateur Firestore** : toujours absents (Java/CLI) ; la validation réelle reste la responsabilité de l'utilisateur.
