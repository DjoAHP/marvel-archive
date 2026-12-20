# Modèle de données — MARVEL ARCHIVE (Phases 3 & 4)

## 1. Principes

- **Catalogue éditorial immuable** : les fichiers de `assets/data/` décrivent les albums et collections. Ils ne contiennent **jamais** de statut personnel (`status`, `owned_at`, `read_at`, etc.).
- **Surcharges d'administration** : les opérations d'administration sont stockées à part du catalogue JSON et fusionnées à la lecture (`mergeCatalog`). En **mode démo**, ce sont des overrides `localStorage`. En **mode Firebase (Phase 4)**, ce sont des documents publics Cloud Firestore (`catalog_overrides/{comicId}`) — les overrides locaux éventuels ne sont plus lus ni appliqués (conservés intacts), et le JSON de base reste immuable.
- **Données personnelles séparées** : en mode démo ou invité, statuts, dates et notes vivent dans un espace `localStorage` dédié. Pour un compte connecté (mode Firebase), la source de vérité est Cloud Firestore (`users/{uid}/personal/{comicId}`), avec un cache local d'affichage par compte. Les surcharges partagées ne contiennent **jamais** de statut personnel ; la suppression d'un album partagé laisse les statuts personnels des lecteurs intacts (orphelins conservés, restaurés si l'album revient).
- **Aucune invention silencieuse** : les données de démonstration sont marquées (`data_status: "demo"`, notes « À vérifier »). Les statuts personnels de démo (`demo-profile.json`) ne sont **jamais** chargés quand Firebase est activé. Les éditions françaises ne comportent volontairement ni tome, ni ISBN, ni date.

Toutes les clés `localStorage` sont préfixées par `marvel_archive_v1:`.

---

## 2. `assets/data/catalog.json`

### Structure racine

```json
{
  "meta": {
    "schema_version": 1,
    "catalog_version": "0.1.0-demo",
    "updated_at": "2026-12-19",
    "data_status": "demo",
    "notice": "Catalogue de démonstration de la Phase 1…"
  },
  "comics": [ /* 37 albums */ ]
}
```

### Champs d'un album (`comics[]`)

| Champ | Type | Description |
|---|---|---|
| `id` | string | Identifiant stable, slug lisible (ex. `hickman-secret-wars`). Sert d'URL `#/comic/:id`. |
| `title_fr` | string | Libellé français affiché (⚠️ à vérifier en Phase 2). |
| `title_original` | string | Titre original ou référence éditoriale de départ. |
| `author` | string[] | Scénaristes. |
| `artist` | string[] | Dessinateurs. |
| `original_year` | number | Année originale de publication. |
| `publisher_fr` | string | Éditeur français (« Panini Comics » par défaut, à vérifier). |
| `french_collection` | string | Collection française ou « À vérifier ». |
| `cover` | string | Vide en démo. Peut contenir une URL locale ou une data URL (couverture importée via l'administration). |
| `cover_title` | string | Titre composé sur la couverture générée. |
| `cover_subtitle` | string | Sous-titre composé sur la couverture générée. |
| `cover_template` | string | Motif (`orbit`, `rays`, `columns`, `halftone`, `split`, `grid`) ou vide (déterministe). |
| `issues` | string[] | Références originales des épisodes inclus. |
| `episode_count` | number \| null | Nombre d'épisodes si vérifié, sinon `null`. |
| `summary` | string | Résumé sans spoiler. |
| `impact` | string | Importance narrative du récit. |
| `importance` | `"essential"` \| `"high"` \| `"medium"` \| `"low"` | Niveau de priorité de lecture. |
| `categories` | string[] | Identifiants de collections (`categories.json`), plusieurs possibles. |
| `reading_order` | number \| null | Repère global dans le parcours ; `null` pour les entrées hors parcours. |
| `in_reading_path` | boolean | `true` pour les 35 étapes du parcours principal. |
| `era` | string \| null | Identifiant d'ère (`reading-path.json`) déduit de `reading_order`. |
| `edition_type` | string | `original_arc`, `event`, `classic`, `one_shot`, `french_edition`. |
| `collects_ids` | string[] | Albums compilés par cette édition (ex. édition française). |
| `duplicates` | string[] | Albums au contenu identique ou redondant. |
| `notes` | string | Notes éditoriales, avertissements « à vérifier ». |
| `data_status` | `"demo"` \| `"local"` \| `"shared"` \| `"verified"` | Provenance de la donnée (`local` : ajout admin démo ; `shared` : ajout via l'administration partagée Phase 4, badge « Ajout partagé »). |

Les 37 entrées comprennent 35 albums dans le parcours (5 ères) et 2 éditions françaises placeholder (`fr-hickman-avengers`, `fr-secret-wars`) avec `in_reading_path: false` et `reading_order: null`.

---

## 3. `assets/data/categories.json`

```json
{
  "meta": { "…": "…" },
  "categories": [
    {
      "id": "hickman",
      "number": "01",
      "name": "Jonathan Hickman",
      "short_name": "Hickman",
      "tagline": "L'architecte des mondes",
      "description": "…",
      "accent": "#FF6A3D",
      "accent_secondary": "#F5C542",
      "deep": "#1B0D09",
      "featured": true,
      "sections": [
        {
          "id": "hickman-fantastic-four",
          "label": "Fantastic Four (2009–2012)",
          "description": "…",
          "comic_ids": ["hickman-ff-solutions", "…"]
        }
      ]
    }
  ]
}
```

- 7 collections : `hickman`, `doom`, `illuminati`, `multiverse`, `sagas`, `xmen`, `spiderman`.
- `featured: true` met la collection en avant sur la page Bibliothèque (Hickman).
- Les `sections` organisent les albums d'une collection en rubriques ; un album ajouté localement est automatiquement rattaché à une section « autres récits » côté vue.
- `accent` / `accent_secondary` / `deep` alimentent les variables CSS de la direction artistique.

---

## 4. `assets/data/reading-path.json`

```json
{
  "meta": {
    "schema_version": 1,
    "description": "Grandes périodes du parcours de lecture…"
  },
  "eras": [
    {
      "id": "era-foundations",
      "index": "I",
      "label": "Les fondations",
      "period": "1982 — 2010",
      "description": "…",
      "from_order": 0,
      "to_order": 109
    }
  ]
}
```

Cinq ères, bornées par des plages de `reading_order` :

| Ère | Période | Ordres |
|---|---|---|
| `era-foundations` | Les fondations | 0–109 |
| `era-hickman-ff` | L'ère Hickman — Fantastic Four | 110–199 |
| `era-avengers` | Avengers & New Avengers | 200–299 |
| `era-time-runs-out` | Time Runs Out & Secret Wars | 300–399 |
| `era-after` | Après Secret Wars | 400–999 |

Un album appartient au parcours si `in_reading_path !== false` et que `reading_order` est un nombre fini. Son ère est déterminée par cette plage.

---

## 5. `assets/data/demo-profile.json`

```json
{
  "meta": {
    "description": "Profil personnel de démonstration utilisé uniquement en Phase 1…",
    "is_demo": true,
    "notice": "Données personnelles fictives de démonstration — aucune synchronisation."
  },
  "items": {
    "doom-books-of-doom": {
      "status": "read",
      "owned_at": "2026-09-02T10:00:00.000Z",
      "read_at": "2026-09-14T18:20:00.000Z",
      "updated_at": "2026-09-14T18:20:00.000Z"
    }
  }
}
```

- 13 enregistrements explicites : 7 `read`, 6 `owned`. Les 24 autres albums sont implicitement `to_buy`.
- Copié dans le stockage du navigateur au premier lancement **uniquement en mode démo** (`FIREBASE_CONFIG.enabled === false`, `user.isDemo`, `source: "demo-seed"`), jamais réécrit dans le JSON.
- **Jamais chargé quand Firebase est activé** : un invité démarre avec une progression vide (`personal:guest`), un compte connecté lit Firestore et son cache.
- Ne contient aucun statut dans `catalog.json`.

---

## 6. Données personnelles dans `localStorage`

### Clés et portées

| Situation | Clé (`marvel_archive_v1:personal:<scope>`) | Rôle |
|---|---|---|
| Firebase désactivé (démo) | `demo-local` | Progression locale de démonstration (seedé depuis `demo-profile.json`). |
| Firebase activé, non connecté | `guest` | Progression invité locale, vide au départ. |
| Firebase activé, connecté | `cache:<uid>` | Cache d'affichage immédiat de la progression du compte (miroir local de Firestore). |
| Firebase activé, connecté | `cache:<uid>` (clé absente après effacement) | Supprimé lors de l'effacement de la progression du compte. |

Le stockage n'est jamais désactivé par défaut : en cas d'échec d'écriture Firestore, le cache local du compte conserve l'intention optimiste et l'erreur est signalée ; le cache d'un compte n'est **jamais** chargé comme progression invitée après déconnexion.

```json
{
  "version": 1,
  "source": "demo-seed | stored | cache | remote | empty",
  "updated_at": "2026-12-19T…",
  "items": {
    "comicId": {
      "status": "read",
      "owned_at": "2026-09-02T10:00:00.000Z",
      "read_at": "2026-09-14T18:20:00.000Z",
      "updated_at": "2026-09-14T18:20:00.000Z",
      "note": "optionnel, ≤ 1000 caractères"
    }
  }
}
```

Un album absent de `items` est considéré comme `to_buy` (« À acheter ») sans créer d'entrée tant qu'aucune action n'est effectuée.

### Invariants métier

| Statut | `owned_at` | `read_at` |
|---|---|---|
| `to_buy` | `null` | `null` |
| `owned` | date (conservée si déjà possédé, sinon maintenant) | `null` |
| `read` | date (conservée ou maintenant) | date (conservée si déjà lu, sinon maintenant) |

- **Lu implique possédé** : passer à `read` renseigne toujours `owned_at`.
- Revenir à `to_buy` efface les deux dates.
- `updated_at` est mis à jour à chaque changement.
- `sanitizeRecord` applique ces règles au chargement (données corrompues ou incomplètes corrigées).
- Réinitialiser la progression (`resetPersonalToDemo`) réécrit les 13 entrées du profil de démo.
- Supprimer un album **ajouté localement** nettoie son éventuel statut personnel orphelin.

---

## 7. Surcharges d'administration — mode démo (`localStorage`)

### Clé

`marvel_archive_v1:admin_overrides` (aucune clé si aucune modification). **Mode démo uniquement** : en mode Firebase, cette clé n'est plus lue ni appliquée (les surcharges Firestore la remplacent), mais elle n'est jamais supprimée.

```json
{
  "created": { "<id>": { /* album complet */ } },
  "updated": { "<baseId>": { /* album complet modifié */ } },
  "deleted": ["<baseId>"]
}
```

### Règles de fusion (`mergeCatalog`)

1. Partir des albums de base dans l'ordre du JSON.
2. Retirer ceux présents dans `deleted` (tombstone réversible).
3. Pour chaque album de base restant, appliquer `updated[base.id]` s'il existe, avec les marqueurs internes `_origin: 'base'` et `_edited: true`.
4. Ajouter les albums de `created` (`_origin: 'local'`).
5. Trier par `reading_order` croissant (les `null` en fin), puis par `title_fr`.

### Opérations

| Action | Effet |
|---|---|
| Ajouter un album | Nouvel id généré à partir du titre ; stocké dans `created`. |
| Modifier un album de base | Stocké dans `updated` ; retire un éventuel tombstone du même id. |
| Modifier un album local | Remplace l'entrée dans `created`. |
| Supprimer un album local | Retiré de `created` (et de `deleted`), statut personnel nettoyé. |
| Supprimer un album de base | Tombstone dans `deleted`, retiré de `updated` ; le JSON source n'est jamais modifié. |
| Réinitialiser | Supprime la clé `admin_overrides` ; état local remis à vide. (Démo uniquement : en mode Firebase, la réinitialisation supprime les documents `catalog_overrides` — voir §7 bis.) |

Les objets retournés par `loadOverrides` / `normalizeOverrides` sont systématiquement clonés pour éviter toute mutation partagée entre appels.

### Couvertures importées

- Formats acceptés : PNG, JPEG, WebP, GIF.
- Redimensionnement canvas à **640 px de large maximum**, export **JPEG qualité 0.84** (`data:image/jpeg;base64,…`).
- Poids cible : ≤ **900 Ko** (limite `APP_CONFIG.cover.maxUploadBytes`). Au-delà, message d'erreur explicite et aucune écriture.
- En cas de dépassement du quota `localStorage`, les actions renvoient un message dédié sans corrompre l'état.

---

## 7 bis. Surcharges partagées — Cloud Firestore (Phase 4)

### Documents `catalog_overrides/{comicId}`

Un document par album surchargé (id = id de l'album, qu'il soit de base ou créé) :

```js
{
  id: string,                    // = comicId, slug ≤ 48 caractères (+ suffixe -2, -3… si collision)
  kind: 'created' | 'updated' | 'deleted',
  comic: object | null,          // fiche album complète ; null si kind === 'deleted' (tombstone)
  updated_at: Timestamp,          // date de la dernière écriture
  updated_by: string,             // uid de l'administrateur (imposé = requérant par les règles)
  updated_by_name: string         // nom affiché (≤ 80 caractères)
}
```

- `kind: 'created'` — album ajouté au catalogue partagé (`comic.data_status = 'shared'`, badge « Ajout partagé », couverture générée marquée `PARTAGÉ`).
- `kind: 'updated'` — fiche de base modifiée : `comic` contient la fiche complète, fusionnée par-dessus le JSON de base.
- `kind: 'deleted'` — masquage réversible : `comic = null`, tombstone conservée (l'album reste restaurable) ; le JSON de base n'est jamais modifié.
- **Métadonnées par surcharge uniquement** : pas de journal d'audit ni d'historique ; en cas d'édition simultanée, le **dernier écrivain gagne**. Auteur et date sont affichés dans le tableau d'administration et l'encart de fiche.

### Règles de fusion (identiques au mode démo)

`normalizeOverrideDocs` (client) reconstruit `{ created, updated, deleted }` à partir des documents, puis `mergeCatalog` applique : albums de base − `deleted` + `updated` (marqueurs `_origin: 'base'`, `_edited: true`) + `created` (`_origin: 'shared'`), tri par `reading_order` puis `title_fr`. Les métadonnées sont conservées à part dans `state.overrideMeta`.

### Opérations (mode Firebase)

| Action | Effet Firestore |
|---|---|
| Ajouter / modifier un album | `setDoc` du document complet (`kind: 'created'` ou `'updated'`). |
| Supprimer un album de base | `setDoc` du tombstone (`kind: 'deleted'`, `comic: null`). |
| Supprimer un ajout partagé | `deleteDoc` du document (retrait définitif ; les statuts personnels orphelins des lecteurs sont conservés). |
| Restaurer un album | `deleteDoc` du document (la fiche JSON d'origine ou l'ajout partagé redevient la référence). |
| Réinitialiser | `deleteDoc` de tous les documents par lots ≤ 450, **en ligne uniquement**, confirmation par saisie exacte `RÉINITIALISER` ; en cas d'échec partiel, le nombre de surcharges restantes est affiché et l'opération peut être reprise. |

### Limites de taille (validation client **avant** écriture, règle serveur en dernier rempart)

| Contrôle | Limite | Comportement |
|---|---|---|
| Fichier de couverture uploadé | ≤ **420 Ko** bruts (`maxUploadBytesRemote`) | Erreur explicite, aucune écriture. |
| Data URL de couverture | ≤ **600 000** caractères (client et règle `cover.size() <= 600000`) | Erreur explicite, aucune écriture. |
| Document de surcharge | ≤ **900 Ko** estimés (`estimateOverrideBytes`, marge sous la limite Firestore de 1 Mio) | Erreur explicite, aucune écriture. |

### Hors-ligne

Les écritures partagées passent par la file du SDK Firestore (cache persistant) : la modale se ferme avec un toast « Hors-ligne : modification en attente de synchronisation. », la modification est visible localement dès le snapshot avec écritures en attente, et le suivi continue en arrière-plan — au rejet (ex. claim admin retiré entre-temps), toast d'erreur et **rollback au dernier snapshot serveur confirmé**. Le reset global est désactivé hors-ligne.

---

## 8. Calculs dérivés (`catalog.service.js`)

| Notion | Définition |
|---|---|
| **Albums possédés** | Statut `owned` ou `read`. |
| **Progression globale** | Albums `read` du parcours / nombre d'étapes du parcours (35). |
| **Progression Hickman** | Albums `read` parmi les albums du parcours taggés `hickman` (15 récits) / total correspondant. |
| **Cap vers Secret Wars** | Albums `read` du parcours dont `reading_order` ≤ celui de `hickman-secret-wars` (32 étapes) / total. |
| **Prochaine lecture** | Premier album non lu du parcours dont l'ordre est strictement supérieur au dernier ordre lu ; à défaut, premier album non lu du parcours ; si tout est lu, état « parcours terminé ». |
| **Dernières lectures** | Albums `read` triés par `read_at` décroissant. |
| **Filtre collection** | Recherche normalisée (minuscules, sans accents) sur titres, auteurs, séries ; statut ; collection ; tri (`reading`, `title`, `year_desc`, `year_asc`). |

État vide : si `catalog.length === 0`, aucune statistique, progression ou série n'est calculée — les pages affichent un état vide honnête.

---

## 9. Modèle Cloud Firestore (Phases 3 & 4)

```text
users/{uid}
  {
    displayName: string | null,   // profil technique
    email: string | null,
    createdAt: Timestamp,         // immuable
    updatedAt: Timestamp
  }

users/{uid}/personal/{comicId}
  {
    status: 'to_buy' | 'owned' | 'read',
    owned_at: Timestamp | null,
    read_at: Timestamp | null,
    updated_at: Timestamp,
    note?: string                 // omise si vide
  }

catalog_overrides/{comicId}       // Phase 4 : surcharges partagées du catalogue (voir §7 bis)
  {
    id: string,                    // = comicId
    kind: 'created' | 'updated' | 'deleted',
    comic: object | null,          // fiche complète (data_status 'shared' pour un ajout) ou null (tombstone)
    updated_at: Timestamp,
    updated_by: string,             // uid admin (imposé par les règles)
    updated_by_name: string
  }

users/{uid}/settings/preferences  // réservé (non utilisé en Phase 3)
```

### Conversions et règles de fusion

- **Dates** : côté client, `localStorage` stocke des chaînes ISO (`…Z`) ; le provider Firestore convertit ISO ↔ `Timestamp` à l'écriture/lecture (`null` pour une date absente). Les règles imposent `timestamp` pour `updated_at`, `owned_at` et `read_at`.
- **Mêmes invariants métier** dans Firestore et dans le cache local : `to_buy` ⇒ dates nulles ; `owned` ⇒ `owned_at` non nul, `read_at` nul ; `read` ⇒ `owned_at` et `read_at` non nuls ; `updated_at` obligatoire.
- **Migration invité → compte** (`mergePersonal` + `migrateGuestToCloud`) : fusion **album par album** lors de la première connexion.
  - album présent d'un seul côté (local ou cloud) → conservé ;
  - album des deux côtés → l'enregistrement au `updated_at` le plus récent gagne ; en cas d'égalité, la version cloud est conservée ;
  - le stockage `guest` n'est vidé **qu'après succès complet** de toutes les écritures ; en cas d'échec partiel, il est conservé intégralement et l'erreur est signalée (« Import incomplet »).
- **Hors-ligne** : le SDK Firestore (cache persistant IndexedDB) met les écritures en attente ; l'état applicatif reste « Hors ligne — en attente » jusqu'au retour réseau et à la confirmation serveur.
- **Effacement du compte** : supprime tous les documents `users/{uid}/personal/*` (lots ≤ 450) et le cache local du compte ; en cas d'échec, progression et cache sont conservés.

### Correspondance avec les données locales

| Donnée locale | Source de vérité Phase 3 |
|---|---|
| Catalogue JSON | Fichier JSON public statique (inchangé) |
| `admin_overrides` (mode démo) | **Ignorés en mode Firebase** (conservés intacts) ; remplacés par `catalog_overrides/{comicId}` (Phase 4) |
| `personal:demo-local` | Démo uniquement (Firebase `enabled: false`) |
| `personal:guest` | Fusionné vers `users/{uid}/personal` au 1er login, puis vidé |
| `personal:cache:<uid>` | Cache d'affichage de `users/{uid}/personal` |
| `demo-profile.json` | Démo uniquement ; jamais utilisé en mode Firebase |
| Préférences d'interface (non persistées) | `users/{uid}/settings/preferences` (réservé, hors périmètre Phase 3) |
| Profil utilisateur | `users/{uid}` + Firebase Auth (`displayName`, `email`, Timestamps) |

> **Statut au 20/12/2026** : le modèle Firestore **Phase 3** et `firestore.rules` ont été **publiés sur le projet réel et validés par l'usage** (connexion Google, écritures/lectures propriétaire, migration, hors-ligne, effacement). La **Phase 4** (surcharges `catalog_overrides`) est **implémentée et validée en simulé** (16 suites E2E + 14 tests unitaires, backend Firestore simulé) et **validée en réel le 20/12/2026** : règles durcies republiées, custom claim `admin: true` posé, administration accessible et fonctionnelle. Les points détaillés de la checklist (lecture visiteur, restauration, reset, refus sans droit, hors-ligne, limites) restent à confirmer. Les règles sont **couvertes par la suite de tests sur émulateur** `tests/rules/` (16/16, projet factice local) ; validation et limites décrites dans [`FIREBASE-SETUP.md`](FIREBASE-SETUP.md) et [`tests/rules/README.md`](../tests/rules/README.md).
