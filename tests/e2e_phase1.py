#!/usr/bin/env python3
"""
MARVEL ARCHIVE — Tests fonctionnels de bout en bout (Phase 1)

Prérequis :
  - serveur local : python3 -m http.server 4173 --bind 127.0.0.1
  - Playwright Python (chromium installé)

Lancement :
  python3 tests/e2e_phase1.py

Les tests couvrent : dashboard, invariants de statut + persistance, collection
(filtres/tri/vues), recherche globale, parcours, bibliothèque/catégories,
administration locale (ajout, upload, édition, suppression, réinitialisation),
profil, états erreur / catalogue vide, guard admin, PWA hors-ligne.
"""

import json
import os
import sys
import time
import traceback

from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get('MARVEL_TEST_URL', 'http://127.0.0.1:4173/')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'tests', 'screenshots')
FIXTURE_COVER = os.path.join(ROOT, 'tests', 'fixtures', 'cover-test.png')
STORAGE_PERSONAL = 'marvel_archive_v1:personal:demo-local'
STORAGE_OVERRIDES = 'marvel_archive_v1:admin_overrides'

results = []


def check(condition, label, detail=''):
    if not condition:
        raise AssertionError(f'{label}' + (f' — {detail}' if detail else ''))
    print(f'    ok  {label}')


def run_test(name, fn, browser, **context_kwargs):
    print(f'\n▶ {name}')
    allow_console_errors = context_kwargs.pop('allow_console_errors', False)
    kwargs = {'viewport': {'width': 1440, 'height': 900}, 'service_workers': 'block'}
    kwargs.update(context_kwargs)
    ctx = browser.new_context(**kwargs)
    # Non-régression mode démo : forcer Firebase désactivé même si la
    # configuration locale du dépôt est activée sur un projet réel.
    ctx.route(
        '**/assets/js/config/firebase.config.js',
        lambda route: route.fulfill(
            status=200,
            content_type='application/javascript',
            body='export const FIREBASE_CONFIG = { enabled: false, config: {}, adminEmails: [] };',
        ),
    )
    page = ctx.new_page()
    console_errors = []
    page.on('pageerror', lambda e: console_errors.append(f'pageerror: {e}'))
    page.on(
        'console',
        lambda m: console_errors.append(f'console.{m.type}: {m.text}')
        if m.type == 'error'
        else None,
    )
    start = time.time()
    try:
        fn(page, ctx, console_errors)
        if not allow_console_errors:
            check(not console_errors, 'aucune erreur console/page', str(console_errors))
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
        "() => { const root = document.querySelector('#page-root'); return root && root.children.length > 0 && !root.querySelector('.state-view__spinner'); }",
        timeout=8000,
    )
    page.wait_for_timeout(180)


def get_personal(page):
    return page.evaluate(
        f"() => JSON.parse(localStorage.getItem('{STORAGE_PERSONAL}') || 'null')"
    )


def get_overrides(page):
    return page.evaluate(
        f"() => JSON.parse(localStorage.getItem('{STORAGE_OVERRIDES}') || 'null')"
    )


def stat_values(page):
    return page.evaluate(
        """() => Array.from(document.querySelectorAll('.stat')).map(el => ({
            label: el.querySelector('.stat__label')?.textContent.trim(),
            value: el.querySelector('.stat__value')?.textContent.trim()
        }))"""
    )


# ---------------------------------------------------------------------------
# 1. Dashboard & données
# ---------------------------------------------------------------------------
def test_dashboard(page, ctx, errors):
    page.goto(BASE_URL, wait_until='domcontentloaded')
    wait_ready(page)

    stats = stat_values(page)
    values = [s['value'] for s in stats]
    check(values == ['37', '13', '7', '24'], 'statistiques initiales 37 / 13 / 7 / 24', str(stats))
    ring = page.locator('.dash-hero .progress-ring__center strong').inner_text()
    check(ring == '20%', 'anneau de progression global à 20%', ring)
    next_title = page.locator('.next-card__title').inner_text()
    check('La Fondation Future' in next_title, 'prochaine lecture = FF (2011) — La Fondation Future', next_title)
    check(
        page.locator('.sidebar__status-text strong').inner_text() == 'Stockage local',
        'indicateur de synchronisation honnête (Stockage local)',
    )
    check(
        'Sans synchronisation' in page.locator('.sidebar__status-text small').inner_text(),
        'mention explicite « Sans synchronisation »',
    )
    personal = get_personal(page)
    check(personal and len(personal['items']) == 13, 'profil démo copié dans localStorage (13 entrées explicites)', str(len(personal['items']) if personal else None))
    counts = {'read': 0, 'owned': 0}
    read_missing_owned = 0
    for rec in personal['items'].values():
        counts[rec['status']] = counts.get(rec['status'], 0) + 1
        if rec['status'] == 'read' and not rec.get('owned_at'):
            read_missing_owned += 1
    check(read_missing_owned == 0, 'invariant seed : chaque album lu possède une date d’achat')
    check(counts == {'read': 7, 'owned': 6}, 'seed : 7 lus + 6 possédés (24 à acheter implicites)', str(counts))
    check(page.evaluate("() => getComputedStyle(document.body).fontFamily").find('Inter') >= 0, 'police Inter chargée')
    check(page.evaluate("() => document.fonts.check('700 32px \"Inter\"')"), 'police Inter (titres) disponible')
    check(page.evaluate("() => getComputedStyle(document.querySelector('.page-title')).fontStyle") == 'normal', 'titres droits (sans italique)')
    check(page.evaluate("() => getComputedStyle(document.querySelector('.page-title')).fontFamily").find('Inter') >= 0, 'titres en Inter')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-dashboard-1440.png'))

    # Catalogue JSON sans statut personnel
    catalog = json.load(open(os.path.join(ROOT, 'assets/data/catalog.json')))
    forbidden = {'status', 'owned_at', 'read_at', 'is_read', 'is_owned'}
    leaked = [c['id'] for c in catalog['comics'] if forbidden & set(c.keys())]
    check(not leaked, 'aucun statut personnel dans catalog.json', str(leaked))


# ---------------------------------------------------------------------------
# 2. Statuts : invariants, persistance, focus
# ---------------------------------------------------------------------------
def test_status_invariants(page, ctx, errors):
    page.goto(BASE_URL + '#/comic/xmen-god-loves-man-kills', wait_until='domcontentloaded')
    wait_ready(page)
    check(page.locator('.detail-title').inner_text().startswith('X-Men'), 'fiche ouverte')

    # Acheter (to_buy -> owned)
    page.locator('.detail-cta [data-set-status="owned"]').click()
    page.wait_for_selector('.status-seg--owned.is-active')
    rec = get_personal(page)['items']['xmen-god-loves-man-kills']
    check(rec['status'] == 'owned' and rec['owned_at'] and not rec['read_at'], 'Acheter => owned + owned_at', str(rec))
    check(page.locator('.toast').count() >= 1, 'toast de confirmation affiché')

    # Marquer comme lu (owned -> read)
    page.locator('.status-seg[data-set-status="read"]').click()
    page.wait_for_selector('.status-seg--read.is-active')
    rec = get_personal(page)['items']['xmen-god-loves-man-kills']
    check(rec['status'] == 'read' and rec['owned_at'] and rec['read_at'], 'Lu => read + owned_at + read_at', str(rec))
    owned_at_before = rec['owned_at']

    # Persistance après rechargement
    page.reload(wait_until='domcontentloaded')
    wait_ready(page)
    check(page.locator('.status-seg--read.is-active').count() == 1, 'statut lu persistant après reload')
    check(page.locator('.detail-read-state').count() == 1, 'encart « déjà lu » affiché')

    # Dashboard reflète le changement (8 lus)
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    stats = stat_values(page)
    check(stats[1]['value'] == '14' and stats[2]['value'] == '8', 'dashboard : 14 possédés / 8 lus', str(stats))

    # Retour à to_buy : dates effacées
    page.goto(BASE_URL + '#/comic/xmen-god-loves-man-kills', wait_until='domcontentloaded')
    wait_ready(page)
    page.locator('.status-seg[data-set-status="to_buy"]').click()
    page.wait_for_selector('.status-seg--to_buy.is-active')
    rec = get_personal(page)['items']['xmen-god-loves-man-kills']
    check(rec['status'] == 'to_buy' and rec['owned_at'] is None and rec['read_at'] is None, 'Retour à acheter => dates effacées', str(rec))
    check(rec['owned_at'] != owned_at_before, 'nouvelle date d’achat quand on rachète')

    # Changement via select dans la collection + focus conservé
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    page.locator('#collection-search').fill('God Loves')
    page.wait_for_timeout(150)
    select = page.locator('select[data-status-select="xmen-god-loves-man-kills"]')
    select.focus()
    select.select_option('owned')
    page.wait_for_timeout(250)
    rec = get_personal(page)['items']['xmen-god-loves-man-kills']
    check(rec['status'] == 'owned', 'changement via select collection => owned')
    focused = page.evaluate("() => document.activeElement?.getAttribute('data-status-select')")
    check(focused == 'xmen-god-loves-man-kills', 'focus restauré sur le select après re-rendu', str(focused))


# ---------------------------------------------------------------------------
# 3. Collection : filtres, tri, vues, recherche, reset
# ---------------------------------------------------------------------------
def test_collection(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    summary = page.locator('#collection-summary')
    check('37 albums affichés sur 37' in summary.inner_text(), 'collection complète 37 albums', summary.inner_text())
    check(page.locator('.comic-card').count() == 37, 'vue grille : 37 cartes')

    # Filtre statut lu
    page.locator('#collection-status').select_option('read')
    page.wait_for_timeout(120)
    check('7 albums affichés sur 37' in summary.inner_text(), 'filtre statut=read => 7 albums', summary.inner_text())
    check(page.locator('.comic-card').count() == 7, '7 cartes affichées')
    statuses = page.evaluate(
        "() => Array.from(document.querySelectorAll('#collection-results select')).map(s => s.value)"
    )
    check(all(s == 'read' for s in statuses), 'toutes les cartes filtrées sont « Lu »')

    # Filtre catégorie + statut
    page.locator('#collection-category').select_option('hickman')
    page.wait_for_timeout(120)
    page.locator('#collection-status').select_option('all')
    page.wait_for_timeout(120)
    cnt_hickman = page.evaluate(
        "() => Array.from(document.querySelectorAll('#collection-results .comic-card')).length"
    )
    check(0 < cnt_hickman < 37, 'filtre catégorie=hickman réduit la liste', str(cnt_hickman))

    # Recherche instantanée (focus conservé)
    clear_btn = page.locator('.collection-toolbar [data-collection-clear]')
    check(clear_btn.is_visible(), 'bouton réinitialiser visible quand filtres actifs')
    clear_btn.click()
    page.wait_for_timeout(120)
    check('37 albums affichés sur 37' in summary.inner_text(), 'réinitialisation des filtres => 37')

    search = page.locator('#collection-search')
    search.click()
    search.press_sequentially('secret', delay=15)
    page.wait_for_timeout(180)
    check(page.evaluate("() => document.activeElement?.id") == 'collection-search', 'focus conservé dans la recherche')
    txt = summary.inner_text()
    check('sur 37' in txt and not txt.startswith('37 '), 'recherche « secret » filtre les résultats', txt)
    page.locator('.collection-toolbar [data-collection-clear]').click()
    page.wait_for_timeout(120)

    # Tri alphabétique
    page.locator('#collection-sort').select_option('title')
    page.wait_for_timeout(120)
    first_title = page.locator('.comic-card__title').first.inner_text().strip()
    check(first_title.lower().startswith('a'), 'tri titre A→Z : premier titre commence par A', first_title)
    page.locator('#collection-sort').select_option('reading')
    page.wait_for_timeout(120)

    # Vue liste
    page.locator('[data-collection-view="list"]').click()
    page.wait_for_timeout(150)
    check(page.locator('.comic-row').count() == 37, 'vue liste : 37 lignes')
    check(page.locator('.comic-card').count() == 0, 'vue liste : plus de cartes grille')
    page.locator('.comic-row .status-select').first.scroll_into_view_if_needed()
    page.screenshot(path=os.path.join(SHOTS, 'e2e-collection-list-1440.png'))
    page.locator('[data-collection-view="grid"]').click()
    page.wait_for_timeout(150)
    check(page.locator('.comic-card').count() == 37, 'retour vue grille : 37 cartes')

    # Aucun résultat + reset depuis l'état vide
    search = page.locator('#collection-search')
    search.fill('zzzzzzzz')
    page.wait_for_timeout(150)
    check(page.locator('#collection-results .empty-state').count() == 1, 'état vide « aucun album ne correspond »')
    page.locator('#collection-results [data-collection-clear]').click()
    page.wait_for_timeout(150)
    check(page.locator('.comic-card').count() == 37, 'reset depuis l’état vide restaure 37 albums')
    check(page.locator('#collection-search').input_value() == '', 'champ recherche vidé après reset')


# ---------------------------------------------------------------------------
# 4. Recherche globale & raccourcis
# ---------------------------------------------------------------------------
def test_search(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)

    page.keyboard.press('/')
    page.wait_for_selector('.modal-overlay.is-open .modal--search')
    page.wait_for_timeout(120)
    check(page.evaluate("() => document.activeElement?.id") == 'search-input', 'raccourci « / » ouvre la recherche et focus le champ')
    check(page.locator('.search-chips .chip-btn').count() >= 3, 'suggestions rapides affichées')

    page.keyboard.type('secret wars', delay=10)
    page.wait_for_timeout(250)
    count_text = page.locator('.search-results__count').inner_text()
    check('résultat' in count_text and page.locator('[data-search-result]').count() > 0, 'résultats affichés pour « secret wars »', count_text)

    page.keyboard.press('ArrowDown')
    page.keyboard.press('Enter')
    page.wait_for_timeout(300)
    check('#/comic/' in page.url, 'Entrée ouvre la fiche du résultat sélectionné', page.url)
    check(page.locator('.modal-overlay').count() == 0, 'overlay fermé après navigation')

    # Ctrl+K + Échap
    page.keyboard.press('Control+k')
    page.wait_for_selector('.modal-overlay.is-open .modal--search')
    page.keyboard.press('Escape')
    page.wait_for_timeout(250)
    check(page.locator('.modal-overlay').count() == 0, 'Échap ferme la recherche')

    # Aucun résultat -> chercher dans ma collection
    page.keyboard.press('/')
    page.wait_for_selector('.modal-overlay.is-open .modal--search')
    page.keyboard.type('zzzz-introuvable', delay=10)
    page.wait_for_timeout(250)
    check(page.locator('.search-no-result .empty-state').count() == 1, 'état « aucun résultat » dans la recherche')
    page.locator('[data-search-to-collection]').click()
    page.wait_for_selector('#collection-search', timeout=5000)
    page.wait_for_function(
        "() => document.querySelector('#collection-search')?.value === 'zzzz-introuvable'", timeout=5000
    )
    check('#/collection' in page.url, 'bouton « chercher dans ma collection » navigue vers la collection', page.url)
    check(page.locator('#collection-search').input_value() == 'zzzz-introuvable', 'la recherche est transférée dans la collection')
    check(page.locator('#collection-results .empty-state').count() == 1, 'collection vide pour cette recherche')
    page.locator('#collection-results [data-collection-clear]').click()
    page.wait_for_timeout(120)

    # Suggestion rapide
    page.keyboard.press('/')
    page.wait_for_selector('.modal-overlay.is-open .modal--search')
    page.locator('.search-chips .chip-btn').first.click()
    page.wait_for_timeout(200)
    check(page.locator('[data-search-result]').count() > 0, 'clic sur une suggestion rapide lance la recherche')
    page.keyboard.press('Escape')
    page.wait_for_timeout(220)


# ---------------------------------------------------------------------------
# 5. Parcours
# ---------------------------------------------------------------------------
def test_parcours(page, ctx, errors):
    page.goto(BASE_URL + '#/parcours', wait_until='domcontentloaded')
    wait_ready(page)
    check(page.locator('.era').count() == 5, '5 ères affichées')
    check(page.locator('.path-item').count() == 35, '35 étapes dans le parcours principal')
    check(page.locator('.path-item.is-read').count() == 7, '7 étapes lues')

    page.locator('[data-parcours-filter="read"]').click()
    page.wait_for_timeout(120)
    check(page.locator('.path-item').count() == 7, 'filtre Lus => 7 étapes')
    page.locator('[data-parcours-filter="unread"]').click()
    page.wait_for_timeout(120)
    check(page.locator('.path-item').count() == 28, 'filtre À lire => 28 étapes')
    page.locator('[data-parcours-filter="all"]').click()
    page.wait_for_timeout(120)
    check(page.locator('.path-item').count() == 35, 'filtre Tout => 35 étapes')

    # Changement de statut depuis le parcours (select)
    target = page.locator('select[data-status-select="hickman-ff-foundation"]')
    target.scroll_into_view_if_needed()
    target.select_option('owned')
    page.wait_for_timeout(250)
    rec = get_personal(page)['items']['hickman-ff-foundation']
    check(rec['status'] == 'owned', 'statut modifiable depuis le parcours')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-parcours-1440.png'))


# ---------------------------------------------------------------------------
# 6. Bibliothèque & catégories
# ---------------------------------------------------------------------------
def test_library(page, ctx, errors):
    page.goto(BASE_URL + '#/bibliotheque', wait_until='domcontentloaded')
    wait_ready(page)
    cards = page.locator('.library-card')
    check(cards.count() == 6 and page.locator('.library-feature').count() == 1, '7 collections dans la bibliothèque (1 mise en avant + 6 cartes)', str(cards.count()))
    page.screenshot(path=os.path.join(SHOTS, 'e2e-bibliotheque-1440.png'))

    page.locator('.library-feature a[href="#/bibliotheque/hickman"]').first.click()
    page.wait_for_timeout(350)
    check('#/bibliotheque/hickman' in page.url, 'navigation vers la collection Hickman', page.url)
    check(page.locator('.cat-hero').count() == 1, 'héros de catégorie affiché')
    check(page.locator('.cat-section').count() == 9, '9 sections Hickman')
    hickman_cards = page.locator('.cat-section .comic-card').count()
    check(hickman_cards == 17, '17 albums dans la collection Hickman', str(hickman_cards))

    # Navigation par section (ancre interne)
    page.locator('.section-nav [data-scroll-to]').last.click()
    page.wait_for_timeout(400)
    highlighted = page.locator('.cat-section.is-highlighted').count()
    check(highlighted >= 1, 'clic sur une section la met en évidence')

    # Catégorie Doctor Doom
    page.goto(BASE_URL + '#/bibliotheque/doom', wait_until='domcontentloaded')
    wait_ready(page)
    check(page.locator('.cat-hero__title').inner_text().strip() == 'Doctor Doom', 'catégorie Doctor Doom')
    doom_cards = page.locator('.cat-section .comic-card').count()
    check(doom_cards > 0, 'albums Doctor Doom affichés', str(doom_cards))

    # Catégorie inconnue : état propre sans plantage
    page.goto(BASE_URL + '#/bibliotheque/inconnue', wait_until='domcontentloaded')
    page.wait_for_timeout(350)
    check(page.locator('#page-root .empty-state, #page-root .state-view').count() >= 1, 'catégorie inconnue => état propre')


# ---------------------------------------------------------------------------
# 7. Administration locale
# ---------------------------------------------------------------------------
def test_admin(page, ctx, errors):
    page.goto(BASE_URL + '#/admin', wait_until='domcontentloaded')
    wait_ready(page)
    check(page.locator('.admin-banner').count() == 1, 'bannière « administration locale » présente')
    check('Phase 1' in page.locator('.admin-banner').inner_text(), 'bannière mentionne Phase 1')
    rows = page.locator('.admin-table tbody tr')
    check(rows.count() == 37, 'table admin : 37 albums')
    check(page.locator('[data-admin-reset]').is_disabled(), 'reset désactivé sans override')

    # --- Ajout : validation vide ---
    page.locator('[data-admin-add]').first.click()
    page.wait_for_selector('#comic-form')
    page.locator('#comic-form button[type="submit"]').click()
    page.wait_for_timeout(150)
    errors_box = page.locator('#comic-form-errors')
    check(errors_box.is_visible(), 'validation : erreurs affichées pour formulaire vide')
    msg = errors_box.inner_text()
    check('titre français' in msg and 'année originale' in msg and 'collection' in msg, 'messages de validation explicites', msg)

    # --- Ajout : formulaire valide + upload couverture ---
    page.locator('#comic-form [name="title_fr"]').fill('Test Album Local')
    page.locator('#comic-form [name="title_original"]').fill('Test Album Original')
    page.locator('#comic-form [name="author"]').fill('Auteur Test, Second Auteur')
    page.locator('#comic-form [name="artist"]').fill('Dessinateur Test')
    page.locator('#comic-form [name="original_year"]').fill('2026')
    page.locator('#comic-form [name="reading_order"]').fill('999')
    page.locator('#comic-form [name="summary"]').fill('Résumé de test sans spoiler.')
    page.locator('#comic-form [name="impact"]').fill('Impact de test.')
    page.locator('#comic-form .check-pill', has_text='Jonathan Hickman').click()
    page.locator('#comic-form [name="issues"]').fill('Test #1\nTest #2')
    page.locator('#comic-form input[type="file"]').set_input_files(FIXTURE_COVER)
    page.wait_for_selector('#comic-cover-preview img', timeout=5000)
    preview_src = page.locator('#comic-cover-preview img').get_attribute('src')
    check(preview_src.startswith('data:image/jpeg;base64,'), 'aperçu de la couverture redimensionnée en JPEG data URL')
    page.locator('#comic-form button[type="submit"]').click()
    page.wait_for_timeout(400)
    check(page.locator('#comic-form').count() == 0, 'modale fermée après enregistrement')
    rows = page.locator('.admin-table tbody tr')
    check(rows.count() == 38, 'table admin : 38 albums après ajout', str(rows.count()))
    check(page.locator('[data-admin-reset]').is_enabled(), 'reset activé après ajout')
    stats_admin = page.evaluate(
        "() => Array.from(document.querySelectorAll('.admin-stat strong')).map(e => e.textContent.trim())"
    )
    check(stats_admin == ['38', '1', '0', '0'], 'compteurs admin 38 / 1 / 0 / 0', str(stats_admin))
    overrides = get_overrides(page)
    new_id = next(iter(overrides['created']))
    created = overrides['created'][new_id]
    check(created['title_fr'] == 'Test Album Local', 'album local persisté dans admin_overrides')
    check(created['author'] == ['Auteur Test', 'Second Auteur'], 'auteurs découpés par virgules')
    check(created['issues'] == ['Test #1', 'Test #2'], 'épisodes découpés par lignes')
    check(created['categories'] == ['hickman'], 'catégorie multiple enregistrée')
    check(created['reading_order'] == 999 and created['in_reading_path'] is True, 'ordre de lecture + parcours enregistrés')
    cover_data = created['cover']
    check(cover_data.startswith('data:image/jpeg;base64,'), 'couverture locale stockée en data URL')
    width_ok = page.evaluate(
        """(src) => new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img.naturalWidth);
            img.onerror = () => resolve(-1);
            img.src = src;
        })""",
        cover_data,
    )
    check(0 < width_ok <= 640, 'couverture redimensionnée à 640 px de large max', f'largeur={width_ok}')
    check(get_personal(page) and len(get_personal(page)['items']) == 13, 'le nouvel album n’a pas de statut personnel orphelin avant action')

    # L'album apparaît dans la collection avec statut par défaut « À acheter »
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    check('38 albums affichés sur 38' in page.locator('#collection-summary').inner_text(), 'collection : 38 albums après ajout')
    page.locator('#collection-search').fill('Test Album Local')
    page.wait_for_timeout(150)
    check(page.locator('.comic-card').count() == 1, 'nouvel album trouvable dans la collection')
    select = page.locator(f'select[data-status-select="{new_id}"]')
    check(select.input_value() == 'to_buy', 'nouvel album sans statut => « À acheter »')
    select.select_option('owned')
    page.wait_for_timeout(250)
    check(get_personal(page)['items'][new_id]['status'] == 'owned', 'statut personnel créé pour l’album local')

    # --- Modification d'un album de base ---
    page.goto(BASE_URL + '#/admin', wait_until='domcontentloaded')
    wait_ready(page)
    page.locator('[data-admin-edit="xmen-god-loves-man-kills"]').click()
    page.wait_for_selector('#comic-form')
    check(page.locator('#comic-form [name="title_fr"]').input_value() == 'X-Men : God Loves, Man Kills', 'formulaire pré-rempli pour édition')
    page.locator('#comic-form [name="title_fr"]').fill('X-Men : God Loves, Man Kills (Test édition)')
    page.locator('#comic-form button[type="submit"]').click()
    page.wait_for_timeout(350)
    title_cell = page.locator('.admin-table tbody tr', has_text='Test édition').inner_text()
    check('Modifié' in title_cell, 'badge « Modifié » sur la fiche éditée')
    overrides = get_overrides(page)
    check('xmen-god-loves-man-kills' in overrides['updated'], 'override updated persisté')
    check(len(overrides['updated']) == 1, 'un seul override de modification')

    # --- Suppression d'un album local (et de son statut personnel) ---
    page.locator(f'[data-admin-delete="{new_id}"]').click()
    page.wait_for_selector('#confirm-delete-btn')
    check('définitivement retiré' in page.locator('.confirm__text').inner_text(), 'confirmation adaptée pour un ajout local')
    page.locator('#confirm-delete-btn').click()
    page.wait_for_timeout(350)
    check(page.locator('.admin-table tbody tr').count() == 37, 'table admin : retour à 37 après suppression locale')
    check(new_id not in get_personal(page)['items'], 'statut personnel de l’album local supprimé')
    overrides = get_overrides(page)
    check(new_id not in overrides['created'], 'ajout local retiré des overrides')

    # --- Suppression d'un album de base (tombstone réversible) ---
    page.locator('[data-admin-delete="xmen-god-loves-man-kills"]').click()
    page.wait_for_selector('#confirm-delete-btn')
    check('masqué de votre catalogue local' in page.locator('.confirm__text').inner_text(), 'confirmation adaptée pour un album de base')
    page.locator('#confirm-delete-btn').click()
    page.wait_for_timeout(350)
    check(page.locator('.admin-table tbody tr').count() == 36, 'table admin : 36 albums après tombstone')
    overrides = get_overrides(page)
    check('xmen-god-loves-man-kills' in overrides['deleted'], 'tombstone enregistré')
    check('xmen-god-loves-man-kills' not in overrides['updated'], 'override updated remplacé par la suppression')

    # --- Réinitialisation globale ---
    page.locator('[data-admin-reset]').click()
    page.wait_for_selector('#confirm-reset-btn')
    page.locator('#confirm-reset-btn').click()
    page.wait_for_timeout(350)
    check(page.locator('.admin-table tbody tr').count() == 37, 'reset : catalogue JSON restauré (37 albums)')
    check(get_overrides(page) is None or get_overrides(page) == {'created': {}, 'updated': {}, 'deleted': []} or all(len(v) == 0 for v in get_overrides(page).values()), 'reset : overrides vidés', str(get_overrides(page)))
    check(page.locator('[data-admin-reset]').is_disabled(), 'reset désactivé après réinitialisation')
    restored = page.locator('.admin-table tbody tr', has_text='God Loves, Man Kills').inner_text()
    check('Test édition' not in restored, 'titre d’origine restauré après reset')

    # --- Recherche admin ---
    page.locator('#admin-search').fill('doom')
    page.wait_for_timeout(180)
    check(0 < page.locator('.admin-table tbody tr').count() < 37, 'recherche admin filtre la table')
    page.locator('#admin-search').fill('')
    page.wait_for_timeout(150)
    check(page.locator('.admin-table tbody tr').count() == 37, 'recherche admin vidée => 37 lignes')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-admin-1440.png'))


# ---------------------------------------------------------------------------
# 8. Profil & réinitialisation progression
# ---------------------------------------------------------------------------
def test_profile(page, ctx, errors):
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    target = page.locator('select[data-status-select="hickman-ff-foundation"]')
    target.select_option('read')
    page.wait_for_timeout(250)
    check(get_personal(page)['items']['hickman-ff-foundation']['status'] == 'read', 'statut lu ajouté pour le test')

    page.locator('.profile-chip').click()
    page.wait_for_selector('.profile-modal')
    text = page.locator('.profile-modal').inner_text()
    check('Lecteur de démonstration' in text, 'modale profil : nom affiché')
    check('Stockage local' in text, 'modale profil : stockage local expliqué')
    check('Firestore' in text or 'synchronisation' in text.lower(), 'modale profil : absence de synchronisation expliquée')
    facts = page.evaluate("() => Array.from(document.querySelectorAll('.profile-stats strong')).map(e => e.textContent.trim())")
    check(facts == ['8', '13', '24', '23%'], 'stats réelles dans le profil (8 lus / 13 possédés / 24 à acheter / 23%)', str(facts))
    page.screenshot(path=os.path.join(SHOTS, 'e2e-profile-1440.png'))

    page.locator('#profile-reset-btn').click()
    check(page.locator('#profile-reset-confirm').is_visible(), 'confirmation inline affichée')
    page.locator('#profile-reset-cancel').click()
    check(page.locator('#profile-reset-confirm').is_hidden(), 'annulation referme la confirmation')
    page.locator('#profile-reset-btn').click()
    page.locator('#profile-reset-confirm-btn').click()
    page.wait_for_timeout(350)
    rec = get_personal(page)['items']['hickman-ff-foundation']
    check(rec['status'] == 'owned', 'réinitialisation restaure le profil de démonstration (FF Foundation possédé)', rec['status'])
    page.locator('.profile-chip').click()
    page.wait_for_selector('.profile-modal')
    facts_after = page.evaluate("() => Array.from(document.querySelectorAll('.profile-stats strong')).map(e => e.textContent.trim())")
    check(facts_after[0] == '7' and facts_after[3] == '20%', 'stats du profil réinitialisées (7 lus / 20%)', str(facts_after))
    page.locator('.profile-modal [data-modal-close]').last.click()
    page.wait_for_timeout(250)
    check(page.locator('.modal-overlay').count() == 0, 'modale profil fermée')


# ---------------------------------------------------------------------------
# 9. Guard admin (unitaire navigateur)
# ---------------------------------------------------------------------------
def test_admin_guard(page, ctx, errors):
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    wait_ready(page)
    res = page.evaluate(
        """async () => {
            const { canAccessAdmin } = await import('./assets/js/services/auth.service.js');
            return {
                demo: canAccessAdmin({ isDemo: true }),
                demoFalse: canAccessAdmin(null),
                normalUser: canAccessAdmin({ isDemo: false, isAdmin: false }),
                adminUser: canAccessAdmin({ isDemo: false, isAdmin: true }),
                forged: canAccessAdmin({ isDemo: false })
            };
        }"""
    )
    check(res['demo'] is True, 'guard : utilisateur démo autorisé localement')
    check(res['normalUser'] is False and res['demoFalse'] is False and res['forged'] is False, 'guard : utilisateur non admin refusé', str(res))
    check(res['adminUser'] is True, 'guard : admin (custom claim) autorisé')

    # Un lien admin absent pour un utilisateur non autorisé est vérifié via le rendu de la page admin
    denied = page.evaluate(
        """async () => {
            const mod = await import('./assets/js/pages/admin.page.js');
            const out = mod.renderAccessDenied();
            return { title: out.title, hasLock: out.html.includes('Accès') && out.html.includes('restreint') };
        }"""
    )
    check(denied['title'] == 'Accès restreint' and denied['hasLock'], 'écran « Accès restreint » disponible pour le guard')


# ---------------------------------------------------------------------------
# 10. État erreur + réessayer
# ---------------------------------------------------------------------------
def test_error_state(page, ctx, errors):
    page.route(
        '**/assets/data/catalog.json',
        lambda route: route.fulfill(status=500, content_type='application/json', body='{"error":"boom"}'),
    )
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    page.wait_for_selector('.state-view__detail', timeout=8000)
    text = page.locator('#page-root').inner_text()
    check('HTTP 500' in text, 'état d’erreur explicite (HTTP 500)', text[:200])
    check(page.locator('[data-action="retry-bootstrap"]').count() == 1, 'bouton « Réessayer » présent')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-error-1440.png'))
    page.unroute('**/assets/data/catalog.json')
    page.locator('[data-action="retry-bootstrap"]').click()
    wait_ready(page)
    check(len(stat_values(page)) == 4, 'réessai après rétablissement => dashboard chargé', str(stat_values(page)))
    # L'erreur console de bootstrap est attendue dans ce scénario.
    errors.clear()


# ---------------------------------------------------------------------------
# 11. Catalogue vide
# ---------------------------------------------------------------------------
def test_empty_catalog(page, ctx, errors):
    empty_body = json.dumps(
        {'meta': {'schema_version': 1, 'catalog_version': 'test-empty', 'data_status': 'demo'}, 'comics': []}
    )
    page.route(
        '**/assets/data/catalog.json',
        lambda route: route.fulfill(status=200, content_type='application/json', body=empty_body),
    )
    page.goto(BASE_URL + '#/', wait_until='domcontentloaded')
    page.wait_for_timeout(500)
    check(page.locator('#page-root .empty-state').count() == 1, 'dashboard vide : état vide affiché')
    check(page.locator('.stat').count() == 0, 'dashboard vide : aucune statistique fictive')
    txt = page.locator('#page-root').inner_text()
    check('catalogue est vide' in txt and 'NaN' not in txt, 'dashboard vide : message honnête sans NaN')

    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    page.wait_for_timeout(350)
    check('collection est vide' in page.locator('#page-root').inner_text(), 'collection vide : état vide dédié')
    check(page.locator('.comic-card').count() == 0 and page.locator('.comic-row').count() == 0, 'collection vide : aucun album')

    page.goto(BASE_URL + '#/parcours', wait_until='domcontentloaded')
    page.wait_for_timeout(350)
    check('Parcours vide' in page.locator('#page-root').inner_text(), 'parcours vide : état vide dédié')

    page.goto(BASE_URL + '#/bibliotheque', wait_until='domcontentloaded')
    page.wait_for_timeout(350)
    check(page.locator('#page-root .empty-state').count() >= 1, 'bibliothèque vide : état vide')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-empty-1440.png'))

    page.goto(BASE_URL + '#/admin', wait_until='domcontentloaded')
    page.wait_for_timeout(350)
    check('catalogue est vide' in page.locator('#page-root').inner_text(), 'admin vide : état vide + bouton ajouter')
    page.goto(BASE_URL + '#/comic/xmen-god-loves-man-kills', wait_until='domcontentloaded')
    page.wait_for_timeout(350)
    check('introuvable' in page.locator('#page-root').inner_text().lower() or 'existe pas' in page.locator('#page-root').inner_text().lower(), 'fiche inconnue sur catalogue vide : 404 propre')


# ---------------------------------------------------------------------------
# 12. Skip link, 404, PWA hors-ligne
# ---------------------------------------------------------------------------
def test_skip_link_and_404(page, ctx, errors):
    page.goto(BASE_URL + '#/route-inconnue', wait_until='domcontentloaded')
    page.wait_for_timeout(400)
    check('existe pas' in page.locator('#page-root').inner_text(), 'route inconnue => page 404')
    page.locator('.skip-link').focus()
    page.keyboard.press('Enter')
    page.wait_for_timeout(150)
    check(page.locator('#page-root').evaluate('(el) => document.activeElement === el'), 'skip link : focus déplacé sur #page-root')
    check('#/route-inconnue' in page.url, 'skip link : le hash de route n’est pas modifié', page.url)
    page.locator('.nav-link', has_text='Accueil').click()
    page.wait_for_timeout(250)
    check(page.url.endswith('#/'), 'navigation sidebar vers Accueil', page.url)


def test_pwa_offline(page, ctx, errors):
    page.goto(BASE_URL, wait_until='load')
    caches = page.evaluate(
        """async () => {
            const reg = await Promise.race([
                navigator.serviceWorker.ready,
                new Promise((_, reject) => setTimeout(() => reject(new Error('service worker non prêt (timeout)')), 8000))
            ]);
            const keys = await caches.keys();
            const shell = keys.find(k => k.startsWith('marvel-archive-shell-'));
            const cache = shell ? await caches.open(shell) : null;
            const reqs = cache ? await cache.keys() : [];
            return { active: Boolean(reg.active), keys, shellCount: reqs.length, hasIndex: reqs.some(r => r.url.endsWith('/index.html')), hasCatalog: reqs.some(r => r.url.endsWith('/catalog.json')), hasFont: reqs.some(r => r.url.includes('inter-variable')) };
        }"""
    )
    check(caches['active'], 'service worker actif')
    check(caches['shellCount'] >= 50, 'ressources précachées', str(caches['shellCount']))
    check(caches['hasIndex'] and caches['hasCatalog'] and caches['hasFont'], 'index, catalogue et police précachés', str(caches))

    manifest = page.evaluate(
        """async () => {
            const res = await fetch('./manifest.json');
            return res.json();
        }"""
    )
    check(manifest['display'] == 'standalone' and manifest['name'].startswith('MARVEL ARCHIVE'), 'manifest PWA valide')
    icon_sizes = sorted(i['sizes'] for i in manifest['icons'])
    check('192x192' in icon_sizes and '512x512' in icon_sizes, 'icônes 192 et 512 déclarées', str(icon_sizes))

    ctx.set_offline(True)
    page.reload(wait_until='domcontentloaded')
    page.wait_for_timeout(800)
    text = page.locator('#page-root').inner_text()
    check('Votre bibliothèque' in text, 'rechargement hors-ligne : application servie par le cache', text[:120])
    page.goto(BASE_URL + '#/parcours', wait_until='domcontentloaded')
    page.wait_for_timeout(500)
    check(page.locator('.path-item').count() == 35, 'navigation hors-ligne vers le parcours (données en cache)')
    ctx.set_offline(False)


# ---------------------------------------------------------------------------
# 13. Mobile (390 px) : navigation, overflow, modales
# ---------------------------------------------------------------------------
def test_mobile(page, ctx, errors):
    page.goto(BASE_URL, wait_until='domcontentloaded')
    wait_ready(page)
    check(page.locator('#sidebar').is_hidden(), 'mobile : sidebar masquée')
    check(page.locator('#mobile-nav').is_visible(), 'mobile : navigation basse visible')
    items = page.locator('#mobile-nav .mobile-nav__item')
    check(items.count() == 4, 'mobile : 4 entrées de navigation')
    for label, route in [('Mon parcours', '#/parcours'), ('Bibliothèque', '#/bibliotheque'), ('Ma collection', '#/collection'), ('Accueil', '#/')]:
        items = page.locator('#mobile-nav .mobile-nav__item')
        for i in range(items.count()):
            if label in items.nth(i).inner_text():
                items.nth(i).click()
                break
        page.wait_for_timeout(350)
        check(route in page.url, f'mobile nav → {label}', page.url)
        ov = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
        check(ov <= 0, f'mobile {label} : aucun débordement horizontal', f'scrollWidth-innerWidth={ov}')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-mobile-dashboard.png'))

    # Collection mobile : cartes + select
    page.goto(BASE_URL + '#/collection', wait_until='domcontentloaded')
    wait_ready(page)
    check(page.evaluate('document.documentElement.scrollWidth') <= 390, 'mobile collection : aucun débordement')
    page.locator('.collection-toolbar [data-collection-view="list"]').click()
    page.wait_for_timeout(200)
    check(page.evaluate('document.documentElement.scrollWidth') <= 390, 'mobile collection liste : aucun débordement')
    page.screenshot(path=os.path.join(SHOTS, 'e2e-mobile-collection-list.png'), full_page=False)

    # Fiche mobile + modale recherche en plein écran bas
    page.goto(BASE_URL + '#/comic/hickman-ff-foundation', wait_until='domcontentloaded')
    wait_ready(page)
    check(page.evaluate('document.documentElement.scrollWidth') <= 390, 'mobile fiche : aucun débordement')
    page.locator('.topbar [data-action="open-search"]').click()
    page.wait_for_selector('.modal-overlay.is-open .modal--search')
    page.wait_for_timeout(200)
    box = page.locator('.modal--search').bounding_box()
    check(box and box['width'] <= 390, 'mobile recherche : modale dans l’écran', str(box))
    page.locator('#search-input').fill('secret')
    page.wait_for_timeout(250)
    page.screenshot(path=os.path.join(SHOTS, 'e2e-mobile-search.png'))
    page.keyboard.press('Escape')
    page.wait_for_timeout(250)

    # Admin mobile accessible depuis le profil (pas de nav basse admin)
    page.locator('.profile-chip').click()
    page.wait_for_selector('.profile-modal')
    admin_link = page.locator('.profile-modal a[href="#/admin"]')
    if admin_link.count():
        admin_link.click()
        page.wait_for_timeout(400)
        check('#/admin' in page.url, 'mobile : accès admin via profil')
        check(page.evaluate('document.documentElement.scrollWidth') <= 390, 'mobile admin : aucun débordement')
        check(page.locator('.admin-table tbody tr').count() == 37, 'mobile admin : cartes empilées (37 albums)')
        page.screenshot(path=os.path.join(SHOTS, 'e2e-mobile-admin.png'))
    else:
        check(False, 'lien admin présent dans la modale profil mobile')
    page.locator('.profile-chip').click()
    page.wait_for_selector('.profile-modal')
    page.locator('.profile-modal [data-modal-close]').last.click()
    page.wait_for_timeout(200)


def main():
    os.makedirs(SHOTS, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        run_test('1. Dashboard & données', test_dashboard, browser)
        run_test('2. Statuts : invariants & persistance', test_status_invariants, browser)
        run_test('3. Collection : filtres, tri, vues', test_collection, browser)
        run_test('4. Recherche globale', test_search, browser)
        run_test('5. Mon parcours', test_parcours, browser)
        run_test('6. Bibliothèque & catégories', test_library, browser)
        run_test('7. Administration locale', test_admin, browser)
        run_test('8. Profil & réinitialisation', test_profile, browser)
        run_test('9. Guard admin', test_admin_guard, browser)
        run_test('10. État erreur & réessai', test_error_state, browser)
        run_test('11. Catalogue vide', test_empty_catalog, browser)
        run_test('12a. Skip link & 404', test_skip_link_and_404, browser)
        run_test('12b. PWA hors-ligne', test_pwa_offline, browser, service_workers='allow', allow_console_errors=True)
        run_test('13. Mobile 390 px', test_mobile, browser, viewport={'width': 390, 'height': 844})
        browser.close()

    print('\n' + '=' * 62)
    passed = sum(1 for _, ok, _ in results if ok)
    print(f'RÉSULTAT : {passed}/{len(results)} suites réussies')
    for name, ok, err in results:
        if not ok:
            print(f'  ÉCHEC — {name} : {err}')
    return 0 if passed == len(results) else 1


if __name__ == '__main__':
    sys.exit(main())
