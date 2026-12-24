# Verification report: Foxy Management 2.1.3 (2026-12-24)

Environment: Linux, Electron 45.8.2, PowerShell 7. **Not Windows.** Test data only.

## Features
Rename; global work clock with breaks, switching, tray and interrupted-session recovery; work history,
manual entries, totals, CSV; task and project time; one schedule behind the Dashboard, Stream Planner,
Production and Personal Obligations calendars; privacy and availability; series editing; reminders;
data upgrade to schema 3; 2.1.3 release notes.

## Files
New: `src/shared/sessions.js`, `src/views/work.js`, `src/views/schedule.js`, `tests/schedule.test.js`.
Changed: see `manifest.json` in the update package.

## Migration (schema 2 to 3, on first launch)
Verified byte-for-byte backup, rehearsal on a copy, record comparison, then the real file. A failed
check leaves the original untouched and turns saving off. A 2.1 timer becomes a work session; one left
running is not counted until you answer.

## Results
| Check | Result |
|---|---|
| `npm test` (37 tests, includes migration success and failure, clock, recovery, series edits, midnight, time zones, reminders) | 37 of 37 pass |
| App run on 2.1.2 data: upgrade, privacy on shared screens, clock in/break/switch, production session, task Start Work, one-date edit, history, close to tray, restart with an open session, light theme | 26 of 26 checks pass, no page errors |
| Updater on a copy of the 2.1.2 source: success, repeat, damaged package, wrong folder, failed installer build | Pass; source restored on failure, data untouched |
| Independent code review | 10 bugs found and fixed; 3 missing spec items added |
| Windows installer build | NOT COMPLETED: the app packaged and the installer script compiled, then Wine crashed |
| Installing over 2.1.2, auto-update from 2.1.2, shortcuts, tray, notifications, sleep/wake on Windows | NOT RUN |
| Windows PowerShell 5.1 | NOT RUN |
| All 73 acceptance tests in the specification, one by one | NOT RUN as a checklist |

## Updater compatibility
appId, data folder, publish settings, installer file names, program file name and install folder are
unchanged. This is checked by configuration and tests, not by a real update on Windows.

## Remaining
See `KNOWN_LIMITATIONS.md`. Run the Windows checks above before publishing the release.
