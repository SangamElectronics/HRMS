"""Cloud sync test: real app in Chromium, Supabase API mocked in memory. Run: python3 tests/cloud_test.py (needs playwright)."""
import json, os, re, sys, time
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

APP = 'file://' + os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'index.html'))
HOST = 'sveulguxgyuemqjadvgy.supabase.co'
UID, EMAIL, PW = '11111111-2222-3333-4444-555555555555', 'admin@example.com', 'correct horse'
cloud = {}          # (store, record_id) -> data
state = {'offline': False, 'posts': 0, 'denied_no_auth': 0}
fails = 0
def ok(c, name, got=None):
    global fails
    print(('PASS ' if c else 'FAIL ') + name + ('' if c else '  -> ' + json.dumps(got, default=str)[:300]))
    if not c: fails += 1

CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*'}
def handler(route):
    req = route.request; u = urlparse(req.url)
    if req.method == 'OPTIONS': return route.fulfill(status=204, headers=CORS)
    if state['offline']: return route.abort('internetdisconnected')
    h = {**CORS, 'content-type': 'application/json'}
    if u.path == '/auth/v1/token':
        q = parse_qs(u.query).get('grant_type', [''])[0]; b = json.loads(req.post_data or '{}')
        if q == 'password':
            if b.get('email') == EMAIL and b.get('password') == PW:
                return route.fulfill(status=200, headers=h, body=json.dumps({'access_token': 'AT', 'refresh_token': 'RT', 'expires_in': 3600, 'user': {'id': UID, 'email': EMAIL}}))
            return route.fulfill(status=400, headers=h, body=json.dumps({'error_description': 'Invalid login credentials'}))
        if q == 'refresh_token':
            return route.fulfill(status=200, headers=h, body=json.dumps({'access_token': 'AT2', 'refresh_token': 'RT2', 'expires_in': 3600, 'user': {'id': UID, 'email': EMAIL}}))
    if u.path == '/rest/v1/hrms_records':
        if not req.headers.get('authorization', '').startswith('Bearer AT'):
            state['denied_no_auth'] += 1; return route.fulfill(status=401, headers=h, body='{"message":"JWT required"}')
        if req.method == 'POST':
            state['posts'] += 1
            for r in json.loads(req.post_data):
                assert r['owner_id'] == UID
                cloud[(r['store_name'], r['record_id'])] = r['data']
            return route.fulfill(status=201, headers=h, body='')
        if req.method == 'GET':
            rng = req.headers.get('range', '0-499'); a, b = [int(x) for x in rng.split('-')]
            rows = [{'store_name': k[0], 'record_id': k[1], 'data': v} for k, v in sorted(cloud.items())]
            return route.fulfill(status=206, headers=h, body=json.dumps(rows[a:b + 1]))
    return route.fulfill(status=404, headers=h, body='{}')

def newpage(browser, local_only=False):
    ctx = browser.new_context(viewport={'width': 1300, 'height': 900})
    ctx.route(re.compile(r'https://' + re.escape(HOST) + r'/.*'), handler)
    if local_only: ctx.add_init_script("if(!localStorage.getItem('t.init')){localStorage.setItem('t.init','1');localStorage.setItem('hrms.cloud.off','1')}")
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('dialog', lambda d: d.accept())
    return ctx, pg, errs

def signin(pg, pw=PW):
    pg.fill('input[type=email]', EMAIL); pg.fill('input[type=password]', pw); pg.click('button[type=submit]')

def wait_shell(pg): pg.wait_for_selector('#shell:not([hidden])', timeout=15000)
def wait_synced(pg):
    pg.wait_for_function("document.querySelector('#topbar button') && /Saved to cloud/.test(document.body.innerText)", timeout=20000)
def counts(): 
    c = {}
    for (s, _) in cloud: c[s] = c.get(s, 0) + 1
    return c

with sync_playwright() as p:
    br = p.chromium.launch()

    # 0. Existing local-only data (the current situation: data only in the browser) ------------------
    ctx1, pg1, e1 = newpage(br, local_only=True)
    pg1.goto(APP); wait_shell(pg1)
    pg1.evaluate("HR.data.save('employees', {code:'E001', name:'Test Person One', department:'Assembly'}, {reason:'t'})")
    pg1.evaluate("HR.data.save('employees', {code:'E002', name:'Test Person Two', department:'Stores'}, {reason:'t'})")
    ok(pg1.evaluate("HR.db.count('employees')") == 2, 'local-only mode saves locally')
    ok(len(cloud) == 0 and 'Sign out' not in pg1.content(), 'local-only mode makes no cloud calls')
    # keep this profile's IndexedDB: reuse the same context, now switch cloud on
    pg1.evaluate("localStorage.removeItem('hrms.cloud.off')")
    ctx1.clear_cookies()
    pg1.reload()

    # 1. Login screen blocks the app; wrong password rejected -----------------------------------------
    pg1.wait_for_selector('input[type=password]')
    ok(pg1.is_hidden('#shell'), 'app hidden until signed in')
    signin(pg1, 'wrong'); pg1.wait_for_selector('.err-box:visible')
    ok('Wrong email or password' in pg1.inner_text('.err-box'), 'wrong password message')
    signin(pg1); wait_shell(pg1)
    # 2. Migration: existing local records pushed to the cloud -----------------------------------------
    wait_synced(pg1)
    ok(counts().get('employees') == 2, 'existing local employees migrated to cloud', counts())
    ok(counts().get('audit', 0) >= 2, 'audit entries migrated', counts())
    ok(cloud[('employees', '1')]['name'] == 'Test Person One', 'record content intact')
    ok(pg1.evaluate("HR.db.count('_outbox')") == 0, 'outbox empty after push')

    # 3. New edits save through to the cloud ---------------------------------------------------------
    before = counts().get('audit', 0)
    pg1.evaluate("HR.data.save('employees', {id:1, code:'E001', name:'Test Person One', department:'Quality'}, {reason:'move'})")
    pg1.wait_for_function("window.HR.db.count('_outbox').then(n=>n===0)", timeout=15000) if False else None
    time.sleep(2.5); wait_synced(pg1)
    ok(cloud[('employees', '1')]['department'] == 'Quality', 'edit reaches cloud')
    ok(counts().get('audit', 0) == before + 1, 'edit audit entry reaches cloud', counts())

    # 4. Second computer (empty browser) pulls everything ---------------------------------------------
    ctx2, pg2, e2 = newpage(br)
    pg2.goto(APP); pg2.wait_for_selector('input[type=password]'); signin(pg2); wait_shell(pg2)
    ok(pg2.evaluate("HR.db.count('employees')") == 2, 'second device pulled employees')
    ok(pg2.evaluate("HR.db.get('employees',1).then(r=>r.department)") == 'Quality', 'second device has newest edit')
    ok(pg2.evaluate("HR.db.count('audit')") == pg1.evaluate("HR.db.count('audit')"), 'audit log identical on both devices')

    # 5. Session restore (no login after reload) -----------------------------------------------------
    pg2.reload(); wait_shell(pg2)
    ok(pg2.is_hidden('input[type=password]') if pg2.query_selector('input[type=password]') else True, 'session restored on reload')

    # 6. Offline: save locally, queue, then recover ---------------------------------------------------
    state['offline'] = True
    pg2.evaluate("HR.data.save('employees', {code:'E003', name:'Offline Person', department:'Stores'}, {reason:'t'})")
    ok(pg2.evaluate("HR.db.count('employees')") == 3, 'offline save works locally')
    ok(pg2.evaluate("HR.db.count('_outbox')") >= 2, 'offline change queued', pg2.evaluate("HR.db.count('_outbox')"))
    ok(('employees', '3') not in cloud, 'not in cloud while offline')
    state['offline'] = False
    pg2.evaluate("HR.cloud.flush()"); time.sleep(1.5); wait_synced(pg2)
    ok(cloud.get(('employees', '3'), {}).get('name') == 'Offline Person', 'queued change delivered after reconnect')
    ok(pg2.evaluate("HR.db.count('_outbox')") == 0, 'outbox drained after reconnect')

    # 7. Starting the app offline with a saved session --------------------------------------------------
    state['offline'] = True
    pg2.reload(); wait_shell(pg2)
    ok(pg2.evaluate("HR.db.count('employees')") == 3, 'app opens offline from local copy')
    state['offline'] = False

    # 8. Sign out returns to login -----------------------------------------------------------------------
    pg2.click('text=Sign out'); pg2.wait_for_selector('input[type=password]')
    ok(True, 'sign out shows login')
    ok(state['denied_no_auth'] == 0, 'no unauthenticated REST calls were made', state['denied_no_auth'])

    for n, e in (('pg1', e1), ('pg2', e2)):
        ok(not e, 'no JS errors on ' + n, e[:3])
    br.close()
print('\nFAILED: %d' % fails); sys.exit(1 if fails else 0)
