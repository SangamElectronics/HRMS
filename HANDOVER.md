# HANDOVER - Sangam HRMS
## Status
Phases 1-16 built. Reviewed and repaired on branch fix/review-repair. One user (HR admin), offline, double-click `index.html` in Chrome or Edge.
Tested with dummy data only (`node tests/e2e.js`, needs playwright). Not yet tested with the real attendance report, real employee sheet or a second computer. User guide: `USER_GUIDE.html`.
## Repair notes
- Added the missing `js/modules/eom.js` (Ph6 screens, stores `stars`, `eom_winners`, settings `eom.*`) and `onboarding.js` (Ph13 part 2: letters, `emp_docs`, probation and document reminders).
- Employees gained shift, weeklyOff1/2, nthOffDay/Weeks, altOffDay/Ref, photo; `manager` is labelled Supervisor. Import takes the plan's columns.
- Weekly off is per employee (`HR.attendance.isWeeklyOff(date, emp)`); after changing it, Recalculate attendance. Days after `leftDate` are not counted.
- `HR.crud.screen` has `importRows`. `sample.js` is no longer loaded.
## Files (js/modules/, load order in index.html; core files unchanged, see CORE_GUIDE.md)
- Ph2 `employees`. Ph3 `shifts, attendance_rules, attendance_upload, attendance`. Ph4 `attendance_correct, _night, _followup, _review`.
- Ph5 `leave_rules, leave_balance, leave, register, register_reports, month_lock`. Ph6 `eom_rules, eom_daily, eom, dashboard`.
- Ph7 `policies, scorecard_rules, scorecard`. Ph8 `discipline_rules, _letters, _actions, _warnings, grievances, discipline`. Ph9 `safety_rules, safety`.
- Ph10 `quality_rules, kaizen_rules, rewards_rules, rewards_special, quality, kaizen_steps, kaizen, rewards_awards, rewards_register, rewards_sheet, rewards`. - Ph11 (unchanged): `payroll_rules, payroll_data, payroll_setup, payroll_inputs, payroll_late, payroll_slip, payroll_run, payroll_check, payroll`.
- Ph12, after payroll.js, in this order: `payroll_hooks, payroll_stat_rules, payroll_inc_rules, payroll_stat_setup, payroll_inc_setup, payroll_bank,
  payroll_register, payroll_check2, salary` (registers module "Salary and statutory", last). `sample.js` is deletable.
## Data stores (IndexedDB "SangamHRMS", upgrades automatic)
- Ph1-10: settings, audit, lists, sample_people, employees, shifts, holidays, attendance, leave_types, leave_requests, leave_opening, month_locks, stars,
  policies, policy_acks, score_versions, score_marks, score_months, incidents, disc_actions, disc_appeals, grievances, ppe_matrix, ppe_issues,
  safety_faults, safety_reports, zones, audits, switch_checks, power_months, quality_records, kaizen_ideas, reward_awards, reward_appeals.
- Ph11: pay_heads, pay_structure, pay_adjust, pay_ot, pay_loans, pay_recoveries, pay_late, pay_runs, pay_slips (fields as in Ph11 notes; unchanged).
- Ph12 adds:
  - `stat_rules` {name, side Employee deduction/Employer cost, method Percent of wage/Slab table/Fixed amount, baseHeads "Basic, Allowance" or Gross,
    rate, fixedAmount, ceiling, ceilingMode, minWage, maxAmount, effectiveFrom (1st), order, confirmed, confirmedBy, notes}. Not confirmed = ignored.
  - `stat_slabs` {rule, effectiveFrom, wageFrom, amount, onlyMonth 1-12 or blank}. Amount applies from wageFrom up to the next slab.
  - `stat_exempt` {empCode, name, rule, reason}. `pay_incent` {empCode, name, month, monthText, kind Winner/Runner-up/Other incentive, amount (blank = Settings), group, note}.
  - `pay_bank` {empCode, name, mode Bank transfer/Cash/Cheque, holder, bankName, account, ifsc, note}.
  - Saved payslips now also hold `employer[]` (employer cost lines), `review`, `noRecord`, `live`. Older payslips lack them (treated as none).
## Phase 11 behaviour (short, unchanged)
- Payable days from Monthly register; share = payable / basis. Lines: heads, overtime, adjustments, approved late deduction, loan instalments.
- Approve needs month locked (setting) and no negative net; freezes slips, posts loan recoveries. Reopen switches them off, nothing deleted.
## Phase 12 behaviour
- `payroll_hooks` REPLACES HR.pay.gather (adds Ph12 data), fromGather (adds incentives and statutory), approve (optional block), slipNode (DRAFT/PROVISIONAL notice).
  `payroll_stat_rules` wraps HR.pay.compute: with `inp.extra` the order is heads, overtime, adjustments, late, incentives, statutory, loan instalments.
  Without `extra` it behaves exactly as Ph11 (Worked example 1 still passes).
- Statutory: wage = earned amounts of the named heads (or any line label such as Overtime, or Gross = all earnings incl. incentives). Ceiling: cap the wage, or not applicable
  above it. Minimum wage, highest amount, slabs (highest wageFrom not above the wage; month-specific row wins if it fits). Rounded as Settings > Payroll. Latest effectiveFrom
  on or before the 1st is used. Employer cost is shown in the register, not in net pay. Statutory is never cut; if net goes below zero approval is blocked.
- Incentives: Winner/Runner-up awards typed in Incentive awards (amount blank = Settings). Must meet minimum attendance % and days (if set and "must meet" ticked), else NOT paid
  with a payslip warning. Perfect attendance (Settings): no absent, unpaid leave, half or short day, paid leave and late marks within limits, 100% of working days.
  Incentives only add. Scores are never read, so a low score never reduces salary.
- Attendance % = days attended / working days; working = calendar days - weekly offs - holidays; attended = payable days less those offs when paid (register.payOffDays).
- Provisional: month not approved, or any payslip has unresolved punches (review or no-record days). Marked on payslip, register, bank sheet, print and file name.
  Setting `pay.blockUnresolved` (default OFF) refuses approval instead. Month lock = Ph5 attendance lock (required to approve) + approval freezes slips.
- Salary register: one column per head/statutory/incentive; totals; Print and Excel include a TOTAL line. Reconciliation: each slip adds up, register columns = slip totals, run record = slip totals, bank sheet groups = net pay. Bank sheet: bank file, cash/cheque, not paid now; FINAL only when approved and no unresolved punches.
## Settings added (group Payroll)
Ph11 keys unchanged. Ph12: pay.blockUnresolved false, pay.bankNarration "Salary {month}", inc.winnerAmount, inc.runnerAmount, inc.perfectOn false, inc.perfectAmount,
inc.perfectMaxPaidLeave 0, inc.perfectMaxLate 0, inc.minAttPct, inc.minDays (blank = not checked), inc.awardsNeedMin true.
## Functions added (HR.pay)
statPick, statWage, statAmount, statCalc, r2, compute (wrapped), incCfg, attStats, incMinWhy, incentives, sctx, statRefresh, unresolved, gather/fromGather/approve/slipNode
(replaced), sumSlips, provisional, bankModel, regModel, reconcile, exampleResults2, s2 (screens).
## Open points [HR TO CONFIRM]
- No statutory rate, ceiling or slab is pre-filled (PF, ESIC, professional tax, TDS, labour welfare, bonus). Enter them in Statutory rates after CA / consultant confirms, tick Confirmed.
- Statutory wage uses EARNED amounts of the month, rounded to rupee by default. Whether PF/ESIC wage should include overtime or incentives is set by the head list.
- Winner and runner-up are typed in, not read from Employee of the Month. Perfect-attendance and minimum-attendance rules are defaults (OFF / blank). Mid-month joiners may not count as perfect.
- Bank details live in `pay_bank`, not in Employees. Bank sheet is Excel/print only; check your bank's upload format. No NEFT/CSV layout is assumed.
- Employer cost is reported only. No challans, returns, Form 16, TDS or final settlement. Not tested in the real app (only calculations in Node).
## Phase 13 part 1: `recruit.js` (after salary.js)
- Stores: rec_budget {department, designation, headcount, annualCost}, rec_vacancies {code, title, positions, status, jd, requirements},
  rec_candidates {person fields, vacancy, stage, offeredPay, empCode}, rec_interviews {candidate, round, date, result, remarks}.
- "Make employee" (stage = setting recruit.convertStage) pre-fills the employee record; employees gain `candidateId`. - Lists: recStages, recRounds. Functions are private to the module; no core or old module changed.
- [HR TO CONFIRM] Stage names; budget is per department and designation; vacancies are not auto-closed.
- Part 2 is in `onboarding.js`. [HR TO CONFIRM] letter wording, document and joining lists.
## Phase 14: `exit.js`, `exit_docs.js` (after recruit.js)
- Store `exits` {empCode, name, department, type, noticeDate, lastDay, exitReason, note, shortDays, status Open/Exited,
  cleared, assetNote, interviewDate, interview, wage, lines}. Lists: exitClearance, exitAssets, exitQuestions.
- Settings (Exit): noticeDays, gratuityFormula, gratuityMinYears (blank), gratuityConfirmed (off), relieving/experience wording.
- "Complete exit" sets employee leftDate and exitReason, then deactivates. Letters appear after this.
- Functions (HR.exit): code, names, days, pending, gratuity, settlement, letters, attrition.
- [HR TO CONFIRM] One notice period for all; clearance, asset and question lists; letter wording; attrition = leavers / average headcount.
- Limits: deactivated staff drop out of Monthly register and payroll for unapproved months (also if a month is reopened),
  so approve the last month first or enter unpaid salary as a settlement line. Settlement lines are typed, not auto-filled.
  Complete exit is manual on or after the last day. Not tested in a browser (syntax check only).
## Phase 15: `p15_common, training, asset_issue, notices, reminders` (after exit_docs.js, this order); `core/home.js` edited
- Stores: trainings {title, topic, date, time, trainer, venue, status, notes}, training_people {trainingId, empCode, name, attended, rating, feedback},
  asset_issues {empCode, name, item, qty, serial, issueDate, dueDate, returnDate, condition, note}, notices {date, validUntil, title/body En, Hi, Gu},
  expiries {kind, title, reference, provider, empCode, name, expiry, remindDays, status, note}, ec_claims {empCode, name, incidentDate,
  intimatedDate, policyNo, claimNo, amountClaimed, amountReceived, followUp, status, note}. Lists: trainingTopics, issueItems, expiryKinds.
- Setting remind.days (30). Functions: HR.p15 (live, limit, label, employees, empField, load, setEmp, fail).
- Home "Pending actions": HR.pendingSources (functions returning [{due, type, text, href}]); training, unreturned assets, expiries, EC claims, open exits.
- [HR TO CONFIRM] 30-day warning; seed lists; claim statuses; EC legal time limits (not built in, confirm with CA / labour consultant).
- Limits: notices are typed in each language (no translation). Asset register is separate from the exit clearance checklist.
  Not tested in a browser (syntax check only).
## Next
HR to try with a real attendance report and employee sheet (never commit them), and report differences.
## Uniform discrepancy: `uniform.js` (after asset_issue.js)
- Store `uniform_faults` {date, empCode, name, check, remarks}. List `uniformChecks`. Menu group Assets: Quick entry, Discrepancy log, Uniform holders.
- Only employees holding company uniform on the date can be chosen: an unreturned (or returned later) Issue register row, item named in Settings > Uniform `uniform.items`, employee active. Otherwise save is refused. Duplicate (person, date, discrepancy) refused.
- Score hook: `uniform.points` (1) off factor `uniform.factorName` ("Discipline and teamwork") per discrepancy. Do not also tick "Uniform and ID" in the Scorecard tick-sheet.
- [HR TO CONFIRM] which items count as uniform (safety shoes excluded by default), points per discrepancy, factor, discrepancy list. Tested with a Node stub only, not in a browser.
## Phase 17: Daily walk-round (`walkround_rules, walkround_daily, walkround_tools, walkround`, after rewards.js)
- Purpose: one person marks Safety, 5S and Electricity for ~130 staff by entering EXCEPTIONS only. No new scoring: entries go to stores the existing modules already read.
- Store `walk_coverage` {key date|zone, date, month, zone, walker}: zones walked each day (so "no entry" = checked, fine). Zones come from Safety > Zones.
- Routing: Safety fault / Serious safety -> `safety_faults`; Electricity left on -> `switch_checks` (result Left on, area needed); 5S (work area) -> `score_marks` (factor = Settings safety.factor5S, points = `walk.points5S`, default 3). Kaizen stays in the Kaizen module.
- Screens: Daily walk-round (tick zones, add exception lines for one or many IDs, save once), Import exception sheet (Excel template for supervisors), Printable sheet (blank sheet + ID list), Coverage and month-end (zone coverage %, exception counts, check before closing the Scorecard).
- Same person, date, category and item is never saved twice. A closed Scorecard month refuses new lines. Home: "Walk-round today" widget; Pending actions lists zones not walked.
- Settings (group Daily walk-round): walk.points5S 3, walk.alertDays 3, walk.minCoveragePct 80, walk.sheetRows 25, walk.skipSunday Yes. Functions: HR.walk (cat, parseWho, items, check, save, forDate, zones, walked, workDays, coverage, stats).
- Best employee: unchanged. Rewards > Employee of the Month uses the Scorecard grade, attendance rules and the serious-safety block.
- [HR TO CONFIRM] 5S points per person (3), blank-sheet size, 80% coverage rule, Sundays skipped, category short codes (S, SS, 5S, E).
- Tests: `python3 tests/walkround_test.py` (browser, dummy data); `node tests/e2e.js` still passes.

## Phase 18: modern navigation and global feature search
- Added a global feature search in the top bar. It searches registered module screens and aliases (not employee records), opens the selected screen, supports arrow/Enter/Escape navigation, and Ctrl+K or / to focus.
- Reworked the navigation icon system to use consistent compact glyphs and visual icon tiles, retaining existing menu groups and route definitions.
- Updated the application shell, sidebar, active navigation, tiles, cards, buttons, form controls and search results with a responsive modern visual style.
- Search and navigation are generated from the registered modules so newly added module screens are included automatically.
- Automated browser coverage added for feature search and keyboard shortcut. Test with dummy data before normal rollout.


## Phase 19: red/coral theme and category navigation
- Updated the visual theme to the supplied Sangam red (#CD1C18) and coral (#FFA896) reference.
- Sidebar feature groups and Home feature categories are now expandable/collapsible; each category shows its registered features when opened.
- Selecting a feature automatically expands its category in the sidebar. Global feature search remains available.
- Existing module routes, data stores, and business logic are unchanged.


## Phase 23: Attendance Star rules
- Daily stars rank by arrival offset (IN - shift start), with early arrival capped by eom.earlyCap; ties go to more work beyond the full-day minimum; rank <= eom.starCount receives a star.
- Work on weekly offs and holidays is counted by the worked status. No-punch off days remain weekly offs / holidays. Monthly total adds unrounded components and rounds once to 2 decimals.
- Late and early-out are no longer waived on weekly offs; only a WAIVE holiday waives them. Recalculate saved attendance (Upload > Recalculate) to apply this to old records.
- October 2026 workbook comparison: 127/129 employees match; two next-day OUT rows remain NEXT_DAY_REVIEW for manual review. See tests/compare_with_workbook.js.
- Tests: node tests/attendance_star_rules_test.js and node tests/compare_with_workbook.js <workbook> <YYYY-MM>. Not browser-tested.
 
## Phase 23: Attendance Star rules (replaces the older rules where they differed)
- Checked against Attendance_Star.xlsm (October 2026, 129 employees, 3,999 rows) with dummy-free local scripts; the workbook is not in the repo.
- `eom_rules.js` daily star: rank by arrival offset (IN - shift start, early counted at most `eom.earlyCap` minutes), tie = more work beyond the shift full-day minimum; rank = 1 + people strictly better; rank <= `eom.starCount` gets a star. Before: early credit only, so 09:01 and 09:03 tied.
- `eom_rules.js` monthly: work on a weekly off or holiday is counted by what was worked (full / half / short) and in expected days; only no-punch off days count as weekly off / holiday. Total = unrounded points added, rounded once to 2 decimals.
- `attendance_rules.js`: late and early-out are no longer waived on weekly offs; only a WAIVE holiday waives them. Recalculate saved attendance (Upload > Recalculate) to apply this to old records.
- Result for October: status counts match the workbook (half 224, short 68, weekly off 419, no punch 495, incomplete 26); 31 Oct: 129 counted, 115 with IN, 104 full, 7 half, 2 short, 2 incomplete, 14 no punch, 64 late, 39 early, 6 stars (F121, B027, B009, A004, A001, A020 tied at rank 5); 43 eligible; rank 1 A026 90.15. 127 of 129 employees match on every count and score.
- Known difference kept on purpose: two rows (A012 and B023, 01-10 IN 09:00, OUT next day) are NEXT_DAY_REVIEW here. The workbook ignores the OUT date and counts them FULL_DAY (work shown as 24 h less than the machine). Resolve them in the Review queue; then those two employees match too. [HR TO CONFIRM] whether to copy the workbook instead.
- Tests: `node tests/attendance_star_rules_test.js` (dummy data); `node tests/compare_with_workbook.js <workbook> <YYYY-MM>` compares any saved Attendance_Star.xlsm with the HRMS (reads the file, stores nothing).
- Payroll, incentives and the register read the same status, late and early fields, so they now follow these rules. Not tested in a browser.


## Attendance range deletion (added on supabase-migration)
- Attendance Register includes a permanent delete-by-date-range panel. Preview shows the number of records in the inclusive date range; confirmation requires a reason.
- The operation deletes all matching attendance rows (including inactive rows) from local IndexedDB and records a minimal audit entry (employee code, attendance date and reason; punch details are not copied into the audit log).
- Deletion is blocked if any affected month is locked or has an Approved payroll run. Unlock the month / reopen payroll first.
- Supabase sync writes a minimal `_deleted` tombstone for the attendance record ID, replacing the attendance payload. Other browsers apply the tombstone locally, preventing deleted attendance from being restored by reconciliation. The tombstone metadata remains in `hrms_records` to preserve deletion state across devices; the attendance content is removed.
- Take a backup before using permanent deletion. Test with dummy data first; no production attendance has been deleted by this code change.


## Attendance Star workbook parity module (Phase 16)
- Added `js/modules/attendance_star_parity.js`, loaded after all attendance, leave, register, Employee of the Month, rewards and payroll dependencies, immediately before `core/boot.js`.
- Adds the workbook's data-check panel, month-end closing checklist, history/archive, year/quarter/custom rollups, employee trends, punctuality and discipline lists, department dashboard, weekly star recognition, attendance-based payroll inputs/CSV, settings and troubleshooting.
- Registers stores `astar_close`, `astar_history` and `astar_eom`; no existing stores are replaced. Existing Attendance Star scoring is extended through `HR.eom`.
- Compatibility repair: archive removal uses audited deactivation because the HRMS data layer restricts permanent deletion to attendance. Re-archiving reuses inactive archive rows so the unique IndexedDB keys remain valid.
- New module is integrated on `main` only. The Supabase migration branch has not been changed; transfer after review/approval.
- Validation so far: JavaScript syntax check passed locally; browser workflow and real-data parity tests remain to be run with dummy data before production use.

## UI redesign (branch ui-redesign)
- Frontend only: no store, setting, formula or business rule changed. Still plain HTML/CSS/JS, offline, no build step.
- New: `css/design.css` (tokens, shell, components, dark mode; replaces the Phase 18-21 theme layers removed from `app.css`), `js/core/icons.js` (`HR.icon('users')`, bundled `lib/lucide.min.js`), `js/core/charts.js` (`HR.charts.muster/donut/hbars/trend`), `lib/fonts/inter-latin-wght-normal.woff2` (OFL licence beside it).
- Changed core: `index.html` (shell), `app.js` (13 navigation sections mapped from modules; unmapped modules still appear; collapsible sidebar, mobile drawer, theme toggle), `home.js` (HR overview from real data), `ui.js` (`avatar, initials, skeleton, empty, statusChip`, toast icons), `table.js` (search icon, empty/loading states, optional `cards` view), `crud.js` (`cards`, `view` options), `form.js` (field `section` headings).
- Modules touched: `employees.js` (avatar column, card directory, tabbed profile, form sections), `attendance.js` (status chips).
- Sidebar logo shows only if Settings > company logo is set; `assets/sun-power-logo.svg` renders blank (its embedded image looks damaged).
