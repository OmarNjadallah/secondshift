# secondshift

**You work the first shift. This builds the second one.**

secondshift tracks how you work in the terminal for a week or a month, finds what you keep repeating, and builds the scripts for it in the background. It includes the commands Claude Code runs for you.

It reads the history you already have, so you get a first answer in seconds.

![A card reading: 151 commands a script could have run for me](docs/card.svg)

## Try it

You need Node 20 or newer. There is nothing else to install.

```sh
npx github:OmarNjadallah/secondshift demo   # made-up history
npx github:OmarNjadallah/secondshift        # your last 7 days
```

This is part of what the demo prints:

```
  lint-test-push  15 times on 10 days, 2m 40s by hand, weekdays around 12:15, changes things
    npm run lint
    npm test
    git add -A
    git commit -m <1>
    git push -u origin <2>
```

The parts that change every time, like the commit message, become inputs. The parts that never change are filled in.

## Let it run for a week

```sh
npm install -g github:OmarNjadallah/secondshift
secondshift start --days 7      # or --days 30
```

A small job now wakes every 5 minutes. It looks for new patterns once an hour, drafts scripts, and writes a report when the week ends. Then it starts the next week.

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

Finding patterns in the past is easy. So secondshift also tests itself: it learns from the first 70% of your days, then counts how often those automations fit the days it had not seen. The result is in every report.

## What it will not do

- **Send anything anywhere.** There is no network code, no account and no AI call. Your data stays in `~/.secondshift`.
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
| Shell hook | Added by you | Also saves the folder and the exit code. `secondshift start` prints the line. |

Commands without a time are left out, because there is no way to tell which week they belong to.

## Limits

- It sees the terminal only, not your browser or other apps.
- Shell aliases do not work inside scripts, so patterns that use them are skipped, and it says so.
- The background job uses launchd on macOS and cron on Linux. On Windows, use WSL.

## Stop and remove

```sh
secondshift stop
rm -r ~/.secondshift
```

If you added the hook line to your shell, delete that too.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). New sources are the most useful thing to add. MIT licensed.
