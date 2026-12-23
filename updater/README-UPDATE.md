# Video Workflow Planner 2.0 update

## You need
Windows 10/11, Node.js 22 LTS or newer, internet access, and your original 1.0 project folder.

## Steps
1. Extract 2.0.zip.
2. Move the `2.0` folder INSIDE your project folder (next to package.json).
3. Close Video Workflow Planner.
4. Double-click `2.0\update.bat`.
5. Answer `y` when it asks to run the installer. Keep the same install choice as before
   (just me / all users) and the same folder.
6. Open the app from the **Video Workflow Planner** Desktop shortcut.

If you only ever used the portable .exe, the installer adds a normal installation that uses the same
data. Delete the old portable .exe afterwards so you do not open it by mistake.

The updater checks itself and your project, backs up your data and source, copies the new files,
installs packages, runs tests and builds the installer. If copying, tests or the build fail, your
original source is put back. Running it twice is safe.

## Restoring
- Source: copy the contents of `2.0\backup\source-<date>` (except record.json) over your project.
- Data: close the app, then copy `2.0\backup\data-<date>\planner-data.json` to
  `%APPDATA%\Video Workflow Planner\`. The app also keeps its own copy in the `backups` folder there.
- Going back to 1.0: restore both, then run `npm install` and `npm run dist`.

## Trouble
- "Cannot create symbolic link": turn on Windows Developer Mode and run again.
- The log is `2.0\update-<date>.log`.
