import test from 'node:test';
import assert from 'node:assert/strict';

import {
  OVERRIDE_KINDS,
  MAX_OVERRIDE_DOCUMENT_BYTES,
  emptyOverrides,
  normalizeOverrideDocs,
  buildOverrideDocument,
  estimateOverrideBytes,
  deriveCatalogSync,
  translateCatalogError
} from '../assets/js/data/admin.remote.js';

const USER = { uid: 'admin-uid-1', displayName: 'Alex Admin', email: 'alex@example.test' };
const T1 = '2026-01-10T10:00:00.000Z';
const T2 = '2026-02-10T10:00:00.000Z';

function comic(id, extra = {}) {
  return { id, title_fr: `Titre ${id}`, categories: ['hickman'], data_status: 'demo', ...extra };
}

function doc(id, kind, extra = {}) {
  return {
    id,
    kind,
    comic: kind === 'deleted' ? null : comic(id),
    updated_at: T1,
    updated_by: USER.uid,
    updated_by_name: USER.displayName,
    ...extra
  };
}

/* -------------------------------------------------------------------------- */
/* Normalisation des documents Firestore                                       */
/* -------------------------------------------------------------------------- */

test('normalisation : entrée vide ou invalide → surcharges vides', () => {
  for (const input of [undefined, null, {}, [], 'x']) {
    const out = normalizeOverrideDocs(input);
    assert.deepEqual(out.overrides, { created: {}, updated: {}, deleted: [] });
    assert.deepEqual(out.meta, {});
  }
  assert.deepEqual(emptyOverrides(), { created: {}, updated: {}, deleted: [] });
});

test('normalisation : created, updated et deleted avec métadonnées', () => {
  const docs = {
    'new-one': doc('new-one', 'created', { updated_at: T1 }),
    'base-one': doc('base-one', 'updated', { updated_at: T2 }),
    'base-two': doc('base-two', 'deleted')
  };
  const out = normalizeOverrideDocs(docs);
  assert.deepEqual(Object.keys(out.overrides.created), ['new-one']);
  assert.equal(out.overrides.created['new-one'].title_fr, 'Titre new-one');
  assert.deepEqual(Object.keys(out.overrides.updated), ['base-one']);
  assert.equal(out.overrides.updated['base-one'].id, 'base-one');
  assert.deepEqual(out.overrides.deleted, ['base-two']);
  assert.deepEqual(out.meta['base-one'], {
    kind: 'updated',
    updated_at: T2,
    updated_by: USER.uid,
    updated_by_name: USER.displayName
  });
  assert.equal(out.meta['new-one'].kind, 'created');
  assert.equal(out.meta['base-two'].kind, 'deleted');
});

test('normalisation : deleted dédupliqué et trié', () => {
  const docs = {
    zeta: doc('zeta', 'deleted'),
    alpha: doc('alpha', 'deleted'),
    mid: doc('mid', 'deleted')
  };
  const out = normalizeOverrideDocs(docs);
  assert.deepEqual(out.overrides.deleted, ['alpha', 'mid', 'zeta']);
  assert.deepEqual(Object.keys(out.meta).sort(), ['alpha', 'mid', 'zeta']);
});

test('normalisation : documents invalides ignorés sans casser les autres', () => {
  const valid = doc('good', 'updated');
  const docs = {
    invalidKind: doc('invalidKind', 'archived'),
    missingComic: doc('missingComic', 'created', { comic: null }),
    movedComic: doc('movedComic', 'created', { comic: comic('other') }),
    notObject: 'nope',
    good: valid
  };
  const out = normalizeOverrideDocs(docs);
  assert.deepEqual(Object.keys(out.overrides.updated), ['good']);
  assert.deepEqual(Object.keys(out.overrides.created), []);
  assert.deepEqual(out.overrides.deleted, []);
  assert.deepEqual(Object.keys(out.meta), ['good']);
});

test('normalisation : aucun partage de référence avec les documents source', () => {
  const source = doc('shared', 'created');
  const out = normalizeOverrideDocs({ shared: source });
  out.overrides.created.shared.title_fr = 'Modifié localement';
  out.meta.shared.updated_by_name = 'Autre';
  assert.equal(source.comic.title_fr, 'Titre shared');
  assert.equal(source.updated_by_name, USER.displayName);
});

/* -------------------------------------------------------------------------- */
/* Construction du document à écrire                                           */
/* -------------------------------------------------------------------------- */

test('construction : created / updated copient la fiche et renseignent les métadonnées', () => {
  for (const kind of ['created', 'updated']) {
    const source = comic('album-x');
    const out = buildOverrideDocument({ comicId: 'album-x', kind, comic: source, user: USER, now: T2 });
    assert.deepEqual(OVERRIDE_KINDS, ['created', 'updated', 'deleted']);
    assert.equal(out.id, 'album-x');
    assert.equal(out.kind, kind);
    assert.equal(out.updated_at, T2);
    assert.equal(out.updated_by, USER.uid);
    assert.equal(out.updated_by_name, USER.displayName);
    assert.deepEqual(out.comic, source);
    assert.notEqual(out.comic, source);
  }
});

test('construction : deleted force comic à null même si fourni', () => {
  const out = buildOverrideDocument({
    comicId: 'album-x',
    kind: 'deleted',
    comic: comic('album-x'),
    user: USER,
    now: T1
  });
  assert.equal(out.kind, 'deleted');
  assert.equal(out.comic, null);
  assert.equal(out.id, 'album-x');
});

test('construction : nom tronqué à 80, repli email puis Administrateur', () => {
  const long = buildOverrideDocument({
    comicId: 'album-x',
    kind: 'deleted',
    user: { uid: 'u1', displayName: 'X'.repeat(120) },
    now: T1
  });
  assert.equal(long.updated_by_name.length, 80);

  const email = buildOverrideDocument({
    comicId: 'album-x',
    kind: 'deleted',
    user: { uid: 'u1', email: 'admin@example.test' },
    now: T1
  });
  assert.equal(email.updated_by_name, 'admin@example.test');

  const fallback = buildOverrideDocument({
    comicId: 'album-x',
    kind: 'deleted',
    user: { uid: 'u1', displayName: '   ' },
    now: T1
  });
  assert.equal(fallback.updated_by_name, 'Administrateur');
});

test('construction : date ISO par défaut', () => {
  const out = buildOverrideDocument({ comicId: 'album-x', kind: 'deleted', user: USER });
  assert.ok(out.updated_at);
  assert.equal(Number.isNaN(Date.parse(out.updated_at)), false);
});

test('construction : refus des cas invalides', () => {
  assert.throws(() => buildOverrideDocument({ comicId: 'a', kind: 'archived', comic: comic('a'), user: USER }));
  assert.throws(() => buildOverrideDocument({ comicId: 'a', kind: 'created', comic: null, user: USER }));
  assert.throws(() => buildOverrideDocument({ comicId: 'a', kind: 'updated', comic: comic('b'), user: USER }));
  assert.throws(() => buildOverrideDocument({ comicId: 'a', kind: 'created', comic: comic('b'), user: USER }));
  assert.throws(() => buildOverrideDocument({ comicId: 'a', kind: 'deleted', user: { displayName: 'Sans UID' } }));
  assert.throws(() => buildOverrideDocument({ comicId: '', kind: 'deleted', user: USER }));
});

/* -------------------------------------------------------------------------- */
/* Estimation de taille                                                        */
/* -------------------------------------------------------------------------- */

test('taille : croît avec le contenu et utilise les octets UTF-8', () => {
  const small = buildOverrideDocument({ comicId: 'a', kind: 'deleted', user: USER, now: T1 });
  const big = buildOverrideDocument({
    comicId: 'a',
    kind: 'updated',
    comic: comic('a', { summary: 'é'.repeat(50000) }),
    user: USER,
    now: T1
  });
  const smallBytes = estimateOverrideBytes(small);
  const bigBytes = estimateOverrideBytes(big);
  assert.ok(smallBytes > 0 && smallBytes < MAX_OVERRIDE_DOCUMENT_BYTES);
  assert.ok(bigBytes > smallBytes);
  assert.ok(bigBytes >= 100000);
});

test('taille : un document au-delà de 900 Kio est détecté', () => {
  const huge = buildOverrideDocument({
    comicId: 'a',
    kind: 'updated',
    comic: comic('a', { cover: `data:image/jpeg;base64,${'A'.repeat(920 * 1024)}` }),
    user: USER,
    now: T1
  });
  assert.ok(estimateOverrideBytes(huge) > MAX_OVERRIDE_DOCUMENT_BYTES);
  assert.equal(MAX_OVERRIDE_DOCUMENT_BYTES, 900 * 1024);
});

/* -------------------------------------------------------------------------- */
/* Dérivation de l'état de synchronisation du catalogue partagé               */
/* -------------------------------------------------------------------------- */

test('catalogSync : priorité erreur > hors-ligne > pending > cache > synced', () => {
  const error = new Error('boom');
  error.code = 'permission-denied';

  const errored = deriveCatalogSync({
    online: false,
    fromCache: true,
    hasPendingWrites: true,
    error,
    hasSnapshot: true
  });
  assert.equal(errored.status, 'error');
  assert.equal(errored.label, 'Surcharges partagées inaccessibles');
  assert.match(errored.detail, /Droits administrateur requis/);

  const offlineCached = deriveCatalogSync({ online: false, hasPendingWrites: true, hasSnapshot: true });
  assert.equal(offlineCached.status, 'offline');
  assert.equal(offlineCached.label, 'Hors ligne — surcharges en cache');

  const offlineBase = deriveCatalogSync({ online: false, hasSnapshot: false });
  assert.equal(offlineBase.status, 'offline');
  assert.equal(offlineBase.label, 'Hors ligne — catalogue de base affiché');

  const pending = deriveCatalogSync({ online: true, hasPendingWrites: true, hasSnapshot: true });
  assert.equal(pending.status, 'syncing');
  assert.equal(pending.label, 'En attente de confirmation…');

  const warming = deriveCatalogSync({ online: true, fromCache: true, hasSnapshot: true });
  assert.equal(warming.status, 'syncing');
  assert.equal(warming.label, 'Chargement des surcharges…');

  const synced = deriveCatalogSync({ online: true, hasSnapshot: true });
  assert.equal(synced.status, 'synced');
  assert.equal(synced.label, 'Surcharges synchronisées');
});

/* -------------------------------------------------------------------------- */
/* Traduction des erreurs Firestore                                            */
/* -------------------------------------------------------------------------- */

test('erreurs : traduction française explicite par code', () => {
  const cases = {
    'permission-denied': /Droits administrateur requis/,
    unavailable: /momentanément injoignable/,
    'deadline-exceeded': /momentanément injoignable/,
    'invalid-argument': /règles de validation Firestore/,
    'resource-exhausted': /Limite de taille/,
    unauthenticated: /Session Firebase absente ou expirée/
  };
  for (const [code, regex] of Object.entries(cases)) {
    const error = new Error('brut');
    error.code = code;
    const message = translateCatalogError(error);
    assert.equal(typeof message, 'string');
    assert.match(message, regex, `code ${code}: ${message}`);
  }
  assert.match(translateCatalogError({ code: 'unknown-code' }), /unknown-code/);
  assert.match(translateCatalogError(null), /erreur inconnue/);
});
