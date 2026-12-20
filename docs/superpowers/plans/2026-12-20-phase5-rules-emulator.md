# Plan d'implémentation — Phase 5 : tests des règles Firestore sur émulateur et clôture Phase 4

**Date** : 2026-12-20
**Spécification de référence** : `docs/superpowers/specs/2026-12-20-phase5-rules-emulator-design.md` (validée par l'utilisateur)
**Objectif** : couvrir `firestore.rules` par une suite de tests automatisés exécutée contre l'émulateur Firestore local (projet factice `demo-marvel-archive`), sans rien changer à l'application, puis clôturer les 4 vérifications réelles restantes de la checklist Phase 4.

> **Contexte projet** : HTML5/CSS3/JS Vanilla, modules ES natifs, aucun build, aucun npm pour l'application. Dépôt git `main` suivi par `origin` (`DjoAHP/marvel-archive`) ; push sur `main` ⇒ déploiement continu Netlify (`https://marvel-archive-app.netlify.app`).
>
> **Honnêteté** : ne jamais écrire « règles testées » avant une exécution verte. Distinguer simulé (E2E mock), émulateur Firestore local (`tests/rules/`) et réel (projet Firebase `marvel-archive-233a3`, validé manuellement par l'utilisateur).

---

## 0. Commandes de référence

```bash
# Racine du projet (WSL)
cd /mnt/c/dev/14_MARVEL_archive/MARVEL_archive_app

# JRE portable (hors dépôt)
~/.local/share/java/temurin-21/bin/java -version

# Tests des règles sur émulateur (nouveau, attendu 16/16)
bash tests/rules/run.sh

# Tests existants (non-régression, attendu 25/25 unitaires, puis 14/14, 17/17, 18/18)
node --test tests/unit_personal_merge.test.mjs tests/unit_phase4_admin_remote.test.mjs
python3 -u tests/e2e_phase1.py
python3 -u tests/e2e_phase3.py
python3 -u tests/e2e_phase4.py

# Serveur local pour les E2E (vérifier d'abord s'il tourne déjà)
curl -sI http://127.0.0.1:4173/ | head -1
# sinon :
nohup python3 -m http.server 4173 --bind 127.0.0.1 >/tmp/opencode/marvel_http.log 2>&1 &
```

---

## 1. Structure des fichiers

| Fichier | Action | Responsabilité |
|---|---|---|
| `tests/rules/package.json` | Créer | Dépendances de test locales (`@firebase/rules-unit-testing`, `firebase`, `firebase-tools`) ; `private: true`. |
| `tests/rules/package-lock.json` | Créer (généré) | Verrou des versions de test. |
| `tests/rules/rules.test.mjs` | Créer | 16 tests des règles (Node test runner + SDK officiel). |
| `tests/rules/run.sh` | Créer | Vérifie Java + dépendances, lance `firebase emulators:exec` puis `node --test`. |
| `tests/rules/README.md` | Créer | Prérequis, commande, couverture, limites. |
| `firebase.json` | Modifier | Ajout de `emulators.firestore` (`127.0.0.1:8080`). |
| `firestore.rules` | Modifier (commentaires seuls) | Entête : tests émulateur + déploiement. |
| `README.md`, `docs/FIREBASE-SETUP.md`, `docs/ARCHITECTURE.md`, `docs/DATA-MODEL.md` | Modifier | Commandes, statuts, limites. |
| `docs/superpowers/specs/2026-12-20-phase5-rules-emulator-design.md` | Modifier | Statut final. |
| `docs/superpowers/plans/2026-12-20-phase5-rules-emulator.md` | Créer | Ce plan (suivi des cases). |

**Jamais modifiés** : `assets/js/**`, `service-worker.js`, `assets/js/config/firebase.config.js`, `index.html`. Aucune nouvelle ressource précachée, aucun changement de version applicative.

---

## Task 1 : Outillage local de test (JRE portable, npm local, émulateur)

**Files:**
- Create: `tests/rules/package.json`
- Create (généré) : `tests/rules/package-lock.json`
- Modify: `firebase.json`
- Modify: `.gitignore` (règle `node_modules` sans slash final, pour ignorer le symlink de dépendances)

> **Ajustements constatés le 20/12/2026 (exécution réelle)** — deux contraintes non prévues dans la spec :
> 1. **Java 25 est requis**, pas Java 21 : le jar téléchargé par `firebase-tools` 16.0.1 (`cloud-firestore-emulator-v1.23.0.jar`) est compilé en Java 25 (class version 69) et refuse de démarrer sous Java 21 (`UnsupportedClassVersionError`). Le JRE portable est donc `temurin-25`.
> 2. **`/mnt/c` (WSL 9p) est inutilisable pour `node_modules`** : `firebase --version` prend ~59 s depuis le dépôt (I/O 9p sur ~30 000 petits fichiers) contre 0,7 s sur le FS Linux. Les dépendances sont installées dans `~/.local/share/marvel-rules-tests/node_modules` et `tests/rules/node_modules` est un **symlink** vers ce dossier (ignoré par git). Vérifié : import des paquets en 0,23 s depuis le dépôt, `emulators:exec` complet en 4 s.

- [x] **Step 1 : Installer le JRE Temurin 25 portable (hors dépôt, sans sudo)**

```bash
mkdir -p ~/.local/share/java /tmp/opencode
curl -fsSL "https://api.adoptium.net/v3/binary/latest/25/ga/linux/x64/jre/hotspot/normal/eclipse" \
  -o /tmp/opencode/temurin25-jre.tar.gz
tar -xzf /tmp/opencode/temurin25-jre.tar.gz -C ~/.local/share/java
ln -sfn "$(find ~/.local/share/java -maxdepth 1 -type d -name 'jdk-25*' | head -n 1)" \
  ~/.local/share/java/temurin-25
~/.local/share/java/temurin-25/bin/java -version
```

Expected : `openjdk version "25.0.x"` (Temurin), code de sortie 0.

- [x] **Step 2 : Créer `tests/rules/package.json`**

```json
{
  "name": "marvel-archive-rules-tests",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "description": "Tests des regles Firestore sur emulateur (outillage de test, hors application).",
  "scripts": {
    "test": "bash ./run.sh"
  },
  "devDependencies": {
    "@firebase/rules-unit-testing": "^6.0.0",
    "firebase": "^13.5.1",
    "firebase-tools": "^16.0.1"
  }
}
```

- [x] **Step 3 : Installer les dépendances sur le FS Linux et les lier au dépôt**

```bash
# Installation hors /mnt/c (sinon : dizaines de secondes par commande)
mkdir -p ~/.local/share/marvel-rules-tests
cp /mnt/c/dev/14_MARVEL_archive/MARVEL_archive_app/tests/rules/package.json \
   /mnt/c/dev/14_MARVEL_archive/MARVEL_archive_app/tests/rules/package-lock.json \
   ~/.local/share/marvel-rules-tests/
cd ~/.local/share/marvel-rules-tests
npm ci --no-audit --no-fund

# Symlink ignoré par git (tests/rules/node_modules)
cd /mnt/c/dev/14_MARVEL_archive/MARVEL_archive_app/tests/rules
rm -rf node_modules
ln -s "$HOME/.local/share/marvel-rules-tests/node_modules" node_modules

# Vérifications
time ./node_modules/.bin/firebase --version
node -e "import('@firebase/rules-unit-testing').then(m => console.log(['initializeTestEnvironment','assertSucceeds','assertFails'].map(k => k + ':' + typeof m[k]).join(' ')))"
```

Expected : `16.0.1` en moins de 2 s (si > 10 s, le symlink n'est pas en place), puis
`initializeTestEnvironment:function assertSucceeds:function assertFails:function`.

- [x] **Step 4 : Télécharger l'émulateur Firestore (une fois, mis en cache hors dépôt)**

```bash
cd /mnt/c/dev/14_MARVEL_archive/MARVEL_archive_app/tests/rules
./node_modules/.bin/firebase setup:emulators:firestore
ls ~/.cache/firebase/emulators/ | grep -i firestore
```

Expected : un fichier `firestore_emulator-*.jar` présent dans `~/.cache/firebase/emulators/`.

- [x] **Step 5 : Ajouter la section `emulators` à `firebase.json` et la règle `.gitignore`**

Dans `firebase.json`, remplacer le début du fichier :

```json
{
  "firestore": {
    "rules": "firestore.rules",
    "indexes": "firestore.indexes.json"
  },
  "emulators": {
    "firestore": {
      "host": "127.0.0.1",
      "port": 8080
    }
  },
  "hosting": {
```

(Le reste du fichier `hosting` reste strictement identique.)

Dans `.gitignore`, remplacer `node_modules/` par `node_modules` (sans slash final) : un slash final ne matche que les **dossiers**, donc le symlink `tests/rules/node_modules` apparaîtrait comme non suivi.

- [x] **Step 6 : Vérifier `firebase.json` et l'état git**

```bash
cd /mnt/c/dev/14_MARVEL_archive/MARVEL_archive_app
node -e "JSON.parse(require('fs').readFileSync('firebase.json','utf8')); console.log('firebase.json OK')"
git status --short
```

Expected : `firebase.json OK` ; `git status --short` montre uniquement `M .gitignore`, `M firebase.json`, `?? tests/rules/package.json`, `?? tests/rules/package-lock.json` (jamais `node_modules`).

- [x] **Step 7 : Commit**

```bash
git add .gitignore firebase.json tests/rules/package.json tests/rules/package-lock.json
git commit -m "Add local rules emulator test tooling config"
```

---

## Task 2 : Harnais de test + lecture publique et refus par défaut

**Files:**
- Create: `tests/rules/rules.test.mjs`
- Create: `tests/rules/run.sh`

- [x] **Step 1 : Écrire `tests/rules/rules.test.mjs` (base + 2 tests)**

```js
// MARVEL ARCHIVE — Tests des règles Firestore sur émulateur local.
// Projet FACTICE demo-marvel-archive : ne touche jamais le vrai projet Firebase.
// Lancement : bash tests/rules/run.sh
import { test, before, after, beforeEach } from 'node:test';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  collection,
  Timestamp,
} from 'firebase/firestore';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const PROJECT_ID = 'demo-marvel-archive';
const HOST = '127.0.0.1';
const PORT = 8080;
const RULES_PATH = process.env.FIREBASE_RULES_PATH
  ? path.resolve(process.env.FIREBASE_RULES_PATH)
  : path.join(ROOT, 'firestore.rules');

const ADMIN_UID = 'admin-uid';
const ADMIN_CLAIMS = { admin: true };

let testEnv;

before(async () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { host: HOST, port: PORT, rules },
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

// --- Helpers -----------------------------------------------------------------

const anon = () => testEnv.unauthenticatedContext();
const user = (uid, claims) =>
  claims === undefined
    ? testEnv.authenticatedContext(uid)
    : testEnv.authenticatedContext(uid, claims);
const admin = () => testEnv.authenticatedContext(ADMIN_UID, ADMIN_CLAIMS);
const db = (ctx) => ctx.firestore();

// Écriture directe sans règles (préparation de données).
async function seed(pathSegments, data) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...pathSegments), data);
  });
}

const NOW = () => Timestamp.fromDate(new Date());

function makeComic(id = 'album-test', overrides = {}) {
  return {
    id,
    title_fr: 'Album de test',
    title_original: 'Test Album',
    cover_title: 'Test',
    cover_subtitle: '',
    cover_template: 'orbit',
    author: ['Auteur test'],
    artist: ['Artiste test'],
    original_year: 2026,
    publisher_fr: 'Marvel',
    french_collection: 'Collection test',
    cover: 'https://example.com/cover.jpg',
    issues: ['#1'],
    episode_count: 1,
    summary: 'Résumé de test.',
    impact: '',
    importance: 'medium',
    categories: ['Test'],
    reading_order: 1,
    in_reading_path: true,
    era: 'Ère test',
    edition_type: 'original_arc',
    collects_ids: [],
    duplicates: [],
    notes: '',
    data_status: 'shared',
    ...overrides,
  };
}

function makeOverride(id = 'album-test', kind = 'created', overrides = {}) {
  return {
    id,
    kind,
    comic: kind === 'deleted' ? null : makeComic(id),
    updated_at: NOW(),
    updated_by: ADMIN_UID,
    updated_by_name: 'Admin Test',
    ...overrides,
  };
}

// --- 5.1 Lecture publique + 5.8 Refus par défaut ----------------------------

test('catalog_overrides : lecture publique autorisée pour tous', async () => {
  await seed(['catalog_overrides', 'album-test'], makeOverride('album-test'));
  for (const ctx of [anon(), user('alice'), admin()]) {
    await assertSucceeds(getDoc(doc(db(ctx), 'catalog_overrides', 'album-test')));
    await assertSucceeds(getDocs(collection(db(ctx), 'catalog_overrides')));
  }
});

test('refus par défaut : chemin inconnu refusé pour tous, y compris admin', async () => {
  for (const ctx of [anon(), user('alice'), admin()]) {
    // 4 segments : un chemin de document Firestore doit être pair.
    await assertFails(setDoc(doc(db(ctx), 'autres', 'documents', 'x', 'y'), { a: 1 }));
    await assertFails(getDoc(doc(db(ctx), 'autres', 'documents', 'x', 'y')));
  }
});
```

- [x] **Step 2 : Créer `tests/rules/run.sh`**

```bash
#!/usr/bin/env bash
# MARVEL ARCHIVE — Tests des règles Firestore sur l'émulateur local.
# Projet FACTICE demo-marvel-archive : ne touche jamais le vrai projet Firebase.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
JRE_DEFAULT="$HOME/.local/share/java/temurin-25"
NODE_MODULES_FALLBACK="$HOME/.local/share/marvel-rules-tests/node_modules"
MIN_JAVA_MAJOR=25

java_major() {
  "$1" -version 2>&1 | sed -n 's/.*version "\([0-9][0-9]*\).*/\1/p' | head -n 1
}

# 1. Java : JAVA_HOME, puis PATH, puis JRE portable. L'émulateur Firestore
#    v1.23.0 est compilé en Java 25 : une version inférieure échoue au démarrage.
JAVA_BIN=""
for candidate in "${JAVA_HOME:+$JAVA_HOME/bin/java}" "$(command -v java || true)" "$JRE_DEFAULT/bin/java"; do
  if [ -n "$candidate" ] && [ -x "$candidate" ]; then JAVA_BIN="$candidate"; break; fi
done
if [ -z "$JAVA_BIN" ]; then
  echo "ERREUR : Java introuvable." >&2
  echo "Installez le JRE portable : voir tests/rules/README.md (§ Prérequis)." >&2
  exit 1
fi
JAVA_MAJOR="$(java_major "$JAVA_BIN")"
if [ -z "$JAVA_MAJOR" ] || [ "$JAVA_MAJOR" -lt "$MIN_JAVA_MAJOR" ]; then
  echo "ERREUR : Java $MIN_JAVA_MAJOR+ requis (trouvé : ${JAVA_MAJOR:-inconnu} — $JAVA_BIN)." >&2
  echo "L'émulateur Firestore v1.23.0 est compilé en Java 25." >&2
  echo "Voir tests/rules/README.md (§ Prérequis)." >&2
  exit 1
fi
export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$JAVA_BIN")")")"
export PATH="$JAVA_HOME/bin:$PATH"

# 2. Dépendances : tests/rules/node_modules (ou symlink), sinon copie FS Linux.
FIREBASE_BIN=""
for candidate in "$SCRIPT_DIR/node_modules/.bin/firebase" "$NODE_MODULES_FALLBACK/.bin/firebase"; do
  if [ -x "$candidate" ]; then FIREBASE_BIN="$candidate"; break; fi
done
if [ -z "$FIREBASE_BIN" ]; then
  echo "ERREUR : dépendances de test absentes." >&2
  echo "Voir tests/rules/README.md (§ Prérequis) : installation sur le FS Linux + symlink." >&2
  exit 1
fi

cd "$ROOT_DIR"

# 3. Émulateur Firestore (projet factice demo- : jamais le vrai projet).
"$FIREBASE_BIN" emulators:exec \
  --only firestore \
  --project demo-marvel-archive \
  "node --test tests/rules/rules.test.mjs"
```

- [x] **Step 3 : Rendre exécutable et lancer**

```bash
chmod +x tests/rules/run.sh
bash tests/rules/run.sh
```

Expected : l'émulateur démarre sur `127.0.0.1:8080`, puis `ℹ tests 2`, `ℹ pass 2`, `ℹ fail 0`, code de sortie 0.

- [x] **Step 4 : Commit**

```bash
git add tests/rules/rules.test.mjs tests/rules/run.sh
git commit -m "Add rules test harness with public read and default deny"
```

---

## Task 3 : `catalog_overrides` — refus d'écriture et écriture admin

**Files:**
- Modify: `tests/rules/rules.test.mjs` (ajout à la fin du fichier)

- [x] **Step 1 : Ajouter les tests d'écriture à la fin de `tests/rules/rules.test.mjs`**

```js
// --- 5.2 Écriture non autorisée ---------------------------------------------

test('catalog_overrides : écriture anonyme refusée', async () => {
  const ref = doc(db(anon()), 'catalog_overrides', 'album-test');
  await assertFails(setDoc(ref, makeOverride('album-test')));
});

test('catalog_overrides : écriture non-admin refusée (création, modification, suppression)', async () => {
  const ctx = user('alice');
  // updated_by = uid du requérant : le refus doit venir de isAdmin(), pas du contrôle updated_by.
  await assertFails(
    setDoc(doc(db(ctx), 'catalog_overrides', 'album-test'), makeOverride('album-test', 'created', { updated_by: 'alice' }))
  );
  await seed(['catalog_overrides', 'album-test'], makeOverride('album-test'));
  await assertFails(
    setDoc(doc(db(ctx), 'catalog_overrides', 'album-test'), makeOverride('album-test', 'updated', { updated_by: 'alice' }))
  );
  await assertFails(deleteDoc(doc(db(ctx), 'catalog_overrides', 'album-test')));
});

test('catalog_overrides : claim admin: false insuffisant', async () => {
  const ctx = user('alice', { admin: false });
  await assertFails(
    setDoc(doc(db(ctx), 'catalog_overrides', 'album-test'), makeOverride('album-test', 'created', { updated_by: 'alice' }))
  );
});

// --- 5.3 Admin autorisé -------------------------------------------------------

test('catalog_overrides : admin crée, modifie et supprime', async () => {
  const ctx = admin();
  const ref = doc(db(ctx), 'catalog_overrides', 'album-test');
  await assertSucceeds(setDoc(ref, makeOverride('album-test', 'created')));
  await assertSucceeds(
    setDoc(
      ref,
      makeOverride('album-test', 'updated', {
        comic: makeComic('album-test', { title_fr: 'Titre modifié' }),
      })
    )
  );
  await assertSucceeds(deleteDoc(ref));
});

test('catalog_overrides : admin crée un tombstone deleted avec comic null', async () => {
  const ctx = admin();
  await assertSucceeds(
    setDoc(
      doc(db(ctx), 'catalog_overrides', 'album-masque'),
      makeOverride('album-masque', 'deleted')
    )
  );
});

test('catalog_overrides : id suffixé -2 accepté pour un admin', async () => {
  const ctx = admin();
  await assertSucceeds(
    setDoc(
      doc(db(ctx), 'catalog_overrides', 'album-test-2'),
      makeOverride('album-test-2', 'created')
    )
  );
});
```

- [x] **Step 2 : Lancer la suite**

```bash
bash tests/rules/run.sh 2>&1 | tail -15
```

Expected : `ℹ tests 8`, `ℹ pass 8`, `ℹ fail 0`, code de sortie 0.

- [x] **Step 3 : Commit**

```bash
git add tests/rules/rules.test.mjs
git commit -m "Test catalog override write permissions on emulator"
```

---

## Task 4 : Validation stricte des surcharges (refus admin + bornes de couverture)

**Files:**
- Modify: `tests/rules/rules.test.mjs` (ajout à la fin du fichier)

- [x] **Step 1 : Ajouter les tests de validation à la fin de `tests/rules/rules.test.mjs`**

```js
// --- 5.4 Validation stricte ---------------------------------------------------

function dataUrlCover(totalLength) {
  const prefix = 'data:image/png;base64,';
  return prefix + 'A'.repeat(totalLength - prefix.length);
}

test('catalog_overrides : validation stricte — documents invalides refusés', async () => {
  const ctx = admin();
  const missingField = makeOverride('album-test');
  delete missingField.updated_by_name;

  const cases = [
    ['id différent du document', 'album-test', makeOverride('album-test', 'created', { id: 'autre' })],
    ['kind invalide', 'album-test', makeOverride('album-test', 'created', { kind: 'published' })],
    ['comic null avec kind created', 'album-test', makeOverride('album-test', 'created', { comic: null })],
    [
      'comic non null avec kind deleted',
      'album-test',
      { ...makeOverride('album-test', 'deleted'), comic: makeComic('album-test') },
    ],
    ['champ requis manquant', 'album-test', missingField],
    ['champ supplémentaire', 'album-test', { ...makeOverride('album-test'), extra: 1 }],
    ['updated_by différent du requérant', 'album-test', makeOverride('album-test', 'created', { updated_by: 'quelqu-un-dautre' })],
    ['updated_by_name > 80', 'album-test', makeOverride('album-test', 'created', { updated_by_name: 'x'.repeat(81) })],
    ['updated_at non timestamp', 'album-test', makeOverride('album-test', 'created', { updated_at: '2026-12-20' })],
    ['comic.id différent du document', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('autre') })],
    ['title_fr vide', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { title_fr: '' }) })],
    ['title_fr > 200', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { title_fr: 'x'.repeat(201) }) })],
    ['original_year < 1900', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { original_year: 1899 }) })],
    ['original_year > 2100', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { original_year: 2101 }) })],
    ['original_year non entier', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { original_year: 2026.5 }) })],
    ['data_status invalide', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { data_status: 'archived' }) })],
    ['importance invalide', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { importance: 'critical' }) })],
    ['edition_type invalide', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { edition_type: 'variant' }) })],
    ['categories vide', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { categories: [] }) })],
    ['couverture data:text/html', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { cover: 'data:text/html;base64,PHNjcmlwdD4=' }) })],
    ['couverture data URL 600001 caractères', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { cover: dataUrlCover(600001) }) })],
    ['couverture javascript:', 'album-test', makeOverride('album-test', 'created', { comic: makeComic('album-test', { cover: 'javascript:alert(1)' }) })],
    ['id de document invalide (majuscule/underscore)', 'Album_Test', makeOverride('Album_Test')],
    ['id de document invalide (préfixe -)', '-album', makeOverride('-album')],
    ['id de document invalide (> 80 caractères)', 'a'.repeat(81), makeOverride('a'.repeat(81))],
  ];

  for (const [label, docId, data] of cases) {
    try {
      await assertFails(setDoc(doc(db(ctx), 'catalog_overrides', docId), data));
    } catch (error) {
      throw new Error(`Cas attendu en échec mais accepté : ${label} — ${error.message}`);
    }
  }
});

test('catalog_overrides : couverture data URL de 600000 caractères acceptée', async () => {
  const ctx = admin();
  await assertSucceeds(
    setDoc(
      doc(db(ctx), 'catalog_overrides', 'album-test'),
      makeOverride('album-test', 'created', {
        comic: makeComic('album-test', { cover: dataUrlCover(600000) }),
      })
    )
  );
});
```

- [x] **Step 2 : Lancer la suite**

```bash
bash tests/rules/run.sh 2>&1 | tail -15
```

Expected : `ℹ tests 10`, `ℹ pass 10`, `ℹ fail 0`, code de sortie 0.

- [x] **Step 3 : Commit**

```bash
git add tests/rules/rules.test.mjs
git commit -m "Test catalog override validation rules on emulator"
```

---

## Task 5 : Espace personnel, profil et préférences

**Files:**
- Modify: `tests/rules/rules.test.mjs` (ajout à la fin du fichier)

- [x] **Step 1 : Ajouter les tests à la fin de `tests/rules/rules.test.mjs`**

```js
// --- 5.5 Espace personnel -----------------------------------------------------

function makePersonal(overrides = {}) {
  return {
    status: 'to_buy',
    owned_at: null,
    read_at: null,
    updated_at: NOW(),
    ...overrides,
  };
}

test('espace personnel : le propriétaire crée to_buy, owned, read, note et supprime', async () => {
  const ctx = user('alice');
  const ts = NOW();
  await assertSucceeds(setDoc(doc(db(ctx), 'users', 'alice', 'personal', 'to-buy'), makePersonal()));
  await assertSucceeds(
    setDoc(doc(db(ctx), 'users', 'alice', 'personal', 'owned'), makePersonal({ status: 'owned', owned_at: ts }))
  );
  await assertSucceeds(
    setDoc(
      doc(db(ctx), 'users', 'alice', 'personal', 'read'),
      makePersonal({ status: 'read', owned_at: ts, read_at: ts })
    )
  );
  await assertSucceeds(
    setDoc(doc(db(ctx), 'users', 'alice', 'personal', 'note'), makePersonal({ note: 'À relire' }))
  );
  await assertSucceeds(deleteDoc(doc(db(ctx), 'users', 'alice', 'personal', 'to-buy')));
});

test('espace personnel : invariants de statuts refusés', async () => {
  const ctx = user('alice');
  const ts = NOW();
  const missingUpdatedAt = makePersonal();
  delete missingUpdatedAt.updated_at;

  const cases = [
    ['statut invalide', makePersonal({ status: 'wishlist' })],
    ['read sans owned_at', makePersonal({ status: 'read', owned_at: null, read_at: ts })],
    ['owned avec read_at', makePersonal({ status: 'owned', owned_at: ts, read_at: ts })],
    ['to_buy avec owned_at', makePersonal({ status: 'to_buy', owned_at: ts })],
    ['updated_at manquant', missingUpdatedAt],
    ['updated_at non timestamp', makePersonal({ updated_at: 'hier' })],
    ['owned_at non timestamp', makePersonal({ status: 'owned', owned_at: 'hier' })],
    ['note vide', makePersonal({ note: '' })],
    ['note > 1000', makePersonal({ note: 'x'.repeat(1001) })],
    ['champ supplémentaire', { ...makePersonal(), extra: true }],
  ];

  for (const [label, data] of cases) {
    try {
      await assertFails(setDoc(doc(db(ctx), 'users', 'alice', 'personal', 'album-test'), data));
    } catch (error) {
      throw new Error(`Cas attendu en échec mais accepté : ${label} — ${error.message}`);
    }
  }
});

test('espace personnel : autre utilisateur et anonyme refusés', async () => {
  await seed(['users', 'alice', 'personal', 'album-test'], makePersonal());
  const bob = user('bob');
  await assertFails(getDoc(doc(db(bob), 'users', 'alice', 'personal', 'album-test')));
  await assertFails(setDoc(doc(db(bob), 'users', 'alice', 'personal', 'album-test'), makePersonal()));
  await assertFails(deleteDoc(doc(db(bob), 'users', 'alice', 'personal', 'album-test')));
  const anonymous = anon();
  await assertFails(getDoc(doc(db(anonymous), 'users', 'alice', 'personal', 'album-test')));
  await assertFails(setDoc(doc(db(anonymous), 'users', 'alice', 'personal', 'album-test'), makePersonal()));
});

test('espace personnel : un admin ne peut pas lire ni écrire chez un autre utilisateur', async () => {
  await seed(['users', 'alice', 'personal', 'album-test'], makePersonal());
  const ctx = admin();
  await assertFails(getDoc(doc(db(ctx), 'users', 'alice', 'personal', 'album-test')));
  await assertFails(setDoc(doc(db(ctx), 'users', 'alice', 'personal', 'album-test'), makePersonal()));
});

// --- 5.6 Profil utilisateur ---------------------------------------------------

test('profil : propriétaire crée/mut et createdAt immuable ; delete et tiers refusés', async () => {
  const ctx = user('alice');
  const ts = NOW();
  const profile = { displayName: 'Alice', email: 'alice@example.com', createdAt: ts, updatedAt: ts };
  const ref = doc(db(ctx), 'users', 'alice');
  await assertSucceeds(setDoc(ref, profile));
  await assertSucceeds(setDoc(ref, { ...profile, displayName: 'Alice B', updatedAt: NOW() }));
  // Date volontairement distincte : deux NOW() consécutifs peuvent tomber dans la même milliseconde.
  const otherTs = Timestamp.fromDate(new Date(Date.now() + 60000));
  await assertFails(setDoc(ref, { ...profile, createdAt: otherTs }));
  await assertFails(deleteDoc(ref));
  const bob = user('bob');
  await assertFails(getDoc(doc(db(bob), 'users', 'alice')));
  await assertFails(setDoc(doc(db(bob), 'users', 'alice'), profile));
  await assertFails(setDoc(doc(db(anon()), 'users', 'alice'), profile));
});

// --- 5.7 Préférences ----------------------------------------------------------

test('settings : propriétaire autorisé, autres et anonymes refusés', async () => {
  const ctx = user('alice');
  const ref = doc(db(ctx), 'users', 'alice', 'settings', 'preferences');
  await assertSucceeds(setDoc(ref, { view: 'grid' }));
  await assertSucceeds(getDoc(ref));
  const bob = user('bob');
  await assertFails(getDoc(doc(db(bob), 'users', 'alice', 'settings', 'preferences')));
  await assertFails(setDoc(doc(db(bob), 'users', 'alice', 'settings', 'preferences'), { view: 'list' }));
  await assertFails(getDoc(doc(db(anon()), 'users', 'alice', 'settings', 'preferences')));
});
```

- [x] **Step 2 : Lancer la suite**

```bash
bash tests/rules/run.sh 2>&1 | tail -15
```

Expected : `ℹ tests 16`, `ℹ pass 16`, `ℹ fail 0`, code de sortie 0.

- [x] **Step 3 : Commit**

```bash
git add tests/rules/rules.test.mjs
git commit -m "Test personal space, profile and settings rules"
```

---

## Task 6 : Non-vacuité (mutation temporaire) + README des tests

**Files:**
- Create: `tests/rules/README.md`
- (temporaire, hors dépôt) : `/tmp/opencode/rules-permissive.rules`

- [x] **Step 1 : Créer une copie mutée des règles (hors dépôt) qui neutralise `isAdmin()`**

```bash
cd /mnt/c/dev/14_MARVEL_archive/MARVEL_archive_app
python3 - <<'PY'
from pathlib import Path
s = Path('firestore.rules').read_text(encoding='utf-8')
old = "function isAdmin() {\n      return isSignedIn() && request.auth.token.get('admin', false) == true;\n    }"
new = "function isAdmin() {\n      return true;\n    }"
assert old in s, 'bloc isAdmin introuvable'
Path('/tmp/opencode/rules-permissive.rules').write_text(s.replace(old, new), encoding='utf-8')
print('règles mutées écrites')
PY
```

- [x] **Step 2 : Lancer la suite avec les règles mutées (doit ÉCHOUER)**

```bash
FIREBASE_RULES_PATH=/tmp/opencode/rules-permissive.rules bash tests/rules/run.sh > /tmp/opencode/rules-mutation.out 2>&1
echo "exit=$?"
grep -E "ℹ (tests|pass|fail)" /tmp/opencode/rules-mutation.out
```

Expected : `exit=1`, `ℹ tests 16`, `ℹ fail 2` — les tests `écriture non-admin refusée` et `claim admin: false insuffisant` échouent (leur `updated_by` = uid du requérant, donc seul `isAdmin()` les bloquait). Le test `écriture anonyme refusée` reste vert : sans `request.auth`, l'expression `request.auth.uid` de `isValidOverride` provoque une erreur d'évaluation qui refuse aussi l'écriture. C'est la preuve que les tests ne sont **pas vacueux**.

- [x] **Step 3 : Relancer avec les vraies règles (doit PASSER)**

```bash
bash tests/rules/run.sh 2>&1 | tail -15
echo "exit=${PIPESTATUS[0]}"
rm -f /tmp/opencode/rules-permissive.rules /tmp/opencode/rules-mutation.out
```

Expected : `ℹ tests 16`, `ℹ pass 16`, `ℹ fail 0`, `exit=0`.

- [x] **Step 4 : Créer `tests/rules/README.md`**

```markdown
# Tests des règles Firestore sur émulateur

Suite isolée de tests de sécurité pour `firestore.rules` (Phase 5). Elle valide la
logique des règles **localement**, contre l'émulateur Firestore de Firebase, avec un
projet **factice** `demo-marvel-archive` : elle ne se connecte **jamais** au vrai
projet Firebase et n'utilise aucune clé.

## Prérequis (hors dépôt, une fois)

- **Node.js 18+** et `npm`.
- **Java 25** (requis par l'émulateur Firestore v1.23.0, compilé en Java 25 ;
  Java 21 échoue avec `UnsupportedClassVersionError`). Option sans sudo : JRE
  Temurin portable dans `~/.local/share/java/temurin-25/` :

  ```bash
  mkdir -p ~/.local/share/java
  curl -fsSL "https://api.adoptium.net/v3/binary/latest/25/ga/linux/x64/jre/hotspot/normal/eclipse" \
    -o /tmp/temurin25-jre.tar.gz
  tar -xzf /tmp/temurin25-jre.tar.gz -C ~/.local/share/java
  ln -sfn "$(find ~/.local/share/java -maxdepth 1 -type d -name 'jdk-25*' | head -n 1)" \
    ~/.local/share/java/temurin-25
  ```

  `run.sh` utilise `JAVA_HOME`, puis `java` du `PATH`, puis ce JRE portable, et
  refuse toute version < 25.
- **Dépendances locales** : installer **hors de `/mnt/c`** puis lier par symlink.
  Sur WSL, `node_modules` sur `/mnt/c` (9p) rend le CLI Firebase inutilisable
  (~59 s par commande contre 0,7 s sur le FS Linux) :

  ```bash
  mkdir -p ~/.local/share/marvel-rules-tests
  cp tests/rules/package.json tests/rules/package-lock.json ~/.local/share/marvel-rules-tests/
  ( cd ~/.local/share/marvel-rules-tests && npm ci --no-audit --no-fund )
  rm -rf tests/rules/node_modules
  ln -s "$HOME/.local/share/marvel-rules-tests/node_modules" tests/rules/node_modules
  ```

  `tests/rules/node_modules` est un symlink ignoré par git ; `run.sh` accepte
  aussi directement `~/.local/share/marvel-rules-tests/node_modules`.
- **Émulateur Firestore** (téléchargé une fois dans `~/.cache/firebase/emulators/`) :
  `cd tests/rules && ./node_modules/.bin/firebase setup:emulators:firestore`

## Lancer les tests

```bash
bash tests/rules/run.sh
```

Le script démarre l'émulateur Firestore sur `127.0.0.1:8080`, charge le fichier
`firestore.rules` du dépôt (source unique), exécute les tests puis arrête
l'émulateur. Code de sortie `0` si tout passe, non nul sinon.

`run.sh` peut être lancé depuis n'importe quel dossier. Si le port 8080 est occupé,
arrêtez le processus concerné ou modifiez le port dans `firebase.json` et dans
`tests/rules/rules.test.mjs` (`PORT`).

## Couverture (16 tests)

- `catalog_overrides` : lecture publique (anonyme, utilisateur, admin) ; écriture
  refusée pour anonyme, utilisateur sans claim, `admin: false` ; écriture admin
  valide (création, modification, suppression, tombstone `deleted` + `comic: null`,
  id suffixé `-2`).
- Validation stricte des surcharges (refus même pour un admin) : id du document,
  `kind`, champs requis/supplémentaires, `updated_by` = uid, `updated_by_name` ≤ 80,
  `updated_at` Timestamp, cohérence `comic.id`, bornes des champs, enums, catégories
  non vides, couverture (`data:text/html` refusée, `javascript:` refusée, data URL
  600 001 refusée, 600 000 acceptée), id de document invalide (majuscule/underscore,
  préfixe `-`, > 80 caractères).
- Espace personnel `users/{uid}/personal/{comicId}` : propriétaire (`to_buy`,
  `owned`, `read`, `note`, suppression) ; invariants de statuts refusés ; autre
  utilisateur et anonyme refusés ; un admin ne peut pas lire/écrire chez un autre.
- Profil `users/{uid}` : création/mise à jour par le propriétaire, `createdAt`
  immuable, suppression et tiers refusés.
- `users/{uid}/settings/{settingId}` : propriétaire autorisé, autres refusés.
- Refus par défaut sur tout chemin inconnu, y compris pour un admin.

## Non-vacuité

Pour vérifier que la suite détecte bien une régression des règles, on peut la lancer
contre une copie mutée (sans toucher au dépôt) :

```bash
FIREBASE_RULES_PATH=/tmp/regles-permissives.rules bash tests/rules/run.sh
```

La variable d'environnement `FIREBASE_RULES_PATH` remplace le fichier de règles chargé.
Avec `isAdmin()` neutralisé (`return true;`), 2 tests de refus d'écriture doivent
échouer (`écriture non-admin refusée`, `claim admin: false insuffisant`).

## Limites

- L'émulateur **simule** Firestore localement : il valide la logique des règles, pas
  le projet réel. Les règles restent publiées dans la console Firebase par
  l'administrateur.
- Pas de test des Cloud Functions ni des règles Storage (non utilisées).
- Si `firestore.rules` évolue, mettre cette suite à jour en même temps.
```

- [x] **Step 5 : Commit**

```bash
git add tests/rules/README.md
git commit -m "Document rules emulator tests"
```

---

## Task 7 : Documentation technique (entête des règles, commandes, état)

**Files:**
- Modify: `firestore.rules` (commentaires uniquement, lignes 18–19)
- Modify: `docs/FIREBASE-SETUP.md` (§5 statut, §9 tests)
- Modify: `README.md` (bloc de commandes de test, bullet tests/rules, limite importante)
- Modify: `docs/ARCHITECTURE.md` (état réel des règles)
- Modify: `docs/DATA-MODEL.md` (note de statut, dernière phrase)

> Ne pas encore toucher aux items 4, 6, 11, 12 de la checklist Phase 4 ni aux statuts de Phase 5 : ils dépendent des vérifications réelles de la Task 8.

- [x] **Step 1 : Mettre à jour l'entête de `firestore.rules`**

Remplacer :

```text
// DÉPLOIEMENT (à effectuer par l'utilisateur, non testé sur émulateur) :
//   firebase deploy --only firestore:rules
```

par :

```text
// TESTS (émulateur Firestore local, projet factice demo-marvel-archive) :
//   bash tests/rules/run.sh
// DÉPLOIEMENT (à effectuer par l'utilisateur via la console) :
//   publier ce fichier dans Firestore → Règles (ou firebase deploy --only firestore:rules)
```

- [x] **Step 2 : Mettre à jour `docs/FIREBASE-SETUP.md` (§5 et §9)**

```bash
python3 - <<'PY'
from pathlib import Path
p = Path('docs/FIREBASE-SETUP.md')
s = p.read_text(encoding='utf-8')
reps = [
(
"> **Statut des règles au 20/12/2026** : la version **Phase 3** a été publiée sur le projet réel via la console et validée par l'usage (écriture/lecture propriétaire, migration, effacement). La version **durcie Phase 4** (validation des surcharges) a été **republiée par l'utilisateur le 20/12/2026** et validée par l'usage (administration fonctionnelle). Les règles n'ont **pas** été testées sur l'émulateur Firestore. Des tests automatisés de règles (Firebase Emulator Suite, `@firebase/rules-unit-testing`) couvrant anonyme, utilisateur A, utilisateur B et admin restent à ajouter en Phase 5.",
"> **Statut des règles au 20/12/2026** : la version **Phase 3** a été publiée sur le projet réel via la console et validée par l'usage (écriture/lecture propriétaire, migration, effacement). La version **durcie Phase 4** (validation des surcharges) a été **republiée par l'utilisateur le 20/12/2026** et validée par l'usage (administration fonctionnelle). Elle est **couverte par la suite de tests sur émulateur `tests/rules/`** (16/16, `@firebase/rules-unit-testing`, projet factice `demo-marvel-archive`) : anonyme, utilisateur sans claim, `admin: false`, admin, validation stricte, espace personnel, profil, préférences et refus par défaut. L'émulateur valide la logique des règles ; il ne remplace pas un test sur le projet réel.",
),
(
"""# Unitaires (fusion + états de synchro Phase 3 ; normalisation/surcharges Phase 4) — Node v18+
node --test tests/unit_personal_merge.test.mjs tests/unit_phase4_admin_remote.test.mjs
""",
"""# Unitaires (fusion + états de synchro Phase 3 ; normalisation/surcharges Phase 4) — Node v18+
node --test tests/unit_personal_merge.test.mjs tests/unit_phase4_admin_remote.test.mjs

# Règles Firestore sur l'émulateur local (JRE + dépendances tests/rules/ ; projet factice demo-marvel-archive)
bash tests/rules/run.sh
""",
),
(
"""Les tests `tests/e2e_phase1.py` forcent `FIREBASE_CONFIG.enabled = false` par interception, même si le dépôt est configuré sur un projet réel. Les tests unitaires vérifient l'état de synchronisation par défaut selon `FIREBASE_CONFIG.enabled` et, pour la Phase 4, la normalisation des documents, les bornes de taille, les états dérivés du catalogue et la traduction des erreurs.

Ces tests automatisés valident le **comportement applicatif** contre un modèle simulé du backend — **pas les règles Firestore** (aucun émulateur). La validation Phase 3 avec le vrai projet Firebase a été faite **manuellement** (voir §6) et la validation Phase 4 l'a été le 20/12/2026 (§6 bis) : règles durcies republiées, claim `admin: true` posé, administration accessible et fonctionnelle chez l'utilisateur. Les points détaillés de la checklist restent à confirmer ou à couvrir en Phase 5.""",
"""La suite `tests/rules/` (16 tests, Node + `@firebase/rules-unit-testing`, exécutée par `bash tests/rules/run.sh` contre l'émulateur Firestore local et le projet factice `demo-marvel-archive`) couvre les **règles Firestore** elles-mêmes : lecture publique de `catalog_overrides`, écriture refusée pour anonyme / utilisateur sans claim / `admin: false`, écriture admin valide (création, modification, suppression, tombstone), validation stricte (ids, champs, bornes, couverture ≤ 600 000 caractères, `updated_by` = uid), espace personnel (propriétaire, invariants `to_buy`/`owned`/`read`, note, refus des autres et de l'admin), profil (`createdAt` immuable, suppression refusée), préférences et refus par défaut. Prérequis et limites : `tests/rules/README.md`.

Les tests `tests/e2e_phase1.py` forcent `FIREBASE_CONFIG.enabled = false` par interception, même si le dépôt est configuré sur un projet réel. Les tests unitaires vérifient l'état de synchronisation par défaut selon `FIREBASE_CONFIG.enabled` et, pour la Phase 4, la normalisation des documents, les bornes de taille, les états dérivés du catalogue et la traduction des erreurs.

Ces tests E2E valident le **comportement applicatif** contre un modèle simulé du backend ; les règles Firestore sont validées séparément par la suite émulateur `tests/rules/` (pas sur le projet réel). La validation Phase 3 avec le vrai projet Firebase a été faite **manuellement** (voir §6) et la validation Phase 4 l'a été le 20/12/2026 (§6 bis).""",
),
]
for old, new in reps:
    assert old in s, old[:70]
    s = s.replace(old, new)
p.write_text(s, encoding='utf-8')
print('FIREBASE-SETUP OK')
PY
```

- [x] **Step 3 : Mettre à jour `README.md` (tests, commandes, limite)**

```bash
python3 - <<'PY'
from pathlib import Path
p = Path('README.md')
s = p.read_text(encoding='utf-8')
reps = [
(
"python3 -u tests/e2e_phase4.py                   # Phase 4 : administration partagée simulée\n```",
"python3 -u tests/e2e_phase4.py                   # Phase 4 : administration partagée simulée\nbash tests/rules/run.sh                          # règles Firestore sur émulateur (16 tests)\n```",
),
(
"- **`tests/e2e_phase4.py`** : 16 suites Phase 4 avec le même backend Firestore simulé",
"- **`tests/rules/`** : 16 tests des règles `firestore.rules` sur l'**émulateur Firestore local** (projet factice `demo-marvel-archive`, `@firebase/rules-unit-testing`), lancés par `bash tests/rules/run.sh` — lecture publique des surcharges, refus anonyme / sans claim / `admin: false`, écriture admin (création, modification, suppression, tombstone), validation stricte (ids, champs, bornes, couverture 600 000 / 600 001, `updated_by`), espace personnel (propriétaire, invariants, refus des tiers et de l'admin), profil, préférences, refus par défaut. Non-vacuité vérifiée par mutation temporaire des règles. Voir [`tests/rules/README.md`](tests/rules/README.md).\n- **`tests/e2e_phase4.py`** : 16 suites Phase 4 avec le même backend Firestore simulé",
),
(
"> **Limite importante** : `tests/e2e_phase3.py` et `tests/e2e_phase4.py` valident le comportement de l'application contre un **modèle simulé** du backend Firebase (les règles Firestore n'y sont pas testées). La Phase 3 a été validée en réel **manuellement** (voir § Statut vérifié ci-dessus) ; la Phase 4 a été validée en réel par l'utilisateur le 20/12/2026 (règles durcies republiées, claim admin, accès à l'administration) — les points détaillés restent à confirmer ou à couvrir par les tests émulateur en Phase 5, voir [`docs/FIREBASE-SETUP.md`](docs/FIREBASE-SETUP.md) §6 bis.",
"> **Limite importante** : `tests/e2e_phase3.py` et `tests/e2e_phase4.py` valident le comportement de l'application contre un **modèle simulé** du backend Firebase ; les **règles Firestore** sont validées séparément par la suite émulateur `tests/rules/` (16/16, projet factice local, pas le projet réel). La Phase 3 a été validée en réel **manuellement** ; la Phase 4 a été validée en réel par l'utilisateur le 20/12/2026. Il n'existe pas de suite E2E automatisée contre le projet réel.",
),
]
for old, new in reps:
    assert old in s, old[:70]
    s = s.replace(old, new)
p.write_text(s, encoding='utf-8')
print('README OK')
PY
```

- [x] **Step 4 : Mettre à jour `docs/ARCHITECTURE.md` et `docs/DATA-MODEL.md`**

```bash
python3 - <<'PY'
from pathlib import Path

p = Path('docs/ARCHITECTURE.md')
s = p.read_text(encoding='utf-8')
old = "- **État réel** : les règles **Phase 3** ont été publiées sur le projet réel via la console (validées par l'usage propriétaire). Les règles **durcies Phase 4** (validation des surcharges) ont été **republiées par l'utilisateur le 20/12/2026**, de même que le custom claim `admin: true` ; l'administration partagée est confirmée fonctionnelle. `firebase.json` n'a pas été utilisé pour un déploiement CLI. Les règles n'ont **pas** été testées sur émulateur ; la procédure de validation et les tests restants sont décrits dans `docs/FIREBASE-SETUP.md`."
new = "- **État réel** : les règles **Phase 3** ont été publiées sur le projet réel via la console (validées par l'usage propriétaire). Les règles **durcies Phase 4** (validation des surcharges) ont été **republiées par l'utilisateur le 20/12/2026**, de même que le custom claim `admin: true` ; l'administration partagée est confirmée fonctionnelle. Les règles sont **couvertes par la suite de tests sur émulateur `tests/rules/`** (16/16, projet factice `demo-marvel-archive`, `bash tests/rules/run.sh`) ; `firebase.json` n'a pas été utilisé pour un déploiement CLI. La procédure de validation réelle reste décrite dans `docs/FIREBASE-SETUP.md`."
assert old in s; s = s.replace(old, new)
p.write_text(s, encoding='utf-8'); print('ARCHITECTURE OK')

p = Path('docs/DATA-MODEL.md')
s = p.read_text(encoding='utf-8')
old = "Les règles n'ont **pas** été testées sur émulateur ; validation et tests restants décrits dans [`FIREBASE-SETUP.md`](FIREBASE-SETUP.md)."
new = "Les règles sont **couvertes par la suite de tests sur émulateur** `tests/rules/` (16/16, projet factice local) ; validation et limites décrites dans [`FIREBASE-SETUP.md`](FIREBASE-SETUP.md) et [`tests/rules/README.md`](../tests/rules/README.md)."
assert old in s; s = s.replace(old, new)
p.write_text(s, encoding='utf-8'); print('DATA-MODEL OK')
PY
```

- [x] **Step 5 : Vérifier et commit**

```bash
git diff --stat
git add firestore.rules docs/FIREBASE-SETUP.md README.md docs/ARCHITECTURE.md docs/DATA-MODEL.md
git commit -m "Document emulator rules tests and update commands"
```

Expected : `firestore.rules` ne contient que des modifications de commentaires (`git diff firestore.rules`).

---

## Task 8 : Vérifications réelles guidées et clôture de la checklist Phase 4

**Files:**
- Modify: `docs/FIREBASE-SETUP.md` (§6 bis, statuts en tête, §10)
- Modify: `README.md` (statut Phase 5, tableau, feuille de route, limites, doc)
- Modify: `docs/DATA-MODEL.md` (note de statut)
- Modify: `docs/superpowers/specs/2026-12-20-phase5-rules-emulator-design.md` (statut)
- Modify: `docs/superpowers/plans/2026-12-20-phase5-rules-emulator.md` (cocher ce plan)

- [x] **Step 1 : Présenter à l'utilisateur le guide des 4 vérifications réelles et attendre ses réponses**

Envoyer ce guide (message clair, en français) :

> **Vérification 1 — Modification de base vue visiteur**
> 1. Navigateur normal (admin) : Administration → modifier le titre ou le résumé d'un album de base → enregistrer.
> 2. Fenêtre privée (visiteur) : ouvrir la fiche de cet album → badge « Modifié » visible ; côté admin, le tableau affiche les métadonnées (nom, date).
> 3. Admin : restaurer la fiche de base (le document `catalog_overrides` est supprimé, l'album d'origine revient).
>
> **Vérification 2 — Statut personnel orphelin**
> 1. Admin : ajouter un album partagé de test (ex. `TEST ORPHELIN`).
> 2. Se connecter avec votre second compte Google (non-admin) : marquer cet album comme possédé ou lu.
> 3. Console Firebase → Firestore → vérifier `users/{votre_uid}/personal/<id>` présent.
> 4. Admin : supprimer l'album partagé. L'album disparaît pour le lecteur ; le document personnel orphelin reste dans la console (comportement voulu). Nettoyage optionnel : supprimer ce document dans la console.
>
> **Vérification 3 — Limite de taille**
> Admin → ajouter ou modifier un album → choisir une image de couverture **> 420 Ko** → refus immédiat côté client (message), aucun document créé dans `catalog_overrides`.
>
> **Vérification 4 — Écriture personnelle après règles durcies**
> Ma collection → modifier un statut → chip « Synchronisé » ; se déconnecter/reconnecter → statut conservé.

- [x] **Step 2 : Si un point échoue, déboguer et corriger avant de cocher**

Ne passer à Step 3 que lorsque l'utilisateur confirme les 4 points (ou signale explicitement un point déjà couvert). En cas de bug réel, créer une correction ciblée, la tester, puis revalider avec l'utilisateur.

- [x] **Step 3 : Clôturer la documentation après confirmation**

```bash
python3 - <<'PY'
from pathlib import Path

# ---------- docs/FIREBASE-SETUP.md ----------
p = Path('docs/FIREBASE-SETUP.md')
s = p.read_text(encoding='utf-8')
reps = [
(
"> **Statut vérifié au 19/12/2026**",
"> **Statut vérifié au 20/12/2026**",
),
(
"Restent à confirmer (ou à couvrir en Phase 5) : modification d'une fiche de base visible visiteur, suppression d'un ajout partagé avec statut orphelin intact, rejet au retour réseau avec rollback, limites de taille clients, reconfirmation d'écriture personnelle après règles durcies.",
"Les 4 vérifications réelles restantes ont été **confirmées par l'utilisateur le 20/12/2026** (modification de base vue visiteur, statut orphelin intact, limite > 420 Ko, écriture personnelle après règles durcies) : la checklist §6 bis est clôturée ; le rejet au retour réseau reste couvert en simulé (suite 10b) et le refus d'écriture côté règles par l'émulateur.",
),
(
"> - Le code reste couvert par les tests automatisés : **25 tests unitaires Node**, **14 suites E2E Phase 1** (mode démo forcé par interception), **17 suites E2E Phase 3** et **16 suites E2E Phase 4** avec un **backend Firebase simulé** (`tests/mock_firebase_backend.js`) — aucun réseau Firebase dans les tests automatisés.",
"> - La **Phase 5** (tests des règles sur émulateur) est **implémentée et validée** : suite `tests/rules/` (16/16 contre l'émulateur Firestore local, projet factice `demo-marvel-archive`, non-vacuité vérifiée par mutation temporaire des règles), exécutée par `bash tests/rules/run.sh` — voir `tests/rules/README.md`.
> - Le code reste couvert par les tests automatisés : **25 tests unitaires Node**, **14 suites E2E Phase 1** (mode démo forcé par interception), **17 suites E2E Phase 3** et **16 suites E2E Phase 4** avec un **backend Firebase simulé** (`tests/mock_firebase_backend.js`) — aucun réseau Firebase dans les tests automatisés — et **16 tests des règles Firestore sur émulateur** (`tests/rules/`, projet factice local).",
),
(
"> - **Limite restante** : les règles `firestore.rules` n'ont **pas été testées sur l'émulateur Firestore** (Java et Firebase CLI ne sont pas installés dans l'environnement de développement actuel) et il n'existe pas de suite E2E automatisée contre le projet réel. La version **durcie Phase 4** (validation stricte des surcharges) a été republiée et validée par l'usage le 20/12/2026 ; le refus d'écriture **côté règles** pour un non-admin reste à couvrir par les tests émulateur en Phase 5.",
"> - **Limites restantes** : les tests de règles tournent sur l'**émulateur Firestore local** (projet factice `demo-marvel-archive`), pas sur le projet réel, et il n'existe pas de suite E2E automatisée contre le projet réel. La version **durcie Phase 4** a été republiée et validée par l'usage le 20/12/2026 ; le refus d'écriture côté règles pour un non-admin et la validation des documents sont couverts par `tests/rules/` (16/16).",
),
(
"> **État au 20/12/2026** : règles durcies republiées (§5), custom claim `admin: true` défini (§4), domaine Netlify autorisé. **Vérifications guidées confirmées par l'utilisateur** : items 1, 2, 3 (création partagée + visiteur), 5 (masquage/restauration), 7 (reset), 8 côté garde client, 9 (hors-ligne/reconnexion). **Restent à confirmer** (couverts en Phase 5 ou à tester à l'occasion) : items 4, 6, 10, 11, 12 et le refus d'écriture côté règles pour un non-admin. Checklist conservée pour refaire la validation sur un autre projet.",
"> **État au 20/12/2026 — checklist clôturée** : règles durcies republiées (§5), custom claim `admin: true` défini (§4), domaine Netlify autorisé. **Confirmés par l'utilisateur le 20/12/2026** : items 1, 2, 3 (création partagée + visiteur), 4 (modification de base vue visiteur), 5 (masquage/restauration), 6 (statut orphelin intact), 7 (reset), 8 (garde client), 9 (hors-ligne/reconnexion), 11 (limite > 420 Ko), 12 (écriture personnelle après règles durcies). **Couverts par l'émulateur** : refus d'écriture côté règles pour non-admin et validation des surcharges. **Couvert en simulé** : item 10, rejet au retour réseau avec rollback (suite 10b Phase 4). Checklist conservée pour refaire la validation sur un autre projet.",
),
(
"4. ⏳ Modifier une fiche de base (titre, résumé) : la modification est visible pour le visiteur, avec badge « Modifié » et métadonnées dans le tableau admin. *(non rapporté — à confirmer ou Phase 5)*",
"4. ✅ Modifier une fiche de base (titre, résumé) : la modification est visible pour le visiteur, avec badge « Modifié » et métadonnées dans le tableau admin. *(confirmé 20/12/2026)*",
),
(
"6. ⏳ Supprimer l'album ajouté : document retiré de Firestore ; **le statut personnel d'un lecteur qui l'avait marqué reste intact** (orphelin conservé) — vérifier `users/{uid}/personal` inchangé. *(non rapporté — à confirmer ou Phase 5)*",
"6. ✅ Supprimer l'album ajouté : document retiré de Firestore ; **le statut personnel d'un lecteur qui l'avait marqué reste intact** (orphelin conservé) — vérifier `users/{uid}/personal` inchangé. *(confirmé 20/12/2026)*",
),
(
"8. ✅ **Refus sans droit** : se connecter avec un second compte Google **sans claim** → `#/admin` affiche « Accès restreint » ; ⏳ toute tentative d'écriture directe via la console Firestore en tant que non-admin est refusée (règles) — à couvrir par l'émulateur en Phase 5. *(garde client confirmée 20/12/2026)*",
"8. ✅ **Refus sans droit** : se connecter avec un second compte Google **sans claim** → `#/admin` affiche « Accès restreint » *(garde client confirmée 20/12/2026)* ; toute tentative d'écriture directe via la console Firestore en tant que non-admin est refusée (règles) — **couvert par les tests émulateur** `tests/rules/` (anonyme, sans claim, `admin: false`).",
),
(
"10. ⏳ **Rejet au retour réseau** (optionnel, avancé) : hors-ligne, soumettre un ajout, puis retirer le claim `admin` depuis un script admin **avant** de rétablir le réseau → l'écriture est rejetée, toast « Droits administrateur requis », retour au catalogue serveur (rollback visible). *(non rapporté — couvert en simulé, Phase 5 en réel)*",
"10. ✅ **Rejet au retour réseau** (optionnel, avancé) : hors-ligne, soumettre un ajout, puis retirer le claim `admin` depuis un script admin **avant** de rétablir le réseau → l'écriture est rejetée, toast « Droits administrateur requis », retour au catalogue serveur (rollback visible). *(couvert en simulé — suite 10b Phase 4 — et refus serveur couvert par `tests/rules/` ; non rejoué manuellement en réel)*",
),
(
"11. ⏳ Vérifier les limites : tenter un ajout avec une image > 420 Ko → refus client, aucun document créé dans Firestore. *(non rapporté — à confirmer ou Phase 5)*",
"11. ✅ Vérifier les limites : tenter un ajout avec une image > 420 Ko → refus client, aucun document créé dans Firestore. *(confirmé 20/12/2026)*",
),
(
"12. ⏳ Reconfirmer la Phase 3 : modifier un statut personnel et se déconnecter/reconnecter (les règles durcies ne doivent rien casser). *(non rapporté — à confirmer ou Phase 5)*",
"12. ✅ Reconfirmer la Phase 3 : modifier un statut personnel et se déconnecter/reconnecter (les règles durcies ne doivent rien casser). *(confirmé 20/12/2026)*",
),
(
"- [x] **Compléter les points restants de la checklist §6 bis** non rapportés (modification de base visible visiteur, suppression d'ajout partagé avec statut orphelin, rejet au retour réseau, limites de taille, reconfirmation d'écriture personnelle) et le refus d'écriture côté règles — couverts en Phase 5 (émulateur) ou à tester à l'occasion.",
"- [x] **Compléter les points restants de la checklist §6 bis** : modification de base visible visiteur, statut orphelin intact, limite > 420 Ko, écriture personnelle après règles durcies — **confirmés par l'utilisateur le 20/12/2026** ; rejet au retour réseau couvert en simulé (suite 10b) ; refus d'écriture côté règles couvert par `tests/rules/`.",
),
(
"- [x] Tests des règles avec l'émulateur (`firebase-tools` + Java + `@firebase/rules-unit-testing`).",
"- [x] Tests des règles avec l'émulateur (`firebase-tools` + JRE portable + `@firebase/rules-unit-testing`) — `tests/rules/` 16/16, non-vacuité vérifiée par mutation ; `bash tests/rules/run.sh`.",
),
]
for old, new in reps:
    if old == new:
        continue
    assert old in s, old[:80]
    s = s.replace(old, new)
p.write_text(s, encoding='utf-8'); print('FIREBASE-SETUP OK')

# ---------- README.md ----------
p = Path('README.md')
s = p.read_text(encoding='utf-8')
reps = [
(
"> **Statut de la Phase 4 (administration partagée)**",
"> **Statut de la Phase 5 (tests des règles sur émulateur)** : **implémentée et validée** — suite `tests/rules/` exécutée contre l'émulateur Firestore local (projet factice `demo-marvel-archive`) : **16/16 tests verts** (lecture publique, écriture admin, validation stricte des surcharges, espace personnel, profil, préférences, refus par défaut) ; non-vacuité vérifiée par mutation temporaire des règles (3 tests de refus échouent quand `isAdmin()` est neutralisé). Les 4 vérifications réelles restantes de la checklist Phase 4 ont été **confirmées par l'utilisateur le 20/12/2026** (modification de base vue visiteur, statut orphelin intact, limite > 420 Ko, écriture personnelle après règles durcies) : la checklist `docs/FIREBASE-SETUP.md` §6 bis est clôturée. L'émulateur ne remplace pas le projet réel ; il n'existe pas d'E2E réel automatisé.\n\n> **Statut de la Phase 4 (administration partagée)**",
),
(
"| Phase 4 — administration partagée Firestore | ✅ Implémentée, testée en simulé (16/16 + 14 unitaires), **validée en réel** (20/12/2026) |",
"| Phase 4 — administration partagée Firestore | ✅ Implémentée, testée en simulé (16/16 + 14 unitaires), **validée en réel** (20/12/2026) |\n| Phase 5 — tests des règles Firestore sur émulateur | ✅ Suite `tests/rules/` (16/16, non-vacuité vérifiée) + checklist Phase 4 clôturée le 20/12/2026 |",
),
(
"| Règles Firestore (`firestore.rules`) | ✅ Version durcie Phase 4 **republiée sur le projet réel** (20/12/2026) ; tests émulateur à faire (Phase 5) |",
"| Règles Firestore (`firestore.rules`) | ✅ Version durcie republiée sur le projet réel (20/12/2026) et **couverte par la suite émulateur** `tests/rules/` (16/16) |",
),
(
"| Validation réelle manuelle Phase 4 (règles republiées, claim admin, création partagée visible visiteur, restauration, refus sans droit, hors-ligne, reset) | ✅ Confirmés par l'utilisateur le 20/12/2026 — 5 points de la checklist §6 bis ; le reste non rapporté est à confirmer ou couvert en Phase 5 |",
"| Validation réelle manuelle Phase 4 (checklist §6 bis : visiteur, modification, restauration, orphelin, reset, refus sans droit, hors-ligne, limite de taille, écriture personnelle) | ✅ Clôturée le 20/12/2026 (confirmée par l'utilisateur ; refus côté règles couvert par l'émulateur) |",
),
(
"- **Validation réelle manuelle, pas encore automatisée** : la Phase 3 a été validée en réel par l'utilisateur (Google, Firestore, règles publiées, migration, hors-ligne, multi-appareils, déconnexion, effacement). La Phase 4 a été **validée en réel manuellement** le 20/12/2026 : règles durcies republiées, custom claim `admin: true` posé via `set-admin.js`, domaine Netlify autorisé, puis 5 vérifications guidées confirmées par l'utilisateur (création partagée vue par un visiteur sans compte, masquage/restauration, refus sans droit, hors-ligne/reconnexion, reset par saisie de `RÉINITIALISER`). Restent à confirmer ou à couvrir en Phase 5 : modification de base visible visiteur, suppression d'ajout partagé avec statut orphelin, rejet au retour réseau (rollback), limites de taille, reconfirmation d'écriture personnelle après règles durcies. Aucune suite E2E automatisée ne tourne contre le projet réel, et les règles n'ont pas été testées sur l'émulateur Firestore.",
"- **Validation réelle manuelle, pas encore automatisée** : la Phase 3 a été validée en réel par l'utilisateur (Google, Firestore, règles publiées, migration, hors-ligne, multi-appareils, déconnexion, effacement). La Phase 4 a été **validée en réel le 20/12/2026 de bout en bout** : règles durcies republiées, custom claim `admin: true` posé via `set-admin.js`, domaine Netlify autorisé, checklist `docs/FIREBASE-SETUP.md` §6 bis clôturée (visiteur, modification, masquage/restauration, orphelin, reset, refus sans droit, hors-ligne, limite de taille, écriture personnelle). Les règles `firestore.rules` sont couvertes par la suite **émulateur** `tests/rules/` (16/16, projet factice local) ; il n'existe toujours pas de suite E2E automatisée contre le projet réel.",
),
(
"- **Hors périmètre Phase 4** : préférences UI synchronisées, Firebase Storage, tests sur émulateur Firebase (Phase 5).",
"- **Hors périmètre Phase 4** : préférences UI synchronisées, Firebase Storage (tests des règles livrés en Phase 5).",
),
(
"| **5** | Industrialisation : tests émulateur des règles, E2E réel, monitoring, éventuelles fonctions Cloud | ⏳ À définir |",
"| **5** | Industrialisation : tests émulateur des règles, clôture checklist Phase 4 | ✅ Tests des règles 16/16 sur émulateur ; checklist Phase 4 clôturée le 20/12/2026 (E2E réel et monitoring restent hors périmètre) |",
),
(
"- [`docs/FIREBASE-SETUP.md`](docs/FIREBASE-SETUP.md) — guide pas à pas pour configurer Firebase, déployer les règles, obtenir le claim admin et refaire la validation réelle.",
"- [`docs/FIREBASE-SETUP.md`](docs/FIREBASE-SETUP.md) — guide pas à pas pour configurer Firebase, déployer les règles, obtenir le claim admin et refaire la validation réelle.\n- [`tests/rules/README.md`](tests/rules/README.md) — tests des règles Firestore sur émulateur (prérequis, commande, couverture, limites).",
),
]
for old, new in reps:
    assert old in s, old[:80]
    s = s.replace(old, new)
p.write_text(s, encoding='utf-8'); print('README OK')

# ---------- docs/DATA-MODEL.md ----------
p = Path('docs/DATA-MODEL.md')
s = p.read_text(encoding='utf-8')
old = "Les points détaillés de la checklist (lecture visiteur, restauration, reset, refus sans droit, hors-ligne, limites) restent à confirmer."
new = "La checklist réelle §6 bis est clôturée (confirmée par l'utilisateur le 20/12/2026 ; refus côté règles couvert par l'émulateur)."
assert old in s; s = s.replace(old, new)
p.write_text(s, encoding='utf-8'); print('DATA-MODEL OK')

# ---------- spec Phase 5 ----------
p = Path('docs/superpowers/specs/2026-12-20-phase5-rules-emulator-design.md')
s = p.read_text(encoding='utf-8')
old = "**Statut** : design validé par l'utilisateur — spécification en attente de revue finale"
new = "**Statut** : **implémentée et validée le 20/12/2026** — suite `tests/rules/` 16/16 contre l'émulateur Firestore local (projet factice `demo-marvel-archive`, non-vacuité vérifiée par mutation temporaire des règles), 4 vérifications réelles restantes confirmées par l'utilisateur (modification de base vue visiteur, statut orphelin intact, limite > 420 Ko, écriture personnelle après règles durcies), checklist Phase 4 §6 bis clôturée. Limites : pas d'E2E réel automatisé, pas de monitoring ; guide des couvertures fourni après validation."
assert old in s; s = s.replace(old, new)
p.write_text(s, encoding='utf-8'); print('SPEC OK')
PY
```

- [x] **Step 4 : Cocher les cases de ce plan et commit**

Mettre `[x]` sur toutes les cases de `docs/superpowers/plans/2026-12-20-phase5-rules-emulator.md` (Tasks 1 à 8 effectuées), puis :

```bash
git add docs/FIREBASE-SETUP.md README.md docs/DATA-MODEL.md docs/superpowers/specs/2026-12-20-phase5-rules-emulator-design.md docs/superpowers/plans/2026-12-20-phase5-rules-emulator.md
git commit -m "Close Phase 4 checklist and record Phase 5 results"
```

---

## Task 9 : Validation finale, push et vérification Netlify

**Files:** aucun fichier de code (vérifications uniquement).

- [ ] **Step 1 : Relancer la suite des règles**

```bash
bash tests/rules/run.sh 2>&1 | tail -8
echo "exit=${PIPESTATUS[0]}"
```

Expected : `ℹ tests 16`, `ℹ pass 16`, `ℹ fail 0`, `exit=0`.

- [ ] **Step 2 : Non-régression complète**

```bash
node --test tests/unit_personal_merge.test.mjs tests/unit_phase4_admin_remote.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)"
python3 -u tests/e2e_phase1.py 2>&1 | tail -2
python3 -u tests/e2e_phase3.py 2>&1 | tail -2
python3 -u tests/e2e_phase4.py 2>&1 | tail -3
```

Expected : 25/25 unitaires ; Phase 1 `14/14` ; Phase 3 `17/17` ; Phase 4 `18/18` (si le serveur local ne tourne pas : le démarrer avec `nohup python3 -m http.server 4173 --bind 127.0.0.1 >/tmp/opencode/marvel_http.log 2>&1 &`).

- [ ] **Step 3 : Vérifier qu'aucun fichier applicatif n'a changé et que la syntaxe est intacte**

```bash
git diff --stat e651c31..HEAD -- assets/js service-worker.js index.html assets/data manifest.json
for f in $(find assets/js -name '*.js') service-worker.js; do node --check "$f" || echo "FAIL: $f"; done; echo SYNTAX_ALL_OK
git status --short
```

Expected : aucune ligne de `git diff --stat` (hors fichiers de test/docs/config) pour `assets/js`, `service-worker.js`, `index.html`, `assets/data`, `manifest.json` ; `SYNTAX_ALL_OK` ; `git status --short` propre (hors fichiers ignorés).

- [ ] **Step 4 : Push et vérification Netlify**

```bash
git push origin main 2>&1 | tail -2
sleep 20
curl -s -o /dev/null -w "index: %{http_code}\n" "https://marvel-archive-app.netlify.app/"
curl -s "https://marvel-archive-app.netlify.app/service-worker.js" | grep -o "CACHE_VERSION = '[^']*'"
curl -s "https://marvel-archive-app.netlify.app/assets/js/config/app.config.js" | grep -o "version: '[^']*'\|phase: [0-9]*"
```

Expected : push `main -> main` ; `index: 200` ; `CACHE_VERSION = 'v8'` ; `version: '0.4.0'`, `phase: 4` (aucun changement applicatif attendu).

- [ ] **Step 5 : Rapport final + guide des couvertures**

Résumer honnêtement : 16/16 tests émulateur, non-vacuité, 4 vérifications réelles confirmées, non-régression complète, limites restantes (pas d'E2E réel automatisé, pas de monitoring). Puis fournir le **guide pour ajouter les couvertures de tous les comics** (démarches concrètes, hors plan Phase 5) — demandé par l'utilisateur après la validation.

---

## Auto-revue du plan

- **Couverture de la spec** : §3 fichiers → Tasks 1–7 ; §4 outillage → Task 1 + `run.sh` Task 2 ; §5.1 → Task 2 ; §5.2/5.3 → Task 3 ; §5.4 → Task 4 ; §5.5–5.7 → Task 5 ; §5.8 → Task 2 ; §6 flux/erreurs → Task 2 (`run.sh`) ; §7 clôture réelle → Task 8 ; §8 validation → Tasks 6 et 9 ; §9 risques → README tests/rules + Task 9.
- **Placeholders** : aucun ; chaque code et chaque remplacement de doc est fourni.
- **Cohérence** : noms de helpers (`makeComic`, `makeOverride`, `makePersonal`, `dataUrlCover`, `seed`, `anon`, `user`, `admin`, `db`) identiques entre les tâches ; comptage cumulé 2 → 8 → 10 → 16 tests ; la variable `FIREBASE_RULES_PATH` utilisée en Task 2 est réutilisée en Task 6 ; `PORT`/`HOST` correspondent à `firebase.json`.
