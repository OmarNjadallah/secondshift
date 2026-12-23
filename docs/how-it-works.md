# How it works

[Back to the front page](../README.md)

## Rethink the process

For the work that takes most of your time, the report also shows:

- **A scorecard:** your numbers today, a current benchmark with its source, and a 90-day target.
- **A map of today:** the apps you used and how often you moved between them, drawn from what was tracked.
- **A zero-based redesign:** for each step, would it exist if you started today? Then the new process, showing what AI does, what you decide and what disappears.
- **A 90-day plan:** prove one process, then the next.

The new designs start from blueprints for each kind of work, in [`src/device/blueprints.js`](../src/device/blueprints.js). Their targets are goals to test, not results from a study, and the report says so.

## Work you do by hand, in any app

Two separate ways to find it. Both are off until you turn them on, and neither has a list of apps or patterns it is limited to.

**Steps, on your computer.** `secondshift start --steps` also notes what kind of page you are on and that you copied something. It then looks for chains of two to six steps that you repeat at least four times, on two days or more:

```
  crm.example (contact) → books.example (new invoice) → back
    14 times on 6 days, about 3m each. You copied something in 12 of them, mostly in crm.example (contact)
```

- A step is made of common words in the address, from the list in [`src/device/steps.js`](../src/device/steps.js). `/acme/invoices/8841/edit` becomes "edit invoice". Names and numbers are not on the list, so they fall away.
- For apps outside the browser it knows the app and the copying, not the page. Safari shares no steps, because it does not say whether a window is private.
- It looks every 10 seconds, so it misses quick visits, and can place a copy one app too early or late.
- `secondshift handwork` shows the chains. `secondshift start --no-steps` turns it off.

**Connected apps, through your agent.** Steps show that you copied from a message to a ticket. They cannot show which one. If your AI agent already has access to apps such as Slack, Linear, Gmail or your CRM, you can let it compare what is in them:

```sh
secondshift connect slack
secondshift connect linear
```

Then ask your agent what you carry between them. It passes the items to `secondshift trace`, which follows each thing you made back to where it began, through any number of apps, and counts the routes that repeat. It joins two items by a link, a shared number, the same words, or your agent's judgement, and says which. Work an integration already does is counted apart. Matches by words can be wrong, so check the examples.

See both on made-up data: `secondshift handwork --demo`

## How the savings are worked out

Time is sorted into kinds of work, such as email or spreadsheets. Each kind has a careful and a hopeful share of time that AI could save. Where a good study exists, the number comes from it, and the report links to it. The rest are marked as our estimates.

The AI cost is also an estimate, based on tokens per hour of that work and public prices. You can replace any share with your own:

```json
{ "rate": 40, "kinds": { "sheets": { "saves": [0.2, 0.5] } } }
```

The kinds and their numbers are in [`src/device/advise.js`](../src/device/advise.js).

## Terminal routines

secondshift also finds commands you keep repeating, including the ones Claude Code and Codex run, and drafts scripts for them:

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

### Steps that ask first

A step that can delete or publish asks before it runs, every time, and a script with such a step can never be scheduled. That covers `rm` and its relatives, force pushes, dropping a database, `npm publish`, `docker push`, and deploys such as `vercel --prod` or `npm run deploy`, also behind `npx` or `xargs`, in a loop or inside `bash -c "..."`.

It goes by the words in the command. It cannot see what your own scripts do, so `./cleanup.sh` counts as "changes things". Read a script before you approve it.

## Does it hold up?

Finding routines in the past is easy. So secondshift also tests itself: it learns from the first 70% of your days, then counts how often those automations fit the days it had not seen. The result is printed by `secondshift`.

## What it reads

| Source | Where | Notes |
| --- | --- | --- |
| zsh | `~/.zsh_history` | Saves times only with `setopt EXTENDED_HISTORY`. Oh My Zsh turns it on. |
| bash | `~/.bash_history` | Saves times only when `HISTTIMEFORMAT` is set. |
| fish | `~/.local/share/fish/fish_history` | Works as is. |
| Claude Code | `~/.claude/projects` | Only the shell commands it ran. |
| Codex | `~/.codex/sessions` | Only the shell commands it ran. Sessions Codex has compressed need Node 22.15 or newer. |
| PowerShell | Its own history file, and the shell hook if you add it | Saves no times without the hook. Commands that only PowerShell understands do not become scripts. |
| Chrome, Arc, Brave, Edge | Their history files | Used for the time before you started tracking. |
| Apps and websites | Watched live | macOS and Windows. Linux gets the terminal and browser history only. |
| Files in and out | The macOS file index, or your user folder on Windows | Counts by type only, never names. |
| Shell hook | Added by you | Also saves the folder and the exit code. `secondshift start` prints the line. |

Scripts built from your routines run in bash. On Windows that needs [Git for Windows](https://git-scm.com).

### History without times

Many shells save commands in order, but not when you ran them. `secondshift` still finds routines there, and is stricter about it:

- A routine must come back at least four times, spread over 100 commands or more. That takes the place of "three times, on two days or more".
- It reads the last 2,000 such commands of each shell, whatever `--days` says, because they can be from any week.
- It learns from the first 70% of the commands, and checks itself on the rest.
- It cannot know the time of day, so it never suggests a schedule for them.

The background job, `secondshift report` and `secondshift card` leave these commands out, because those are about a number of days.

## On a Mac

- **Websites:** read live from Chrome, Edge, Brave, Vivaldi, Arc and Chromium, and only from windows that say they are not private.
- **Safari and Firefox:** they count as an app, without the site, because they do not say whether a window is private.

## On Windows

- **Websites:** read live from Chrome, Edge, Brave, Vivaldi and Chromium. Other browsers count as an app, without the site. The address comes from the browser's accessibility interface, not from the page, and only the site name is kept.
- **Private windows:** no site is recorded. If secondshift cannot tell whether a window is private, it treats it as private.
- **Permissions:** no administrator rights are needed. One hidden PowerShell runs while tracking is on. Company computers that lock PowerShell down will block it, and secondshift then says so.
- **PowerShell commands:** PowerShell does not save when a command ran, so commands only count after you add the hook line that `secondshift start` prints.
