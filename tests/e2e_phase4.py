#!/usr/bin/env python3
"""
MARVEL ARCHIVE — Tests fonctionnels de bout en bout (Phase 4 / administration partagée)

Prérequis :
  - serveur local : python3 -m http.server 4173 --bind 127.0.0.1
  - Playwright Python (chromium installé)

Lancement :
  python3 -u tests/e2e_phase4.py
  SKIP_REGRESSION=1 python3 -u tests/e2e_phase4.py   # sans relancer Phase 1/3

IMPORTANT — honnêteté : ces tests n'utilisent PAS un vrai projet Firebase.
La configuration Web est remplacée par une fausse configuration valide et le
SDK Firebase est remplacé par un backend simulé injecté avant le chargement de
la page (`tests/mock_firebase_backend.js`). Les règles `firestore.rules` ne
sont PAS testées ici (aucun émulateur) : leur publication et un test d'écriture
réel restent à faire par l'utilisateur — voir docs/FIREBASE-SETUP.md.

Suites couvertes : accès invité/non-admin, chargement admin (override local
ignoré), création partagée, modification de base + temps réel + restauration,
suppression de base + albums masqués, suppression d'un ajout partagé, reset
renforcé (succès + échec partiel), validation/tailles, refus d'écriture/claim
perdu, hors-ligne/reconnexion, rejet au retour réseau, lecture impossible +
réessayer, temps réel multi-admin, visiteur public (dont premier chargement
hors-ligne), mobile 390 px, non-régression Phase 1/3.
"""

import datetime
import json
import os
import subprocess
import sys
import time
import traceback

from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get('MARVEL_TEST_URL', 'http://127.0.0.1:4173/')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'tests', 'screenshots')
MOCK_SCRIPT = os.path.join(ROOT, 'tests', 'mock_firebase_backend.js')
FIXTURE_COVER = os.path.join(ROOT, 'tests', 'fixtures', 'cover-test.png')

with open(os.path.join(ROOT, 'assets', 'data', 'catalog.json'), encoding='utf-8') as fh:
    CATALOG = json.load(fh)
COMICS = {comic['id']: comic for comic in CATALOG.get('comics', [])}

UID = 'google-uid-1'
UID_B = 'google-uid-2'
ADMIN_NAME = 'Alex Lecteur'
LOCAL_OVERRIDES_KEY = 'marvel_archive_v1:admin_overrides'

CID_A = 'xmen-god-loves-man-kills'
CID_B = 'doom-unthinkable'
CID_C = 'doom-books-of-doom'
ORIG_TITLE_B = COMICS[CID_B]['title_fr']
ORIG_TITLE_C = COMICS[CID_C]['title_fr']
ORIG_TITLE_A = COMICS[CID_A]['title_fr']

T1 = '2026-01-10T10:00:00.000Z'
T2 = '2026-02-10T10:00:00.000Z'
T3 = '2026-03-01T10:00:00.000Z'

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

results = []


def check(condition, label, detail=''):
    if not condition:
        raise AssertionError(f'{label}' + (f' — {detail}' if detail else ''))
    print(f'    ok  {label}')


# ---------------------------------------------------------------------------
# Fixtures de données (documents Firestore simulés)
# ---------------------------------------------------------------------------
def make_comic(cid, title, **overrides):
    comic = {
        'id': cid,
        'title_fr': title,
        'title_original': 'Référence de test',
        'cover_title': '',
        'cover_subtitle': '',
        'cover_template': '',
        'author': ['Auteur Test'],
        'artist': ['Dessinateur Test'],
        'original_year': 2024,
        'publisher_fr': 'Panini Comics',
        'french_collection': 'À vérifier',
        'cover': '',
        'issues': [],
        'episode_count': None,
        'summary': '',
        'impact': '',
        'importance': 'medium',
        'categories': ['hickman'],
        'reading_order': None,
        'in_reading_path': False,
        'era': None,
        'edition_type': 'original_arc',
        'collects_ids': [],
        'duplicates': [],
        'notes': '',
        'data_status': 'shared',
    }
    comic.update(overrides)
    return comic


def base_comic(cid, **overrides):
    comic = json.loads(json.dumps(COMICS[cid]))
    comic.update(overrides)
    return comic


def override_doc(kind, cid, comic=None, *, uid=UID, name=ADMIN_NAME, ts=T1):
    return {
        'id': cid,
        'kind': kind,
        'comic': None if kind == 'deleted' else comic,
        'updated_at': ts,
        'updated_by': uid,
        'updated_by_name': name,
    }


def personal_record(status='owned', updated_at=T3, owned_at=T1, read_at=None):
    return {
        'status': status,
        'owned_at': owned_at,
        'read_at': read_at,
        'updated_at': updated_at,
    }


def personal_payload(items):
    return json.dumps({'version': 1, 'source': 'stored', 'updated_at': T3, 'items': items})


# ---------------------------------------------------------------------------
# Contexte Playwright + helpers (calqués sur e2e_phase3.py)
# ---------------------------------------------------------------------------
def seed_context(ctx, *, flags=None, storage=None):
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


def admin_storage(overrides=None, extra=None):
    storage = {'mock_fb:admins': json.dumps([UID])}
    if overrides is not None:
        storage['mock_fb:overrides'] = json.dumps(overrides)
    if extra:
        storage.update(extra)
    return storage


def build_ctx(browser, *, flags=None, storage=None, viewport=None):
    ctx = browser.new_context(
        service_workers='block',
        viewport=viewport or {'width': 1440, 'height': 900},
    )
    ctx.route(
        '**/assets/js/config/firebase.config.js',
        lambda route: route.fulfill(
            status=200, content_type='application/javascript', body=VALID_CONFIG_JS
        ),
    )
    ctx.add_init_script(path=MOCK_SCRIPT)
    seed_context(ctx, flags=flags, storage=storage)
    return ctx


def new_page(ctx):
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))

    def record_console(message):
        if message.type != 'error':
            return
        # Hors-ligne, les couvertures réelles non mises en cache échouent en
        # réseau (le service worker est bloqué dans les tests) ; l'application
        # affiche alors la couverture générée de repli. Échec attendu, pas un bug.
        location = (message.location or {}).get('url', '')
        if 'ERR_INTERNET_DISCONNECTED' in message.text and '/assets/images/covers/' in location:
            return
        errors.append(f'console.{message.type}: {message.text}')

    page.on('console', record_console)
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


def wait_ready(page):
    page.wait_for_function(
        "() => { const root = document.querySelector('#page-root');"
        " return root && root.children.length > 0 && !root.querySelector('.state-view__spinner'); }",
        timeout=8000,
    )


def sync_label(page):
    return page.locator('.sidebar__status-text strong').inner_text().strip()


def wait_sync(page, label, timeout=7000):
    page.wait_for_function(
        "(lbl) => document.querySelector('.sidebar__status-text strong')?.textContent.trim() === lbl",
        arg=label,
        timeout=timeout,
    )


def chip_name(page):
    return page.locator('.profile-chip__text strong').inner_text().strip()


def wait_chip(page, name, timeout=7000):
    page.wait_for_function(
        "(n) => document.querySelector('.profile-chip__text strong')?.textContent.trim() === n",
        arg=name,
        timeout=timeout,
    )


def wait_toast(page, text, timeout=7000):
    page.wait_for_function(
        "(txt) => Array.from(document.querySelectorAll('.toast__message'))"
        ".some((el) => el.textContent.includes(txt))",
        arg=text,
        timeout=timeout,
    )


def toast_texts(page):
    return page.locator('.toast__message').all_inner_texts()


def clear_toasts(page):
    page.evaluate("() => document.querySelectorAll('.toast__close').forEach((b) => b.click())")
    page.wait_for_function("() => document.querySelectorAll('.toast').length === 0", timeout=3000)


def open_profile(page):
    page.locator('.profile-chip').click()
    page.wait_for_selector('.profile-modal')
    page.wait_for_timeout(120)


def wait_modal_closed(page, timeout=5000):
    page.wait_for_function("() => !document.querySelector('.modal-overlay')", timeout=timeout)


def login(page, *, admin=True):
    """Connecte le compte Google simulé (admin par défaut) depuis l'accueil."""
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')
    if admin:
        page.evaluate("window.__MARVEL_MOCK__.setAdmins(['google-uid-1'])")
    open_profile(page)
    page.locator('#profile-signin-btn').click()
    wait_sync(page, 'Synchronisé', timeout=8000)
    wait_chip(page, ADMIN_NAME)
    wait_modal_closed(page)


def goto_admin(page):
    page.goto(BASE_URL + '#/admin', wait_until='domcontentloaded')
    page.wait_for_function(
        "() => document.querySelector('.admin-banner--shared') || document.querySelector('.access-denied')",
        timeout=8000,
    )


def wait_admin_sync(page, status='synced', timeout=8000):
    page.wait_for_function(
        "(s) => document.querySelector('.admin-sync')?.dataset.syncStatus === s",
        arg=status,
        timeout=timeout,
    )
    page.wait_for_timeout(60)


def admin_sync_text(page):
    return page.locator('.admin-sync').inner_text()


def admin_rows(page):
    return page.locator('.admin-table tbody tr')


def get_overrides(page):
    return page.evaluate('window.__MARVEL_MOCK__.getOverrides()')


def get_catalog_outbox(page):
    return page.evaluate('window.__MARVEL_MOCK__.getCatalogOutbox()')


def wait_override(page, cid, timeout=7000):
    page.wait_for_function(
        "(id) => Boolean(window.__MARVEL_MOCK__.getOverrides()[id])", arg=cid, timeout=timeout
    )


def wait_override_absent(page, cid, timeout=7000):
    page.wait_for_function(
        "(id) => !(id in window.__MARVEL_MOCK__.getOverrides())", arg=cid, timeout=timeout
    )


def push_remote(page, doc):
    page.evaluate('(doc) => window.__MARVEL_MOCK__.pushCatalogRemote(doc)', doc)


def remove_remote(page, cid):
    page.evaluate('(id) => window.__MARVEL_MOCK__.removeCatalogRemote(id)', cid)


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


def open_add_form(page):
    page.locator('[data-admin-add]').first.click()
    page.wait_for_selector('#comic-form')


def fill_new_comic(page, title, year=2024, category='hickman', order='999'):
    page.locator('#comic-form [name="title_fr"]').fill(title)
    page.locator('#comic-form [name="original_year"]').fill(str(year))
    page.locator('#comic-form [name="reading_order"]').fill(str(order))
    page.locator('#comic-form .check-pill', has_text='Jonathan Hickman').click()


def submit_form(page):
    page.locator('#comic-form button[type="submit"]').click()


def wait_form_closed(page, timeout=6000):
    page.wait_for_function("() => !document.querySelector('#comic-form')", timeout=timeout)


def wait_collection_total(page, total, timeout=7000):
    page.wait_for_function(
        "(t) => document.querySelector('#collection-summary')?.textContent.trim().endsWith('sur ' + t)",
        arg=str(total),
        timeout=timeout,
    )


def overflow_x(page):
    return page.evaluate('document.documentElement.scrollWidth - window.innerWidth')


def assert_iso(value, label):
    check(isinstance(value, str) and bool(value), label, str(value))
    try:
        datetime.datetime.fromisoformat(value.replace('Z', '+00:00'))
    except ValueError as exc:
        raise AssertionError(f'{label} — date ISO invalide : {value}') from exc


# ---------------------------------------------------------------------------
# 1. Accès invité / non-admin
# ---------------------------------------------------------------------------
def test_access_guest_non_admin(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')

    labels = page.locator('.nav-link__label').all_inner_texts()
    check('Administration' not in labels, 'invité : aucune entrée Administration', str(labels))

    goto_admin(page)
    denied = page.locator('.access-denied')
    check(denied.count() == 1, 'invité : écran Accès restreint')
    text = denied.inner_text()
    check('Accès' in text and 'restreint' in text, 'invité : titre Accès restreint', text[:120])
    check('compte Google' in text and 'custom claim admin' in text, 'invité : droit admin expliqué')
    check(page.locator('#comic-form').count() == 0, 'invité : aucun formulaire admin')
    check(page.locator('.admin-table').count() == 0, 'invité : aucun tableau admin')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-auth-guest-1440.png'))

    # Compte connecté sans custom claim admin.
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')
    page.evaluate('window.__MARVEL_MOCK__.setAdmins([])')
    open_profile(page)
    page.locator('#profile-signin-btn').click()
    wait_sync(page, 'Synchronisé', timeout=8000)
    wait_chip(page, ADMIN_NAME)
    wait_modal_closed(page)

    labels = page.locator('.nav-link__label').all_inner_texts()
    check('Administration' not in labels, 'non-admin connecté : nav sans Administration', str(labels))
    open_profile(page)
    check(
        page.locator('.profile-modal a[href="#/admin"]').count() == 0,
        'non-admin : aucun lien admin dans la modale profil',
    )
    page.locator('.profile-modal [data-modal-close]').last.click()
    wait_modal_closed(page)

    goto_admin(page)
    text = page.locator('.access-denied').inner_text()
    check('ne dispose pas du droit' in text, 'non-admin : absence de droit expliquée', text[:160])
    check(page.locator('.admin-table').count() == 0, 'non-admin : aucun tableau admin')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-auth-nonadmin-1440.png'))


# ---------------------------------------------------------------------------
# 2. Admin & chargement (override local ignoré)
# ---------------------------------------------------------------------------
def test_admin_loading(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')
    open_profile(page)
    page.locator('#profile-signin-btn').click()
    wait_sync(page, 'Synchronisé', timeout=8000)
    wait_chip(page, ADMIN_NAME)
    wait_modal_closed(page)

    labels = page.locator('.nav-link__label').all_inner_texts()
    check('Administration' in labels, 'admin : entrée Administration visible', str(labels))

    open_profile(page)
    link = page.locator('.profile-modal a[href="#/admin"]')
    check(link.count() == 1 and 'Administration partagée' in link.inner_text(), 'modale profil : lien Administration partagée')
    page.locator('.profile-modal [data-modal-close]').last.click()
    wait_modal_closed(page)

    goto_admin(page)
    wait_admin_sync(page, 'synced')
    banner = page.locator('.admin-banner--shared')
    check(banner.count() == 1, 'bandeau Administration partagée présent')
    check('Administration partagée — Cloud Firestore' in banner.inner_text(), 'bandeau : titre Firestore')
    check(ADMIN_NAME in banner.inner_text(), 'bandeau : identité administrateur')
    check('Surcharges synchronisées' in admin_sync_text(page), 'badge : Surcharges synchronisées', admin_sync_text(page))

    stats = page.locator('.admin-stat strong').all_inner_texts()
    check(stats == ['37', '0', '0', '0'], 'stats initiales : 37 albums, 0 surcharge', str(stats))
    check(admin_rows(page).count() == 37, 'tableau : 37 albums de base')
    table_text = page.locator('.admin-table').inner_text()
    check(ORIG_TITLE_B in table_text, 'override local ignoré dans le tableau partagé')
    check('Titre Local Ignoré' not in table_text, 'titre de l’override local absent du tableau')
    local = json.loads(page.evaluate("(k) => localStorage.getItem(k)", LOCAL_OVERRIDES_KEY))
    local_title = local['updated'][CID_B]['title_fr']
    check(local_title == 'Titre Local Ignoré', 'override local laissé intact dans localStorage', str(local_title))
    check(page.locator('.admin-table tbody tr', has_text=ORIG_TITLE_B).count() == 1, 'ligne de base CID_B présente')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-admin-1440.png'))


# ---------------------------------------------------------------------------
# 3. Création partagée
# ---------------------------------------------------------------------------
def test_create_shared(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')

    open_add_form(page)
    check('Enregistré dans Firestore et publié pour tous les visiteurs' in page.locator('#comic-form').inner_text(), 'formulaire : lede partagée')
    fill_new_comic(page, 'Album Partagé Test', year=2024)
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-form-1440.png'))
    submit_form(page)
    wait_toast(page, 'Album ajouté au catalogue partagé.')
    wait_form_closed(page)

    wait_override(page, 'album-partage-test')
    doc = get_overrides(page)['album-partage-test']
    check(doc['kind'] == 'created', 'document créé : kind=created', str(doc.get('kind')))
    check(doc['updated_by'] == UID, 'document créé : updated_by = uid')
    check(doc['updated_by_name'] == ADMIN_NAME, 'document créé : updated_by_name')
    assert_iso(doc['updated_at'], 'document créé : updated_at ISO')
    check(doc['comic']['id'] == 'album-partage-test', 'document créé : comic.id cohérent')
    check(doc['comic']['data_status'] == 'shared', 'document créé : data_status=shared')

    page.wait_for_function("() => document.querySelectorAll('.admin-table tbody tr').length === 38", timeout=6000)
    row = page.locator('.admin-table tbody tr', has_text='Album Partagé Test')
    check(row.count() == 1, 'tableau : ligne du nouvel album')
    check('Ajout partagé' in row.inner_text(), 'tableau : badge Ajout partagé')
    check('par Alex Lecteur' in row.inner_text(), 'tableau : métadonnées auteur/date', row.inner_text()[:200])

    page.goto(BASE_URL + '#/comic/album-partage-test', wait_until='domcontentloaded')
    page.wait_for_function("() => document.querySelector('#page-root')?.textContent.includes('Album Partagé Test')", timeout=7000)
    detail_text = page.locator('#page-root').inner_text()
    check('Album ajouté par un administrateur.' in detail_text, 'fiche : encart album ajouté par un administrateur')
    check('PARTAGÉ' in page.locator('#page-root').inner_html(), 'fiche : couverture générée marquée PARTAGÉ')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-comic-shared-1440.png'))

    page.reload(wait_until='domcontentloaded')
    wait_ready(page)
    page.wait_for_function("() => document.querySelector('#page-root')?.textContent.includes('Album Partagé Test')", timeout=8000)
    check('album-partage-test' in get_overrides(page), 'rechargement : surcharge toujours dans Firestore simulé')
    check('Album ajouté par un administrateur.' in page.locator('#page-root').inner_text(), 'rechargement : fiche toujours partagée')


# ---------------------------------------------------------------------------
# 4. Modification base + métadonnées + temps réel public + restauration
# ---------------------------------------------------------------------------
def test_update_and_restore(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')

    pub_ctx = build_ctx(ctx.browser)
    pub, pub_errors = new_page(pub_ctx)
    try:
        pub.goto(BASE_URL + f'#/comic/{CID_B}', wait_until='domcontentloaded')
        wait_ready(pub)
        wait_sync(pub, 'Mode invité')
        pub.wait_for_function("(t) => document.querySelector('#page-root')?.textContent.includes(t)", arg=ORIG_TITLE_B, timeout=7000)

        new_title = 'Unthinkable — Version Partagée'
        page.locator(f'[data-admin-edit="{CID_B}"]').click()
        page.wait_for_selector('#comic-form')
        check(page.locator('#comic-form [name="title_fr"]').input_value() == ORIG_TITLE_B, 'édition : formulaire pré-rempli')
        page.locator('#comic-form [name="title_fr"]').fill(new_title)
        submit_form(page)
        wait_toast(page, 'Album enregistré dans le catalogue partagé.')
        wait_form_closed(page)

        wait_override(page, CID_B)
        doc = get_overrides(page)[CID_B]
        check(doc['kind'] == 'updated', 'modification base : kind=updated', str(doc.get('kind')))
        check(doc['updated_by'] == UID and doc['updated_by_name'] == ADMIN_NAME, 'modification : métadonnées auteur')
        assert_iso(doc['updated_at'], 'modification : updated_at ISO')

        row = page.locator('.admin-table tbody tr', has_text=new_title)
        check(row.count() == 1, 'tableau : nouveau titre affiché')
        check('Modifié' in row.inner_text() and 'par Alex Lecteur' in row.inner_text(), 'tableau : badge Modifié + méta', row.inner_text()[:200])

        # Propagation simulée vers le contexte public (stockages mock isolés par contexte).
        push_remote(pub, doc)
        pub.wait_for_function("(t) => document.querySelector('#page-root')?.textContent.includes(t)", arg=new_title, timeout=6000)
        check(new_title in pub.locator('#page-root').inner_text(), 'public : nouveau titre visible sans rechargement')

        page.locator(f'[data-admin-restore="{CID_B}"]').click()
        page.wait_for_selector('#confirm-restore-btn')
        confirm_text = page.locator('.confirm').inner_text()
        check('la fiche JSON d’origine redeviendra la référence pour tous les visiteurs.' in confirm_text, 'confirmation restauration : texte attendu', confirm_text[:240])
        page.locator('#confirm-restore-btn').click()
        wait_toast(page, 'Album restauré pour tous les visiteurs.')
        wait_modal_closed(page)
        wait_override_absent(page, CID_B)

        remove_remote(pub, CID_B)
        pub.wait_for_function("(t) => document.querySelector('#page-root')?.textContent.includes(t)", arg=ORIG_TITLE_B, timeout=6000)
        check(ORIG_TITLE_B in pub.locator('#page-root').inner_text(), 'public : titre d’origine restauré')
        page.wait_for_function("(t) => document.querySelector('.admin-table')?.textContent.includes(t)", arg=ORIG_TITLE_B, timeout=6000)
        check(page.locator('.admin-table tbody tr', has_text=ORIG_TITLE_B).count() == 1, 'admin : titre d’origine restauré')
        check(not page.locator('.admin-table tbody tr', has_text=new_title).count(), 'admin : titre modifié retiré')
        check(not pub_errors, 'contexte public : aucune erreur console/page', str(pub_errors))
    finally:
        pub_ctx.close()


# ---------------------------------------------------------------------------
# 5. Suppression base + albums masqués + restauration
# ---------------------------------------------------------------------------
def test_delete_base_and_hidden(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')

    pub_ctx = build_ctx(ctx.browser)
    pub, pub_errors = new_page(pub_ctx)
    try:
        pub.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
        wait_ready(pub)
        wait_sync(pub, 'Mode invité')
        wait_collection_total(pub, 37)

        page.locator(f'[data-admin-delete="{CID_C}"]').click()
        page.wait_for_selector('#confirm-delete-btn')
        confirm_text = page.locator('.confirm').inner_text()
        check('masqué pour tous les visiteurs' in confirm_text, 'confirmation suppression : pour tous les visiteurs')
        check('JSON de base reste intact' in confirm_text, 'confirmation suppression : JSON de base intact')
        check('réversible' in confirm_text, 'confirmation suppression : réversible')
        page.locator('#confirm-delete-btn').click()
        wait_toast(page, 'Album masqué pour tous les visiteurs.')
        wait_modal_closed(page)
        wait_override(page, CID_C)

        doc = get_overrides(page)[CID_C]
        check(doc['kind'] == 'deleted', 'suppression base : kind=deleted')
        check(doc['comic'] is None, 'suppression base : comic=null (tombstone)')
        check(doc['updated_by'] == UID, 'suppression base : auteur enregistré')
        page.wait_for_function("() => document.querySelectorAll('.admin-table tbody tr').length === 36", timeout=6000)
        check(admin_rows(page).count() == 36, 'admin : 36 albums visibles')

        push_remote(pub, doc)
        wait_collection_total(pub, 36)
        check(ORIG_TITLE_C not in pub.locator('#page-root').inner_text(), 'public : album masqué absent')

        toggle = page.locator('[data-admin-toggle-hidden]')
        check(toggle.count() == 1 and 'Afficher les albums masqués (1)' in toggle.inner_text(), 'bascule albums masqués (1) visible', toggle.inner_text() if toggle.count() else '')
        toggle.click()
        page.wait_for_function("() => document.querySelectorAll('.admin-row--hidden').length === 1", timeout=4000)
        hidden_row = page.locator('.admin-row--hidden')
        check('Masqué' in hidden_row.inner_text(), 'ligne masquée : badge Masqué')
        check(hidden_row.locator('[data-admin-restore]').count() == 1, 'ligne masquée : bouton Restaurer')
        page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-hidden-1440.png'))

        hidden_row.locator('[data-admin-restore]').click()
        page.wait_for_selector('#confirm-restore-btn')
        check('réapparaîtra pour tous les visiteurs' in page.locator('.confirm').inner_text(), 'confirmation restauration : réapparaît pour tous')
        page.locator('#confirm-restore-btn').click()
        wait_toast(page, 'Album restauré pour tous les visiteurs.')
        wait_modal_closed(page)
        wait_override_absent(page, CID_C)
        page.wait_for_function("() => document.querySelectorAll('.admin-table tbody tr').length === 37", timeout=6000)
        check(page.locator('.admin-row--hidden').count() == 0, 'restauration : plus de ligne masquée')
        check(page.locator('[data-admin-toggle-hidden]').count() == 0, 'restauration : bascule masquée disparue')

        remove_remote(pub, CID_C)
        wait_collection_total(pub, 37)
        check(ORIG_TITLE_C in pub.locator('#page-root').inner_text(), 'public : album restauré visible')
        check(not pub_errors, 'contexte public : aucune erreur console/page', str(pub_errors))
    finally:
        pub_ctx.close()


# ---------------------------------------------------------------------------
# 6. Suppression d'un ajout partagé (statut personnel orphelin préservé)
# ---------------------------------------------------------------------------
def test_delete_created(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')
    page.wait_for_function("() => document.querySelectorAll('.admin-table tbody tr').length === 38", timeout=6000)

    page.locator('[data-admin-delete="album-a-supprimer"]').click()
    page.wait_for_selector('#confirm-delete-btn')
    confirm_text = page.locator('.confirm').inner_text()
    check('définitivement retiré du catalogue partagé pour tous les visiteurs' in confirm_text, 'confirmation : retrait définitif partagé')
    check('statuts personnels des lecteurs ne sont pas modifiés' in confirm_text, 'confirmation : statuts personnels intacts')
    page.locator('#confirm-delete-btn').click()
    wait_toast(page, 'Album retiré du catalogue partagé.')
    wait_modal_closed(page)
    wait_override_absent(page, 'album-a-supprimer')
    page.wait_for_function("() => document.querySelectorAll('.admin-table tbody tr').length === 37", timeout=6000)
    check('Album à Supprimer' not in page.locator('.admin-table').inner_text(), 'admin : ajout partagé retiré')

    pub_ctx = build_ctx(
        ctx.browser,
        storage={
            'mock_fb:overrides': json.dumps(
                {'album-a-supprimer': override_doc('created', 'album-a-supprimer', make_comic('album-a-supprimer', 'Album à Supprimer'))}
            ),
            'marvel_archive_v1:personal:guest': personal_payload(
                {'album-a-supprimer': personal_record('owned')}
            ),
        },
    )
    pub, pub_errors = new_page(pub_ctx)
    try:
        pub.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
        wait_ready(pub)
        wait_sync(pub, 'Mode invité')
        wait_collection_total(pub, 38)
        select = pub.locator('select[data-status-select="album-a-supprimer"]').first
        check(select.count() == 1 and select.input_value() == 'owned', 'visiteur : statut personnel appliqué à l’ajout partagé')
        check(storage_items(pub, 'guest').get('album-a-supprimer', {}).get('status') == 'owned', 'visiteur : statut personnel stocké')

        remove_remote(pub, 'album-a-supprimer')
        wait_collection_total(pub, 37)
        check('Album à Supprimer' not in pub.locator('#page-root').inner_text(), 'visiteur : ajout partagé retiré du catalogue')
        kept = storage_items(pub, 'guest').get('album-a-supprimer', {})
        check(kept.get('status') == 'owned', 'visiteur : statut personnel orphelin conservé intact', str(kept))
        check(not pub_errors, 'contexte public : aucune erreur console/page', str(pub_errors))
    finally:
        pub_ctx.close()


# ---------------------------------------------------------------------------
# 7. Reset global renforcé (succès puis échec partiel)
# ---------------------------------------------------------------------------
def test_reset_reinforced(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')

    reset_btn = page.locator('[data-admin-reset]')
    check(reset_btn.count() == 1 and reset_btn.is_enabled(), 'reset : bouton actif avec 3 surcharges')
    reset_btn.click()
    page.wait_for_selector('#reset-confirm-input')
    input_el = page.locator('#reset-confirm-input')
    confirm_btn = page.locator('#confirm-reset-btn')
    check(confirm_btn.is_disabled(), 'reset : bouton confirmer désactivé à vide')
    for invalid in ['reinitialiser', 'REINITIALISER', 'RÉINITIALISERX', 'RÉINITIALISE']:
        input_el.fill(invalid)
        check(confirm_btn.is_disabled(), f'reset : saisie « {invalid} » refusée')
    input_el.fill('RÉINITIALISER')
    check(confirm_btn.is_enabled(), 'reset : saisie exacte RÉINITIALISER active le bouton')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-reset-1440.png'))
    confirm_btn.click()
    wait_toast(page, 'Surcharges partagées réinitialisées : catalogue JSON de base restauré.')
    wait_modal_closed(page)
    page.wait_for_function("() => Object.keys(window.__MARVEL_MOCK__.getOverrides()).length === 0", timeout=6000)
    check(page.evaluate("() => Object.keys(window.__MARVEL_MOCK__.getOverrides()).length") == 0, 'reset : Firestore simulé vide')
    page.wait_for_function("() => document.querySelectorAll('.admin-table tbody tr').length === 37", timeout=6000)
    table_text = page.locator('.admin-table').inner_text()
    check(ORIG_TITLE_B in table_text and ORIG_TITLE_C in table_text, 'reset : catalogue de base restauré')
    check('Reset Ajout' not in table_text, 'reset : ajout partagé supprimé')
    clear_toasts(page)

    # Échec partiel simulé : 2 surcharges, arrêt après 1 suppression.
    page.evaluate(
        """(docs) => {
            for (const doc of docs) window.__MARVEL_MOCK__.pushCatalogRemote(doc);
        }""",
        [
            override_doc('updated', CID_A, base_comic(CID_A, title_fr='Reset Partiel A'), ts=T2),
            override_doc('updated', CID_B, base_comic(CID_B, title_fr='Reset Partiel B'), ts=T2),
        ],
    )
    page.wait_for_function("() => Object.keys(window.__MARVEL_MOCK__.getOverrides()).length === 2", timeout=5000)
    page.wait_for_timeout(100)
    page.evaluate("window.__MARVEL_MOCK__.setFlag('failCatalogResetAfter', 1)")
    page.locator('[data-admin-reset]').click()
    page.wait_for_selector('#reset-confirm-input')
    page.locator('#reset-confirm-input').fill('RÉINITIALISER')
    page.locator('#confirm-reset-btn').click()
    page.wait_for_selector('#reset-confirm-errors:not([hidden])', timeout=6000)
    err_text = page.locator('#reset-confirm-errors').inner_text()
    check('Réinitialisation interrompue' in err_text, 'reset partiel : message d’interruption', err_text)
    check('1 surcharge reste présente' in err_text, 'reset partiel : compteur restant réel', err_text)
    check(page.locator('#reset-confirm-input').is_enabled(), 'reset partiel : saisie réactivée')
    check(page.locator('#confirm-reset-btn').is_enabled(), 'reset partiel : bouton réactivé')
    remaining = page.evaluate("() => Object.keys(window.__MARVEL_MOCK__.getOverrides()).length")
    check(remaining == 1, 'reset partiel : 1 surcharge encore côté serveur', str(remaining))
    check(
        not any('Surcharges partagées réinitialisées' in t for t in toast_texts(page)),
        'reset partiel : aucun toast de succès',
        str(toast_texts(page)),
    )
    check(page.locator('#reset-confirm-input').count() == 1, 'reset partiel : modale restée ouverte')

    page.evaluate("window.__MARVEL_MOCK__.setFlag('failCatalogResetAfter', null)")
    page.locator('#confirm-reset-btn').click()
    wait_toast(page, 'Surcharges partagées réinitialisées : catalogue JSON de base restauré.')
    wait_modal_closed(page)
    page.wait_for_function("() => Object.keys(window.__MARVEL_MOCK__.getOverrides()).length === 0", timeout=6000)
    page.wait_for_function("() => document.querySelectorAll('.admin-table tbody tr').length === 37", timeout=6000)
    table_text = page.locator('.admin-table').inner_text()
    check(ORIG_TITLE_A in table_text and ORIG_TITLE_B in table_text, 'reset final : fiches de base restaurées')


# ---------------------------------------------------------------------------
# 8. Validation & tailles (couverture, document 900 Ko)
# ---------------------------------------------------------------------------
def test_validation_and_limits(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')
    open_add_form(page)

    submit_form(page)
    page.wait_for_selector('#comic-form-errors:not([hidden])')
    err = page.locator('#comic-form-errors').inner_text()
    check('Le titre français est obligatoire' in err, 'formulaire vide : titre obligatoire')
    check('année originale' in err, 'formulaire vide : année originale')
    check('Sélectionnez au moins une collection' in err, 'formulaire vide : collection obligatoire')
    check(get_overrides(page) == {}, 'formulaire vide : aucune écriture')

    # Upload valide (image de test) puis retrait.
    page.locator('#comic-form input[type="file"]').set_input_files(FIXTURE_COVER)
    page.wait_for_selector('#comic-cover-preview img', timeout=6000)
    cover_val = page.locator('#comic-form input[name="cover"]').input_value()
    check(cover_val.startswith('data:image/'), 'upload valide : couverture data URL préparée')
    check(page.locator('#comic-cover-remove').is_visible(), 'upload valide : bouton Retirer visible')
    page.locator('#comic-cover-remove').click()
    check(page.locator('#comic-form input[name="cover"]').input_value() == '', 'retrait couverture : champ vidé')

    # Fichier non image refusé.
    page.locator('#comic-form input[type="file"]').set_input_files(
        {'name': 'note.txt', 'mimeType': 'text/plain', 'buffer': b'pas une image'}
    )
    page.wait_for_selector('#comic-form-errors:not([hidden])')
    check('doit être une image' in page.locator('#comic-form-errors').inner_text(), 'fichier non image refusé')

    fill_new_comic(page, 'Test Taille', year=2024)

    # Document > 900 Ko (résumé géant) : refus client avant écriture.
    page.evaluate(
        """() => {
            const el = document.querySelector('#comic-form textarea[name="summary"]');
            el.value = 'x'.repeat(950000);
        }"""
    )
    submit_form(page)
    page.wait_for_function(
        "() => document.querySelector('#comic-form-errors')?.textContent.includes('Document trop volumineux')",
        timeout=6000,
    )
    err = page.locator('#comic-form-errors').inner_text()
    check('Document trop volumineux (limite 900 Ko)' in err, 'document > 900 Ko : message de rejet', err[:200])
    check(get_overrides(page) == {}, 'document > 900 Ko : aucune écriture')
    check(page.locator('#comic-form button[type="submit"]').is_enabled(), 'document > 900 Ko : bouton réactivé')

    # Couverture data URL > 600 000 caractères : refus avant écriture.
    page.evaluate(
        """() => {
            const summary = document.querySelector('#comic-form textarea[name="summary"]');
            summary.value = '';
            const cover = document.querySelector('#comic-form input[name="cover"]');
            cover.value = 'data:image/png;base64,' + 'A'.repeat(600000);
        }"""
    )
    submit_form(page)
    page.wait_for_function(
        "() => document.querySelector('#comic-form-errors')?.textContent.includes('limite de publication partagée')",
        timeout=5000,
    )
    err = page.locator('#comic-form-errors').inner_text()
    check('420 Ko / 600 000 caractères' in err, 'couverture > 600 000 caractères : message de limite', err[:200])
    check(get_overrides(page) == {}, 'couverture trop longue : aucune écriture')

    page.locator('#comic-form .form__footer [data-modal-close]').click()
    wait_modal_closed(page)


# ---------------------------------------------------------------------------
# 9. Refus d'écriture / claim perdu
# ---------------------------------------------------------------------------
def test_write_refusals(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')

    page.evaluate("window.__MARVEL_MOCK__.setFlag('failNextCatalogWrite', true)")
    open_add_form(page)
    fill_new_comic(page, 'Refus Test', year=2024)
    submit_form(page)
    page.wait_for_selector('#comic-form-errors:not([hidden])', timeout=6000)
    err = page.locator('#comic-form-errors').inner_text()
    check('Cloud Firestore est momentanément injoignable' in err, 'refus écriture : message traduit', err[:200])
    check(get_overrides(page) == {}, 'refus écriture : aucune donnée écrite')
    check(page.locator('#comic-form').count() == 1, 'refus écriture : modale restée ouverte')
    check(page.locator('#comic-form button[type="submit"]').is_enabled(), 'refus écriture : bouton réactivé')

    submit_form(page)
    wait_toast(page, 'Album ajouté au catalogue partagé.')
    wait_form_closed(page)
    wait_override(page, 'refus-test')
    check('refus-test' in get_overrides(page), 'nouvelle tentative : écriture réussie')

    # Claim perdu avant soumission : refus permission-denied.
    page.wait_for_function("() => document.querySelector('.admin-sync')?.dataset.syncStatus === 'synced'", timeout=6000)
    open_add_form(page)
    fill_new_comic(page, 'Refus Claim', year=2025)
    page.evaluate('window.__MARVEL_MOCK__.setAdmins([])')
    submit_form(page)
    page.wait_for_function(
        "() => document.querySelector('#comic-form-errors')?.textContent.includes('Droits administrateur requis')",
        timeout=6000,
    )
    err = page.locator('#comic-form-errors').inner_text()
    check('Droits administrateur requis (custom claim admin)' in err, 'claim perdu : message permission-denied', err[:200])
    check(list(get_overrides(page).keys()) == ['refus-test'], 'claim perdu : catalogue inchangé', str(list(get_overrides(page).keys())))
    check(page.locator('#comic-form button[type="submit"]').is_enabled(), 'claim perdu : bouton réactivé')
    page.locator('#comic-form .form__footer [data-modal-close]').click()
    wait_modal_closed(page)

    page.reload(wait_until='domcontentloaded')
    wait_ready(page)
    page.wait_for_selector('.access-denied', timeout=8000)
    denied = page.locator('.access-denied').inner_text()
    check('ne dispose pas du droit' in denied, 'rechargement sans claim : administration refusée')
    labels = page.locator('.nav-link__label').all_inner_texts()
    check('Administration' not in labels, 'rechargement sans claim : nav sans Administration', str(labels))


# ---------------------------------------------------------------------------
# 10. Hors-ligne puis reconnexion (écriture en file)
# ---------------------------------------------------------------------------
def test_offline_reconnect(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')

    ctx.set_offline(True)
    wait_admin_sync(page, 'offline', timeout=5000)
    sync_text = admin_sync_text(page)
    check('Hors ligne — surcharges en cache' in sync_text, 'hors-ligne : badge cache', sync_text)
    reset_btn = page.locator('[data-admin-reset]')
    check(reset_btn.is_disabled(), 'hors-ligne : reset désactivé')
    check('Connexion requise' in (reset_btn.get_attribute('title') or ''), 'hors-ligne : reset explique pourquoi', reset_btn.get_attribute('title') or '')

    open_add_form(page)
    fill_new_comic(page, 'Album Hors Ligne', year=2023)
    submit_form(page)
    wait_form_closed(page)
    wait_toast(page, 'Hors-ligne : modification en attente de synchronisation.')
    wait_override_absent(page, 'album-hors-ligne')
    outbox = get_catalog_outbox(page)
    check('album-hors-ligne' in outbox, 'hors-ligne : écriture dans la file', str(list(outbox.keys())))
    page.wait_for_function(
        "() => document.querySelector('.admin-table')?.textContent.includes('Album Hors Ligne')",
        timeout=5000,
    )
    check(admin_rows(page).count() == 38, 'hors-ligne : album en attente visible localement')
    check('Hors ligne' in admin_sync_text(page), 'hors-ligne : badge toujours hors-ligne', admin_sync_text(page))

    ctx.set_offline(False)
    wait_admin_sync(page, 'synced', timeout=9000)
    wait_toast(page, 'Album ajouté au catalogue partagé.')
    wait_override(page, 'album-hors-ligne')
    check(get_catalog_outbox(page) == {}, 'retour réseau : file vidée')
    docs = get_overrides(page)
    check(docs['album-hors-ligne']['kind'] == 'created', 'retour réseau : surcharge créée côté serveur')
    check(docs['album-hors-ligne']['updated_by'] == UID, 'retour réseau : auteur enregistré')


# ---------------------------------------------------------------------------
# 10b. Rejet au retour réseau (claim perdu) → rollback serveur
# ---------------------------------------------------------------------------
def test_offline_rejected_on_reconnect(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')

    ctx.set_offline(True)
    wait_admin_sync(page, 'offline', timeout=5000)
    open_add_form(page)
    fill_new_comic(page, 'Album Rejete Hors Ligne', year=2023)
    submit_form(page)
    wait_form_closed(page)
    wait_toast(page, 'Hors-ligne : modification en attente de synchronisation.')
    page.wait_for_function(
        "() => document.querySelector('.admin-table')?.textContent.includes('Album Rejete Hors Ligne')",
        timeout=5000,
    )
    check('album-rejete-hors-ligne' in get_catalog_outbox(page), 'rejet : écriture en attente dans la file')

    page.evaluate('window.__MARVEL_MOCK__.setAdmins([])')
    ctx.set_offline(False)
    page.wait_for_function(
        "() => Object.keys(window.__MARVEL_MOCK__.getCatalogOutbox()).length === 0", timeout=8000
    )
    wait_toast(page, 'Droits administrateur requis (custom claim admin)')
    wait_admin_sync(page, 'error', timeout=8000)
    sync_text = admin_sync_text(page)
    check('Surcharges partagées inaccessibles' in sync_text, 'rejet : état erreur affiché', sync_text)
    check('Droits administrateur requis' in sync_text, 'rejet : détail permission-denied', sync_text)
    page.wait_for_function("() => document.querySelectorAll('.admin-table tbody tr').length === 37", timeout=7000)
    check('Album Rejete Hors Ligne' not in page.locator('.admin-table').inner_text(), 'rejet : rollback du catalogue affiché')
    check(get_overrides(page) == {}, 'rejet : aucune donnée serveur modifiée')


# ---------------------------------------------------------------------------
# 11. Lecture impossible + Réessayer (admin)
# ---------------------------------------------------------------------------
def test_read_denied_retry(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'error', timeout=7000)
    sync_text = admin_sync_text(page)
    check('Surcharges partagées inaccessibles' in sync_text, 'lecture refusée : bandeau erreur', sync_text)
    check('Droits administrateur requis' in sync_text, 'lecture refusée : détail traduit', sync_text)
    retry = page.locator('[data-admin-retry]')
    check(retry.count() == 1 and retry.is_visible(), 'lecture refusée : bouton Réessayer visible')
    check(admin_rows(page).count() == 37, 'lecture refusée : catalogue de base disponible')
    check('Titre Rentré Après Réessai' not in page.locator('.admin-table').inner_text(), 'lecture refusée : surcharges non chargées')

    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_collection_total(page, 37)
    check(page.locator('select[data-status-select]').count() == 37, 'lecture refusée : collection publique toujours consultable')

    goto_admin(page)
    wait_admin_sync(page, 'error', timeout=5000)
    page.evaluate("window.__MARVEL_MOCK__.setFlag('catalogReadDenied', false)")
    page.locator('[data-admin-retry]').click()
    wait_admin_sync(page, 'synced', timeout=8000)
    check('Surcharges synchronisées' in admin_sync_text(page), 'réessai : badge synchronisé')
    page.wait_for_function(
        "() => document.querySelector('.admin-table')?.textContent.includes('Titre Rentré Après Réessai')",
        timeout=6000,
    )
    row = page.locator('.admin-table tbody tr', has_text='Titre Rentré Après Réessai')
    check(row.count() == 1 and 'Modifié' in row.inner_text(), 'réessai : surcharge affichée avec badge Modifié')


# ---------------------------------------------------------------------------
# 11b. Lecture refusée côté visiteur public
# ---------------------------------------------------------------------------
def test_read_denied_visitor(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')
    wait_collection_total(page, 37)
    page.wait_for_timeout(400)
    check(page.locator('select[data-status-select]').count() == 37, 'visiteur : catalogue de base affiché')
    labels = page.locator('.nav-link__label').all_inner_texts()
    check('Administration' not in labels, 'visiteur : aucune entrée Administration', str(labels))


# ---------------------------------------------------------------------------
# 12. Temps réel multi-admin (dernier écrivain gagne)
# ---------------------------------------------------------------------------
def test_multi_admin_realtime(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')
    open_add_form(page)
    fill_new_comic(page, 'Album Multi Admin', year=2024)
    submit_form(page)
    wait_toast(page, 'Album ajouté au catalogue partagé.')
    wait_form_closed(page)
    wait_override(page, 'album-multi-admin')
    doc_a = get_overrides(page)['album-multi-admin']

    ctx_b = build_ctx(ctx.browser, storage=admin_storage())
    page_b, errors_b = new_page(ctx_b)
    try:
        login(page_b)
        goto_admin(page_b)
        wait_admin_sync(page_b, 'synced')
        check(admin_rows(page_b).count() == 37, 'admin B : 37 albums initiaux')

        push_remote(page_b, doc_a)
        page_b.wait_for_function(
            "() => document.querySelector('.admin-table')?.textContent.includes('Album Multi Admin')",
            timeout=6000,
        )
        row_b = page_b.locator('.admin-table tbody tr', has_text='Album Multi Admin')
        check(row_b.count() == 1 and 'par Alex Lecteur' in row_b.inner_text(), 'admin B : création reçue sans rechargement')

        page_b.locator('[data-admin-edit="album-multi-admin"]').click()
        page_b.wait_for_selector('#comic-form')
        page_b.locator('#comic-form [name="title_fr"]').fill('Album Multi Admin — Version B')
        page_b.locator('#comic-form button[type="submit"]').click()
        wait_toast(page_b, 'Album enregistré dans le catalogue partagé.')
        wait_form_closed(page_b)
        page_b.wait_for_function(
            "(id) => window.__MARVEL_MOCK__.getOverrides()[id]?.comic?.title_fr === 'Album Multi Admin — Version B'",
            arg='album-multi-admin',
            timeout=6000,
        )
        doc_b = get_overrides(page_b)['album-multi-admin']
        check(doc_b['kind'] == 'created' and doc_b['updated_by_name'] == ADMIN_NAME, 'admin B : écriture kind=created conservée')

        push_remote(page, doc_b)
        page.wait_for_function(
            "() => document.querySelector('.admin-table')?.textContent.includes('Album Multi Admin — Version B')",
            timeout=6000,
        )
        check(page.locator('.admin-table tbody tr', has_text='Album Multi Admin — Version B').count() == 1, 'admin A : version de B reçue sans rechargement')

        doc_c = dict(doc_b)
        doc_c['comic'] = dict(doc_b['comic'])
        doc_c['comic']['title_fr'] = 'Album Multi Admin — Version B2'
        doc_c['updated_by'] = UID_B
        doc_c['updated_by_name'] = 'Benoît Admin'
        doc_c['updated_at'] = '2026-12-19T12:00:00.000Z'
        push_remote(page, doc_c)
        push_remote(page_b, doc_c)
        for label, target in (('admin A', page), ('admin B', page_b)):
            target.wait_for_function(
                "() => document.querySelector('.admin-table')?.textContent.includes('Album Multi Admin — Version B2')",
                timeout=6000,
            )
            row = target.locator('.admin-table tbody tr', has_text='Album Multi Admin — Version B2')
            check(row.count() == 1 and 'par Benoît Admin' in row.inner_text(), f'{label} : dernier écrivain + métadonnées mises à jour')
        saved = get_overrides(page)['album-multi-admin']
        check(saved['updated_by'] == UID_B and saved['updated_by_name'] == 'Benoît Admin', 'admin A : métadonnées serveur mises à jour')
        check(not errors_b, 'admin B : aucune erreur console/page', str(errors_b))
    finally:
        ctx_b.close()


# ---------------------------------------------------------------------------
# 13. Visiteur public (surcharges en direct + premier chargement hors-ligne)
# ---------------------------------------------------------------------------
def test_public_visitor(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    wait_sync(page, 'Mode invité')
    wait_collection_total(page, 37)
    text = page.locator('#page-root').inner_text()
    check('Titre Public Modifié' in text, 'public : surcharge updated appliquée')
    check('Album Public' in text, 'public : surcharge created appliquée')
    check(ORIG_TITLE_C not in text, 'public : surcharge deleted appliquée')
    labels = page.locator('.nav-link__label').all_inner_texts()
    check('Administration' not in labels, 'public : aucune entrée Administration', str(labels))

    # Mise à jour distante en direct, sans rechargement.
    push_remote(page, override_doc('updated', CID_A, base_comic(CID_A, title_fr='Titre Public En Direct'), ts=T2))
    page.wait_for_function(
        "() => document.querySelector('#page-root')?.textContent.includes('Titre Public En Direct')", timeout=6000
    )
    check('Titre Public En Direct' in page.locator('#page-root').inner_text(), 'public : surcharge reçue en direct')
    wait_collection_total(page, 37)

    remove_remote(page, 'album-public')
    wait_collection_total(page, 36)
    check('Album Public' not in page.locator('#page-root').inner_text(), 'public : suppression distante en direct')

    # Premier chargement hors-ligne : aucune surcharge en cache, catalogue JSON de base.
    ctx_off = build_ctx(ctx.browser)
    ctx_off.add_init_script(
        script="Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false, configurable: true });"
    )
    off, off_errors = new_page(ctx_off)
    try:
        off.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
        wait_ready(off)
        wait_sync(off, 'Mode invité')
        wait_collection_total(off, 37)
        off.wait_for_timeout(450)
        check(off.locator('select[data-status-select]').count() == 37, 'premier chargement hors-ligne : catalogue JSON de base affiché')
        check('Album Public' not in off.locator('#page-root').inner_text(), 'premier chargement hors-ligne : aucune surcharge fictive')
        check(off.locator('.sidebar__status-text strong').inner_text().strip() == 'Mode invité', 'premier chargement hors-ligne : aucune fausse synchro')
        check(not off_errors, 'premier chargement hors-ligne : aucune erreur console/page', str(off_errors))
    finally:
        ctx_off.close()


# ---------------------------------------------------------------------------
# 14. Mobile 390 px
# ---------------------------------------------------------------------------
def test_mobile(page, ctx, errors):
    login(page)
    goto_admin(page)
    wait_admin_sync(page, 'synced')
    check(admin_rows(page).count() == 36, 'mobile : 36 albums visibles (1 masqué)')
    check(overflow_x(page) <= 0, 'mobile admin : aucun débordement horizontal', f'overflow={overflow_x(page)}')
    tbody_display = page.evaluate("() => getComputedStyle(document.querySelector('.admin-table tbody')).display")
    check(tbody_display == 'flex', 'mobile admin : tableau en cartes', tbody_display)
    modified_row = page.locator('.admin-table tbody tr', has_text='Titre Mobile Partagé')
    check(modified_row.count() == 1, 'mobile : fiche modifiée visible')
    check('par Alex Lecteur' in modified_row.inner_text(), 'mobile : métadonnées auteur/date visibles')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-mobile-admin-390.png'))

    toggle = page.locator('[data-admin-toggle-hidden]')
    check(toggle.count() == 1 and toggle.is_visible(), 'mobile : bascule albums masqués visible')
    box = toggle.bounding_box()
    check(box and box['x'] >= 0 and box['x'] + box['width'] <= 390.5, 'mobile : bascule dans l’écran', str(box))
    toggle.click()
    page.wait_for_function("() => document.querySelectorAll('.admin-row--hidden').length === 1", timeout=4000)
    hidden = page.locator('.admin-row--hidden')
    check('Masqué' in hidden.inner_text(), 'mobile : album masqué avec badge')
    check(hidden.locator('[data-admin-restore]').is_visible(), 'mobile : bouton Restaurer visible')
    check(overflow_x(page) <= 0, 'mobile albums masqués : aucun débordement', f'overflow={overflow_x(page)}')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-mobile-hidden-390.png'))

    open_add_form(page)
    modal_box = page.locator('.modal').bounding_box()
    check(modal_box and modal_box['x'] >= 0 and modal_box['x'] + modal_box['width'] <= 390.5, 'mobile formulaire : modale dans l’écran', str(modal_box))
    check(overflow_x(page) <= 0, 'mobile formulaire : aucun débordement', f'overflow={overflow_x(page)}')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-mobile-form-390.png'))
    page.locator('.modal__close').click()
    wait_modal_closed(page)

    reset_btn = page.locator('[data-admin-reset]')
    check(reset_btn.is_enabled(), 'mobile : reset actif (2 surcharges)')
    reset_btn.click()
    page.wait_for_selector('#reset-confirm-input')
    modal_box = page.locator('.modal').bounding_box()
    check(modal_box and modal_box['x'] >= 0 and modal_box['x'] + modal_box['width'] <= 390.5, 'mobile reset : modale dans l’écran', str(modal_box))
    input_box = page.locator('#reset-confirm-input').bounding_box()
    check(input_box and input_box['x'] >= 0 and input_box['x'] + input_box['width'] <= 390.5, 'mobile reset : champ de confirmation dans l’écran', str(input_box))
    check(overflow_x(page) <= 0, 'mobile reset : aucun débordement', f'overflow={overflow_x(page)}')
    page.locator('#reset-confirm-input').fill('RÉINITIALISER')
    check(page.locator('#confirm-reset-btn').is_enabled(), 'mobile reset : bouton activé par la saisie')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-mobile-reset-390.png'))
    page.locator('.confirm__actions [data-modal-close]').click()
    wait_modal_closed(page)

    # Perte du claim : écran d'accès restreint sur mobile, sans débordement.
    page.evaluate('window.__MARVEL_MOCK__.setAdmins([])')
    page.reload(wait_until='domcontentloaded')
    wait_ready(page)
    page.wait_for_selector('.access-denied', timeout=8000)
    denied_text = page.locator('.access-denied').inner_text()
    check('Accès' in denied_text and 'restreint' in denied_text, 'mobile claim perdu : accès restreint')
    check(overflow_x(page) <= 0, 'mobile accès restreint : aucun débordement', f'overflow={overflow_x(page)}')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-phase4-mobile-admin-denied-390.png'))


# ---------------------------------------------------------------------------
# Exécution
# ---------------------------------------------------------------------------
def run_regression():
    print('\n▶ 15. Non-régression Phase 1 (14/14) et Phase 3 (17/17)')
    if os.environ.get('SKIP_REGRESSION') == '1':
        print('    (ignorée via SKIP_REGRESSION=1)')
        return True
    specs = [
        ('Phase 1', os.path.join(ROOT, 'tests', 'e2e_phase1.py'), '14/14'),
        ('Phase 3', os.path.join(ROOT, 'tests', 'e2e_phase3.py'), '17/17'),
    ]
    ok = True
    for label, script, expected in specs:
        proc = subprocess.run(
            [sys.executable, '-u', script],
            capture_output=True,
            text=True,
            cwd=ROOT,
        )
        tail = '\n'.join(proc.stdout.strip().splitlines()[-3:])
        passed = proc.returncode == 0 and expected in proc.stdout
        if passed:
            print(f'    ok  {label} : {expected} suites réussies')
            results.append((f'15. Non-régression {label}', True, ''))
        else:
            ok = False
            print(f'    ko  {label} : échec\n{tail}\n{proc.stderr[-600:]}')
            check(False, f'non-régression {label}', tail)
    return ok


def main():
    os.makedirs(SHOTS, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        run_test('1. Accès invité / non-admin', test_access_guest_non_admin, browser)
        run_test(
            '2. Admin & chargement (override local ignoré)',
            test_admin_loading,
            browser,
            storage=admin_storage(
                extra={
                    LOCAL_OVERRIDES_KEY: json.dumps(
                        {
                            'created': {},
                            'updated': {CID_B: base_comic(CID_B, title_fr='Titre Local Ignoré')},
                            'deleted': [],
                        }
                    )
                }
            ),
        )
        run_test('3. Création partagée', test_create_shared, browser)
        run_test('4. Modification base + temps réel + restauration', test_update_and_restore, browser)
        run_test('5. Suppression base + albums masqués', test_delete_base_and_hidden, browser)
        run_test(
            '6. Suppression d’un ajout partagé',
            test_delete_created,
            browser,
            storage=admin_storage(
                {
                    'album-a-supprimer': override_doc(
                        'created', 'album-a-supprimer', make_comic('album-a-supprimer', 'Album à Supprimer')
                    )
                }
            ),
        )
        run_test(
            '7. Reset global renforcé',
            test_reset_reinforced,
            browser,
            storage=admin_storage(
                {
                    'reset-ajout': override_doc(
                        'created', 'reset-ajout', make_comic('reset-ajout', 'Reset Ajout')
                    ),
                    CID_B: override_doc('updated', CID_B, base_comic(CID_B, title_fr='Reset Fiche B'), ts=T2),
                    CID_C: override_doc('deleted', CID_C, ts=T2),
                }
            ),
        )
        run_test('8. Validation & tailles', test_validation_and_limits, browser)
        run_test('9. Refus écriture / claim perdu', test_write_refusals, browser)
        run_test('10. Hors-ligne puis reconnexion', test_offline_reconnect, browser)
        run_test('10b. Rejet au retour réseau (rollback)', test_offline_rejected_on_reconnect, browser)
        run_test(
            '11. Lecture impossible + Réessayer',
            test_read_denied_retry,
            browser,
            flags={'catalogReadDenied': True},
            storage=admin_storage(
                {CID_B: override_doc('updated', CID_B, base_comic(CID_B, title_fr='Titre Rentré Après Réessai'), ts=T2)}
            ),
        )
        run_test('11b. Lecture refusée visiteur public', test_read_denied_visitor, browser, flags={'catalogReadDenied': True})
        run_test('12. Temps réel multi-admin', test_multi_admin_realtime, browser)
        run_test(
            '13. Visiteur public (direct + hors-ligne)',
            test_public_visitor,
            browser,
            storage={
                'mock_fb:overrides': json.dumps(
                    {
                        CID_B: override_doc('updated', CID_B, base_comic(CID_B, title_fr='Titre Public Modifié'), ts=T2),
                        'album-public': override_doc(
                            'created', 'album-public', make_comic('album-public', 'Album Public')
                        ),
                        CID_C: override_doc('deleted', CID_C, ts=T2),
                    }
                )
            },
        )
        run_test(
            '14. Mobile 390 px',
            test_mobile,
            browser,
            viewport={'width': 390, 'height': 844},
            storage=admin_storage(
                {
                    CID_B: override_doc('updated', CID_B, base_comic(CID_B, title_fr='Titre Mobile Partagé'), ts=T2),
                    CID_C: override_doc('deleted', CID_C, ts=T2),
                }
            ),
        )
        browser.close()

    regression_ok = run_regression()

    print('\n' + '=' * 62)
    passed = sum(1 for _, ok, _ in results if ok)
    print(f'RÉSULTAT : {passed}/{len(results)} suites réussies')
    for name, ok, err in results:
        if not ok:
            print(f'  ÉCHEC — {name} : {err}')
    return 0 if passed == len(results) and regression_ok else 1


if __name__ == '__main__':
    raise SystemExit(main())
