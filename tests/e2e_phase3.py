#!/usr/bin/env python3
"""
MARVEL ARCHIVE — Tests fonctionnels de bout en bout (Phase 3 / Firebase)

Prérequis :
  - serveur local : python3 -m http.server 4173 --bind 127.0.0.1
  - Playwright Python (chromium installé)

Lancement :
  python3 -u tests/e2e_phase3.py

IMPORTANT — honnêteté : ces tests n'utilisent PAS un vrai projet Firebase.
La configuration Web est remplacée par une fausse configuration valide et le
SDK Firebase est remplacé par un backend simulé injecté avant le chargement de
la page (`tests/mock_firebase_backend.js`, via le hook réservé aux tests
`globalThis.__MARVEL_TEST_FIREBASE_BACKEND__`). La validation avec un vrai
projet Firebase (Google réel, Firestore réel, règles déployées) reste à faire
par l'utilisateur — voir docs/FIREBASE-SETUP.md.

Suites couvertes : config incomplète, SDK indisponible, invité + admin
masquée, connexion Google (popup, accès admin partagé), statuts connectés +
rechargement, mise à jour distante, migration cloud vide, fusion avec
conflits, échec partiel de migration, erreur d'écriture, hors-ligne / retour
réseau, déconnexion, effacement (invité, compte, échec), popup bloquée →
redirection, popup fermée, domaine non autorisé, mobile 390 px.
"""

import json
import os
import time
import traceback

from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get('MARVEL_TEST_URL', 'http://127.0.0.1:4173/')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'tests', 'screenshots')
MOCK_SCRIPT = os.path.join(ROOT, 'tests', 'mock_firebase_backend.js')

PERSONAL_KEY = 'marvel_archive_v1:personal:'
UID = 'google-uid-1'
ACCOUNT_USER = {
    'uid': UID,
    'displayName': 'Alex Lecteur',
    'email': 'alex@example.test',
    'photoURL': None,
}

VALID_CONFIG_JS = """export const FIREBASE_CONFIG = {
  enabled: true,
  config: {
    apiKey: 'test-key',
    authDomain: 'test.firebaseapp.com',
    projectId: 'test-project',
    storageBucket: 'test.appspot.com',
    messagingSenderId: '1',
    appId: '1:1:web:1'
  },
  adminEmails: []
};
"""

INCOMPLETE_CONFIG_JS = """export const FIREBASE_CONFIG = {
  enabled: true,
  config: {
    apiKey: '',
    authDomain: 'test.firebaseapp.com',
    projectId: 'test-project',
    storageBucket: '',
    messagingSenderId: '',
    appId: ''
  },
  adminEmails: []
};
"""

# Identifiants réels du catalogue (assets/data/catalog.json)
CID_A = 'xmen-god-loves-man-kills'
CID_B = 'doom-unthinkable'
CID_C = 'doom-books-of-doom'
CID_D = 'doom-triumph-and-torment'
CID_FF = 'hickman-ff-foundation'

T1 = '2026-01-01T10:00:00.000Z'
T2 = '2026-02-01T10:00:00.000Z'
T3 = '2026-03-01T10:00:00.000Z'

results = []


def check(condition, label, detail=''):
    if not condition:
        raise AssertionError(f'{label}' + (f' — {detail}' if detail else ''))
    print(f'    ok  {label}')


def record(status, updated_at, owned_at=None, read_at=None, note=None):
    """Enregistrement personnel conforme aux invariants métier (ISO)."""
    if status == 'to_buy':
        owned_at = None
        read_at = None
    elif status == 'owned':
        owned_at = owned_at or T1
        read_at = None
    elif status == 'read':
        owned_at = owned_at or T1
        read_at = read_at or updated_at
    rec = {
        'status': status,
        'owned_at': owned_at,
        'read_at': read_at,
        'updated_at': updated_at,
    }
    if note is not None:
        rec['note'] = note
    return rec


def personal_payload(items, source='stored'):
    return json.dumps({'version': 1, 'source': source, 'updated_at': T3, 'items': items})


def seed_context(ctx, *, flags=None, storage=None):
    """Injecte flags/stockage AVANT le premier chargement (sentinelle anti-écrasement au reload)."""
    seeded = {}
    if flags:
        seeded['mock_fb:flags'] = json.dumps(flags)
    if storage:
        seeded.update(storage)
    if not seeded:
        return
    script = (
        "(function () { if (localStorage.getItem('mock_fb:seeded')) return;"
        f" const data = {json.dumps(seeded)};"
        " for (const key of Object.keys(data)) localStorage.setItem(key, data[key]);"
        " localStorage.setItem('mock_fb:seeded', '1'); })();"
    )
    ctx.add_init_script(script=script)


def build_ctx(browser, *, config_js=VALID_CONFIG_JS, flags=None, storage=None, viewport=None):
    """Nouveau contexte Playwright avec faux config + backend Firebase simulé."""
    kwargs = {'service_workers': 'block', 'viewport': viewport or {'width': 1440, 'height': 900}}
    ctx = browser.new_context(**kwargs)
    ctx.route(
        '**/assets/js/config/firebase.config.js',
        lambda route: route.fulfill(
            status=200, content_type='application/javascript', body=config_js
        ),
    )
    ctx.add_init_script(path=MOCK_SCRIPT)
    seed_context(ctx, flags=flags, storage=storage)
    return ctx


def new_page(ctx):
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.on(
        'console',
        lambda m: errors.append(f'console.{m.type}: {m.text}')
        if m.type == 'error'
        else None,
    )
    return page, errors


def run_test(name, fn, browser, **ctx_options):
    print(f'\n▶ {name}')
    ctx = build_ctx(browser, **ctx_options)
    page, errors = new_page(ctx)
    start = time.time()
    try:
        fn(page, ctx, errors)
        check(not errors, 'aucune erreur console/page', str(errors))
        results.append((name, True, ''))
        print(f'  ✔ {name} ({time.time() - start:.1f}s)')
    except Exception as exc:  # noqa: BLE001
        results.append((name, False, str(exc)))
        print(f'  ✘ {name} : {exc}')
        traceback.print_exc()
    finally:
        ctx.close()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def wait_ready(page):
    page.wait_for_function(
        "() => { const root = document.querySelector('#page-root');"
        " return root && root.children.length > 0 && !root.querySelector('.state-view__spinner'); }",
        timeout=8000,
    )


def sync_label(page):
    return page.locator('.sidebar__status-text strong').inner_text().strip()


def wait_sync(page, label, timeout=6000):
    page.wait_for_function(
        "(lbl) => document.querySelector('.sidebar__status-text strong')?.textContent.trim() === lbl",
        arg=label,
        timeout=timeout,
    )


def chip_name(page):
    return page.locator('.profile-chip__text strong').inner_text().strip()


def wait_chip(page, name, timeout=6000):
    page.wait_for_function(
        "(n) => document.querySelector('.profile-chip__text strong')?.textContent.trim() === n",
        arg=name,
        timeout=timeout,
    )


def wait_toast(page, text, timeout=6000):
    page.wait_for_function(
        "(txt) => Array.from(document.querySelectorAll('.toast__message'))"
        ".some((el) => el.textContent.includes(txt))",
        arg=text,
        timeout=timeout,
    )


def storage_items(page, scope):
    return page.evaluate(
        """(scope) => {
            try {
                const raw = localStorage.getItem('marvel_archive_v1:personal:' + scope);
                return raw ? (JSON.parse(raw).items || {}) : {};
            } catch { return {}; }
        }""",
        scope,
    )


def has_key(page, key):
    return page.evaluate('(k) => localStorage.getItem(k) !== null', key)


def open_profile(page):
    page.locator('.profile-chip').click()
    page.wait_for_selector('.profile-modal')
    page.wait_for_timeout(120)


def wait_modal_closed(page, timeout=5000):
    page.wait_for_function("() => !document.querySelector('.profile-modal')", timeout=timeout)


def sign_in(page):
    open_profile(page)
    page.locator('#profile-signin-btn').click()
    wait_sync(page, 'Synchronisé')
    wait_chip(page, 'Alex Lecteur')
    wait_modal_closed(page)


def start_sync_probe(page):
    page.evaluate(
        """() => {
            window.__syncLog = [];
            const sample = () => {
                const el = document.querySelector('.sidebar__status-text strong');
                const t = el ? el.textContent.trim() : '';
                if (t && window.__syncLog[window.__syncLog.length - 1] !== t) window.__syncLog.push(t);
            };
            sample();
            if (window.__syncTimer) clearInterval(window.__syncTimer);
            window.__syncTimer = setInterval(sample, 20);
            if (window.__syncObserver) window.__syncObserver.disconnect();
            window.__syncObserver = new MutationObserver(sample);
            const sidebar = document.getElementById('sidebar');
            if (sidebar) window.__syncObserver.observe(sidebar, { childList: true, subtree: true, characterData: true });
        }"""
    )


def stop_sync_probe(page):
    return page.evaluate(
        """() => {
            if (window.__syncTimer) clearInterval(window.__syncTimer);
            if (window.__syncObserver) window.__syncObserver.disconnect();
            return window.__syncLog || [];
        }"""
    )


def stat_values(page):
    return page.evaluate(
        """() => Array.from(document.querySelectorAll('.stat')).map(el => ({
            label: el.querySelector('.stat__label')?.textContent.trim(),
            value: el.querySelector('.stat__value')?.textContent.trim()
        }))"""
    )


# ---------------------------------------------------------------------------
# 1. Configuration Firebase incomplète
# ---------------------------------------------------------------------------
def test_config_incomplete(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Configuration Firebase incomplète')

    check(chip_name(page) == 'Invité', 'chip profil : invité honnête', chip_name(page))
    check('Configuration requise' in page.locator('.sidebar__status-text small').inner_text(), 'sidebar : configuration requise')
    detail = page.locator('.sidebar__status').get_attribute('title') or ''
    check('firebase.config.js' in detail, 'détail : fichier de configuration à renseigner', detail)

    stats = stat_values(page)
    check(stats[0]['value'] == '37', 'catalogue consultable (37 albums)', str(stats))
    check('13' not in [s['value'] for s in stats], 'aucun seed de démonstration en mode Firebase', str(stats))
    check(not has_key(page, PERSONAL_KEY + 'demo-local'), 'aucune progression démo dans localStorage')

    open_profile(page)
    text = page.locator('.profile-modal').inner_text()
    check('Configuration Firebase incomplète' in text, 'modale : état configuration affiché')
    signin = page.locator('#profile-signin-btn')
    check(signin.count() == 1 and signin.is_disabled(), 'bouton connexion désactivé si configuration incomplète')
    check('firebase.config.js' in text, 'modale : explication configuration')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-config-error-1440.png'))
    page.locator('.profile-modal [data-modal-close]').last.click()
    wait_modal_closed(page)

    # La progression invitée locale reste fonctionnelle.
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    page.locator(f'select[data-status-select="{CID_A}"]').select_option('owned')
    page.wait_for_timeout(250)
    guest = storage_items(page, 'guest')
    check(guest.get(CID_A, {}).get('status') == 'owned', 'progression invité locale fonctionnelle', str(guest))
    check(sync_label(page) == 'Configuration Firebase incomplète', 'aucune fausse synchronisation après modification')


# ---------------------------------------------------------------------------
# 2. SDK indisponible
# ---------------------------------------------------------------------------
def test_sdk_unavailable(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Synchronisation indisponible')

    detail = page.locator('.sidebar__status').get_attribute('title') or ''
    check('Impossible de charger Firebase' in detail, 'détail SDK indisponible explicite', detail)
    check(chip_name(page) == 'Invité', 'reste invité si SDK indisponible')
    check('Hors ligne temporaire' in page.locator('.sidebar__status-text small').inner_text(), 'sidebar : état hors ligne honnête')

    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    select = page.locator(f'select[data-status-select="{CID_A}"]')
    check(select.count() == 1, 'catalogue consultable malgré SDK indisponible')
    select.select_option('read')
    page.wait_for_timeout(250)
    guest = storage_items(page, 'guest')
    check(guest.get(CID_A, {}).get('status') == 'read', 'statut modifiable et persistant en invité local', str(guest))
    check(sync_label(page) == 'Synchronisation indisponible', 'aucune fausse synchronisation')

    open_profile(page)
    check(page.locator('#profile-signin-btn').is_disabled(), 'bouton connexion désactivé si SDK indisponible')
    check('indisponible' in page.locator('.profile-modal').inner_text().lower(), 'modale : SDK indisponible expliqué')


# ---------------------------------------------------------------------------
# 3. Invité nominal & admin masquée
# ---------------------------------------------------------------------------
def test_guest_nominal(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')

    check(chip_name(page) == 'Invité', 'chip profil invité')
    labels = page.locator('.nav-link__label').all_inner_texts()
    check('Administration' not in labels, 'navigation : aucune entrée Administration en mode Firebase', str(labels))
    check(labels == ['Accueil', 'Mon parcours', 'Ma collection', 'Bibliothèque'], 'navigation personnelle + bibliothèque', str(labels))
    check(not has_key(page, PERSONAL_KEY + 'demo-local'), 'aucune donnée seed démo')
    check(storage_items(page, 'guest') == {}, 'progression invité vide au départ (pas de seed)')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-guest-1440.png'))

    # Modale profil invité
    open_profile(page)
    text = page.locator('.profile-modal').inner_text()
    check('Invité' in text and 'Mode invité' in text, 'modale invité : identité et badge')
    check('Aucun compte connecté' in text, 'modale invité : aucun compte connecté')
    check(page.locator('#profile-signin-btn').count() == 1 and not page.locator('#profile-signin-btn').is_disabled(), 'bouton « Se connecter avec Google » actif')
    check(page.locator('#profile-reset-btn').count() == 0, 'pas de réinitialisation démo en mode Firebase')
    check(page.locator('.profile-modal a[href="#/admin"]').count() == 0, 'modale invité : aucun lien administration')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-profile-guest-1440.png'))
    page.locator('.profile-modal [data-modal-close]').last.click()
    wait_modal_closed(page)

    # Route admin → accès restreint pour un invité, aucun CRUD local
    page.goto(BASE_URL + '#/admin', wait_until='domcontentloaded')
    wait_ready(page)
    admin_text = page.locator('#page-root').inner_text()
    check('Accès' in admin_text and 'restreint' in admin_text, 'route #/admin invité : accès restreint', admin_text[:120])
    check('custom claim admin' in admin_text, 'accès restreint invité : droit admin expliqué')
    check(page.locator('.admin-table').count() == 0 and page.locator('#admin-comic-form').count() == 0, 'aucun CRUD local admin en mode Firebase')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-admin-denied-1440.png'))

    # Statut invité : persiste, aucune fausse synchro
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    check(page.locator('select[data-status-select]').count() == 37, '37 albums consultables sans compte')
    page.locator(f'select[data-status-select="{CID_B}"]').select_option('owned')
    page.wait_for_timeout(300)
    guest = storage_items(page, 'guest')
    check(guest.get(CID_B, {}).get('status') == 'owned', 'statut invité enregistré dans personal:guest', str(guest))
    check(not has_key(page, 'mock_fb:personal:' + UID), 'aucune écriture Firestore en invité')
    check(sync_label(page) == 'Mode invité', 'aucune fausse synchro après modification invitée')
    check(page.locator('.profile-chip__text small').inner_text().strip() == 'Mode invité', 'sous-texte chip profil : Mode invité')


# ---------------------------------------------------------------------------
# 4. Connexion Google (popup) + accès administration partagée
# ---------------------------------------------------------------------------
def test_signin_popup(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')

    # Avec le custom claim admin simulé, l'entrée Administration devient visible.
    page.evaluate("window.__MARVEL_MOCK__.setAdmins(['google-uid-1'])")

    open_profile(page)
    page.locator('#profile-signin-btn').click()
    wait_sync(page, 'Synchronisé', timeout=7000)
    wait_chip(page, 'Alex Lecteur')
    wait_modal_closed(page)

    check(sync_label(page) == 'Synchronisé', 'état Synchronisé après connexion')
    check('Compte synchronisé' in page.locator('.sidebar__status-text small').inner_text(), 'sidebar : compte synchronisé')
    check(page.locator('.profile-chip__text small').inner_text().strip() == 'Compte Google', 'chip profil : Compte Google')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-synced-1440.png'))

    auth = page.evaluate('window.__MARVEL_MOCK__.getAuth()')
    check(auth and auth['uid'] == UID, 'utilisateur Google simulé connecté', str(auth))
    profile = page.evaluate("(uid) => window.__MARVEL_MOCK__.getProfile(uid)", UID)
    check(profile and profile['email'] == 'alex@example.test' and profile['createdAt'] and profile['updatedAt'], 'profil technique créé dans Firestore simulé', str(profile))

    labels = page.locator('.nav-link__label').all_inner_texts()
    check('Administration' in labels, 'entrée Administration visible avec custom claim admin', str(labels))

    open_profile(page)
    text = page.locator('.profile-modal').inner_text()
    check('Alex Lecteur' in text and 'Compte connecté' in text, 'modale connecté : identité et badge')
    check('alex@example.test' in text, 'modale connecté : email')
    check(page.locator('#profile-signout-btn').count() == 1, 'bouton déconnexion présent')
    check(page.locator('#profile-signin-btn').count() == 0, 'bouton connexion absent une fois connecté')
    check(page.locator('.profile-modal a[href="#/admin"]').count() == 1, 'lien Administration partagée dans la modale connecté')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-profile-connected-1440.png'))
    page.locator('.profile-modal [data-modal-close]').last.click()
    wait_modal_closed(page)

    page.goto(BASE_URL + '#/admin', wait_until='domcontentloaded')
    wait_ready(page)
    page.wait_for_function("() => document.querySelector('#page-root')?.textContent.includes('Administration partagée')", timeout=6000)
    admin_text = page.locator('#page-root').inner_text()
    check('Administration partagée' in admin_text, 'route admin : écran Administration partagée pour un compte admin')
    check(page.locator('.admin-banner--shared').count() == 1, 'route admin : bandeau partagé affiché')
    check(page.locator('.admin-table tbody tr').count() == 37, 'route admin : 37 albums dans le tableau partagé')
    check('Phase 4' not in admin_text, 'route admin : plus aucun texte placeholder Phase 4')


# ---------------------------------------------------------------------------
# 5. Statuts connectés : transitions honnêtes, Firestore, cache, rechargement
# ---------------------------------------------------------------------------
def test_connected_status_sync(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    sign_in(page)

    page.evaluate("window.__MARVEL_MOCK__.setFlag('delayMs', 320)")
    start_sync_probe(page)
    page.locator(f'select[data-status-select="{CID_FF}"]').select_option('owned')
    page.wait_for_function(
        "(cid) => window.__MARVEL_MOCK__.getPersonal('google-uid-1')[cid]?.status === 'owned'",
        arg=CID_FF,
        timeout=5000,
    )
    wait_sync(page, 'Synchronisé', timeout=5000)
    labels = stop_sync_probe(page)
    check('Synchronisation…' in labels, 'transition honnête « Synchronisation… » observée', str(labels))
    first_syncing = labels.index('Synchronisation…')
    check(first_syncing < len(labels) - 1 and labels[-1] == 'Synchronisé', 'fin de séquence : Synchronisation… puis Synchronisé', str(labels))

    cloud = page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')")
    rec = cloud.get(CID_FF) or {}
    check(rec.get('status') == 'owned' and rec.get('owned_at') and rec.get('read_at') is None and rec.get('updated_at'), 'enregistrement Firestore conforme (owned + owned_at)', str(rec))

    cache = storage_items(page, 'cache:' + UID)
    check(cache.get(CID_FF, {}).get('status') == 'owned', 'cache local du compte écrit', str(cache))

    # Rechargement : session restaurée depuis le backend simulé + cache.
    page.reload(wait_until='domcontentloaded')
    wait_ready(page)
    wait_chip(page, 'Alex Lecteur')
    wait_sync(page, 'Synchronisé')
    check(page.locator(f'select[data-status-select="{CID_FF}"]').input_value() == 'owned', 'statut conservé après rechargement')
    check(chip_name(page) == 'Alex Lecteur', 'session connectée restaurée après rechargement')


# ---------------------------------------------------------------------------
# 6. Mise à jour distante (autre appareil)
# ---------------------------------------------------------------------------
def test_remote_update(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    sign_in(page)

    remote_rec = record('read', T3, owned_at=T1, read_at=T2)
    page.evaluate(
        "([cid, rec]) => window.__MARVEL_MOCK__.pushRemote('google-uid-1', cid, rec)",
        [CID_C, remote_rec],
    )
    page.wait_for_function(
        "(cid) => document.querySelector(`select[data-status-select=\"${cid}\"]`)?.value === 'read'",
        arg=CID_C,
        timeout=4000,
    )
    check(page.locator(f'select[data-status-select="{CID_C}"]').input_value() == 'read', 'mise à jour distante reflétée sans rechargement')
    check(sync_label(page) == 'Synchronisé', 'chip toujours synchronisé après snapshot serveur')
    cache = storage_items(page, 'cache:' + UID)
    check(cache.get(CID_C, {}).get('status') == 'read', 'cache local mis à jour par le snapshot distant')
    check(cache.get(CID_C, {}).get('read_at') == T2, 'date de lecture distante conservée')


# ---------------------------------------------------------------------------
# 7. Migration cloud vide
# ---------------------------------------------------------------------------
def test_migration_empty_cloud(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    page.locator(f'select[data-status-select="{CID_A}"]').select_option('read')
    page.wait_for_timeout(120)
    page.locator(f'select[data-status-select="{CID_B}"]').select_option('owned')
    page.wait_for_timeout(250)
    guest_before = storage_items(page, 'guest')
    check(len(guest_before) == 2, '2 statuts invités enregistrés avant connexion', str(list(guest_before)))

    open_profile(page)
    page.locator('#profile-signin-btn').click()
    wait_sync(page, 'Synchronisé', timeout=7000)
    wait_chip(page, 'Alex Lecteur')
    wait_toast(page, '2 albums importés dans votre compte.')
    wait_modal_closed(page)

    cloud = page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')")
    check(set(cloud.keys()) == {CID_A, CID_B}, 'les 2 albums invités sont importés dans Firestore', str(list(cloud)))
    check(cloud[CID_A]['status'] == 'read' and cloud[CID_A]['read_at'], 'album A importé avec statut lu complet')
    check(cloud[CID_B]['status'] == 'owned' and cloud[CID_B]['owned_at'] and cloud[CID_B]['read_at'] is None, 'album B importé avec statut possédé')
    check(not has_key(page, PERSONAL_KEY + 'guest'), 'stockage invité vidé après import complet')
    cache = storage_items(page, 'cache:' + UID)
    check(set(cache.keys()) == {CID_A, CID_B}, 'cache du compte écrit avec les 2 albums', str(list(cache)))
    check(page.locator(f'select[data-status-select="{CID_A}"]').input_value() == 'read', 'UI connectée : album A lu')
    check(page.locator(f'select[data-status-select="{CID_B}"]').input_value() == 'owned', 'UI connectée : album B possédé')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-migration-1440.png'))


# ---------------------------------------------------------------------------
# 8. Migration avec conflits (fusion album par album)
# ---------------------------------------------------------------------------
def test_migration_conflicts(page, ctx, errors):
    guest_items = {
        CID_A: record('read', T3),      # local plus récent que cloud (T1) → local gagne
        CID_B: record('owned', T1),     # cloud plus récent (T3) → cloud gagne
        CID_C: record('owned', T2),     # local seul → importé
    }
    cloud_items = {
        CID_A: record('owned', T1),
        CID_B: record('read', T3),
        CID_D: record('to_buy', T1),    # cloud seul → conservé
    }
    # Le seed doit être présent AVANT le chargement de l'application.
    seed_context(
        ctx,
        storage={
            PERSONAL_KEY + 'guest': personal_payload(guest_items),
            'mock_fb:personal:' + UID: json.dumps(cloud_items),
        },
    )

    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    open_profile(page)
    page.locator('#profile-signin-btn').click()
    wait_sync(page, 'Synchronisé', timeout=8000)
    wait_chip(page, 'Alex Lecteur')
    wait_toast(page, '2 albums importés dans votre compte.')
    wait_modal_closed(page)

    cloud = page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')")
    check(set(cloud.keys()) == {CID_A, CID_B, CID_C, CID_D}, 'fusion : 4 albums présents dans le cloud', str(sorted(cloud)))
    check(cloud[CID_A]['status'] == 'read' and cloud[CID_A]['updated_at'] == T3, 'conflit A : version locale plus récente conservée', str(cloud[CID_A]))
    check(cloud[CID_B]['status'] == 'read' and cloud[CID_B]['updated_at'] == T3, 'conflit B : version cloud plus récente conservée', str(cloud[CID_B]))
    check(cloud[CID_C]['status'] == 'owned' and cloud[CID_C]['updated_at'] == T2, 'album C local seul ajouté au cloud')
    check(cloud[CID_D]['status'] == 'to_buy' and cloud[CID_D]['updated_at'] == T1, 'album D cloud seul conservé')
    check(not has_key(page, PERSONAL_KEY + 'guest'), 'stockage invité vidé après fusion complète')
    cache = storage_items(page, 'cache:' + UID)
    check(cache.get(CID_A, {}).get('status') == 'read' and cache.get(CID_B, {}).get('status') == 'read', 'cache local aligné sur la fusion')
    check(page.locator(f'select[data-status-select="{CID_A}"]').input_value() == 'read', 'UI : album A lu')
    check(page.locator(f'select[data-status-select="{CID_B}"]').input_value() == 'read', 'UI : album B lu (cloud)')
    check(page.locator(f'select[data-status-select="{CID_C}"]').input_value() == 'owned', 'UI : album C possédé')


# ---------------------------------------------------------------------------
# 9. Migration en échec partiel
# ---------------------------------------------------------------------------
def test_migration_partial_failure(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    page.locator(f'select[data-status-select="{CID_A}"]').select_option('owned')
    page.wait_for_timeout(120)
    page.locator(f'select[data-status-select="{CID_C}"]').select_option('read')
    page.wait_for_timeout(250)
    check(len(storage_items(page, 'guest')) == 2, '2 albums invités avant migration')

    page.evaluate("window.__MARVEL_MOCK__.setFlag('failWriteId', 'doom-books-of-doom')")
    open_profile(page)
    page.locator('#profile-signin-btn').click()
    wait_chip(page, 'Alex Lecteur')
    wait_sync(page, 'Synchronisation indisponible', timeout=8000)
    wait_toast(page, 'Import incomplet')

    cloud = page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')")
    check(set(cloud.keys()) == {CID_A}, 'échec partiel : seul le 1er album est écrit', str(list(cloud)))
    guest = storage_items(page, 'guest')
    check(set(guest.keys()) == {CID_A, CID_C}, 'échec partiel : stockage invité conservé intégralement', str(list(guest)))

    # Déconnexion puis reconnexion après suppression du flag d'échec.
    open_profile(page)
    page.locator('#profile-signout-btn').click()
    wait_sync(page, 'Mode invité', timeout=5000)
    wait_chip(page, 'Invité')
    wait_modal_closed(page)
    page.evaluate("window.__MARVEL_MOCK__.setFlag('failWriteId', null)")

    open_profile(page)
    page.locator('#profile-signin-btn').click()
    wait_sync(page, 'Synchronisé', timeout=8000)
    wait_chip(page, 'Alex Lecteur')
    wait_toast(page, '1 album importé dans votre compte.')
    wait_modal_closed(page)

    cloud = page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')")
    check(set(cloud.keys()) == {CID_A, CID_C}, 'reprise de migration : les 2 albums sont dans le cloud', str(list(cloud)))
    check(cloud[CID_A]['status'] == 'owned' and cloud[CID_C]['status'] == 'read', 'statuts finaux corrects après reprise')
    check(not has_key(page, PERSONAL_KEY + 'guest'), 'stockage invité vidé une fois la migration complète')


# ---------------------------------------------------------------------------
# 10. Erreur d'écriture
# ---------------------------------------------------------------------------
def test_write_error(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    sign_in(page)

    page.evaluate("window.__MARVEL_MOCK__.setFlag('failNextWrite', true)")
    page.locator(f'select[data-status-select="{CID_A}"]').select_option('owned')
    wait_sync(page, 'Synchronisation indisponible', timeout=5000)
    wait_toast(page, 'synchronisation avec votre compte a échoué')

    check(page.locator(f'select[data-status-select="{CID_A}"]').input_value() == 'owned', 'statut optimiste conservé dans l’UI')
    cache = storage_items(page, 'cache:' + UID)
    check(cache.get(CID_A, {}).get('status') == 'owned', 'cache local mis à jour malgré l’échec')
    cloud = page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')")
    check(CID_A not in cloud, 'le cloud reste inchangé après échec d’écriture', str(cloud))
    detail = page.locator('.sidebar__status').get_attribute('title') or ''
    check('Écriture refusée' in detail, 'détail de l’erreur de synchronisation exposé', detail)
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-sync-error-1440.png'))

    # Écriture suivante réussie : l'état d'erreur disparaît.
    page.locator(f'select[data-status-select="{CID_A}"]').select_option('read')
    page.wait_for_function(
        "(cid) => window.__MARVEL_MOCK__.getPersonal('google-uid-1')[cid]?.status === 'read'",
        arg=CID_A,
        timeout=5000,
    )
    wait_sync(page, 'Synchronisé', timeout=5000)
    cloud = page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')")
    check(cloud[CID_A]['status'] == 'read' and cloud[CID_A]['read_at'], 'écriture suivante réussie : cloud à jour')
    check(sync_label(page) == 'Synchronisé', 'état d’erreur effacé après écriture réussie')


# ---------------------------------------------------------------------------
# 11. Hors-ligne / retour réseau
# ---------------------------------------------------------------------------
def test_offline_online(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    sign_in(page)

    ctx.set_offline(True)
    wait_sync(page, 'Hors ligne — en attente', timeout=4000)

    page.locator(f'select[data-status-select="{CID_B}"]').select_option('owned')
    page.wait_for_timeout(400)
    check(sync_label(page) == 'Hors ligne — en attente', 'hors-ligne : état « Hors ligne — en attente » maintenu')
    check(storage_items(page, 'cache:' + UID).get(CID_B, {}).get('status') == 'owned', 'hors-ligne : cache local mis à jour')
    outbox = page.evaluate("window.__MARVEL_MOCK__.getOutbox('google-uid-1')")
    check(outbox.get(CID_B, {}).get('status') == 'owned', 'hors-ligne : écriture en attente dans l’outbox simulée', str(outbox))
    check(CID_B not in page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')"), 'hors-ligne : cloud pas encore modifié')

    ctx.set_offline(False)
    wait_sync(page, 'Synchronisé', timeout=6000)
    cloud = page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')")
    check(cloud.get(CID_B, {}).get('status') == 'owned', 'retour réseau : écriture envoyée au cloud', str(cloud))
    check(page.evaluate("Object.keys(window.__MARVEL_MOCK__.getOutbox('google-uid-1')).length") == 0, 'retour réseau : outbox vidée')
    check(page.locator(f'select[data-status-select="{CID_B}"]').input_value() == 'owned', 'retour réseau : UI cohérente')


# ---------------------------------------------------------------------------
# 12. Déconnexion
# ---------------------------------------------------------------------------
def test_signout(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    sign_in(page)

    page.locator(f'select[data-status-select="{CID_A}"]').select_option('owned')
    page.wait_for_function(
        "(cid) => window.__MARVEL_MOCK__.getPersonal('google-uid-1')[cid]?.status === 'owned'",
        arg=CID_A,
        timeout=5000,
    )
    wait_sync(page, 'Synchronisé')

    open_profile(page)
    page.locator('#profile-signout-btn').click()
    wait_sync(page, 'Mode invité', timeout=6000)
    wait_chip(page, 'Invité')
    wait_modal_closed(page)

    check(page.evaluate('window.__MARVEL_MOCK__.getAuth()') is None, 'auth : utilisateur déconnecté')
    cloud = page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')")
    check(cloud.get(CID_A, {}).get('status') == 'owned', 'progression du compte conservée dans le cloud')
    check(storage_items(page, 'guest') == {}, 'invité vide : le cache du compte n’est pas chargé comme invité')
    check(page.locator(f'select[data-status-select="{CID_A}"]').input_value() == 'to_buy', 'UI invité : le statut du compte n’est pas affiché')


# ---------------------------------------------------------------------------
# 13. Effacement progression (invité, compte, échec)
# ---------------------------------------------------------------------------
def test_erase_progress(page, ctx, errors):
    # (a) Invité : annulation puis confirmation.
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    page.locator(f'select[data-status-select="{CID_A}"]').select_option('read')
    page.wait_for_timeout(250)
    check(storage_items(page, 'guest').get(CID_A, {}).get('status') == 'read', 'invité : statut ajouté avant effacement')

    open_profile(page)
    check('Effacer ma progression locale' in page.locator('.profile-modal').inner_text(), 'libellé effacement invité')
    page.locator('#profile-erase-btn').click()
    check(page.locator('#profile-erase-confirm').is_visible(), 'confirmation inline affichée')
    page.locator('#profile-erase-cancel').click()
    check(page.locator('#profile-erase-confirm').is_hidden(), 'annulation referme la confirmation')
    check(storage_items(page, 'guest').get(CID_A, {}).get('status') == 'read', 'annulation : progression conservée')
    page.locator('#profile-erase-btn').click()
    page.locator('#profile-erase-confirm-btn').click()
    wait_modal_closed(page)
    wait_toast(page, 'Progression locale effacée.')
    check(storage_items(page, 'guest') == {}, 'invité : progression locale vidée')
    check(page.locator(f'select[data-status-select="{CID_A}"]').input_value() == 'to_buy', 'invité : UI remise à zéro')
    check(sync_label(page) == 'Mode invité', 'invité : état de synchro inchangé')

    # (b) Compte connecté : annulation puis confirmation → Firestore vidé + cache supprimé.
    sign_in(page)
    page.locator(f'select[data-status-select="{CID_B}"]').select_option('owned')
    page.wait_for_function(
        "(cid) => window.__MARVEL_MOCK__.getPersonal('google-uid-1')[cid]?.status === 'owned'",
        arg=CID_B,
        timeout=5000,
    )
    wait_sync(page, 'Synchronisé')

    open_profile(page)
    check('Effacer ma progression du compte' in page.locator('.profile-modal').inner_text(), 'libellé effacement compte')
    page.locator('#profile-erase-btn').click()
    page.locator('#profile-erase-cancel').click()
    check(CID_B in page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')"), 'annulation : cloud conservé')
    page.locator('#profile-erase-btn').click()
    page.locator('#profile-erase-confirm-btn').click()
    wait_modal_closed(page, timeout=6000)
    wait_toast(page, 'Progression du compte effacée.')
    page.wait_for_function(
        "() => Object.keys(window.__MARVEL_MOCK__.getPersonal('google-uid-1')).length === 0",
        timeout=5000,
    )
    wait_sync(page, 'Synchronisé', timeout=5000)
    check(not has_key(page, PERSONAL_KEY + 'cache:' + UID), 'cache local du compte supprimé')
    check(page.locator(f'select[data-status-select="{CID_B}"]').input_value() == 'to_buy', 'UI connectée remise à zéro')

    # (c) Échec de suppression : progression conservée, erreur signalée.
    page.locator(f'select[data-status-select="{CID_C}"]').select_option('owned')
    page.wait_for_function(
        "(cid) => window.__MARVEL_MOCK__.getPersonal('google-uid-1')[cid]?.status === 'owned'",
        arg=CID_C,
        timeout=5000,
    )
    wait_sync(page, 'Synchronisé')
    page.evaluate("window.__MARVEL_MOCK__.setFlag('failDelete', true)")

    open_profile(page)
    page.locator('#profile-erase-btn').click()
    page.locator('#profile-erase-confirm-btn').click()
    wait_sync(page, 'Synchronisation indisponible', timeout=5000)
    wait_toast(page, 'Impossible d’effacer la progression du compte')
    page.wait_for_selector('.profile-modal #profile-error:not([hidden])')
    error_text = page.locator('#profile-error').inner_text()
    check('effacement a échoué' in error_text, 'erreur inline affichée dans la modale', error_text)
    check(page.locator('.profile-modal').count() == 1, 'modale maintenue ouverte en cas d’échec')
    check(CID_C in page.evaluate("window.__MARVEL_MOCK__.getPersonal('google-uid-1')"), 'échec : cloud conservé')
    check(storage_items(page, 'cache:' + UID).get(CID_C, {}).get('status') == 'owned', 'échec : cache local conservé')
    check(page.locator(f'select[data-status-select="{CID_C}"]').input_value() == 'owned', 'échec : UI toujours possédée')


# ---------------------------------------------------------------------------
# 14. Popup bloquée → redirection ; popup fermée ; domaine non autorisé
# ---------------------------------------------------------------------------
def test_popup_blocked_redirect(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')
    page.evaluate("window.__MARVEL_MOCK__.setFlag('popupMode', 'blocked')")

    open_profile(page)
    page.locator('#profile-signin-btn').click()
    page.wait_for_timeout(350)
    btn = page.locator('#profile-signin-btn')
    check(btn.is_disabled(), 'popup bloquée : bouton désactivé pendant la redirection')
    check('Redirection vers Google' in btn.inner_text(), 'popup bloquée : bascule vers la redirection', btn.inner_text())
    flags = page.evaluate('window.__MARVEL_MOCK__.getFlags()')
    check(flags.get('redirectPending') is True, 'redirection programmée (simulée)', str(flags))

    # Retour de redirection simulé par rechargement.
    page.reload(wait_until='domcontentloaded')
    wait_ready(page)
    wait_chip(page, 'Alex Lecteur')
    wait_sync(page, 'Synchronisé', timeout=7000)
    check(page.evaluate('window.__MARVEL_MOCK__.getAuth().uid') == UID, 'retour de redirection : session connectée')
    check(sync_label(page) == 'Synchronisé', 'retour de redirection : état Synchronisé')


def test_popup_closed(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')
    page.evaluate("window.__MARVEL_MOCK__.setFlag('popupMode', 'closed')")

    open_profile(page)
    page.locator('#profile-signin-btn').click()
    page.wait_for_selector('.profile-modal #profile-error:not([hidden])')
    msg = page.locator('#profile-error').inner_text()
    check(msg == 'Connexion annulée.', 'popup fermée : message neutre', msg)
    check(not page.locator('#profile-signin-btn').is_disabled(), 'popup fermée : bouton réactivé')
    check(page.locator('.toast--error').count() == 0, 'popup fermée : aucun toast d’erreur')
    check(chip_name(page) == 'Invité' and sync_label(page) == 'Mode invité', 'popup fermée : reste invité')


def test_unauthorized_domain(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')
    page.evaluate("window.__MARVEL_MOCK__.setFlag('popupMode', 'unauthorized-domain')")

    open_profile(page)
    page.locator('#profile-signin-btn').click()
    page.wait_for_selector('.profile-modal #profile-error:not([hidden])')
    msg = page.locator('#profile-error').inner_text()
    check('autorisé' in msg and 'Authorized domains' in msg, 'domaine non autorisé : message explicite', msg)
    wait_toast(page, 'autorisé')
    check(page.locator('.toast--error').count() >= 1, 'domaine non autorisé : toast d’erreur')
    check(chip_name(page) == 'Invité', 'domaine non autorisé : reste invité')


# ---------------------------------------------------------------------------
# 15. Mobile 390 px
# ---------------------------------------------------------------------------
def test_mobile(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')
    ov = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
    check(ov <= 0, 'mobile invité : aucun débordement horizontal', f'overflow={ov}')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-mobile-guest-390.png'))

    open_profile(page)
    box = page.locator('.profile-modal').bounding_box()
    check(box and box['width'] <= 390, 'mobile modale : tient dans l’écran', str(box))
    sign_box = page.locator('#profile-signin-btn').bounding_box()
    check(sign_box and sign_box['x'] >= 0 and sign_box['x'] + sign_box['width'] <= 390, 'mobile modale : bouton connexion dans l’écran', str(sign_box))
    ov = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
    check(ov <= 0, 'mobile modale invité : aucun débordement', f'overflow={ov}')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-mobile-profile-guest-390.png'))

    page.evaluate("window.__MARVEL_MOCK__.setAdmins(['google-uid-1'])")
    page.locator('#profile-signin-btn').click()
    wait_sync(page, 'Synchronisé', timeout=7000)
    wait_chip(page, 'Alex Lecteur')
    wait_modal_closed(page)
    ov = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
    check(ov <= 0, 'mobile connecté : aucun débordement', f'overflow={ov}')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-mobile-synced-390.png'))

    page.goto(BASE_URL + '#/admin', wait_until='domcontentloaded')
    wait_ready(page)
    page.wait_for_function("() => document.querySelector('.admin-sync')?.dataset.syncStatus === 'synced'", timeout=6000)
    admin_text = page.locator('#page-root').inner_text()
    check('Administration partagée' in admin_text, 'mobile admin : écran Administration partagée')
    check(page.locator('.admin-banner--shared').count() == 1, 'mobile admin : bandeau partagé visible')
    ov = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
    check(ov <= 0, 'mobile admin partagée : aucun débordement', f'overflow={ov}')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase3-mobile-admin-390.png'))


# ---------------------------------------------------------------------------
# Exécution
# ---------------------------------------------------------------------------
def main():
    os.makedirs(SHOTS, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        run_test('1. Config Firebase incomplète', test_config_incomplete, browser, config_js=INCOMPLETE_CONFIG_JS)
        run_test('2. SDK indisponible', test_sdk_unavailable, browser, flags={'sdkFail': True})
        run_test('3. Invité nominal & admin masquée', test_guest_nominal, browser)
        run_test('4. Connexion Google popup', test_signin_popup, browser)
        run_test('5. Statuts connectés & rechargement', test_connected_status_sync, browser)
        run_test('6. Mise à jour distante', test_remote_update, browser)
        run_test('7. Migration cloud vide', test_migration_empty_cloud, browser)
        run_test('8. Migration avec conflits', test_migration_conflicts, browser)
        run_test('9. Migration échec partiel', test_migration_partial_failure, browser)
        run_test('10. Erreur d’écriture', test_write_error, browser)
        run_test('11. Hors-ligne / retour réseau', test_offline_online, browser)
        run_test('12. Déconnexion', test_signout, browser)
        run_test('13. Effacement progression', test_erase_progress, browser)
        run_test('14a. Popup bloquée → redirection', test_popup_blocked_redirect, browser)
        run_test('14b. Popup fermée', test_popup_closed, browser)
        run_test('14c. Domaine non autorisé', test_unauthorized_domain, browser)
        run_test('15. Mobile 390 px', test_mobile, browser, viewport={'width': 390, 'height': 844})
        browser.close()

    print('\n' + '=' * 62)
    passed = sum(1 for _, ok, _ in results if ok)
    print(f'RÉSULTAT : {passed}/{len(results)} suites réussies')
    for name, ok, err in results:
        if not ok:
            print(f'  ÉCHEC — {name} : {err}')
    return 0 if passed == len(results) else 1


if __name__ == '__main__':
    raise SystemExit(main())
