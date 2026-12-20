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
    await assertFails(setDoc(doc(db(ctx), 'autres', 'documents', 'x', 'y'), { a: 1 }));
    await assertFails(getDoc(doc(db(ctx), 'autres', 'documents', 'x', 'y')));
  }
});

// --- 5.2 Écriture non autorisée ---------------------------------------------

test('catalog_overrides : écriture anonyme refusée', async () => {
  const ref = doc(db(anon()), 'catalog_overrides', 'album-test');
  await assertFails(setDoc(ref, makeOverride('album-test')));
});

test('catalog_overrides : écriture non-admin refusée (création, modification, suppression)', async () => {
  const ctx = user('alice');
  await assertFails(setDoc(doc(db(ctx), 'catalog_overrides', 'album-test'), makeOverride('album-test')));
  await seed(['catalog_overrides', 'album-test'], makeOverride('album-test'));
  await assertFails(setDoc(doc(db(ctx), 'catalog_overrides', 'album-test'), makeOverride('album-test', 'updated')));
  await assertFails(deleteDoc(doc(db(ctx), 'catalog_overrides', 'album-test')));
});

test('catalog_overrides : claim admin: false insuffisant', async () => {
  const ctx = user('alice', { admin: false });
  await assertFails(setDoc(doc(db(ctx), 'catalog_overrides', 'album-test'), makeOverride('album-test')));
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
