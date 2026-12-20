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
