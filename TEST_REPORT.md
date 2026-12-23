# Test report: 2.0.0 (2026-12-23)

Environment: Linux, Node 22, Electron 45.8.2 (not Windows). Test data only.

| Check | Result |
|---|---|
| Automated tests (`npm test`): migration, backup recovery, scheduling, recovery, holidays, capacity, estimates, warnings, planner, links, script follower, packaging settings, script reading | 24 of 24 pass |
| App run: upgrade of a 1.0 data file, every screen and settings category, stream + actual record, manual time, timer pause/resume/discard, task breakdown, Adjust My Plan, check-in, dashboard customization | Pass, no page errors |
| Teleprompter loading .txt, .docx, .pdf; mirror; auto-scroll | Pass |
| Voice follow with synthesized speech through a fake microphone (development and packaged Linux builds) | Followed to the last word; held still in the silence afterwards |
| Updater (PowerShell 7) on a copy of the 1.0 source: success, repeat run, failed install, failed build, wrong folder, damaged package | Pass; source restored on failures, data untouched |
| Windows package contents: app, speech model, Windows speech binaries | Present |
| Desktop-shortcut NSIS script compiles with NSIS | Pass |
| Speed with 500 projects and 8,000 time entries | Warnings about 0.1 s |
| Windows installer build and run | NOT RUN (Wine crashes in the test environment) |
| Anything on real Windows, a real microphone or the live YouTube API | NOT RUN |
