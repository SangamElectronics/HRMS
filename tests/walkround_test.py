"""Phase 17 test: Daily walk-round in the real app (Chromium, dummy data only, cloud off).
Run: python3 tests/walkround_test.py   (needs playwright)"""
import json, os, sys, tempfile
from playwright.sync_api import sync_playwright

APP = 'file://' + os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'index.html'))
fails = 0
def ok(c, name, got=None):
    global fails
    print(('PASS ' if c else 'FAIL ') + name + ('' if c else '  -> ' + json.dumps(got, default=str)[:300]))
    if not c: fails += 1

with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={'width': 1400, 'height': 900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.add_init_script("window.print=function(){window.__printed=(window.__printed||0)+1};localStorage.setItem('hrms.cloud.off','1')")
    page.goto(APP); page.wait_for_selector('#shell:not([hidden])')
    ev = page.evaluate
    TODAY = ev("HR.util.today()"); MONTH = TODAY[:7]

    ev("""async () => {
      await HR.data.saveMany('employees', [
        {empCode:'E001',name:'Asha Patel',department:'Production',shift:'G',startDate:'2025-01-01',designation:'Operator'},
        {empCode:'E002',name:'Bharat Shah',department:'Production',shift:'G',startDate:'2025-01-01',designation:'Operator'},
        {empCode:'E003',name:'Chetan Rana',department:'Winding',shift:'G',startDate:'2025-01-01',designation:'Helper'}]);
      await HR.data.saveMany('zones', [{zone:'Winding',empCode:'E003',name:'Chetan Rana',employee:'E003 - Chetan Rana'},{zone:'Assembly',empCode:'E001',name:'Asha Patel',employee:'E001 - Asha Patel'}]);
    }""")

    page.evaluate("location.hash='#/walkround/daily'"); page.wait_for_timeout(700)
    ok(page.locator('text=Step 1: zones walked').count() == 1, 'daily screen renders')
    ok(page.locator('text=Winding').count() >= 1, 'zones listed')

    # Step 1: tick one zone and save
    page.locator('label:has-text("Winding") input[type=checkbox]').check()
    page.get_by_role('button', name='Save zones walked').click(); page.wait_for_timeout(500)
    cov = ev("HR.data.all('walk_coverage')")
    ok(len(cov) == 1 and cov[0]['zone'] == 'Winding' and cov[0]['date'] == TODAY, 'zone coverage saved', cov)

    # Step 2: UI entry for two people, safety fault
    page.fill('input[placeholder^="IDs, e.g."]', 'E001, E002')
    page.fill('input[placeholder="What was seen"]', 'PPE not used')
    page.fill('input[placeholder^="Evidence"]', 'Gloves not worn at bench 3, seen by supervisor')
    page.get_by_role('button', name='Add to list').click(); page.wait_for_timeout(200)
    ok(page.locator('text=Save 1 exception line(s)').count() == 1, 'line added to draft')
    page.get_by_role('button', name='Save 1 exception line(s)').click(); page.wait_for_timeout(700)
    sf = ev("HR.data.all('safety_faults')")
    ok(len(sf) == 2 and all(x['serious'] == 'No' and x['check'] == 'PPE not used' and x['employee'] for x in sf), 'safety faults saved for both people', sf)

    # category and routing through W.save (what the import uses)
    res = ev("""async () => HR.walk.save([
      {who:'E002', date:HR.util.today(), cat:'5S', item:'Work area not clean', note:'Bench 3 oil spill'},
      {who:'E003', date:HR.util.today(), cat:'e', item:'Lights', area:'Winding'},
      {who:'E003', date:HR.util.today(), cat:'SS', item:'Unsafe working', note:'Hand inside running press'},
      {who:'E001', date:HR.util.today(), cat:'Safety', item:'PPE not used', note:'again'},
      {who:'E999', date:HR.util.today(), cat:'Safety', item:'x', note:'y'},
      {who:'E001', date:HR.util.today(), cat:'Electricity', item:'Fans', area:''},
      {who:'E001', date:'2999-01-01', cat:'Safety', item:'x', note:'y'}], 'test')""")
    ok(res['saved'] == 3 and len(res['skipped']) == 4, 'import-style save: 3 saved, 4 skipped (duplicate, unknown ID, no area, future)', res)
    sm = ev("HR.data.all('score_marks')"); sw = ev("HR.data.all('switch_checks')"); sf = ev("HR.data.all('safety_faults')")
    ok(len(sm) == 1 and sm[0]['factor'] == 'Cleanliness and 5S' and sm[0]['points'] == 3 and sm[0]['month'] == MONTH, '5S goes to score_marks with factor and points', sm)
    ok(len(sw) == 1 and sw[0]['result'] == 'Left on' and sw[0]['area'] == 'Winding', 'electricity goes to switch_checks', sw)
    ok(any(x['serious'] == 'Yes' and x['empCode'] == 'E003' for x in sf), 'serious violation flagged', sf)

    # existing scoring reads the entries without any change
    ent = ev("HR.safety.entries(HR.util.today().slice(0,7))")
    pts = {(e['empCode'], e['factor']): e['points'] for e in ent}
    ok(pts.get(('E001', 'Safety')) == 3 and pts.get(('E003', 'Safety')) == 15 and pts.get(('E003', 'Electricity and resource saving')) == 2, 'Safety module scoring picks them up', pts)
    ok(any(e['block'] for e in ent if e['empCode'] == 'E003'), 'serious violation blocks rewards')

    # today's table, coverage, home widget, pending
    page.evaluate("location.hash='#/walkround/coverage'"); page.wait_for_timeout(500)
    page.evaluate("location.hash='#/walkround/daily'"); page.wait_for_timeout(700)
    ok(page.locator('h3:has-text("(5)")').count() == 1, 'saved-today table lists 5 exceptions')
    cv = ev("HR.walk.coverage(HR.util.today().slice(0,7))")
    w = [c for c in cv if c['zone'] == 'Winding'][0]; a = [c for c in cv if c['zone'] == 'Assembly'][0]
    ok(w['walked'] == 1 and w['status'] in ('OK', 'Coverage low') and a['status'] == 'Never walked', 'coverage rows', cv)
    pend = ev("Promise.all(HR.pendingSources.map(f=>f())).then(r=>[].concat.apply([],r).filter(x=>x.type=='Walk-round'))")
    ok(len(pend) == 1 and 'Assembly' in pend[0]['text'], 'pending action for unwalked zone', pend)
    page.evaluate("location.hash='#/'"); page.wait_for_timeout(700)
    ok(page.locator('text=/Zones walked: 1 of 2/').count() >= 1, 'home widget')

    # month closed is refused
    ev("""async () => HR.data.save('score_months', {month:'2020-01', closed:true, rows:[]})""")
    r2 = ev("HR.walk.save([{who:'E001', date:'2020-01-10', cat:'Safety', item:'x', note:'y'}], 't')")
    ok(r2['saved'] == 0 and 'closed' in ' '.join(r2['skipped']), 'closed month refused', r2)

    # tools screens render
    for h_, txt in [('#/walkround/import', 'Download Excel template'), ('#/walkround/sheet', 'Print blank exception sheet'), ('#/walkround/coverage', 'Month-end check')]:
        page.evaluate("h=>{location.hash=h}", h_); page.wait_for_timeout(700)
        ok(page.locator('text=' + txt).count() >= 1, 'screen ' + h_)
    page.evaluate("location.hash='#/walkround/sheet'"); page.wait_for_timeout(500)
    page.get_by_role('button', name='Print blank exception sheet').click(); page.wait_for_timeout(500)
    ok(page.evaluate("document.getElementById('print-area').textContent.indexOf('Daily exception sheet')>=0"), 'blank sheet prepared for print')

    # real Excel import dialog
    try:
        import openpyxl
        wb = openpyxl.Workbook(); ws = wb.active
        ws.append(['Date', 'Emp ID', 'Category', 'What was seen', 'Area', 'Evidence'])
        ws.append([TODAY[8:] + '-' + TODAY[5:7] + '-' + TODAY[:4], 'E002', 'Electricity', 'Computer', 'Assembly', ''])
        ws.append([TODAY[8:] + '-' + TODAY[5:7] + '-' + TODAY[:4], 'E001', 'Bad category', 'x', '', 'y'])
        f = os.path.join(tempfile.mkdtemp(), 'ex.xlsx'); wb.save(f)
        page.evaluate("location.hash='#/walkround/import'"); page.wait_for_timeout(500)
        page.get_by_role('button', name='Import exception sheet').click(); page.wait_for_timeout(400)
        page.set_input_files('input[type=file]', f); page.wait_for_timeout(800)
        page.get_by_role('button', name='Import 1 rows').click(); page.wait_for_timeout(900)
        ok(len(ev("HR.data.all('switch_checks')")) == 2, 'Excel import saved the valid row, skipped the bad category')
    except ImportError:
        print('SKIP excel import dialog (openpyxl not installed)')

    real = [e for e in errors if 'favicon' not in e]
    ok(not real, 'no browser errors', real)
    b.close()
print('FAILED: %d' % fails if fails else 'ALL PASSED'); sys.exit(1 if fails else 0)