# Known limitations

## Not verified on Windows
Version 2.0 was built and tested on Linux. These have NOT been run on a real Windows PC:
the installer, upgrading an installed 1.0, the Desktop shortcut being created, update.bat with
Windows PowerShell 5.1, the Windows microphone permission, the encrypted API key store, and the
speech engine's Windows binary. The GitHub workflow (.github/workflows/build.yml) builds and runs
the tests on Windows, but does not install the app.

## Teleprompter
- Speech recognition is English only.
- Tested with a synthesized voice, not a human one. Accents, noise, fast ad-libbing and unusual names
  will lower accuracy. Click any word to reposition.
- Jumping far ahead needs about four matching words before the script moves.
- Scanned (image-only) PDFs and old .doc files cannot be read. Web links cannot be loaded.

## Features that are narrower than the specification
- Holidays: built-in calendar is United States federal only; other regions use custom blocked dates.
  No .ics import.
- YouTube: public statistics with an API key only. No OAuth or owner-only metrics, and it has not been
  run against the live API (no key was available). Automatic refresh runs only while the app is open.
  Downloaded statistics are removed after 30 days, so long-term graphs need figures you enter.
- Setup wizard covers the main settings in 4 steps; stream times and publishing goals are added in
  their own screens afterwards.
- Custom recurrence is "every N days". Break reminders appear only while the app is open.
- "Contract" streaming requirements support one hours target per week or month.
- Recovery "additional time" is recorded as whole days.
- Speech model and Node packages are downloaded during the build, so building needs internet.
- The installer is not code signed, so Windows SmartScreen may warn.

## Upgrading
Do not run a 1.0 build after 2.0 has opened your data: 1.0 would drop the 2.0 information.
To go back, restore the backup in %APPDATA%\Video Workflow Planner\backups.

## Dependency audit
`npm audit --omit=dev` reports no problems in code shipped with the app. `npm audit` lists advisories
in the build tooling (electron-builder's dependencies). Do not run `npm audit fix --force`, which
downgrades electron-builder.
