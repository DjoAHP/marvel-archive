# MARVEL ARCHIVE

> Bibliothèque numérique personnelle pour explorer, suivre et organiser vos lectures Marvel.

**Phase 3 livrée et validée en réel : Firebase Authentication (Google) + synchronisation Cloud Firestore de la progression personnelle**, avec migration/fusion invité → compte, mode hors-ligne et états de synchronisation honnêtes. La configuration Web réelle est renseignée dans `firebase.config.js` avec `enabled: true` ; passer `enabled` à `false` restaure le mode démonstration locale.
Aucun framework, aucun build : HTML5, CSS3 et JavaScript Vanilla (modules ES natifs).

**En ligne :** <https://marvel-archive-app.netlify.app> · **Dépôt :** <https://github.com/DjoAHP/marvel-archive> — déploiement continu Netlify à chaque push sur `main`.

> **Statut vérifié de la Phase 3** : le code est couvert par des tests automatisés avec un **backend Firebase simulé** (17 suites E2E + 11 tests unitaires Node) et la non-régression Phase 1 (14/14). La **validation réelle a été effectuée manuellement par l'utilisateur le 19/12/2026** sur son projet Firebase : connexion Google, règles `firestore.rules` publiées, écriture/lecture Firestore, persistance au rechargement, migration invité → compte, fusion, hors-ligne, multi-appareils, déconnexion et effacement. Les tests automatisés des règles sur émulateur restent en Phase 5 ([`docs/FIREBASE-SETUP.md`](docs/FIREBASE-SETUP.md)).

---

## État du projet en une phrase

L'application est une PWA statique : catalogue éditorial JSON consultable **sans compte**, progression personnelle en `localStorage` en mode invité/démo, et — dès que vous renseignez une configuration Web Firebase — connexion Google et synchronisation temps réel de la progression dans `users/{uid}/personal` avec Firestore. Tant que Firebase n'est pas configuré, aucun faux état de synchronisation n'est affiché.

| Élément | Statut |
|---|---|
| Interface « Dark Editorial Codex » responsive (desktop + mobile) | ✅ Livrée |
| Tableau de bord, parcours, bibliothèque, catégories, collection, fiches | ✅ Livrés |
| Recherche globale (raccourcis `/` et `Ctrl/Cmd + K`) | ✅ Livrée |
| Administration locale (ajout, édition, suppression, couverture, reset) — mode démo uniquement | ✅ Livrée |
| PWA (manifest, icônes, service worker, hors-ligne) | ✅ Livrée et testée en navigateur |
| Hébergement GitHub → Netlify (déploiement continu sur `main`) | ✅ Configuré et validé (déploiement automatique au push) |
| Phase 1 — non-régression en mode démo (`enabled: false`) | ✅ 14/14 suites |
| Phase 3 — Auth Google + synchro Firestore + migration/fusion | ✅ **Validée en réel** (manuelle) + testée en simulé (17/17) |
| Règles Firestore (`firestore.rules`) | ✅ Publiées sur le projet réel — ⚠️ tests automatisés sur émulateur à faire (Phase 5) |
| Validation réelle manuelle (Google, Firestore, migration, hors-ligne, multi-appareils, déconnexion, effacement) | ✅ 19/12/2026 |
| Données de démonstration Hickman (37 albums) | ✅ Présentes — ⚠️ **à vérifier en Phase 2** |
| Administration partagée Firestore | ⏳ Phase 4 |
| Vérification éditoriale des libellés FR, tomes, ISBN, dates | ⏳ Phase 2 |

---

## Aperçu des fonctionnalités

- **Tableau de bord** (`#/`) : statistiques réelles, progression globale, prochaine lecture, avancement Hickman / « Cap vers Secret Wars », dernières lectures.
- **Mon parcours** (`#/parcours`) : frise chronologique en 5 ères (35 étapes), filtres Tout / À lire / Lus, changement de statut direct.
- **Bibliothèque** (`#/bibliotheque`) : 7 collections éditoriales (Hickman, Doctor Doom, Illuminati, Multivers, Grandes sagas, X-Men, Spider-Man), pages de collection avec sections et navigation interne.
- **Ma collection** (`#/collection`) : filtres statut / collection, recherche instantanée, tris, vues grille et liste.
- **Fiche album** (`#/comic/:id`) : fiche éditoriale complète, contrôle de statut, relations (doublons, compilations, albums liés), couverture générée ou locale.
- **Recherche globale** : overlay accessible, résultats en direct, navigation clavier (↑ ↓ Entrée Échap), transfert vers la collection.
- **Administration locale** (`#/admin`, mode démo uniquement) : créer, modifier, supprimer des albums, associer plusieurs collections, définir l'ordre de lecture, importer une couverture (redimensionnée en JPEG ≤ 640 px), réinitialiser les overrides. **Masquée en mode Firebase** : la route affiche un écran « Administration partagée — Phase 4 ».
- **Catalogue sans compte** : toutes les pages éditoriales restent consultables en invité.
- **Connexion Google (Phase 3)** : bouton dans la modale Profil, popup avec repli automatique en redirection ; déconnexion ; erreurs traduites en français.
- **Synchronisation Firestore (Phase 3)** : `users/{uid}/personal/{comicId}` en temps réel (`onSnapshot`), cache local par compte, écritures optimistes, mode hors-ligne avec file d'attente du SDK, reprise au retour du réseau.
- **Migration invité → compte** : à la première connexion, fusion **automatique album par album** (l'enregistrement au `updated_at` le plus récent gagne, égalité → cloud) ; le stockage invité n'est vidé qu'après succès complet ; en cas d'échec partiel il est conservé et l'erreur est signalée.
- **États de synchronisation honnêtes** : `Stockage local`, `Configuration Firebase incomplète`, `Connexion au service…`, `Synchronisation indisponible`, `Mode invité`, `Synchronisation…`, `Synchronisé`, `Hors ligne — en attente`, `Synchronisation indisponible (erreur)`.
- **Profil** : en mode démo, réinitialisation du profil de démonstration (inchangé Phase 1) ; en mode Firebase, explication du stockage, statistiques, connexion/déconnexion et effacement de la progression (locale en invité, du compte en connecté) avec confirmation inline.
- **PWA** : installable, icônes 192/512/maskable/apple-touch, service worker v6 avec précache complet, cache runtime des modules SDK Firebase `11.6.0` (cache-first, URLs versionnées), config Firebase servie réseau-d'abord (mise à jour immédiate, repli cache hors-ligne) et fonctionnement hors-ligne.
- **États explicites** : chargement, erreur réseau avec bouton « Réessayer », catalogue vide sans statistiques fictives, route inconnue, fiche introuvable, accès admin restreint.

### La règle d'or des données

1. Le catalogue éditorial (`assets/data/*.json`) **ne contient jamais de statut personnel**.
2. Les modifications d'administration sont des **overrides locaux** : le JSON de base reste immuable.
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
> **Prérequis Firebase en ligne** : ajouter `marvel-archive-app.netlify.app` dans *Firebase Authentication → Settings → Authorized domains* pour que la connexion Google fonctionne sur le domaine Netlify (en plus de `localhost`).

### Configuration

- `assets/js/config/app.config.js` : nom, version (`0.3.0`), phase (`3`), options, chemins de données, stockage, couverture, recherche.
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
node --test tests/unit_personal_merge.test.mjs   # unitaires : fusion + états de synchro
python3 -u tests/e2e_phase1.py                   # non-régression mode démo (Firebase off)
python3 -u tests/e2e_phase3.py                   # Phase 3 avec backend Firebase simulé
```

- **`tests/unit_personal_merge.test.mjs`** : 11 tests Node — états de synchro purs (`getSyncState`, `deriveConnectedSync`) et fusion album par album (`mergePersonal` : cloud vide, local plus récent, cloud plus récent, égalité, nettoyage/invariants). L'état par défaut de `getSyncState()` est testé selon `FIREBASE_CONFIG.enabled` (`local` si désactivé, `initializing` si activé).
- **`tests/e2e_phase1.py`** : 14 suites réelles en mode démo — force `FIREBASE_CONFIG.enabled = false` par interception, même si le dépôt est configuré sur un projet réel — dashboard, invariants de statut, collection, recherche, parcours, bibliothèque, administration locale, profil/réinitialisation, guard admin, erreur/réessai, catalogue vide, skip link/404, PWA hors-ligne, mobile 390 px. Dernier résultat : **14/14, 0 erreur console**.
- **`tests/e2e_phase3.py`** : 17 suites Phase 3 avec une fausse configuration Firebase valide et le backend simulé `tests/mock_firebase_backend.js` (injecté via `add_init_script`, aucun réseau Firebase) — config incomplète, SDK indisponible, invité + admin masquée, connexion popup (admin claim ignoré), statuts connectés + rechargement, mise à jour distante, migration cloud vide, fusion avec conflits, échec partiel de migration, erreur d'écriture, hors-ligne/retour réseau, déconnexion, effacement progression (invité/compte/échec), popup bloquée → redirection, popup fermée, domaine non autorisé, mobile 390 px. Dernier résultat : **17/17, 0 erreur console**.

> **Limite importante** : `tests/e2e_phase3.py` valide le comportement de l'application contre un **modèle simulé** du backend Firebase. La validation avec le vrai projet Firebase a été faite **manuellement** (voir § Statut vérifié ci-dessus) ; il n'existe pas de suite E2E automatisée contre le projet réel (elle nécessiterait un compte Google de test dédié).

Les captures sont générées dans `tests/screenshots/` (`e2e-*.png` pour la Phase 1, `e2e-phase3-*.png` pour la Phase 3 simulée). La fixture d'upload est `tests/fixtures/cover-test.png`.

---

## Arborescence

```text
.
├── index.html                  # Coquille unique (sidebar, topbar, main, nav mobile, overlays)
├── manifest.json               # Manifest PWA (standalone, icônes, raccourcis)
├── service-worker.js           # v6 : précache + cache runtime SDK Firebase 11.6.0 (cache-first) + config réseau d'abord
├── robots.txt
├── netlify.toml                # En-têtes et publication statique Netlify
├── firebase.json               # Config Hosting + Firestore (règles/index)
├── firestore.rules             # Règles de sécurité Firestore (publiées sur le projet réel, tests émulateur à faire)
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
│       ├── app.js              # Point d'entrée (init démo sync / Firebase async)
│       ├── config/             # app.config.js, firebase.config.js
│       ├── core/               # bootstrap, store, router, actions, storage, constants
│       ├── data/               # catalog.service, personal.repository, personal.merge, personal.remote, admin.repository
│       ├── services/           # auth, firebase.provider, session, sync, cover, modal, search, toast
│       ├── components/         # layout, comic-card, status-control, modals (dont profile-modal), ui
│       ├── pages/              # dashboard, parcours, library, category, collection, comic, admin, state
│       └── utils/              # dom, format
├── docs/                       # Architecture, modèle de données, guide Firebase
│   └── superpowers/            # Spécification et plan de la Phase 3
└── tests/                      # Suites E2E Phase 1 & 3, unitaires, backend simulé, fixture, captures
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

- **Validation réelle manuelle, pas encore automatisée** : la Phase 3 a été validée en réel par l'utilisateur (Google, Firestore, règles publiées, migration, hors-ligne, multi-appareils, déconnexion, effacement). Aucune suite E2E automatisée ne tourne contre le projet réel, et les règles n'ont pas été testées sur l'émulateur Firestore.
- **Hébergement Netlify** : le site est relié au dépôt GitHub avec déploiement continu sur `main` (webhook GitHub validé : un push déclenche un déploiement `ready` en ~5 s). La connexion Google sur le domaine Netlify exige d'ajouter `marvel-archive-app.netlify.app` dans *Firebase Authentication → Settings → Authorized domains* (réglage console Firebase, hors dépôt) — **pas encore fait à ce jour**. Le service worker et le rechargement hors-ligne ont été vérifiés en HTTPS sur Netlify après un premier chargement en ligne (les modules SDK Firebase sont alors servis depuis le cache runtime). Le script HUD injecté par Netlify (`.netlify/scripts/hud`) échoue hors-ligne sans impact sur l'application.
- **Administration locale uniquement** : en mode démo, le CRUD sur le catalogue reste local (`localStorage`). En mode Firebase, l'administration partagée Firestore (`catalog_overrides`) arrive en Phase 4.
- **Données éditoriales non vérifiées** : Phase 2 dédiée.
- **Couvertures** : générées procéduralement ; Firebase Storage / Cloudinary non branché.
- **Service worker** : testé hors-ligne en navigateur local ; pas encore testé sur un hébergement HTTPS réel.
- **Hors périmètre Phase 3** : administration partagée Firestore, préférences UI synchronisées, Firebase Storage, tests sur émulateur Firebase.

---

## Feuille de route

| Phase | Contenu | Statut |
|---|---|---|
| **1** | UI, navigation, parcours, collection, fiches, admin locale, PWA, données de démo | ✅ Terminée (14/14) |
| **2** | Vérification éditoriale (libellés FR, tomes, ISBN, dates), enrichissement du catalogue, couvertures réelles autorisées | ⏳ À faire |
| **3** | Firebase Authentication (Google), synchronisation Firestore, fusion invité → compte, hors-ligne, états honnêtes | ✅ Validée en réel (manuelle 19/12/2026) + testée en simulé (17/17) |
| **4** | Administration partagée Firestore (`catalog_overrides`, custom claim `admin`), audit | ⏳ À faire |
| **5** | Industrialisation : tests émulateur des règles, E2E réel, monitoring, éventuelles fonctions Cloud | ⏳ À définir |

---

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — organisation du code, flux de démarrage démo/Firebase, session & synchro, PWA, sécurité.
- [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md) — schéma des JSON, du `localStorage` (invité, cache compte, démo), modèle Firestore, règles de fusion.
- [`docs/FIREBASE-SETUP.md`](docs/FIREBASE-SETUP.md) — guide pas à pas pour configurer Firebase, déployer les règles, obtenir le claim admin et refaire la validation réelle.
- [`docs/superpowers/specs/2026-12-19-phase3-firebase-design.md`](docs/superpowers/specs/2026-12-19-phase3-firebase-design.md) — spécification validée de la Phase 3.
- [`docs/superpowers/plans/2026-12-19-phase3-firebase.md`](docs/superpowers/plans/2026-12-19-phase3-firebase.md) — plan d'implémentation détaillé.
