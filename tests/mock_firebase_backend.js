/*
 * MARVEL ARCHIVE — Backend Firebase simulé pour les tests E2E Phase 3.
 *
 * Script classique injecté via `page.add_init_script` (AVANT les modules de
 * l'application). Il expose :
 *   - `window.__MARVEL_TEST_FIREBASE_BACKEND__` : fabrique lue par
 *     `assets/js/services/firebase.provider.js` (aucun accès réseau gstatic).
 *   - `window.__MARVEL_MOCK__` : contrôles de test (flags, push distant, lecture).
 *
 * Persistance : localStorage, préfixe `mock_fb:` (survit aux rechargements
 * dans un même contexte navigateur) :
 *   mock_fb:auth                → utilisateur connecté simulé (ou absent)
 *   mock_fb:profiles:<uid>      → profil technique { displayName, email, createdAt, updatedAt }
 *   mock_fb:personal:<uid>      → enregistrements serveur { [comicId]: record ISO }
 *   mock_fb:outbox:<uid>        → écritures hors-ligne en attente de flush
 *   mock_fb:flags               → flags de simulation
 *   mock_fb:admins              → liste d'uids disposant du custom claim admin
 *
 * Sémantique simulée (honnête) :
 *   - écriture en ligne  : snapshot pending (hasPendingWrites:true) puis, après
 *     delayMs, snapshot serveur (fromCache:false, hasPendingWrites:false) ;
 *   - écriture hors-ligne: outbox + snapshot (fromCache:true, hasPendingWrites:true),
 *     flush au retour de `online` : snapshot pending puis snapshot serveur ;
 *   - erreur d'écriture  : rejet AVANT tout snapshot (état serveur inchangé) ;
 *   - `getRedirectResult` consomme le flag `redirectPending` (simule le retour
 *     de la redirection Google).
 */
(function () {
  'use strict';

  const AUTH_KEY = 'mock_fb:auth';
  const FLAGS_KEY = 'mock_fb:flags';
  const ADMINS_KEY = 'mock_fb:admins';
  const profileKey = (uid) => `mock_fb:profiles:${uid}`;
  const personalKey = (uid) => `mock_fb:personal:${uid}`;
  const outboxKey = (uid) => `mock_fb:outbox:${uid}`;
  const OVERRIDES_KEY = 'mock_fb:overrides';
  const CATALOG_OUTBOX_KEY = 'mock_fb:catalogOutbox';

  const DEFAULT_GOOGLE_USER = {
    uid: 'google-uid-1',
    displayName: 'Alex Lecteur',
    email: 'alex@example.test',
    photoURL: null
  };

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  function writeJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  function removeKey(key) {
    localStorage.removeItem(key);
  }
  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }
  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
  }

  /* ---------------------------------------------------------------------- */
  /* Flags de simulation                                                     */
  /* ---------------------------------------------------------------------- */

  function defaultFlags() {
    return {
      sdkFail: false,
      delayMs: 160,
      popupMode: 'normal', // normal | blocked | closed | unauthorized-domain
      redirectPending: false,
      failNextWrite: false,
      failWriteId: null,
      failDelete: false,
      // Administration partagée (catalog_overrides)
      catalogReadDenied: false,
      failNextCatalogWrite: false,
      failNextCatalogDelete: false,
      failCatalogResetAfter: null
    };
  }
  function getFlags() {
    return { ...defaultFlags(), ...readJson(FLAGS_KEY, {}) };
  }
  function setFlags(patch) {
    writeJson(FLAGS_KEY, { ...getFlags(), ...patch });
  }

  /* ---------------------------------------------------------------------- */
  /* Stockage simulé                                                         */
  /* ---------------------------------------------------------------------- */

  const storedPersonal = (uid) => readJson(personalKey(uid), {});
  const getOutbox = (uid) => readJson(outboxKey(uid), {});
  function effectiveRecords(uid) {
    return { ...storedPersonal(uid), ...getOutbox(uid) };
  }
  function pendingCount(uid) {
    const box = getOutbox(uid);
    return box && typeof box === 'object' ? Object.keys(box).length : 0;
  }

  /* --- Administration partagée : surcharges du catalogue ---------------- */

  function storedOverrides() {
    const value = readJson(OVERRIDES_KEY, {});
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }
  function getCatalogOutbox() {
    const value = readJson(CATALOG_OUTBOX_KEY, {});
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }
  function effectiveOverrides() {
    const merged = clone(storedOverrides());
    for (const [comicId, entry] of Object.entries(getCatalogOutbox())) {
      if (!entry) continue;
      if (entry.op === 'delete') delete merged[comicId];
      else if (entry.op === 'set' && entry.doc) merged[comicId] = clone({ ...entry.doc, id: comicId });
    }
    return merged;
  }
  function catalogPendingCount() {
    return Object.keys(getCatalogOutbox()).length;
  }
  function currentRawAuth() {
    return readJson(AUTH_KEY, null);
  }
  function isCurrentAdmin() {
    const user = currentRawAuth();
    if (!user || !user.uid) return false;
    const admins = readJson(ADMINS_KEY, []);
    return Array.isArray(admins) && admins.includes(user.uid);
  }
  function catalogError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }
  function requireCatalogAdmin() {
    if (!isCurrentAdmin()) {
      throw catalogError('permission-denied', 'Droits administrateur requis (custom claim admin) — refus simulé.');
    }
  }

  /* ---------------------------------------------------------------------- */
  /* État en mémoire (par chargement de page)                                */
  /* ---------------------------------------------------------------------- */

  let authCb = null;
  /** @type {Map<string, Set<{ onData?: Function, onError?: Function }>>} */
  const subscribers = new Map();
  /** @type {Array<{ uid: string, resolve: Function }>} */
  const pendingOutboxResolvers = [];
  const flushingUids = new Set();
  /** Abonnés publics aux surcharges catalogue + promesses d'écriture hors-ligne. */
  const catalogSubscribers = new Set();
  const catalogPendingResolvers = [];
  let flushingCatalog = false;

  function emitTo(uid, sub, snapshot) {
    try {
      if (typeof sub.onData === 'function') sub.onData(snapshot);
    } catch (error) {
      console.warn('[mock-fb] Erreur dans onData', error);
    }
  }

  function emitPersonal(uid, { fromCache = false, hasPendingWrites = false } = {}) {
    const subs = subscribers.get(uid);
    if (!subs || !subs.size) return;
    for (const sub of [...subs]) {
      const snapshot = {
        records: clone(effectiveRecords(uid)),
        fromCache: Boolean(fromCache),
        hasPendingWrites: Boolean(hasPendingWrites)
      };
      emitTo(uid, sub, snapshot);
    }
  }

  function resolvePendingFor(uid) {
    for (let i = pendingOutboxResolvers.length - 1; i >= 0; i -= 1) {
      const entry = pendingOutboxResolvers[i];
      if (entry.uid === uid) {
        pendingOutboxResolvers.splice(i, 1);
        entry.resolve();
      }
    }
  }

  /** Vide l'outbox d'un uid (retour réseau) : pending → serveur. */
  function flushUid(uid) {
    if (navigator.onLine === false) return;
    if (flushingUids.has(uid)) return;
    const box = getOutbox(uid);
    if (!Object.keys(box).length) {
      resolvePendingFor(uid);
      return;
    }
    flushingUids.add(uid);
    emitPersonal(uid, { fromCache: false, hasPendingWrites: true });

    setTimeout(() => {
      try {
        const nowBox = getOutbox(uid);
        const server = storedPersonal(uid);
        for (const [comicId, record] of Object.entries(nowBox)) {
          server[comicId] = record;
        }
        writeJson(personalKey(uid), server);
        removeKey(outboxKey(uid));
        emitPersonal(uid, { fromCache: false, hasPendingWrites: false });
        resolvePendingFor(uid);
      } finally {
        flushingUids.delete(uid);
      }
    }, Math.max(0, Number(getFlags().delayMs) || 0));
  }

  function flushAll() {
    if (navigator.onLine === false) return;
    const uids = new Set();
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith('mock_fb:outbox:')) {
        uids.add(key.slice('mock_fb:outbox:'.length));
      }
    }
    for (const uid of uids) flushUid(uid);
  }

  /* --- Catalogue partagé : émission et file hors-ligne ------------------- */

  function emitCatalog({ fromCache = false, hasPendingWrites = false } = {}) {
    if (!catalogSubscribers.size) return;
    const docs = clone(effectiveOverrides());
    for (const sub of [...catalogSubscribers]) {
      try {
        if (typeof sub.onData === 'function') {
          sub.onData({
            docs: clone(docs),
            fromCache: Boolean(fromCache),
            hasPendingWrites: Boolean(hasPendingWrites)
          });
        }
      } catch (error) {
        console.warn('[mock-fb] Erreur dans onData catalogue', error);
      }
    }
  }

  function resolveCatalogPending() {
    while (catalogPendingResolvers.length) {
      const entry = catalogPendingResolvers.shift();
      try {
        entry.resolve();
      } catch {
        /* ignore */
      }
    }
  }

  function rejectCatalogPending(error) {
    while (catalogPendingResolvers.length) {
      const entry = catalogPendingResolvers.shift();
      try {
        entry.reject(error);
      } catch {
        /* ignore */
      }
    }
  }

  /** Applique la file d'écritures catalogue après retour réseau (ou rejet claim). */
  function flushCatalogOutbox() {
    if (navigator.onLine === false) return;
    if (flushingCatalog) return;
    const entries = Object.entries(getCatalogOutbox());
    if (!entries.length) return;

    flushingCatalog = true;
    emitCatalog({ fromCache: false, hasPendingWrites: true });

    setTimeout(() => {
      try {
        if (!isCurrentAdmin()) {
          removeKey(CATALOG_OUTBOX_KEY);
          emitCatalog({ fromCache: false, hasPendingWrites: false });
          rejectCatalogPending(
            catalogError('permission-denied', 'Droits administrateur requis (custom claim admin) — synchronisation refusée.')
          );
          return;
        }
        const server = storedOverrides();
        for (const [comicId, entry] of entries) {
          if (entry.op === 'delete') delete server[comicId];
          else if (entry.op === 'set' && entry.doc) server[comicId] = clone({ ...entry.doc, id: comicId });
        }
        writeJson(OVERRIDES_KEY, server);
        removeKey(CATALOG_OUTBOX_KEY);
        emitCatalog({ fromCache: false, hasPendingWrites: catalogPendingCount() > 0 });
        resolveCatalogPending();
      } finally {
        flushingCatalog = false;
      }
    }, Math.max(0, Number(getFlags().delayMs) || 0));
  }

  async function commitCatalogOnline(comicId, entry) {
    const box = getCatalogOutbox();
    box[comicId] = entry;
    writeJson(CATALOG_OUTBOX_KEY, box);
    emitCatalog({ fromCache: false, hasPendingWrites: true });

    await delay(getFlags().delayMs);

    const currentBox = getCatalogOutbox();
    const server = storedOverrides();
    if (entry.op === 'delete') delete server[comicId];
    else if (entry.doc) server[comicId] = clone({ ...entry.doc, id: comicId });
    writeJson(OVERRIDES_KEY, server);
    delete currentBox[comicId];
    if (Object.keys(currentBox).length) writeJson(CATALOG_OUTBOX_KEY, currentBox);
    else removeKey(CATALOG_OUTBOX_KEY);

    emitCatalog({ fromCache: false, hasPendingWrites: catalogPendingCount() > 0 });
  }

  /* ---------------------------------------------------------------------- */
  /* Backend simulé (contrat firebase.provider.js)                           */
  /* ---------------------------------------------------------------------- */

  function createMockBackend() {
    let onlineListenerBound = false;

    return {
      async init() {
        if (getFlags().sdkFail) {
          throw new Error('SDK Firebase simulé indisponible (flag sdkFail).');
        }
        if (!onlineListenerBound) {
          window.addEventListener('online', () => {
            // Laisse l'événement applicatif (refreshConnectivity) passer d'abord.
            setTimeout(() => {
              flushAll();
              flushCatalogOutbox();
              // Abonnés catalogue restés sans snapshot (premier chargement hors-ligne).
              emitCatalog({
                fromCache: false,
                hasPendingWrites: catalogPendingCount() > 0
              });
            }, 0);
          });
          onlineListenerBound = true;
        }
        return true;
      },

      onAuthChange(callback) {
        authCb = callback;
        const stored = readJson(AUTH_KEY, null);
        callback(stored ? clone(stored) : null);
        return () => {
          if (authCb === callback) authCb = null;
        };
      },

      async getRedirectResult() {
        const flags = getFlags();
        if (!flags.redirectPending) return null;
        setFlags({ redirectPending: false });
        const user = clone(DEFAULT_GOOGLE_USER);
        writeJson(AUTH_KEY, user);
        if (authCb) authCb(clone(user));
        return user;
      },

      async signInWithGoogle() {
        const flags = getFlags();
        const mode = flags.popupMode || 'normal';
        if (mode === 'blocked') {
          const error = new Error('La fenêtre de connexion a été bloquée.');
          error.code = 'auth/popup-blocked';
          throw error;
        }
        if (mode === 'closed') {
          const error = new Error('Fenêtre fermée par l’utilisateur.');
          error.code = 'auth/popup-closed-by-user';
          throw error;
        }
        if (mode === 'unauthorized-domain') {
          const error = new Error('Domaine non autorisé.');
          error.code = 'auth/unauthorized-domain';
          throw error;
        }
        await delay(flags.delayMs);
        const user = clone(DEFAULT_GOOGLE_USER);
        writeJson(AUTH_KEY, user);
        if (authCb) authCb(clone(user));
        return user;
      },

      async signInWithRedirect() {
        setFlags({ redirectPending: true });
      },

      async signOut() {
        removeKey(AUTH_KEY);
        if (authCb) authCb(null);
      },

      async isAdmin(raw) {
        if (!raw || !raw.uid) return false;
        const admins = readJson(ADMINS_KEY, []);
        return Array.isArray(admins) && admins.includes(raw.uid);
      },

      async ensureProfile(user) {
        const existing = readJson(profileKey(user.uid), null);
        const now = new Date().toISOString();
        writeJson(profileKey(user.uid), {
          displayName: user.displayName || 'Lecteur',
          email: user.email || '',
          createdAt: existing?.createdAt || now,
          updatedAt: now
        });
      },

      subscribePersonal(uid, { onData, onError } = {}) {
        if (!subscribers.has(uid)) subscribers.set(uid, new Set());
        const sub = { onData, onError };
        subscribers.get(uid).add(sub);

        setTimeout(() => {
          const subs = subscribers.get(uid);
          if (!subs || !subs.has(sub)) return;
          const offline = navigator.onLine === false;
          emitTo(uid, sub, {
            records: clone(effectiveRecords(uid)),
            fromCache: offline,
            hasPendingWrites: pendingCount(uid) > 0
          });
        }, 0);

        return () => {
          const subs = subscribers.get(uid);
          if (!subs) return;
          subs.delete(sub);
          if (!subs.size) subscribers.delete(uid);
        };
      },

      async setPersonal(uid, comicId, record) {
        const flags = getFlags();
        if (flags.failWriteId && flags.failWriteId === comicId) {
          throw new Error(`Écriture refusée par le backend simulé (${comicId}).`);
        }
        if (flags.failNextWrite) {
          setFlags({ failNextWrite: false });
          throw new Error('Écriture refusée par le backend simulé.');
        }

        const box = getOutbox(uid);
        box[comicId] = clone(record);
        writeJson(outboxKey(uid), box);

        if (navigator.onLine === false) {
          // Hors-ligne : l'écriture reste dans l'outbox ; le snapshot reste
          // marqué cache + pending, et la promesse se résout au flush.
          emitPersonal(uid, { fromCache: true, hasPendingWrites: true });
          return new Promise((resolve) => {
            pendingOutboxResolvers.push({ uid, resolve });
          });
        }

        // En ligne : snapshot pending puis snapshot serveur après delayMs.
        emitPersonal(uid, { fromCache: false, hasPendingWrites: true });
        await delay(flags.delayMs);

        const currentBox = getOutbox(uid);
        if (Object.prototype.hasOwnProperty.call(currentBox, comicId)) {
          const server = storedPersonal(uid);
          server[comicId] = currentBox[comicId];
          writeJson(personalKey(uid), server);
          delete currentBox[comicId];
          if (Object.keys(currentBox).length) writeJson(outboxKey(uid), currentBox);
          else removeKey(outboxKey(uid));
        }

        emitPersonal(uid, {
          fromCache: false,
          hasPendingWrites: pendingCount(uid) > 0
        });
      },

      async deletePersonal(uid, comicId) {
        if (getFlags().failDelete) {
          throw new Error('Suppression refusée par le backend simulé.');
        }
        const server = storedPersonal(uid);
        delete server[comicId];
        writeJson(personalKey(uid), server);
        const box = getOutbox(uid);
        delete box[comicId];
        if (Object.keys(box).length) writeJson(outboxKey(uid), box);
        else removeKey(outboxKey(uid));
        emitPersonal(uid, { fromCache: false, hasPendingWrites: pendingCount(uid) > 0 });
      },

      async deleteAllPersonal(uid, comicIds = []) {
        const flags = getFlags();
        if (flags.failDelete) {
          throw new Error('Suppression refusée par le backend simulé.');
        }
        const ids = [...new Set((comicIds || []).filter(Boolean))];
        if (!ids.length) return;

        emitPersonal(uid, { fromCache: false, hasPendingWrites: true });
        await delay(flags.delayMs);

        const server = storedPersonal(uid);
        const box = getOutbox(uid);
        for (const comicId of ids) {
          delete server[comicId];
          delete box[comicId];
        }
        writeJson(personalKey(uid), server);
        if (Object.keys(box).length) writeJson(outboxKey(uid), box);
        else removeKey(outboxKey(uid));

        emitPersonal(uid, { fromCache: false, hasPendingWrites: pendingCount(uid) > 0 });
      },

      /* --- Administration partagée : surcharges catalogue ---------------- */

      subscribeCatalogOverrides({ onData, onError } = {}) {
        const sub = { onData, onError };
        catalogSubscribers.add(sub);
        setTimeout(() => {
          if (!catalogSubscribers.has(sub)) return;
          if (getFlags().catalogReadDenied) {
            if (typeof onError === 'function') {
              onError(catalogError('permission-denied', 'Lecture de catalog_overrides refusée (simulation).'));
            }
            return;
          }
          // Hors-ligne sans cache : aucun snapshot n'est émis ; le client reste
          // honnêtement « Hors ligne — catalogue de base affiché » jusqu'au
          // retour du réseau, qui déclenchera l'émission.
          if (navigator.onLine === false) return;
          if (typeof onData === 'function') {
            onData({
              docs: clone(effectiveOverrides()),
              fromCache: false,
              hasPendingWrites: catalogPendingCount() > 0
            });
          }
        }, 0);
        return () => {
          catalogSubscribers.delete(sub);
        };
      },

      async setCatalogOverride(comicId, doc) {
        requireCatalogAdmin();
        const flags = getFlags();
        if (flags.failNextCatalogWrite) {
          setFlags({ failNextCatalogWrite: false });
          throw catalogError('unavailable', 'Écriture catalogue refusée par le backend simulé.');
        }
        const entry = { op: 'set', doc: clone({ ...doc, id: comicId }) };
        if (navigator.onLine === false) {
          const box = getCatalogOutbox();
          box[comicId] = entry;
          writeJson(CATALOG_OUTBOX_KEY, box);
          emitCatalog({ fromCache: true, hasPendingWrites: true });
          return new Promise((resolve, reject) => {
            catalogPendingResolvers.push({ resolve, reject });
          });
        }
        await commitCatalogOnline(comicId, entry);
      },

      async deleteCatalogOverride(comicId) {
        requireCatalogAdmin();
        const flags = getFlags();
        if (flags.failNextCatalogDelete) {
          setFlags({ failNextCatalogDelete: false });
          throw catalogError('unavailable', 'Suppression catalogue refusée par le backend simulé.');
        }
        const entry = { op: 'delete' };
        if (navigator.onLine === false) {
          const box = getCatalogOutbox();
          box[comicId] = entry;
          writeJson(CATALOG_OUTBOX_KEY, box);
          emitCatalog({ fromCache: true, hasPendingWrites: true });
          return new Promise((resolve, reject) => {
            catalogPendingResolvers.push({ resolve, reject });
          });
        }
        await commitCatalogOnline(comicId, entry);
      },

      async deleteCatalogOverrides(comicIds = []) {
        requireCatalogAdmin();
        const ids = [...new Set((comicIds || []).filter(Boolean))];
        if (!ids.length) return;
        const flags = getFlags();
        emitCatalog({ fromCache: false, hasPendingWrites: true });
        await delay(flags.delayMs);

        const server = storedOverrides();
        const box = getCatalogOutbox();
        let deletions = 0;
        try {
          for (const comicId of ids) {
            if (typeof flags.failCatalogResetAfter === 'number' && deletions >= flags.failCatalogResetAfter) {
              throw catalogError('unavailable', 'Réinitialisation interrompue par le backend simulé.');
            }
            delete server[comicId];
            delete box[comicId];
            deletions += 1;
          }
        } finally {
          writeJson(OVERRIDES_KEY, server);
          if (Object.keys(box).length) writeJson(CATALOG_OUTBOX_KEY, box);
          else removeKey(CATALOG_OUTBOX_KEY);
          emitCatalog({ fromCache: false, hasPendingWrites: catalogPendingCount() > 0 });
        }
      }
    };
  }

  /* ---------------------------------------------------------------------- */
  /* API de test                                                             */
  /* ---------------------------------------------------------------------- */

  window.__MARVEL_TEST_FIREBASE_BACKEND__ = async function () {
    return createMockBackend();
  };

  window.__MARVEL_MOCK__ = {
    setFlag(name, value) {
      setFlags({ [name]: value });
    },
    clearFlags() {
      removeKey(FLAGS_KEY);
    },
    getFlags() {
      return getFlags();
    },
    getAuth() {
      return readJson(AUTH_KEY, null);
    },
    getProfile(uid) {
      return readJson(profileKey(uid), null);
    },
    getPersonal(uid) {
      return storedPersonal(uid);
    },
    getOutbox(uid) {
      return getOutbox(uid);
    },
    setAdmins(uids) {
      writeJson(ADMINS_KEY, uids);
    },
    subscriberCount(uid) {
      return subscribers.get(uid)?.size || 0;
    },
    /** Simule une modification provenant d'un autre appareil (snapshot serveur). */
    pushRemote(uid, comicId, record) {
      const server = storedPersonal(uid);
      if (record == null) delete server[comicId];
      else server[comicId] = clone(record);
      writeJson(personalKey(uid), server);
      emitPersonal(uid, {
        fromCache: false,
        hasPendingWrites: pendingCount(uid) > 0
      });
    },
    /** Force le flush de l'outbox (équivalent retour réseau). */
    flush(uid) {
      if (uid) flushUid(uid);
      else flushAll();
    },

    /* --- Administration partagée ---------------------------------------- */

    getOverrides() {
      return clone(storedOverrides());
    },
    getCatalogOutbox() {
      return clone(getCatalogOutbox());
    },
    seedOverrides(map) {
      writeJson(OVERRIDES_KEY, map && typeof map === 'object' ? map : {});
    },
    /** Simule une modification distante (écriture serveur + snapshot). */
    pushCatalogRemote(doc) {
      if (!doc || !doc.id) return;
      const server = storedOverrides();
      server[doc.id] = clone(doc);
      writeJson(OVERRIDES_KEY, server);
      emitCatalog({ fromCache: false, hasPendingWrites: catalogPendingCount() > 0 });
    },
    removeCatalogRemote(comicId) {
      const server = storedOverrides();
      delete server[comicId];
      writeJson(OVERRIDES_KEY, server);
      emitCatalog({ fromCache: false, hasPendingWrites: catalogPendingCount() > 0 });
    },
    flushCatalog() {
      flushCatalogOutbox();
    },
    catalogSubscriberCount() {
      return catalogSubscribers.size;
    }
  };
})();
