import { FIREBASE_CONFIG } from '../config/firebase.config.js';

/**
 * Fournisseur Firebase — chargement du SDK et création du backend.
 *
 * Choix d'intégration (Phase 3) : aucun build, aucun npm. Le SDK Firebase
 * modulaire est importé dynamiquement depuis le CDN officiel gstatic avec une
 * version épinglée. Le service worker met ces modules en cache après le
 * premier chargement en ligne (voir service-worker.js).
 *
 * Un backend simulé peut être injecté par les tests via
 * `globalThis.__MARVEL_TEST_FIREBASE_BACKEND__` (fonction retournant un Backend).
 * Ce crochet est réservé aux tests et n'est jamais utilisé par l'application.
 */

export const FIREBASE_SDK_VERSION = '11.6.0';
export const FIREBASE_CDN_BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;

const REQUIRED_KEYS = ['apiKey', 'authDomain', 'projectId', 'appId'];

function isMissingValue(value) {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.includes('…')) return true;
  if (/^(VOTRE_|YOUR_|XXX)/i.test(trimmed)) return true;
  return false;
}

/**
 * Valide la configuration Web Firebase.
 * @returns {{ ok: boolean, missing: string[] }}
 */
export function validateFirebaseConfig(config = FIREBASE_CONFIG?.config) {
  const safe = config && typeof config === 'object' ? config : {};
  const missing = REQUIRED_KEYS.filter((key) => isMissingValue(safe[key]));
  return { ok: missing.length === 0, missing };
}

function mapRawUser(raw) {
  if (!raw) return null;
  return {
    uid: raw.uid,
    displayName: raw.displayName || '',
    email: raw.email || '',
    photoURL: raw.photoURL || null
  };
}

function toIsoDate(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value.toDate === 'function') {
    try {
      return value.toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (value instanceof Date) return value.toISOString();
  return null;
}

function fromFirestoreRecord(data) {
  const raw = data && typeof data === 'object' ? data : {};
  const record = {
    status: raw.status,
    owned_at: toIsoDate(raw.owned_at),
    read_at: toIsoDate(raw.read_at),
    updated_at: toIsoDate(raw.updated_at)
  };
  if (typeof raw.note === 'string' && raw.note.trim()) {
    record.note = raw.note.trim().slice(0, 1000);
  }
  return record;
}

function createRealBackend(sdk, config) {
  const { appMod, authMod, fsMod } = sdk;

  let app;
  try {
    app = appMod.getApps && appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(config);
  } catch {
    app = appMod.getApp();
  }

  const auth = authMod.getAuth(app);
  let db;
  try {
    db = fsMod.initializeFirestore(app, {
      localCache: fsMod.persistentLocalCache({
        tabManager: fsMod.persistentMultipleTabManager()
      })
    });
  } catch {
    db = fsMod.getFirestore(app);
  }

  const timestamp = (iso) => {
    if (!iso) return null;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return fsMod.Timestamp.fromDate(date);
  };

  function toFirestoreRecord(record) {
    const out = {
      status: record?.status || 'to_buy',
      owned_at: record?.status === 'to_buy' ? null : timestamp(record?.owned_at),
      read_at: record?.status === 'read' ? timestamp(record?.read_at) : null,
      updated_at: timestamp(record?.updated_at) || fsMod.Timestamp.now()
    };
    if (typeof record?.note === 'string' && record.note.trim()) {
      out.note = record.note.trim().slice(0, 1000);
    }
    return out;
  }

  function fromFirestoreOverride(id, data) {
    const raw = data && typeof data === 'object' ? data : {};
    return {
      id,
      kind: typeof raw.kind === 'string' ? raw.kind : '',
      comic: raw.comic && typeof raw.comic === 'object' ? raw.comic : null,
      updated_at: toIsoDate(raw.updated_at),
      updated_by: typeof raw.updated_by === 'string' ? raw.updated_by : '',
      updated_by_name: typeof raw.updated_by_name === 'string' ? raw.updated_by_name : ''
    };
  }

  function toFirestoreOverride(doc) {
    const safe = doc && typeof doc === 'object' ? doc : {};
    return {
      id: safe.id,
      kind: safe.kind,
      comic: safe.comic ? JSON.parse(JSON.stringify(safe.comic)) : null,
      updated_at: timestamp(safe.updated_at) || fsMod.Timestamp.now(),
      updated_by: safe.updated_by,
      updated_by_name: safe.updated_by_name
    };
  }

  return {
    async init() {
      return true;
    },

    onAuthChange(callback) {
      return authMod.onAuthStateChanged(auth, (fbUser) => {
        callback(mapRawUser(fbUser));
      });
    },

    async getRedirectResult() {
      const result = await authMod.getRedirectResult(auth);
      return mapRawUser(result?.user || null);
    },

    async signInWithGoogle() {
      const provider = new authMod.GoogleAuthProvider();
      const credential = await authMod.signInWithPopup(auth, provider);
      return mapRawUser(credential?.user || auth.currentUser || null);
    },

    async signInWithRedirect() {
      const provider = new authMod.GoogleAuthProvider();
      await authMod.signInWithRedirect(auth, provider);
    },

    async signOut() {
      await authMod.signOut(auth);
    },

    async isAdmin() {
      try {
        const current = auth.currentUser;
        if (!current) return false;
        const token = await authMod.getIdTokenResult(current, true);
        return token?.claims?.admin === true;
      } catch {
        return false;
      }
    },

    async ensureProfile(user) {
      const ref = fsMod.doc(db, 'users', user.uid);
      let existing = null;
      try {
        const snap = await fsMod.getDoc(ref);
        if (snap.exists()) existing = snap.data();
      } catch {
        existing = null;
      }
      const now = fsMod.Timestamp.now();
      await fsMod.setDoc(ref, {
        displayName: user.displayName || 'Lecteur',
        email: user.email || '',
        createdAt: existing?.createdAt || now,
        updatedAt: now
      });
    },

    subscribePersonal(uid, { onData, onError } = {}) {
      const colRef = fsMod.collection(db, 'users', uid, 'personal');
      return fsMod.onSnapshot(
        colRef,
        { includeMetadataChanges: true },
        (snapshot) => {
          const records = {};
          snapshot.forEach((docSnap) => {
            records[docSnap.id] = fromFirestoreRecord(docSnap.data());
          });
          if (typeof onData === 'function') {
            onData({
              records,
              fromCache: Boolean(snapshot.metadata?.fromCache),
              hasPendingWrites: Boolean(snapshot.metadata?.hasPendingWrites)
            });
          }
        },
        (error) => {
          if (typeof onError === 'function') onError(error);
        }
      );
    },

    async setPersonal(uid, comicId, record) {
      const ref = fsMod.doc(db, 'users', uid, 'personal', comicId);
      await fsMod.setDoc(ref, toFirestoreRecord(record));
    },

    async deletePersonal(uid, comicId) {
      const ref = fsMod.doc(db, 'users', uid, 'personal', comicId);
      await fsMod.deleteDoc(ref);
    },

    async deleteAllPersonal(uid, comicIds = []) {
      const ids = [...new Set((comicIds || []).filter(Boolean))];
      if (!ids.length) return;
      const chunkSize = 450;
      for (let i = 0; i < ids.length; i += chunkSize) {
        const batch = fsMod.writeBatch(db);
        for (const comicId of ids.slice(i, i + chunkSize)) {
          batch.delete(fsMod.doc(db, 'users', uid, 'personal', comicId));
        }
        // eslint-disable-next-line no-await-in-loop
        await batch.commit();
      }
    },

    /* --- Administration partagée : surcharges du catalogue ---------------- */

    subscribeCatalogOverrides({ onData, onError } = {}) {
      const colRef = fsMod.collection(db, 'catalog_overrides');
      return fsMod.onSnapshot(
        colRef,
        { includeMetadataChanges: true },
        (snapshot) => {
          const docs = {};
          snapshot.forEach((docSnap) => {
            docs[docSnap.id] = fromFirestoreOverride(docSnap.id, docSnap.data());
          });
          if (typeof onData === 'function') {
            onData({
              docs,
              fromCache: Boolean(snapshot.metadata?.fromCache),
              hasPendingWrites: Boolean(snapshot.metadata?.hasPendingWrites)
            });
          }
        },
        (error) => {
          if (typeof onError === 'function') onError(error);
        }
      );
    },

    async setCatalogOverride(comicId, doc) {
      const ref = fsMod.doc(db, 'catalog_overrides', comicId);
      await fsMod.setDoc(ref, toFirestoreOverride(doc));
    },

    async deleteCatalogOverride(comicId) {
      const ref = fsMod.doc(db, 'catalog_overrides', comicId);
      await fsMod.deleteDoc(ref);
    },

    async deleteCatalogOverrides(comicIds = []) {
      const ids = [...new Set((comicIds || []).filter(Boolean))];
      if (!ids.length) return;
      const chunkSize = 450;
      for (let i = 0; i < ids.length; i += chunkSize) {
        const batch = fsMod.writeBatch(db);
        for (const comicId of ids.slice(i, i + chunkSize)) {
          batch.delete(fsMod.doc(db, 'catalog_overrides', comicId));
        }
        // eslint-disable-next-line no-await-in-loop
        await batch.commit();
      }
    }
  };
}

/** Charge les modules Firebase depuis gstatic (imports dynamiques natifs). */
export async function loadFirebaseSdk() {
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${FIREBASE_CDN_BASE}/firebase-app.js`),
    import(`${FIREBASE_CDN_BASE}/firebase-auth.js`),
    import(`${FIREBASE_CDN_BASE}/firebase-firestore.js`)
  ]);
  return { appMod, authMod, fsMod };
}

/**
 * Crée le backend Firebase (ou le backend simulé de test).
 * @returns {Promise<object>}
 */
export async function createFirebaseBackend() {
  const testFactory = globalThis.__MARVEL_TEST_FIREBASE_BACKEND__;
  if (typeof testFactory === 'function') {
    return await testFactory();
  }
  const sdk = await loadFirebaseSdk();
  return createRealBackend(sdk, FIREBASE_CONFIG.config);
}
