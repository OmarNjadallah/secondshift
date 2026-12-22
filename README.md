# secondshift

**See where your time goes, what AI could take over, and what that is worth.**

secondshift tracks your Mac for a week or a month: apps, windows, websites and terminal. Then it shows which work AI could do, the time it could save, what the AI would cost, and what is left over for you. It also writes the scripts for terminal routines you keep repeating.

Everything stays on your computer.

![Sample report: time by kind of work, and what AI could save](docs/report-sample.png)

## Try it

You need Node 20 or newer. There is nothing else to install.

```sh
npx github:OmarNjadallah/secondshift demo report.html   # a made-up person
npx github:OmarNjadallah/secondshift report --rate 40   # you, at $40 an hour
```

The first report uses the browser and terminal history you already have, so you do not have to wait a week. It is rougher than real tracking, and it says so.

## Track the whole Mac

```sh
npm install -g github:OmarNjadallah/secondshift
secondshift start --days 7      # or --days 30
secondshift report
```

macOS asks whether `node` may control your browser. Allow it to see which website is open. `secondshift status` tells you if it is blocked.

| It notes | It never records |
| --- | --- |
| The app in front, and for how long | Screenshots |
| The website, such as `github.com` | What you type |
| The kind of work, such as email or spreadsheets | Browser tab titles, or full web addresses |
| When you step away, so breaks do not count | Titles or sites from private windows, password managers and banks it recognises |

To leave out more, put this in `~/.secondshift/config.json` and run `start` again:

```json
{ "exclude": ["Messages", "example.com"] }
```

Browser tab titles are read to sort your time, for example to tell a sheet from a document, and then thrown away. Titles of other windows are not read at all. The report does not need them, and macOS would only share them if you gave `node` the Accessibility permission, which every other script using the same `node` would then have too. If you accept that, add `"windowTitles": true` to the config and turn on `node` in System Settings > Privacy & Security > Accessibility.

## Rethink the process

For the work that takes most of your time, the report also shows:

- **A scorecard:** your numbers today, a current benchmark with its source, and a 90-day target.
- **A map of today:** the apps you used and how often you moved between them, drawn from what was tracked.
- **A zero-based redesign:** for each step, would it exist if you started today? Then the new process, showing what AI does, what you decide and what disappears.
- **A 90-day plan:** prove one process, then the next.

The new designs start from blueprints for each kind of work, in [`src/device/blueprints.js`](src/device/blueprints.js). Their targets are goals to test, not results from a study, and the report says so.

## How the savings are worked out

Time is sorted into kinds of work, such as email or spreadsheets. Each kind has a careful and a hopeful share of time that AI could save. Where a good study exists, the number comes from it, and the report links to it. The rest are marked as our estimates.

The AI cost is also an estimate, based on tokens per hour of that work and public prices. You can replace any share with your own:

```json
{ "rate": 40, "kinds": { "sheets": { "saves": [0.2, 0.5] } } }
```

The kinds and their numbers are in [`src/device/advise.js`](src/device/advise.js).

## Terminal routines

secondshift also finds commands you keep repeating, including the ones Claude Code runs, and drafts scripts for them:

```
  lint-test-push  15 times on 10 days, 2m 40s by hand, weekdays around 12:15, changes things
    npm run lint
    npm test
    git add -A
    git commit -m <1>
    git push -u origin <2>
```

The parts that change every time become inputs. While tracking is on, it looks for new routines once an hour.

```sh
secondshift list                          # what it built
secondshift show lint-test-push           # read the script
secondshift approve lint-test-push        # keep it
secondshift run lint-test-push '"fix cart"' fix-cart
```

If you do something at the same time most days, secondshift can take it over completely:

```sh
secondshift approve fetch-pr-list --schedule
```

## Does it hold up?

Finding routines in the past is easy. So secondshift also tests itself: it learns from the first 70% of your days, then counts how often those automations fit the days it had not seen. The result is printed by `secondshift`.

## What it will not do

- **Send anything anywhere.** There is no network code, no account and no AI call. Your data stays in `~/.secondshift`, readable only by you. Recorded activity is deleted after 180 days, or right away with `secondshift forget`. After `secondshift stop`, old records are only cleaned up when you next run a command.
- **Run something you have not approved.** New automations are drafts, and drafts cannot run.
- **Run something risky on its own.** Only read-only automations can be scheduled freely. Anything that changes files or servers needs `--allow-changes`. Anything it recognises as able to delete or publish is never scheduled, and asks you first when you run it.
- **Use commands with secrets in them.** Commands that look like they hold a password or key are left out.

The risk and secret checks are pattern matching. They are careful, but they are not a guarantee, so read a script before you approve it.

## What it reads

| Source | Where | Notes |
| --- | --- | --- |
| zsh | `~/.zsh_history` | Needs `setopt EXTENDED_HISTORY` to have times. Oh My Zsh turns it on. |
| bash | `~/.bash_history` | Needs `HISTTIMEFORMAT` to be set to have times. |
| fish | `~/.local/share/fish/fish_history` | Works as is. |
| Claude Code | `~/.claude/projects` | Only the shell commands it ran. |
| Chrome, Arc, Brave, Edge | Their history files | Used for the time before you started tracking. |
| Apps and windows | Watched live | macOS only. |
| Files in and out | The macOS file index | Counts by type only, never names. |
| Shell hook | Added by you | Also saves the folder and the exit code. `secondshift start` prints the line. |

Commands without a time are left out, because there is no way to tell which week they belong to.

## Limits

- Apps and windows are tracked on macOS only. Linux gets the terminal and browser history.
- Firefox shares its window titles but not its websites, so that time is not sorted.
- It knows which app and site you were in, not what you were doing there. Read the report as a list of places to look.
- Shell aliases do not work inside scripts, so patterns that use them are skipped, and it says so.
- The background job uses launchd on macOS and cron on Linux. On Windows, use WSL.

## Stop and remove

```sh
secondshift stop
secondshift forget       # delete what it recorded, keep your automations
rm -r ~/.secondshift     # delete everything
```

If you added the hook line to your shell, delete that too.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). New sources are the most useful thing to add. MIT licensed.
