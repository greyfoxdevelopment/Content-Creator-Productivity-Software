# Foxy Management

Local-first creator management suite for Windows (Electron): ideas, production pipeline, scripts,
Smart Teleprompter, streams, recovery and workload protection, focus, content strategy and optional
YouTube statistics. No account or cloud required.

## Build
Needs Node.js 22 LTS or newer.

    npm ci
    npm test
    npm start                 # run without installing (run "npm run fetch-model" once for voice follow)
    npm run dist              # dist\ : installer (creates a Desktop shortcut) and portable .exe

Or push to GitHub and download the .exe files from the Actions tab (workflow "Build Windows installer").

## Teleprompter
Open it from a linked script (the Teleprompter button) or Settings > Script Files.
Space play/pause, R restart, V voice follow, M mirror, F fullscreen, arrows speed, + / - font size.
Text in [square brackets] is shown as a cue and not expected to be spoken.
Audio is processed on your PC and never recorded or uploaded.

## Layout
    main.js, preload.js, prompter-preload.js   Electron main process and bridges
    src/shared/    workload engine and script follower
    src/main/      data schema, storage, script reading, speech, YouTube
    src/views/     screens added in 2.0
    src/prompter/  teleprompter window
    updater/       1.0 to 2.0 updater sources (node scripts/make-release.js assembles it)
    tests/

## Data
`%APPDATA%\Video Workflow Planner\planner-data.json` (the folder keeps the app's original name), with backups in `backups\`.

## Third-party
sherpa-onnx and its English zipformer model (Apache-2.0), mammoth (BSD-2), pdf.js (Apache-2.0),
JSZip (MIT), Electron (MIT). Choose a LICENSE for your own code before inviting others to reuse it.

See CHANGELOG.md, TEST_REPORT.md and KNOWN_LIMITATIONS.md.

## Releases, web installer and auto-update

Releases are published from this repo, which must be **public** so the web installer and updates can download.

To ship an update, add a `## x.y.z` section with a few short bullets to `CHANGELOG.md` (it becomes the What's New tab),
raise `version` in `package.json` and commit to the main branch. Installed copies download it
in the background and install it when the app is closed. The portable .exe does not update itself.

For Ko-fi, upload `VideoWorkflowPlanner-WebSetup-<version>.exe` from Releases, and keep that release in place.
The installer is not code-signed, so Windows SmartScreen may warn: choose "More info", then "Run anyway".
