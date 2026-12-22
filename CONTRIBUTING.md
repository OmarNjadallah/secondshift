# Contributing

```sh
npm test        # no install step, there are no dependencies
npm run demo
```

| File | Job |
| --- | --- |
| `src/sources.js` | Reads each kind of history into the same event shape |
| `src/shell.js` | Splits commands, judges risk, spots secrets |
| `src/mine.js` | Finds repeats, works out inputs, runs the backtest |
| `src/build.js` | Writes and checks the bash script |
| `src/device/` | Watches apps and sites, estimates AI savings, makes the page |
| `src/flow.js` | Follows pull requests across a team, through the person's own `gh` |
| `src/handoff.js` | Signed messages between teammates' agents, with a person approving both ends |
| `src/shift.js` | Background job: drafting, approval, scheduled runs |

**To add a source,** write a parser in `src/sources.js` that returns `{ ts, cmd, cwd, exit, session, source }`, add it to `collect`, and test it with a few lines of the real format.

Please keep these true:

- No network code and no dependencies. `flow` may run `gh`, and nothing else may go online.
- `flow` times steps, never people.
- Nothing runs without approval. No agent sends or accepts a handoff.
- Every savings number names its study, or says it is an estimate.
- When unsure about risk, choose the stricter answer. If you find a command that is judged too mildly, a failing test is a great pull request.
