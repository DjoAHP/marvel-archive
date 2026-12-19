# Modèle de données — MARVEL ARCHIVE (Phase 3)

## 1. Principes

- **Catalogue éditorial immuable** : les fichiers de `assets/data/` décrivent les albums et collections. Ils ne contiennent **jamais** de statut personnel (`status`, `owned_at`, `read_at`, etc.).
- **Overrides locaux** : les opérations d'administration sont stockées à part dans `localStorage` et fusionnées à la lecture avec le catalogue JSON. En mode Firebase, l'administration partagée est hors périmètre (Phase 4).
- **Données personnelles séparées** : en mode démo ou invité, statuts, dates et notes vivent dans un espace `localStorage` dédié. Pour un compte connecté (mode Firebase), la source de vérité est Cloud Firestore (`users/{uid}/personal/{comicId}`), avec un cache local d'affichage par compte.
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
| `data_status` | `"demo"` \| `"local"` \| `"verified"` | Provenance de la donnée (`local` ajouté via l'admin). |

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

## 7. Overrides d'administration dans `localStorage`

### Clé

`marvel_archive_v1:admin_overrides` (aucune clé si aucune modification).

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
| Réinitialiser | Supprime la clé `admin_overrides` ; état local remis à vide. |

Les objets retournés par `loadOverrides` / `normalizeOverrides` sont systématiquement clonés pour éviter toute mutation partagée entre appels.

### Couvertures importées

- Formats acceptés : PNG, JPEG, WebP, GIF.
- Redimensionnement canvas à **640 px de large maximum**, export **JPEG qualité 0.84** (`data:image/jpeg;base64,…`).
- Poids cible : ≤ **900 Ko** (limite `APP_CONFIG.cover.maxUploadBytes`). Au-delà, message d'erreur explicite et aucune écriture.
- En cas de dépassement du quota `localStorage`, les actions renvoient un message dédié sans corrompre l'état.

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

## 9. Modèle Cloud Firestore (Phase 3)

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

catalog_overrides/{comicId}       // Phase 4 (non utilisé en Phase 3)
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
| `admin_overrides` (mode démo) | JSON public + `catalog_overrides/{comicId}` en Phase 4 |
| `personal:demo-local` | Démo uniquement (Firebase `enabled: false`) |
| `personal:guest` | Fusionné vers `users/{uid}/personal` au 1er login, puis vidé |
| `personal:cache:<uid>` | Cache d'affichage de `users/{uid}/personal` |
| `demo-profile.json` | Démo uniquement ; jamais utilisé en mode Firebase |
| Préférences d'interface (non persistées) | `users/{uid}/settings/preferences` (réservé, hors périmètre Phase 3) |
| Profil utilisateur | `users/{uid}` + Firebase Auth (`displayName`, `email`, Timestamps) |

> **Statut au 19/12/2026** : le modèle Firestore et `firestore.rules` ont été **publiés sur le projet réel et validés par l'usage** (connexion Google, écritures/lectures propriétaire, migration, hors-ligne, effacement). Les règles n'ont **pas** été testées sur émulateur ; validation et tests restants décrits dans [`FIREBASE-SETUP.md`](FIREBASE-SETUP.md).
