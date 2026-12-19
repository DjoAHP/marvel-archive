import test from 'node:test';
import assert from 'node:assert/strict';

import { mergePersonal } from '../assets/js/data/personal.merge.js';
import { deriveConnectedSync, getSyncState } from '../assets/js/services/sync.service.js';
import { FIREBASE_CONFIG } from '../assets/js/config/app.config.js';

const T1 = '2026-01-10T10:00:00.000Z';
const T2 = '2026-02-10T10:00:00.000Z';

function rec(status, updated_at, extra = {}) {
  return {
    status,
    owned_at: status === 'to_buy' ? null : '2026-01-01T00:00:00.000Z',
    read_at: status === 'read' ? '2026-01-02T00:00:00.000Z' : null,
    updated_at,
    ...extra
  };
}

/* -------------------------------------------------------------------------- */
/* États de synchronisation                                                    */
/* -------------------------------------------------------------------------- */

test('sync : états de base honnêtes', () => {
  assert.equal(getSyncState('local').label, 'Stockage local');
  assert.equal(getSyncState('synced').label, 'Synchronisé');
  assert.equal(getSyncState('synced').mode, 'synced');
  assert.equal(getSyncState('guest').label, 'Mode invité');
  assert.equal(getSyncState('config-error').label, 'Configuration Firebase incomplète');
  assert.equal(getSyncState('initializing').label, 'Connexion au service…');
  assert.equal(getSyncState('sdk-unavailable').label, 'Synchronisation indisponible');
  assert.equal(getSyncState('syncing').label, 'Synchronisation…');
  assert.equal(getSyncState('offline').label, 'Hors ligne — en attente');
});

test('sync : mode par défaut honnête selon l’état de Firebase', () => {
  // Firebase désactivé → « local » ; activé → « initializing » en attente de session.
  assert.equal(getSyncState().mode, FIREBASE_CONFIG.enabled ? 'initializing' : 'local');
});

test('sync : dérivation connectée selon le réseau et les métadonnées', () => {
  assert.equal(
    deriveConnectedSync({ online: false, fromCache: false, hasPendingWrites: true }).mode,
    'offline'
  );
  assert.equal(deriveConnectedSync({ online: true, fromCache: true }).mode, 'syncing');
  assert.equal(
    deriveConnectedSync({ online: true, fromCache: false, hasPendingWrites: true }).mode,
    'syncing'
  );
  assert.equal(
    deriveConnectedSync({ online: true, fromCache: false, hasPendingWrites: false }).mode,
    'synced'
  );
  const errored = deriveConnectedSync({ online: true, error: new Error('boom') });
  assert.equal(errored.mode, 'error');
  assert.match(errored.detail, /boom/);
  assert.equal(deriveConnectedSync({ error: new Error('boom'), online: false }).mode, 'error');
});

/* -------------------------------------------------------------------------- */
/* Fusion invité → cloud                                                       */
/* -------------------------------------------------------------------------- */

test('fusion : cloud vide + local plein → tout est envoyé', () => {
  const local = {
    a: rec('read', T1),
    b: rec('owned', T1),
    c: rec('to_buy', T1)
  };
  const out = mergePersonal(local, {});
  assert.deepEqual(Object.keys(out.merged).sort(), ['a', 'b', 'c']);
  assert.deepEqual(Object.keys(out.toUpload).sort(), ['a', 'b', 'c']);
  assert.equal(out.stats.localOnly, 3);
  assert.equal(out.stats.cloudOnly, 0);
  assert.equal(out.stats.conflictsLocalWins, 0);
  assert.equal(out.stats.conflictsCloudWins, 0);
});

test('fusion : local vide + cloud plein → rien à envoyer', () => {
  const cloud = { a: rec('read', T1), b: rec('owned', T1) };
  const out = mergePersonal({}, cloud);
  assert.deepEqual(Object.keys(out.merged).sort(), ['a', 'b']);
  assert.deepEqual(out.toUpload, {});
  assert.equal(out.stats.cloudOnly, 2);
  assert.equal(out.stats.localOnly, 0);
});

test('fusion : conflit, le local plus récent gagne et est envoyé', () => {
  const local = { a: rec('read', T2) };
  const cloud = { a: rec('owned', T1) };
  const out = mergePersonal(local, cloud);
  assert.equal(out.merged.a.status, 'read');
  assert.equal(out.merged.a.updated_at, T2);
  assert.deepEqual(Object.keys(out.toUpload), ['a']);
  assert.equal(out.toUpload.a.status, 'read');
  assert.equal(out.stats.conflictsLocalWins, 1);
  assert.equal(out.stats.conflictsCloudWins, 0);
});

test('fusion : conflit, le cloud plus récent gagne sans envoi', () => {
  const local = { a: rec('owned', T1) };
  const cloud = { a: rec('read', T2) };
  const out = mergePersonal(local, cloud);
  assert.equal(out.merged.a.status, 'read');
  assert.equal(out.merged.a.updated_at, T2);
  assert.deepEqual(out.toUpload, {});
  assert.equal(out.stats.conflictsCloudWins, 1);
  assert.equal(out.stats.conflictsLocalWins, 0);
});

test('fusion : égalité de updated_at → le cloud est conservé', () => {
  const local = { a: rec('owned', T1) };
  const cloud = { a: rec('read', T1) };
  const out = mergePersonal(local, cloud);
  assert.equal(out.merged.a.status, 'read');
  assert.deepEqual(out.toUpload, {});
  assert.equal(out.stats.conflictsCloudWins, 1);
  assert.equal(out.stats.conflictsLocalWins, 0);
});

test('fusion : albums présents d’un seul côté des deux côtés', () => {
  const local = { localOnly: rec('owned', T1), newer: rec('read', T2), older: rec('owned', T1) };
  const cloud = {
    cloudOnly: rec('read', T1),
    newer: rec('owned', T1),
    older: rec('read', T2)
  };
  const out = mergePersonal(local, cloud);
  assert.deepEqual(Object.keys(out.merged).sort(), ['cloudOnly', 'localOnly', 'newer', 'older']);
  assert.deepEqual(Object.keys(out.toUpload).sort(), ['localOnly', 'newer']);
  assert.equal(out.merged.cloudOnly.status, 'read');
  assert.equal(out.merged.localOnly.status, 'owned');
  assert.equal(out.merged.newer.status, 'read');
  assert.equal(out.merged.older.status, 'read');
  assert.equal(out.stats.localOnly, 1);
  assert.equal(out.stats.cloudOnly, 1);
  assert.equal(out.stats.conflictsLocalWins, 1);
  assert.equal(out.stats.conflictsCloudWins, 1);
});

test('fusion : nettoyage des enregistrements (note, dates, statut inconnu)', () => {
  const longNote = 'x'.repeat(1200);
  const local = {
    noted: rec('owned', T1, { note: `  ${longNote}  ` }),
    blankNote: rec('owned', T1, { note: '   ' }),
    readNoDate: { status: 'read', owned_at: T1, read_at: null, updated_at: T1 },
    toBuyWithDates: { status: 'to_buy', owned_at: T1, read_at: T2, updated_at: T1 },
    unknown: { status: 'nope', owned_at: T1, read_at: null, updated_at: T1 },
    ownedWithReadAt: { status: 'owned', owned_at: T1, read_at: T2, updated_at: T1 }
  };
  const out = mergePersonal(local, {});
  assert.equal(out.merged.noted.note.length, 1000);
  assert.ok(!('note' in out.merged.blankNote));
  assert.ok(typeof out.merged.readNoDate.read_at === 'string');
  assert.equal(out.merged.toBuyWithDates.owned_at, null);
  assert.equal(out.merged.toBuyWithDates.read_at, null);
  assert.equal(out.merged.unknown.status, 'to_buy');
  assert.equal(out.merged.ownedWithReadAt.read_at, null);
  // toUpload contient les versions nettoyées
  assert.equal(out.toUpload.noted.note.length, 1000);
  assert.equal(out.toUpload.unknown.status, 'to_buy');
});

test('fusion : entrées nulles/undefined tolérées', () => {
  const out = mergePersonal(null, undefined);
  assert.deepEqual(out.merged, {});
  assert.deepEqual(out.toUpload, {});
  assert.deepEqual(out.stats, {
    localOnly: 0,
    cloudOnly: 0,
    conflictsLocalWins: 0,
    conflictsCloudWins: 0
  });
});
