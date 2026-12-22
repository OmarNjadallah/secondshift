# Contributing

```sh
npm test        # no install step, the command line tool has no dependencies
npm run demo
npm ci && npm run app                    # the desktop app, which needs Electron
npx electron-builder --mac    # or --win. The Mac app can only be built on a Mac
```

| File | Job |
| --- | --- |
| `src/sources.js` | Reads each kind of history into the same event shape |
| `src/shell.js` | Splits commands, judges risk, spots secrets |
| `src/mine.js` | Finds repeats, works out inputs, runs the backtest |
| `src/build.js` | Writes and checks the bash script |
| `src/device/` | Watches apps and sites, estimates AI savings, makes the page |
| `src/shift.js` | Background job: drafting, approval, scheduled runs |
| `app/tracker.js` | The desktop app's rules: consent, pause, when to watch |
| `app/main.js`, `app/ui/` | Its tray icon and windows |
| `app/worker.js` | Runs the command line tool inside the app, in its own process |

**To add a source,** write a parser in `src/sources.js` that returns `{ ts, cmd, cwd, exit, session, source }`, add it to `collect`, and test it with a few lines of the real format.

Please keep these true:

- No network code and no dependencies.
- Nothing runs without approval, and the app records nothing before consent. If it starts to see more, raise `CONSENT` in `app/tracker.js`, so everyone is asked again.
- Every savings number names its study, or says it is an estimate.
- When unsure about risk, choose the stricter answer. If you find a command that is judged too mildly, a failing test is a great pull request.
