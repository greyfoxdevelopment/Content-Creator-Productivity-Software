# Known limitations

## Not verified on Windows
Foxy Management 2.1.3 was built and tested on Linux. These have NOT been run on a real Windows PC:
the installer, upgrading an installed 2.1.2, the shortcut rename, the tray icon, Windows notifications,
sleep and wake,  update.bat with
Windows PowerShell 5.1, the Windows microphone permission, the encrypted API key store, and the
speech engine's Windows binary. The GitHub workflow (.github/workflows/build.yml) builds and runs
the tests on Windows, but does not install the app.

## Work tracking and schedule (2.1.3)
- Windows notifications have no buttons. Clicking one opens the app with Clock Out, Break and Snooze.
- Reminders and the clock need the app running, in a window or the tray. There is no background service.
- A sleep or freeze shorter than 5 minutes counts as worked time.
- The program file and install folder keep the name "Video Workflow Planner" so upgrades and taskbar
  pins keep working. The window, installer and shortcuts say Foxy Management.
- Events keep the time zone they were made in. Records from before 2.1.3 have none and show as written.
- An event that runs past midnight is drawn on its first day.
- Calendars have no drag and drop; reschedule from the event.
- The Focus countdown is not saved if the app is closed. The work session is.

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
Version 2.1.2 and older refuse to open data that 2.1.3 has upgraded. To go back, restore the
`planner-data.v2.*.json` file from %APPDATA%\Video Workflow Planner\backups, then install the old version.

## Dependency audit
`npm audit --omit=dev` reports no problems in code shipped with the app. `npm audit` lists advisories
in the build tooling (electron-builder's dependencies). Do not run `npm audit fix --force`, which
downgrades electron-builder.
