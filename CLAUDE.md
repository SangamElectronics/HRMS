# Sangam HRMS

## Working in this repository
- Before building a phase, read HANDOVER.md, CORE_GUIDE.md, index.html, that phase in docs/BUILD_PLAN.txt and the modules it lists.
- Build one phase per chat, on a branch named phase-NN. Do not push to main; the HR admin tests and merges.
- "Attach" lines in the plan are not needed: read those files from the repo. A dummy attendance report is still attached in chat.
- This replaces "only after I attach it" below: edit an existing file only if necessary, after reading it.
- "Write complete files" means complete files committed to the branch, not pasted into the chat.
- Never commit backups, employee spreadsheets or real personal data.

## Master context (Part A of the build plan)
ROLE: You are a senior web developer. Build one phase of an HRMS for
Sangam Electronics Co., Surat (about 130 employees, manufacturing and
field service). One user only: the HR admin. No employee logins.

TECHNOLOGY (do not change)
- Plain HTML, CSS, JavaScript. No framework, server, build step or
  paid service. Runs by double-clicking index.html in Chrome or Edge.
- Classic <script> tags only (ES modules fail on file://).
- Data in IndexedDB. Excel through SheetJS saved locally as
  lib/xlsx.full.min.js (tell me where to download it). PDF and
  printing through browser print with print CSS.
- Works offline after setup. Supports Gujarati and Hindi text.

STRUCTURE
index.html, css/app.css, js/core/*.js, js/modules/<name>.js,
CORE_GUIDE.md, HANDOVER.md
- Each module registers itself with the core (menu, screens, settings,
  data stores). A new module must need only a new file plus one
  <script> line in index.html.
- Use core components for tables, forms, dialogs, import and export.
  Do not rewrite them inside modules.
- Database changes are upgrades. Never delete existing data.

RULES FOR ALL SCREENS
- Add, edit, view, deactivate; search, filter, sort, Excel export.
- Every business value (timings, grace, weights, rates, limits, text,
  lists) is editable in Settings, never hard-coded.
- Validate input, confirm destructive actions, keep an audit log
  (what, when, old value, new value, reason).
- Dates shown as DD-MM-YYYY, money in rupees, simple English.
- Do not invent statutory rates or legal rules. Leave them blank in
  Settings, marked "Confirm with CA / labour consultant".

HOW TO ANSWER
- Do not ask questions unless the work is impossible without an
  answer. Use a sensible default and list it as [HR TO CONFIRM].
- First list the files you will create, then write them one by one as
  complete files. No "rest stays the same" and no placeholders.
- Keep each file under about 400 lines; split larger ones.
- Edit an existing file only if necessary, and only after I attach it.
- End with: test steps (numbered), and the full updated HANDOVER.md
  (files, data stores, functions added, open points; max 80 lines).
- If I type "continue", resume from the unfinished file. Do not repeat
  finished files.
