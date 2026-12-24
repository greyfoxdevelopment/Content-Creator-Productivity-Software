# Foxy Management 2.1.3 update

For your project folder (version 2.1.2). No manual merging.

1. Extract `2.1.3.zip`.
2. Put the `2.1.3` folder **inside** your project folder (next to `package.json`).
3. Close the app.
4. Double-click `2.1.3\update.bat`.

It checks the project and the package, backs up your data and source, rehearses the data upgrade and a
restore on copies, applies the files, runs `npm ci` and the tests, builds the installer, and asks before
running it. Needs Node.js 22 or newer and an internet connection for the build.

## If something goes wrong

- A failed test or build restores your source files automatically. The log is `2.1.3\update-<date>.log`.
- Source backups: `2.1.3\backup\source-<date>`. Data backups: `2.1.3\backup\data-<date>`.
- To go back to 2.1.2 after the app has upgraded your data: close the app, copy
  `%APPDATA%\Video Workflow Planner\backups\planner-data.v2.<date>.json` over `planner-data.json`,
  then install 2.1.2. Version 2.1.2 refuses to open upgraded data. Anything added in 2.1.3 is not in
  that older file. An auto-updated 2.1.2 would update again, so go offline or install a newer release.

## Publishing

Pushing version 2.1.3 to GitHub builds a release that every installed copy downloads. Install and try it
on your own PC first.
