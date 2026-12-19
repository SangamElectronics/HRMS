/* End-to-end test (Phase 16). Uses a throw-away browser profile and dummy data only.
   Run:  npm i playwright   then   node tests/e2e.js      The app itself needs none of this. */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { chromium } = require('playwright');
const XLSX = require('../lib/xlsx.full.min.js');
const APP = 'file://' + path.resolve(__dirname, '../index.html');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hrms-'));
let failed = 0;
const ok = (cond, name, got) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  -> ' + JSON.stringify(got))); if (!cond) failed++; };
function sheet(file, rows) {
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Employees');
  const p = path.join(tmp, file); fs.writeFileSync(p, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })); return p;
}

(async () => {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { window.print = () => {}; localStorage.setItem('hrms.cloud.off', '1'); /* test the app in local mode */ });
  await page.goto(APP); await page.waitForSelector('#shell:not([hidden])');
  /* Phase 18: global feature search and keyboard shortcut */
  const finder = page.locator('#feature-search').locator('input[type="search"]');
  await finder.fill('salary'); await page.waitForTimeout(180);
  const searchResults = page.locator('#feature-search-results .feature-result');
  ok(await searchResults.count() > 0, 'P18 global search finds salary functions', await searchResults.count());
  await searchResults.first().click(); await page.waitForTimeout(250);
  const openedFeature = await page.evaluate(() => location.hash);
  ok(openedFeature !== '#/home' && openedFeature.charAt(0) === '#', 'P18 selecting a result opens its feature', openedFeature);
  await page.keyboard.press('Control+k');
  ok(await finder.evaluate(el => document.activeElement === el), 'P18 Ctrl+K focuses feature search');
  await page.keyboard.press('Escape'); await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(250);

  const go = async h => { await page.evaluate(h => { location.hash = h; }, h); await page.waitForTimeout(400); };
  const run = (fn, arg) => page.evaluate(fn, arg);

  /* shifts and a holiday */
  await run(async () => {
    await HR.data.saveMany('shifts', [{ code: 'G', label: 'General', start: '09:00', end: '18:00', fullMin: 480, halfMin: 240 },
      { code: 'N', label: 'Night', start: '22:00', end: '06:00', fullMin: 420, halfMin: 240, night: true }]);
    await HR.data.save('holidays', { date: '2026-11-09', type: 'HOLIDAY', name: 'Diwali (dummy)' });
  });

  /* Phase 2: Excel import through the real dialog, with the columns named in the plan */
  const head = ['Emp ID', 'Name', 'Shift', 'Department', 'Active', 'Start date', 'End date', 'Weekly off 1', 'Weekly off 2', 'Supervisor', 'Mobile'];
  const file = sheet('employees.xlsx', [head,
    ['E001', 'Asha Patel', 'G', 'Production', 'Yes', '01-01-2025', '', 'Sunday', '', '', '9800000001'],
    ['E002', 'Bharat Shah', 'G', 'Production', 'Yes', '01-01-2025', '', 'Sunday', 'Saturday', 'E001', '9800000002'],
    ['E003', 'Chetan Rana', 'N', 'Winding', 'Yes', '01-01-2025', '', 'Sunday', '', 'Asha Patel', ''],
    ['E004', 'Dina Desai', 'G', 'Accounts', 'No', '01-01-2025', '15-10-2026', '', '', '', ''],
    ['E001', 'Duplicate', 'G', 'Production', 'Yes', '01-01-2025', '', '', '', '', '']]);
  await go('#/employees/list');
  await page.getByRole('button', { name: 'Import Excel' }).click();
  await page.locator('input[type=file]').setInputFiles(file);
  await page.waitForTimeout(600);
  const summary = await page.locator('.imp-sum').innerText();
  ok(/4 ready/.test(summary) && /Repeated in this file/.test(summary), 'P2 import: 4 rows ready, duplicate ID rejected', summary);
  await page.getByRole('button', { name: /^Import \d+ rows/ }).click();
  await page.waitForTimeout(800);
  const emps = await run(() => HR.data.all('employees'));
  const by = c => emps.find(e => e.empCode === c) || {};
  ok(emps.length === 4, 'P2 four employees saved', emps.length);
  ok(by('E002').weeklyOff2 === 'Saturday' && by('E002').manager === 'E001 - Asha Patel', 'P2 weekly off and supervisor saved', by('E002'));
  ok(by('E003').manager === 'E001 - Asha Patel', 'P2 supervisor found by name', by('E003').manager);
  ok(by('E004').active === false && by('E004').leftDate === '2026-10-15', 'P2 Active = No and End date', by('E004'));
  ok((await run(() => HR.lists.names('departments'))).includes('Winding'), 'P2 new department added to list');

  /* Phase 3: attendance report layout A-K, November 2026 */
  const rows = [['Attendance report'], ['ID', 'Name', 'Shift', 'IN', 'OUT', '1st', '2nd', 'Late', 'Early', 'OT', 'Work'], ['', '', '', '', '', 'Half', 'Half']];
  for (let d = 1; d <= 30; d++) {
    const dd = String(d).padStart(2, '0') + '/11/2026', next = d < 30 ? String(d + 1).padStart(2, '0') + '/11/2026' : '01/12/2026';
    const dow = new Date(Date.UTC(2026, 10, d)).getUTCDay(), hol = d === 9;
    rows.push([dd]);
    const off1 = dow === 0 || hol, off2 = off1 || dow === 6;
    rows.push(['E001', 'Asha Patel', 'G'].concat(off1 ? ['', ''] : [dd + ' ' + (d === 2 ? '09:20:45' : '08:50:10'), dd + ' 18:05:00']));
    rows.push(['E002', 'Bharat Shah', 'G'].concat(off2 || d === 3 ? ['', ''] : [dd + ' 09:00:00', d === 4 ? '' : dd + ' 18:00:00']));
    rows.push(['E003', 'Chetan Rana', 'N'].concat(off1 ? ['', ''] : [dd + ' 21:55:00', next + ' 06:02:00']));
  }
  const upload = sheet('attendance.xlsx', rows);
  await go('#/attendance/upload');
  await page.locator('#screen input[type=file]').setInputFiles(upload);
  await page.getByRole('button', { name: 'Preview' }).click(); await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /^Save \d+ records/ }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(1200);
  const att = await run(() => HR.data.all('attendance'));
  const rec = (c, d) => att.find(r => r.empCode === c && r.date === '2026-11-' + d) || {};
  ok(att.length === 90, 'P3 90 records saved', att.length);
  ok(rec('E001', '02').lateMin === 20 && rec('E001', '03').lateMin === 0, 'P3 late minutes, seconds dropped', rec('E001', '02'));
  ok(rec('E002', '07').status === 'WEEKLY_OFF' && rec('E001', '07').status === 'FULL_DAY', 'P3 own second weekly off used', [rec('E002', '07').status, rec('E001', '07').status]);
  ok(rec('E002', '04').status === 'INCOMPLETE_PUNCH' && rec('E002', '03').status === 'NO_PUNCH_REVIEW', 'P3 review statuses', [rec('E002', '04').status, rec('E002', '03').status]);
  ok(rec('E003', '02').status === 'FULL_DAY' && rec('E001', '09').status === 'HOLIDAY', 'P3 night shift and holiday', [rec('E003', '02').status, rec('E001', '09').status]);
  await page.getByRole('button', { name: 'Preview' }).click(); await page.waitForTimeout(1200);
  ok(/New: 0 \| Changed: 0/.test(await page.locator('#screen').innerText()), 'P3 re-upload makes no duplicates');

  /* Phase 4: a correction changes status and is audited */
  const corr = await run(async () => {
    const ctx = await HR.attendance.context(), all = await HR.data.all('attendance');
    const rows = all.filter(r => r.empCode === 'E002' && (r.date === '2026-11-03' || r.date === '2026-11-04'));
    const fixed = rows.map(r => HR.attendance.applyCorrection([r], r.date === '2026-11-03' ? { action: 'ABSENT', approverNote: 'test' }
      : { action: HR.attendance.PUNCH_ACTION, outTime: '18:00', approverNote: 'test' }, ctx)[0]);
    await HR.data.saveMany('attendance', fixed, { merge: true, reason: 'test' });
    return { s: fixed.map(f => f.status).sort(), log: (await HR.data.all('audit')).filter(a => a.store === 'attendance' && a.action === 'update').length };
  });
  ok(corr.s.join() === 'ABSENT,FULL_DAY' && corr.log >= 2, 'P4 correction changes status and is audited', corr);

  /* Phase 5: leave skips the employee's own weekly off; balance; leaver left out */
  const p5 = await run(async () => {
    const d = await HR.leave.load(), b = await HR.register.build('2026-11');
    return { days: HR.leave.countDays('2026-11-06', '2026-11-08', false, d.holidays, d.emps.E002).days,
      one: HR.leave.countDays('2026-11-06', '2026-11-08', false, d.holidays, d.emps.E001).days,
      codes: b.rows.map(r => r.empCode), e2: b.byEmp.E002.row };
  });
  ok(p5.days === 1 && p5.one === 2, 'P5 leave days respect own weekly off', p5);
  ok(!p5.codes.includes('E004'), 'P5/P14 leaver not in later month', p5.codes);

  /* Phase 6: score matches a hand calculation */
  const p6 = await run(async () => {
    const res = HR.eom.month(await HR.register.build('2026-11'));
    return { m: res.rows.find(r => r.empCode === 'E001'), o: res.options, max: res.maxStars };
  });
  const m = p6.m;
  const hand = 30 * (m.full + 0.5 * m.half) / m.expected + 25 * (m.inDays - m.lateDays) / m.inDays + 20 * m.full / m.expected +
    (p6.max ? 20 * m.stars / p6.max : 0) + 5 * (1 - m.earlyDays / m.present);
  ok(m.expected === 30 - 5 - 1 && m.lateDays === 1 && m.eligible && Math.abs(hand - m.total) < 0.05, 'P6 score equals hand calculation (' + m.total + ')', { hand, m });
  await go('#/eom/month'); await page.waitForTimeout(600);
  const txt = await page.locator('#screen').innerText();
  ok(await page.locator('#screen input[type=month]').inputValue() === '2026-11' && /98\.13/.test(txt), 'P6 score screen opens on the latest month with attendance', txt.slice(0, 600));
  await page.locator('#screen input[type=month]').fill('2026-11');
  await page.getByRole('button', { name: 'Calculate' }).click(); await page.waitForTimeout(900);
  await page.getByRole('button', { name: 'Confirm' }).first().click();
  const dlg = page.getByRole('button', { name: /^Save/ }); await page.locator('textarea').last().fill('Test confirmation'); await dlg.click();
  await page.waitForTimeout(700);
  ok((await run(() => HR.data.all('eom_winners'))).length === 1, 'P6 nominee confirmed and kept in history');

  /* Phase 8: an expired warning no longer counts */
  const p8 = await run(() => ({ a: HR.disc.actionStatus({ type: 'Written warning', expiryDate: '2026-06-01' }, '2026-11-30'),
    pts: HR.disc.monthPoints({ month: '2026-01', severity: 'Major' }, '2026-07-01', '2026-11') }));
  ok(p8.a === 'Expired' && p8.pts === 0, 'P8 expired warning does not count', p8);

  /* Phases 7, 9, 10: factors trace to records; disqualified not listed; closed month frozen */
  const p10 = await run(async () => {
    await HR.data.save('safety_faults', { date: '2026-11-05', empCode: 'E001', name: 'Asha Patel', check: 'PPE not used', serious: 'Yes', evidence: 'test' });
    const entries = await HR.safety.entries('2026-11'), score = await HR.score.compute('2026-11');
    const rank = await HR.rewards.rank(HR.rewards.AWARDS.eom, 'month', '2026-11');
    await HR.data.save('score_months', { month: '2026-11', closed: true, rows: score.rows });
    await HR.data.save('score_versions', { from: '01-2026', factors: 'Regularity | 100 | Factory,Office,Field | AUTO', bands: 'A:85, D:0', bonusMax: 0 });
    const again = await HR.score.compute('2026-11');
    return { entries: entries.length, e1: score.rows.find(r => r.empCode === 'E001'), listed: JSON.stringify(rank.listed), not: JSON.stringify(rank.not),
      same: JSON.stringify(again.rows) === JSON.stringify(score.rows) };
  });
  ok(p10.entries === 1 && p10.e1.grade === 'No reward', 'P9 serious violation traced and removes rewards', p10.e1);
  ok(!p10.listed.includes('E001') && p10.not.includes('E001'), 'P10 disqualified employee not listed', p10.listed);
  ok(p10.same, 'P7 closed month keeps old weights');

  /* Phase 11 and 12: payroll, slips equal the register */
  const p11 = await run(async () => {
    await HR.data.saveMany('pay_heads', [{ name: 'Basic', kind: 'Earning', prorate: true, order: 1 }]);
    await HR.data.saveMany('pay_structure', ['E001', 'E002', 'E003'].map(c => ({ empCode: c, effectiveFrom: '2026-01-01', head: 'Basic', kind: 'Earning', calc: 'Fixed amount', value: 15000 })));
    await HR.settings.set('pay.requireLock', false);
    const b = await HR.register.build('2026-11'), res = await HR.pay.calcMonth('2026-11');
    return { n: res.slips.length, slips: res.slips.map(s => ({ c: s.empCode, net: s.net, pay: b.byEmp[s.empCode].row.payable })) };
  });
  ok(p11.n === 3 && p11.slips.every(s => Math.abs(s.net - Math.round(15000 * s.pay / 30)) <= 1), 'P11 pay = 15000 x payable / 30 for 3 employees', p11);
  const p12 = await run(async () => {
    await HR.pay.approve('2026-11', 'test');
    const res = await HR.pay.calcMonth('2026-11'), bad = HR.pay.reconcile(res.slips, HR.pay.regModel(res.slips), res.run).filter(c => !c.ok);
    return { approved: res.approved, total: res.slips.reduce((t, s) => t + s.net, 0), run: res.run.totalNet, bad };
  });
  ok(p12.approved && p12.total === p12.run && !p12.bad.length, 'P12 slip total equals the register run', p12);

  /* Phase 13: candidate to employee, letters, checklist */
  await run(() => HR.data.save('rec_candidates', { name: 'Esha Mehta', mobile: '9800000009', department: 'Quality', stage: 'Offer accepted', offeredPay: 14000 }));
  await go('#/recruit/candidates');
  await page.getByRole('button', { name: 'Make employee' }).click(); await page.waitForTimeout(500);
  ok((await page.locator('input').evaluateAll(a => a.map(i => i.value))).includes('Esha Mehta'), 'P13 candidate details pre-filled');
  await go('#/home'); await run(() => document.querySelectorAll('.dlg-overlay').forEach(e => e.remove()));
  await go('#/onboarding/letters');
  await page.getByRole('button', { name: 'Appointment letter' }).click();
  await page.locator('input[placeholder*="DD"], input[type=date]').last().fill('2026-12-01').catch(async () => page.locator('input').last().fill('01-12-2026'));
  await page.getByRole('button', { name: /^Save/ }).click(); await page.waitForTimeout(500);
  ok(/appointed as/.test(await page.locator('#print-area').textContent()), 'P13 appointment letter prints');
  await go('#/onboarding/checklist');
  await page.getByRole('button', { name: 'Checklist' }).first().click(); await page.waitForTimeout(400);
  await page.locator('input[type=checkbox]').last().check(); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(500);
  ok((await run(() => HR.data.all('emp_docs'))).length === 1, 'P13 checklist saved');

  /* Phase 15 / 2: home pending actions; backup and restore into an empty profile */
  await go('#/home'); await page.waitForTimeout(800);
  ok(/missing documents/.test(await page.locator('#screen').innerText()), 'P15 due items on home screen');
  const backup = await run(async () => JSON.stringify(await HR.backup.make()));
  const ctx2 = await browser.newContext(); await ctx2.addInitScript(() => localStorage.setItem('hrms.cloud.off', '1')); const p2 = await ctx2.newPage(); await p2.goto(APP); await p2.waitForSelector('#shell:not([hidden])');
  const restored = await p2.evaluate(async txt => {
    const data = JSON.parse(txt); await HR.backup.restore(data, 'test');
    const out = {}; for (const s of Object.keys(data.stores)) out[s] = [data.stores[s].length, (await HR.db.getAll(s)).length];
    return out;
  }, backup);
  const short = Object.keys(restored).filter(s => restored[s][1] < restored[s][0]);
  ok(!short.length && restored.employees[1] === 4, 'P2/P16 restore brings back every store', short);
  await ctx2.close();

  /* Phase 16: large data - 130 employees, 12 months */
  const big = await run(async () => {
    const emps = [], att = [];
    for (let i = 1; i <= 130; i++) emps.push({ empCode: 'L' + String(i).padStart(3, '0'), name: 'Load ' + i, department: 'Production', shift: 'G', joinDate: '2025-01-01' });
    await HR.data.saveMany('employees', emps);
    const ctx = await HR.attendance.context();
    for (const e of emps) for (let t = Date.UTC(2025, 11, 1); t < Date.UTC(2026, 10, 1); t += 864e5)
      att.push(HR.attendance.compute({ empCode: e.empCode, name: e.name, shift: 'G', date: new Date(t).toISOString().slice(0, 10), inTime: '09:00', outTime: '18:00' }, ctx));
    await HR.db.transact(['attendance'], os => att.forEach(r => os('attendance').add(r)));
    let t = performance.now(); const b = await HR.register.build('2026-10'); HR.eom.month(b);
    return { records: att.length, rows: b.rows.length, ms: Math.round(performance.now() - t) };
  });
  ok(big.rows >= 130 && big.ms < 15000, 'P16 large data: ' + big.records + ' records, month built in ' + big.ms + ' ms', big);

  if (process.env.SHOTS) { await page.setViewportSize({ width: 1300, height: 800 });
    for (const [h, n] of [['#/home', 'home'], ['#/eom/month', 'eom'], ['#/onboarding/checklist', 'check']]) { await go(h); await page.waitForTimeout(2500); await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png' }); }
    await go('#/employees/list'); await page.getByRole('button', { name: '+ Add employee' }).click(); await page.waitForTimeout(600); await page.screenshot({ path: process.env.SHOTS + '/emp.png' }); }
  ok(!errors.length, 'No script errors', errors.slice(0, 5));
  await browser.close();
  console.log(failed ? failed + ' FAILED' : 'ALL PASSED'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
