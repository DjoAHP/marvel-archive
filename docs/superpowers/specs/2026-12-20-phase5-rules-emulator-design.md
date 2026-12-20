# Phase 5 — Tests des règles Firestore sur émulateur et clôture de la Phase 4

**Date** : 2026-12-20
**Statut** : **implémentée et validée le 20/12/2026** — suite `tests/rules/` 16/16 contre l'émulateur Firestore local (projet factice `demo-marvel-archive`, non-vacuité vérifiée par mutation temporaire des règles), 4 vérifications réelles restantes confirmées par l'utilisateur (modification de base vue visiteur, statut orphelin intact, limite > 420 Ko, écriture personnelle après règles durcies), checklist Phase 4 §6 bis clôturée. Limites : pas d'E2E réel automatisé, pas de monitoring ; guide des couvertures fourni après validation.
**Portée** : suite de tests automatisés des règles `firestore.rules` via l'émulateur Firestore, puis vérifications guidées des derniers points de la checklist réelle Phase 4. Aucune modification du comportement de l'application.

---

## 1. Objectifs

1. **Prouver automatiquement** que `firestore.rules` protège réellement les données : lecture publique des surcharges, écriture réservée aux admins (`admin == true`), validation stricte des documents, espace personnel clos par propriétaire, refus par défaut.
2. Tester **le fichier `firestore.rules` du dépôt** (source unique déployée en console), sans copie.
3. Isoler entièrement l'outillage de test (`tests/rules/`) : l'application reste **sans framework, sans npm, sans build**.
4. Ne jamais toucher au vrai projet Firebase : projet d'émulateur factice `demo-marvel-archive`, aucune clé, aucun réseau Firebase de données.
5. **Clôturer la checklist Phase 4** : 4 vérifications réelles guidées par l'utilisateur (modification de base vue visiteur, statut orphelin, limite de taille, écriture personnelle après règles durcies) ; le refus non-admin côté règles et le rollback sont couverts par l'émulateur et le simulé.
6. Mettre à jour la documentation (statuts, commandes, limites) et retirer la mention « non testé sur émulateur » devenue fausse.

## 2. Hors périmètre / limites assumées

- **Pas de E2E réel automatisé** contre le projet réel (pas de compte de test, pas de fournisseur de connexion dédié) : reste en Phase 5 ultérieure ou jamais si non nécessaire.
- **Pas de monitoring / alertes** (configuration console hors dépôt).
- **Pas de changement de stockage des couvertures** (Firebase Storage / Cloudinary) : le guide pour ajouter les couvertures de tous les comics est fourni **après** validation de cette phase.
- **Aucune règle Firestore modifiée** dans cette phase, sauf si un test révèle un défaut réel (alors correction documentée + republication par l'utilisateur).
- **L'émulateur ne remplace pas le projet réel** : il simule Firestore localement. Les règles restent publiées via la console par l'utilisateur.
- **Aucune preuve revendiquée sans exécution** : la suite doit être lancée et verte avant tout statut « validé ».

## 3. Architecture — fichiers touchés

| Fichier | Nature | Rôle |
|---|---|---|
| `tests/rules/package.json` | Nouveau | Dépendances locales de test : `firebase-tools`, `@firebase/rules-unit-testing` ; scripts `test`. `private: true`. |
| `tests/rules/rules.test.mjs` | Nouveau | Suite de tests (Node test runner + helpers officiels `assertSucceeds` / `assertFails`), règles chargées via `initializeTestEnvironment({ firestore: { rules } })` depuis le fichier `firestore.rules` du dépôt. |
| `tests/rules/run.sh` | Nouveau | Lanceur : vérifie le JRE et les dépendances, exécute `firebase emulators:exec --only firestore --project demo-marvel-archive "node --test tests/rules/rules.test.mjs"`. |
| `tests/rules/README.md` | Nouveau | Prérequis, commande, couverture, limites. |
| `firebase.json` | Modifié | Ajout de `emulators.firestore` (`host: "127.0.0.1"`, `port: 8080`). Aucun impact sur `hosting` ni Netlify. |
| `firestore.rules` | Commentaire seul | Entête mise à jour : tests émulateur disponibles ; suppression de « non testé sur émulateur ». |
| `docs/FIREBASE-SETUP.md` | Modifié | §9 commande des tests de règles ; §6 bis statuts des points restants ; §10 Phase 5. |
| `README.md`, `docs/ARCHITECTURE.md`, specs/plans | Modifié | Statuts, limites, commandes. |

**Hors dépôt** (non versionné) :

- JRE Temurin **25** portable dans `~/.local/share/java/temurin-25/` (~50 Mo, sans sudo). Constat d'exécution : le jar de l'émulateur téléchargé par `firebase-tools` 16.0.1 (`cloud-firestore-emulator-v1.23.0.jar`) est compilé en Java 25 et refuse de démarrer sous Java 21.
- Émulateur Firestore (JAR) téléchargé au premier lancement dans `~/.cache/firebase/emulators/` (réseau requis une fois).
- `tests/rules/node_modules` : dépendances installées **hors de `/mnt/c`** (`~/.local/share/marvel-rules-tests/node_modules`) et liées par symlink, car le FS 9p de WSL rend le CLI inutilisable (~59 s par commande). Le `.gitignore` passe de `node_modules/` à `node_modules` (sans slash) pour ignorer le symlink.

**Sécurité** : `--project demo-marvel-archive` est un identifiant factice accepté par les émulateurs Firebase ; le CLI ne peut pas se connecter au vrai projet `marvel-archive-233a3`. Aucune clé de compte de service n'est utilisée.

## 4. Outillage

- **Java** : `run.sh` utilise `JAVA_HOME` s'il est défini et pointe un binaire valide ; sinon il cherche `java` dans le `PATH`, puis le JRE portable `~/.local/share/java/temurin-25/bin/java`. Il **refuse toute version < 25** avec un message explicite (l'émulateur v1.23.0 est compilé en Java 25).
- **firebase-tools** : installé localement dans `tests/rules/` (`npm install`), jamais global, pour ne rien imposer au système.
- **Code de sortie** : `0` si tous les tests passent, non nul sinon, y compris en cas d'échec de démarrage de l'émulateur.

## 5. Plan de tests (cas couverts)

Tous les tests chargent `firestore.rules` via l'option `rules` de `initializeTestEnvironment` et nettoient Firestore entre chaque cas (`clearFirestore`). Contextes : anonyme, `utilisateur A` sans claim, `utilisateur B` sans claim, `utilisateur avec admin: true`, `utilisateur avec admin: false`.

### 5.1 `catalog_overrides` — lecture

- Anonyme : `get` et `list` autorisés (lecture publique).
- Utilisateur authentifié et admin : lecture autorisée.

### 5.2 `catalog_overrides` — écriture non autorisée

- Anonyme : create / update / delete refusés.
- Utilisateur authentifié sans claim : create / update / delete refusés.
- Utilisateur avec `admin: false` : create / update / delete refusés.

### 5.3 `catalog_overrides` — admin autorisé

- Créer une fiche valide (`kind: 'created'`, fiche `comic` complète, `id` = id du document, `updated_by` = uid, `updated_by_name` borné, `updated_at` Timestamp) → succès.
- Modifier une fiche valide (`kind: 'updated'`) → succès.
- Supprimer un document → succès.
- Tombstone `kind: 'deleted'` avec `comic: null` → succès.
- Id de document avec suffixe `-2` → succès.

### 5.4 `catalog_overrides` — validation stricte (refus, même pour un admin)

- `data.id` différent de l'id du document.
- `kind` invalide (`published`).
- `comic: null` avec `kind: created` ; `comic` non nul avec `kind: deleted`.
- Champ requis manquant ; champ supplémentaire non prévu.
- `updated_by` différent de `request.auth.uid`.
- `updated_by_name` > 80 caractères.
- `updated_at` non Timestamp.
- `comic.id` différent de l'id du document.
- `title_fr` vide ou > 200 ; `original_year` < 1900 ou > 2100 ; `data_status`, `importance`, `edition_type` hors enums ; `categories` vide ; année non entière.
- Id de document invalide : `Bad_Id`, préfixe `-`, longueur > 80 caractères.
- Couverture : `data:text/html;base64,…` refusée ; `data:image/png;base64,` de **600 001** caractères refusée ; **600 000** caractères acceptée ; URL `javascript:` refusée ; `https://…` acceptée.

### 5.5 Espace personnel `users/{uid}/personal/{comicId}`

- Propriétaire : créer `to_buy` (`owned_at: null`, `read_at: null`, `updated_at` Timestamp) → succès ; `owned` (`owned_at` Timestamp, `read_at: null`) → succès ; `read` (deux Timestamps) → succès ; `note` 1–1000 caractères → succès ; delete → succès.
- Propriétaire — invariants refusés : statut invalide ; `read` sans `owned_at` ; `owned` avec `read_at` ; `to_buy` avec `owned_at` ; `updated_at` manquant ou non Timestamp ; dates non Timestamp ; `note` vide ou > 1000 ; champ supplémentaire.
- Utilisateur B : lecture, écriture et suppression des documents de A refusées.
- Anonyme : lecture et écriture refusées.
- Admin : écriture dans le personnel d'un autre utilisateur refusée (ses propres données restent autorisées par le chemin `users/{uid}`).

### 5.6 Profil `users/{uid}`

- Propriétaire : create et update valides (`createdAt`/`updatedAt` Timestamp) → succès.
- Update qui modifie `createdAt` → refus.
- Delete → refus.
- Autre uid / anonyme → refus.

### 5.7 Préférences `users/{uid}/settings/{settingId}`

- Propriétaire : lecture et écriture autorisées.
- Autre uid / anonyme : refusés.

### 5.8 Refus par défaut

- Chemin inconnu (`autres/documents/x`) : lecture et écriture refusées pour tous, y compris un admin.

## 6. Flux d'exécution et gestion d'erreurs

```text
bash tests/rules/run.sh
  ├─ vérifie java 25+ (JAVA_HOME / PATH / ~/.local/share/java/temurin-25)
  ├─ vérifie tests/rules/node_modules (ou ~/.local/share/marvel-rules-tests/node_modules)
  ├─ npx firebase emulators:exec --only firestore --project demo-marvel-archive \
  │      "node --test tests/rules/rules.test.mjs"
  │     ├─ démarre Firestore émulateur sur 127.0.0.1:8080
  │     ├─ exécute la suite (rules chargées par initializeTestEnvironment + clearFirestore par test)
  │     └─ arrête l'émulateur
  └─ code de sortie 0 / 1
```

Erreurs explicites : Java introuvable ou < 25 (chemin attendu + commande d'installation), dépendances absentes (procédure d'installation FS Linux + symlink), port 8080 occupé (arrêter le processus ou changer le port dans `firebase.json`).

## 7. Clôture de la checklist Phase 4 (guidage réel)

Après la suite émulateur verte, l'utilisateur réalise 4 vérifications guidées sur le projet réel :

1. **Modification de base vue visiteur** : modifier titre/résumé d'un album de base en admin → la fenêtre privée (visiteur) voit la modification et le badge « Modifié », métadonnées visibles dans le tableau admin.
2. **Statut personnel orphelin** : un lecteur marque comme possédé/lu un album ajouté partagé → l'admin supprime cet ajout → le document `users/{uid}/personal/<id>` reste présent dans la console (orphelin conservé), l'album disparaît de l'interface.
3. **Limite de taille** : tenter d'ajouter une couverture > 420 Kio → refus immédiat côté client, aucun document créé dans `catalog_overrides`.
4. **Écriture personnelle après règles durcies** : modifier un statut dans « Ma collection » → chip « Synchronisé » ; se déconnecter/reconnecter → statut conservé.

Sont marqués **couverts par l'émulateur (règles)** : refus d'écriture directe par un non-admin (§5.2), validation des surcharges (§5.4). **Couverts en simulé** : rejet au retour réseau avec rollback (suite 10b Phase 4). La checklist `docs/FIREBASE-SETUP.md` §6 bis est mise à jour en conséquence, sans surpromesse.

## 8. Validation

- **Automatique** : `bash tests/rules/run.sh` → tous les tests verts, code de sortie 0. Le test doit aussi échouer si l'on retire une règle (vérification ponctuelle de non-vacuité d'au moins un cas clé, ex. écriture admin).
- **Non-régression** : suites existantes inchangées — `node --test tests/unit_*.test.mjs` (25), `tests/e2e_phase1.py` (14), `tests/e2e_phase3.py` (17), `tests/e2e_phase4.py` (18 avec régression). Aucune modification du code applicatif (`assets/js/**`) ni de `service-worker.js` n'est prévue.
- **Réelle** : les 4 vérifications guidées du §7, confirmées par l'utilisateur.
- **Honnêteté** : ne jamais écrire « règles testées sur émulateur » avant l'exécution verte ; distinguer explicitement simulé, émulateur et réel.

## 9. Risques et points de vigilance

- **Outillage lourd** : `firebase-tools` + JAR émulateur + JRE (~quelques centaines de Mo hors dépôt) ; premier lancement réseau requis. Ne jamais committer `node_modules`, le JAR ou le JRE.
- **Identifiant de projet factice** : toujours `--project demo-marvel-archive` ; ne jamais lancer l'émulateur avec le vrai project id.
- **Faux positifs de tests de règles** : vérifier que les assertions échouent bien quand les règles sont permissives ; tester les bornes exactes (600 000 / 600 001).
- **`firebase.json`** : la section `emulators` ne doit pas altérer la section `hosting` ni le déploiement Netlify.
- **Syntaxe des règles** : si un test échoue à cause d'une règle réellement défaillante, corriger `firestore.rules` implique une **republication par l'utilisateur** via la console.
- **Ralentissement** : démarrage de l'émulateur quelques secondes à chaque exécution ; acceptable pour une suite dédiée.
- **Coût de maintenance** : si `firestore.rules` évolue, la suite doit être mise à jour en même temps (documenté dans `tests/rules/README.md`).
