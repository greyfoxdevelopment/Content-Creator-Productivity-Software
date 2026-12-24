# Contributing to Foxy Management

Thanks for helping out. Bug reports, ideas and pull requests are all welcome.

## What this app is for

Foxy Management is built with ADHD in mind. Most productivity software pushes you to do
more. This one aims to help you plan your work without burning out. Please keep that in mind:

- No shaming, guilt or streak pressure
- Suggest, don't force. Never move or change someone's plans without asking
- Protect rest, recovery and personal time
- Keep data on the user's PC. No tracking or telemetry
- Keep new features optional and the screens uncluttered

## Reporting bugs and ideas

Open an issue with:

- The app version and your Windows version
- What you did, what you expected and what happened
- A screenshot, if it helps (hide anything personal first)

Do not attach your `planner-data.json` or backups. For security problems, see
[SECURITY.md](SECURITY.md).

## Running it yourself

You need Node.js 22 or newer.

```
npm ci
npm start
npm test
```

To use voice following in the teleprompter, run `npm run fetch-model` once.

## Pull requests

1. For anything big, open an issue first so we can talk it over.
2. Fork the repo and make a branch from `main`.
3. Keep each pull request to one change.
4. Add or update tests, and make sure `npm test` passes.
5. Don't change the version number. The maintainer does that at release time.

Please don't change the `appId`, the package name, the program file name or the data folder.
Changing them can break updates or leave people's data behind.

## License

Your contributions are released under the project's [MIT License](LICENSE).
