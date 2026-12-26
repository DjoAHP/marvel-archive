# MARVEL ARCHIVE

<p align="center">
  <img src="docs/demo.gif" alt="Démo de MARVEL ARCHIVE" width="800">
</p>

> Bibliothèque numérique personnelle pour explorer, suivre et organiser vos lectures Marvel.

**Phase 4 livrée : administration partagée du catalogue via Cloud Firestore** (collection `catalog_overrides`, réservée aux comptes avec custom claim `admin`), sur les fondations de la **Phase 3 validée en réel** : Firebase Authentication (Google) + synchronisation de la progression personnelle, migration/fusion invité → compte, mode hors-ligne et états de synchronisation honnêtes. La configuration Web réelle est renseignée dans `firebase.config.js` avec `enabled: true` ; passer `enabled` à `false` restaure le mode démonstration locale.
Aucun framework, aucun build : HTML5, CSS3 et JavaScript Vanilla (modules ES natifs).

**En ligne :** <https://marvel-archive-app.netlify.app> · **Dépôt :** <https://github.com/DjoAHP/marvel-archive> — déploiement continu Netlify à chaque push sur `main`.

> **Statut vérifié de la Phase 3** : le code est couvert par des tests automatisés avec un **backend Firebase simulé** (17 suites E2E + 11 tests unitaires Node) et la non-régression Phase 1 (14/14). La **validation réelle a été effectuée manuellement par l'utilisateur le 19/12/2026** sur son projet Firebase : connexion Google, règles `firestore.rules` publiées, écriture/lecture Firestore, persistance au rechargement, migration invité → compte, fusion, hors-ligne, multi-appareils, déconnexion et effacement. Les tests automatisés des règles sur émulateur restent en Phase 5 ([`docs/FIREBASE-SETUP.md`](docs/FIREBASE-SETUP.md)).

> **Statut de la Phase 5 (tests des règles sur émulateur)** : **implémentée et validée** — suite `tests/rules/` exécutée contre l'émulateur Firestore local (projet factice `demo-marvel-archive`) : **16/16 tests verts** (lecture publique, écriture admin, validation stricte des surcharges, espace personnel, profil, préférences, refus par défaut) ; non-vacuité vérifiée par mutation temporaire des règles (2 tests de refus non-admin échouent quand `isAdmin()` est neutralisé). Les 4 vérifications réelles restantes de la checklist Phase 4 ont été **confirmées par l'utilisateur le 20/12/2026** (modification de base vue visiteur, statut orphelin intact, limite > 420 Ko, écriture personnelle après règles durcies) : la checklist `docs/FIREBASE-SETUP.md` §6 bis est clôturée. L'émulateur ne remplace pas le projet réel ; il n'existe pas d'E2E réel automatisé.

> **Statut de la Phase 4 (administration partagée)** : **implémentée, testée en simulé et validée en réel** — 16 suites E2E (`tests/e2e_phase4.py`, backend Firestore simulé, 0 erreur console) + 14 tests unitaires dédiés (`tests/unit_phase4_admin_remote.test.mjs`), non-régression Phase 1 (14/14) et Phase 3 (17/17) vérifiée. Côté projet réel (20/12/2026) : règles `firestore.rules` durcies republiées, custom claim `admin: true` posé via `set-admin.js`, domaine Netlify autorisé, et **validation réelle confirmée par l'utilisateur** : accès à l'administration, création partagée visible par un visiteur sans compte (sans rechargement), masquage puis restauration, refus d'accès sans claim (« Accès restreint »), hors-ligne puis reconnexion, et réinitialisation par saisie de `RÉINITIALISER`. Les 4 vérifications réelles restantes ont été **confirmées par l'utilisateur le 20/12/2026** (modification d'une fiche de base vue visiteur, suppression d'un ajout partagé avec statut personnel orphelin intact, limite de taille > 420 Ko, écriture de statut personnel après règles durcies) : la checklist §6 bis est clôturée ; le rejet au retour réseau est couvert en simulé et le refus d'écriture côté règles par l'émulateur — voir [`docs/FIREBASE-SETUP.md`](docs/FIREBASE-SETUP.md) §6 bis.

---

## État du projet en une phrase

L'application est une PWA statique : catalogue éditorial JSON consultable **sans compte**, progression personnelle en `localStorage` en mode invité/démo, et — dès que vous renseignez une configuration Web Firebase — connexion Google, synchronisation temps réel de la progression dans `users/{uid}/personal`, et administration **partagée** du catalogue via les surcharges publiques `catalog_overrides` (réservée aux comptes administrateurs, visible en temps réel par tous les visiteurs). Tant que Firebase n'est pas configuré, aucun faux état de synchronisation n'est affiché.

| Élément | Statut |
|---|---|
| Interface « Dark Editorial Codex » responsive (desktop + mobile) | ✅ Livrée |
| Tableau de bord, parcours, bibliothèque, catégories, collection, fiches | ✅ Livrés |
| Recherche globale (raccourcis `/` et `Ctrl/Cmd + K`) | ✅ Livrée |
| Administration locale (ajout, édition, suppression, couverture, reset) — mode démo uniquement | ✅ Livrée |
| Administration partagée Firestore (`catalog_overrides`, custom claim `admin`) — Phase 4 | ✅ Implémentée, testée en simulé (16/16), **accès admin confirmé en réel le 20/12/2026** |
| PWA (manifest, icônes, service worker v8, hors-ligne) | ✅ Livrée et testée en navigateur |
| Hébergement GitHub → Netlify (déploiement continu sur `main`) | ✅ Configuré et validé (déploiement automatique au push) |
| Phase 1 — non-régression en mode démo (`enabled: false`) | ✅ 14/14 suites |
| Phase 3 — Auth Google + synchro Firestore + migration/fusion | ✅ **Validée en réel** (manuelle) + testée en simulé (17/17) |
| Phase 4 — administration partagée Firestore | ✅ Implémentée, testée en simulé (16/16 + 14 unitaires), **validée en réel** (20/12/2026) |
| Phase 5 — tests des règles Firestore sur émulateur | ✅ Suite `tests/rules/` (16/16, non-vacuité vérifiée) + checklist Phase 4 clôturée le 20/12/2026 |
| Règles Firestore (`firestore.rules`) | ✅ Version durcie republiée sur le projet réel (20/12/2026) et **couverte par la suite émulateur** `tests/rules/` (16/16) |
| Validation réelle manuelle Phase 3 (Google, Firestore, migration, hors-ligne, multi-appareils, déconnexion, effacement) | ✅ 19/12/2026 |
| Validation réelle manuelle Phase 4 (checklist §6 bis : visiteur, modification, restauration, orphelin, reset, refus sans droit, hors-ligne, limite de taille, écriture personnelle) | ✅ Clôturée le 20/12/2026 (confirmée par l'utilisateur ; refus côté règles couvert par l'émulateur) |
| Données de démonstration Hickman (37 albums) | ✅ Présentes — ⚠️ **à vérifier en Phase 2** |
| Vérification éditoriale des libellés FR, tomes, ISBN, dates | ⏳ Phase 2 |

---

## Aperçu des fonctionnalités

- **Tableau de bord** (`#/`) : statistiques réelles, progression globale, prochaine lecture, avancement Hickman / « Cap vers Secret Wars », dernières lectures.
- **Mon parcours** (`#/parcours`) : frise chronologique en 5 ères (35 étapes), filtres Tout / À lire / Lus, changement de statut direct.
- **Bibliothèque** (`#/bibliotheque`) : 7 collections éditoriales (Hickman, Doctor Doom, Illuminati, Multivers, Grandes sagas, X-Men, Spider-Man), pages de collection avec sections et navigation interne.
- **Ma collection** (`#/collection`) : filtres statut / collection, recherche instantanée, tris, vues grille et liste.
- **Fiche album** (`#/comic/:id`) : fiche éditoriale complète, contrôle de statut, relations (doublons, compilations, albums liés), couverture générée ou locale.
- **Recherche globale** : overlay accessible, résultats en direct, navigation clavier (↑ ↓ Entrée Échap), transfert vers la collection.
- **Administration locale** (`#/admin`, mode démo uniquement) : créer, modifier, supprimer des albums, associer plusieurs collections, définir l'ordre de lecture, importer une couverture (redimensionnée en JPEG ≤ 640 px), réinitialiser les overrides — inchangée depuis la Phase 1.
- **Administration partagée** (`#/admin`, Phase 4, mode Firebase) : réservée aux comptes avec custom claim `admin` (écran de vérification des droits, accès restreint expliqué sinon). Chaque modification est publiée **pour tous les visiteurs** dans `catalog_overrides` : création (badge « Ajout partagé », couverture marquée `PARTAGÉ`), modification de fiche (métadonnées auteur/date visibles), masquage réversible (tombstone, bascule « Afficher les albums masqués »), restauration par album, réinitialisation globale avec confirmation par saisie exacte `RÉINITIALISER`. Badges de synchronisation réels (`Surcharges synchronisées`, `Hors ligne — surcharges en cache`, erreur + « Réessayer »), file d'attente Firestore hors-ligne avec toast dédié et rollback visible si le serveur rejette l'écriture (claim perdu). Le JSON de base reste intact : les surcharges sont fusionnées à l'affichage, dernier écrivain gagne, temps réel pour tous les visiteurs (connectés ou non).
- **Catalogue sans compte** : toutes les pages éditoriales restent consultables en invité.
- **Connexion Google (Phase 3)** : bouton dans la modale Profil, popup avec repli automatique en redirection ; déconnexion ; erreurs traduites en français.
- **Synchronisation Firestore (Phase 3)** : `users/{uid}/personal/{comicId}` en temps réel (`onSnapshot`), cache local par compte, écritures optimistes, mode hors-ligne avec file d'attente du SDK, reprise au retour du réseau.
- **Migration invité → compte** : à la première connexion, fusion **automatique album par album** (l'enregistrement au `updated_at` le plus récent gagne, égalité → cloud) ; le stockage invité n'est vidé qu'après succès complet ; en cas d'échec partiel il est conservé et l'erreur est signalée.
- **États de synchronisation honnêtes** : `Stockage local`, `Configuration Firebase incomplète`, `Connexion au service…`, `Synchronisation indisponible`, `Mode invité`, `Synchronisation…`, `Synchronisé`, `Hors ligne — en attente`, `Synchronisation indisponible (erreur)`.
- **Profil** : en mode démo, réinitialisation du profil de démonstration (inchangé Phase 1) ; en mode Firebase, explication du stockage, statistiques, connexion/déconnexion et effacement de la progression (locale en invité, du compte en connecté) avec confirmation inline.
- **PWA** : installable, icônes 192/512/maskable/apple-touch, service worker **v8** avec précache complet (dont les modules Phase 4 `admin.remote.js`, `catalog-sync.service.js`, `admin-form.js`, `admin-shared.page.js`), cache runtime des modules SDK Firebase `11.6.0` (cache-first, URLs versionnées), config Firebase servie réseau-d'abord (mise à jour immédiate, repli cache hors-ligne) et fonctionnement hors-ligne.
- **États explicites** : chargement, erreur réseau avec bouton « Réessayer », catalogue vide sans statistiques fictives, route inconnue, fiche introuvable, accès admin restreint.

### La règle d'or des données

1. Le catalogue éditorial (`assets/data/*.json`) **ne contient jamais de statut personnel**.
2. Les modifications d'administration sont des **surcharges** : locales (`localStorage`) en mode démo, **partagées Firestore** (`catalog_overrides/{comicId}`) en mode Firebase — le JSON de base reste toujours immuable et les surcharges sont fusionnées à l'affichage. En mode Firebase, les surcharges locales éventuelles sont ignorées (mais jamais supprimées).
3. Aucune fausse synchronisation : sans Firebase configuré, l'application affiche « Stockage local » / « Sans synchronisation » ; avec Firebase, « Synchronisé » n'apparaît qu'après un snapshot serveur sans écriture en attente.
4. Aucune donnée fictive n'est inventée : les statuts personnels de démo sont séparés et signalés, et ne sont **jamais** utilisés quand Firebase est activé.
5. En mode Firebase, chaque compte a son propre espace (`users/{uid}/personal`) ; le cache local d'un compte n'est jamais chargé comme progression invitée après déconnexion.

---

## Démarrage rapide

Aucune installation, aucun build. Il faut simplement servir le dossier via HTTP (les modules ES, `fetch` et le service worker ne fonctionnent pas en `file://`).

```bash
# Depuis la racine du projet
python3 -m http.server 4173 --bind 127.0.0.1
```

Ouvrir ensuite : <http://localhost:4173/>

> Préférer `localhost` à `127.0.0.1` : `localhost` est déjà autorisé dans Firebase Authentication (`auth/unauthorized-domain` sinon). Si vous ouvrez `http://127.0.0.1:4173/`, ajoutez `127.0.0.1` dans *Authentication → Settings → Authorized domains*.

> **Déploiement Netlify (déjà configuré)** : le dépôt GitHub [`DjoAHP/marvel-archive`](https://github.com/DjoAHP/marvel-archive) est relié au site Netlify [`marvel-archive-app`](https://marvel-archive-app.netlify.app) (`publish = "."`, aucune commande de build). Chaque push sur `main` déclenche automatiquement un nouveau déploiement. Le routage par hash (`#/...`) ne nécessite aucune règle de réécriture.
>
> **Prérequis Firebase en ligne** : ajouter `marvel-archive-app.netlify.app` dans *Firebase Authentication → Settings → Authorized domains* pour que la connexion Google fonctionne sur le domaine Netlify (en plus de `localhost`) — **fait le 20/12/2026**.

### Configuration

- `assets/js/config/app.config.js` : nom, version (`0.4.0`), phase (`4`), options, chemins de données, stockage, couverture, limites partagées (`maxOverrideDocumentBytes`), recherche.
- `assets/js/config/firebase.config.js` : configuration Web Firebase du projet réel, `enabled: true` (passer `false` pour revenir au mode démo local — voir `docs/FIREBASE-SETUP.md`).
- `assets/data/catalog.json` : catalogue éditorial (37 albums de démonstration).
- `assets/data/categories.json`, `reading-path.json`, `demo-profile.json` : collections, parcours, profil de démo.

### Configuration Firebase (déjà activée sur ce projet)

Suivre **pas à pas** [`docs/FIREBASE-SETUP.md`](docs/FIREBASE-SETUP.md) : création du projet, activation de Google, Firestore, configuration Web, domaine autorisé, règles, custom claim admin (Phase 4), checklist de validation réelle. Le projet actuel est déjà configuré et validé ; remettre `enabled: false` dans `firebase.config.js` restaure le mode démonstration locale.

### Déploiement continu GitHub → Netlify (déjà configuré)

- **Dépôt GitHub** : [`DjoAHP/marvel-archive`](https://github.com/DjoAHP/marvel-archive), branche de production `main`.
- **Site Netlify** : [`marvel-archive-app`](https://marvel-archive-app.netlify.app) — relié au dépôt par une **clé de déploiement en lecture seule** et un **webhook GitHub** (`push`, `pull_request`, `delete`) vers le hook de build Netlify. Aucune installation GitHub App nécessaire.
- **Build** : `netlify.toml` définit `publish = "."` et `command = ""` (site statique pur, aucun build). Le routage par hash (`#/...`) évite toute règle de réécriture.
- **Workflow** : `git add`, `git commit`, `git push origin main` → Netlify reconstruit et publie automatiquement (constaté : ~5 s). Suivi local possible via `netlify status` ou `netlify api listSiteDeploys`.
- **Après avoir ajouté `marvel-archive-app.netlify.app` dans Firebase Authentication → Settings → Authorized domains**, la connexion Google fonctionne aussi sur le site en ligne.

---

## Tests

Les tests de bout en bout sont des scripts Python utilisant **Playwright** (Chromium) et **Pillow** (uniquement pour la fixture image d'upload des tests Phase 1). Les tests unitaires utilisent `node:test` (Node.js 18+).

Prérequis :

```bash
pip install playwright pillow
python3 -m playwright install chromium
```

Lancer le serveur de test, puis les suites :

```bash
# Terminal 1
python3 -m http.server 4173 --bind 127.0.0.1

# Terminal 2 (racine du projet)
node --test tests/unit_personal_merge.test.mjs tests/unit_phase4_admin_remote.test.mjs   # 25 unitaires
python3 -u tests/e2e_phase1.py                   # non-régression mode démo (Firebase off)
python3 -u tests/e2e_phase3.py                   # Phase 3 avec backend Firebase simulé
python3 -u tests/e2e_phase4.py                   # Phase 4 : administration partagée simulée
bash tests/rules/run.sh                          # règles Firestore sur émulateur (16 tests)
```

- **`tests/unit_personal_merge.test.mjs`** : 11 tests Node — états de synchro purs (`getSyncState`, `deriveConnectedSync`) et fusion album par album (`mergePersonal` : cloud vide, local plus récent, cloud plus récent, égalité, nettoyage/invariants). L'état par défaut de `getSyncState()` est testé selon `FIREBASE_CONFIG.enabled` (`local` si désactivé, `initializing` si activé).
- **`tests/unit_phase4_admin_remote.test.mjs`** : 14 tests Node — normalisation des documents de surcharge (`normalizeOverrideDocs`, bornes `kind`/ids), construction du document (`buildOverrideDocument`), estimation de taille (`estimateOverrideBytes`), états dérivés du catalogue partagé (`deriveCatalogSync`) et traduction d'erreurs (`translateCatalogError`).
- **`tests/e2e_phase1.py`** : 14 suites réelles en mode démo — force `FIREBASE_CONFIG.enabled = false` par interception, même si le dépôt est configuré sur un projet réel — dashboard, invariants de statut, collection, recherche, parcours, bibliothèque, administration locale, profil/réinitialisation, guard admin, erreur/réessai, catalogue vide, skip link/404, PWA hors-ligne, mobile 390 px. Dernier résultat : **14/14, 0 erreur console**.
- **`tests/e2e_phase3.py`** : 17 suites Phase 3 avec une fausse configuration Firebase valide et le backend simulé `tests/mock_firebase_backend.js` (injecté via `add_init_script`, aucun réseau Firebase) — config incomplète, SDK indisponible, invité + écran partagé, connexion popup (claim admin), statuts connectés + rechargement, mise à jour distante, migration cloud vide, fusion avec conflits, échec partiel de migration, erreur d'écriture, hors-ligne/retour réseau, déconnexion, effacement progression (invité/compte/échec), popup bloquée → redirection, popup fermée, domaine non autorisé, mobile 390 px (dont écran Administration partagée). Dernier résultat : **17/17, 0 erreur console**.
- **`tests/rules/`** : 16 tests des règles `firestore.rules` sur l'**émulateur Firestore local** (projet factice `demo-marvel-archive`, `@firebase/rules-unit-testing`), lancés par `bash tests/rules/run.sh` — lecture publique des surcharges, refus anonyme / sans claim / `admin: false`, écriture admin (création, modification, suppression, tombstone), validation stricte (ids, champs, bornes, couverture 600 000 / 600 001, `updated_by`), espace personnel (propriétaire, invariants, refus des tiers et de l'admin), profil, préférences, refus par défaut. Non-vacuité vérifiée par mutation temporaire des règles. Voir [`tests/rules/README.md`](tests/rules/README.md).
- **`tests/e2e_phase4.py`** : 16 suites Phase 4 avec le même backend Firestore simulé — accès invité/non-admin, chargement admin (surcharges locales ignorées), création partagée (document `kind=created`, métadonnées, fiche `PARTAGÉ`), modification de base + temps réel visiteur + restauration, masquage + bascule albums masqués, suppression d'un ajout partagé (statuts personnels orphelins intacts), reset renforcé (saisie `RÉINITIALISER`, succès, échec partiel puis reprise), validation et limites de taille, refus d'écriture et claim perdu, hors-ligne puis reconnexion (file + toast), rejet au retour réseau avec rollback, lecture refusée + « Réessayer », temps réel multi-admin (dernier écrivain gagne), visiteur public (direct + premier chargement hors-ligne), mobile 390 px, non-régression Phase 1/3. Dernier résultat : **16/16, 0 erreur console**.

> **Limite importante** : `tests/e2e_phase3.py` et `tests/e2e_phase4.py` valident le comportement de l'application contre un **modèle simulé** du backend Firebase ; les **règles Firestore** sont validées séparément par la suite émulateur `tests/rules/` (16/16, projet factice local, pas le projet réel). La Phase 3 a été validée en réel **manuellement** ; la Phase 4 a été validée en réel par l'utilisateur le 20/12/2026. Il n'existe pas de suite E2E automatisée contre le projet réel.

Les captures sont générées dans `tests/screenshots/` (`e2e-*.png` pour la Phase 1, `e2e-phase3-*.png` et `e2e-phase4-*.png` pour les Phases 3 et 4 simulées). La fixture d'upload est `tests/fixtures/cover-test.png`.

---

## Arborescence

```text
.
├── index.html                  # Coquille unique (sidebar, topbar, main, nav mobile, overlays)
├── manifest.json               # Manifest PWA (standalone, icônes, raccourcis)
├── service-worker.js           # v8 : précache + cache runtime SDK Firebase 11.6.0 (cache-first) + config réseau d'abord
├── robots.txt
├── netlify.toml                # En-têtes et publication statique Netlify
├── firebase.json               # Config Hosting + Firestore (règles/index)
├── firestore.rules             # Règles de sécurité Firestore (durcies en Phase 4 — republiées sur le projet réel le 20/12/2026)
├── firestore.indexes.json
├── assets/
│   ├── css/                    # tokens, base, layout, components, pages
│   ├── fonts/                  # Inter variable (auto-hébergée, unique police)
│   ├── vendor/                 # lucide.min.js (vendorisé)
│   ├── images/
│   │   ├── brand/              # Logo Marvel Archive (marvel-logo.png)
│   │   ├── covers/             # Réservé aux couvertures locales (vide en démo)
│   │   └── icons/              # Icônes PWA et favicons
│   ├── data/                   # Catalogue, collections, parcours, profil de démo
│   └── js/
│       ├── app.js              # Point d'entrée (init démo sync / Firebase async + startCatalogSync)
│       ├── config/             # app.config.js, firebase.config.js
│       ├── core/               # bootstrap, store, router, actions, storage, constants
│       ├── data/               # catalog.service, personal.*, admin.repository (démo), admin.remote (Phase 4)
│       ├── services/           # auth, firebase.provider, session, sync, catalog-sync (Phase 4), cover, modal, search, toast
│       ├── components/         # layout, comic-card, status-control, admin-form (Phase 4), modals (dont profile-modal), ui
│       ├── pages/              # dashboard, parcours, library, category, collection, comic, admin, admin-shared (Phase 4), state
│       └── utils/              # dom, format
├── docs/                       # Architecture, modèle de données, guide Firebase
│   └── superpowers/            # Spécifications et plans des Phases 3 et 4
└── tests/                      # Suites E2E Phases 1, 3 & 4, unitaires, backend simulé, fixture, captures
```

---

## Données de démonstration — avertissement

Le catalogue contient **37 albums** :

- **35 étapes** dans le parcours principal (5 ères, de 1982 à 2019) ;
- **2 entrées françaises** hors parcours (`fr-hickman-avengers`, `fr-secret-wars`), volontairement sans numéro de tome, ISBN, prix ni date de commercialisation.

Tous les titres, libellés français, collections Panini, découpages de tomes et références d'épisodes sont des **données de démonstration marquées « À vérifier »** (`data_status: "demo"`, notes dédiées). Ils ne doivent pas être utilisés comme référence éditoriale sans la Phase 2.

Le profil de démonstration (`assets/data/demo-profile.json`) contient 13 statuts explicites (7 lus, 6 possédés) ; les 24 autres albums sont implicitement « À acheter ». Il est copié dans le navigateur au premier lancement **uniquement quand Firebase est désactivé** ; il n'est jamais écrit dans le catalogue et n'est jamais utilisé quand Firebase est activé.

Aucune couverture officielle n'est embarquée : les visuels sont générés en SVG inline (6 motifs déterministes). Une couverture locale importée via l'administration est redimensionnée et stockée en data URL.

---

## Limites assumées

- **Validation réelle manuelle, pas encore automatisée** : la Phase 3 a été validée en réel par l'utilisateur (Google, Firestore, règles publiées, migration, hors-ligne, multi-appareils, déconnexion, effacement). La Phase 4 a été **validée en réel le 20/12/2026 de bout en bout** : règles durcies republiées, custom claim `admin: true` posé via `set-admin.js`, domaine Netlify autorisé, checklist `docs/FIREBASE-SETUP.md` §6 bis clôturée (visiteur, modification, masquage/restauration, orphelin, reset, refus sans droit, hors-ligne, limite de taille, écriture personnelle). Les règles `firestore.rules` sont couvertes par la suite **émulateur** `tests/rules/` (16/16, projet factice local) ; il n'existe toujours pas de suite E2E automatisée contre le projet réel.
- **Hébergement Netlify** : le site est relié au dépôt GitHub avec déploiement continu sur `main` (webhook GitHub validé : un push déclenche un déploiement `ready` en ~5 s). La connexion Google sur le domaine Netlify exige d'ajouter `marvel-archive-app.netlify.app` dans *Firebase Authentication → Settings → Authorized domains* (réglage console Firebase, hors dépôt) — **fait le 20/12/2026**. Le service worker et le rechargement hors-ligne ont été vérifiés en HTTPS sur Netlify après un premier chargement en ligne (les modules SDK Firebase sont alors servis depuis le cache runtime). Le script HUD injecté par Netlify (`.netlify/scripts/hud`) échoue hors-ligne sans impact sur l'application.
- **Administration** : en mode démo, le CRUD reste local (`localStorage`). En mode Firebase, l'administration **partagée** Firestore est implémentée (Phase 4) — limites assumées : couvertures en data URL (≤ 420 Ko brut / 600 000 caractères, document ≤ 900 Ko), pas de journal d'audit ni d'historique (métadonnées du dernier écrivain uniquement, dernier écrivain gagne), pas de verrouillage collaboratif, suppression d'un ajout partagé sans cascade sur les statuts personnels (orphelins conservés).
- **Surcharges locales ignorées en mode Firebase** : les overrides `localStorage` existants ne sont ni appliqués ni supprimés ; seul le catalogue JSON de base + les surcharges Firestore sont affichés.
- **Données éditoriales non vérifiées** : Phase 2 dédiée.
- **Couvertures** : générées procéduralement ; Firebase Storage / Cloudinary non branché.
- **Hors périmètre Phase 4** : préférences UI synchronisées, Firebase Storage (tests des règles livrés en Phase 5).

---

## Feuille de route

| Phase | Contenu | Statut |
|---|---|---|
| **1** | UI, navigation, parcours, collection, fiches, admin locale, PWA, données de démo | ✅ Terminée (14/14) |
| **2** | Vérification éditoriale (libellés FR, tomes, ISBN, dates), enrichissement du catalogue, couvertures réelles autorisées | ⏳ À faire |
| **3** | Firebase Authentication (Google), synchronisation Firestore, fusion invité → compte, hors-ligne, états honnêtes | ✅ Validée en réel (manuelle 19/12/2026) + testée en simulé (17/17) |
| **4** | Administration partagée Firestore (`catalog_overrides`, custom claim `admin`), reset renforcé, hors-ligne avec rollback | ✅ Implémentée, testée en simulé (16/16), **validée en réel** (accès admin 20/12/2026) |
| **5** | Industrialisation : tests émulateur des règles, clôture checklist Phase 4 | ✅ Tests des règles 16/16 sur émulateur ; checklist Phase 4 clôturée le 20/12/2026 (E2E réel et monitoring restent hors périmètre) |

---

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — organisation du code, flux de démarrage démo/Firebase, session & synchro, PWA, sécurité.
- [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md) — schéma des JSON, du `localStorage` (invité, cache compte, démo), modèle Firestore, règles de fusion.
- [`docs/FIREBASE-SETUP.md`](docs/FIREBASE-SETUP.md) — guide pas à pas pour configurer Firebase, déployer les règles, obtenir le claim admin et refaire la validation réelle.
- [`tests/rules/README.md`](tests/rules/README.md) — tests des règles Firestore sur émulateur (prérequis, commande, couverture, limites).
- [`docs/superpowers/specs/2026-12-19-phase3-firebase-design.md`](docs/superpowers/specs/2026-12-19-phase3-firebase-design.md) — spécification validée de la Phase 3.
- [`docs/superpowers/plans/2026-12-19-phase3-firebase.md`](docs/superpowers/plans/2026-12-19-phase3-firebase.md) — plan d'implémentation détaillé de la Phase 3.
- [`docs/superpowers/specs/2026-12-19-phase4-admin-shared-design.md`](docs/superpowers/specs/2026-12-19-phase4-admin-shared-design.md) — spécification validée de la Phase 4 (administration partagée).
- [`docs/superpowers/plans/2026-12-19-phase4-admin-shared.md`](docs/superpowers/plans/2026-12-19-phase4-admin-shared.md) — plan d'implémentation détaillé de la Phase 4.
