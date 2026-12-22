![secondshift: you keep doing the same work. It finds it in your own history and builds the automation.](docs/banner.png)

[![CI](https://github.com/OmarNjadallah/secondshift/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/OmarNjadallah/secondshift/actions/workflows/ci.yml)

# secondshift

**Finds the work you keep repeating, and builds the scripts and agent skills to do it for you.**

```sh
npx skills add OmarNjadallah/secondshift -g
```

Then ask Claude Code, Codex or Cursor: **"What do I keep repeating?"**

It reads the history you already have, so the first answer comes right away. Nothing it builds runs until you approve it.

![secondshift finds four repeated routines in a made-up history and drafts a script for each](docs/demo.gif)

<sub>Made-up history. Run it to see yours.</sub>

## What you get

| You keep doing this | secondshift builds this |
| --- | --- |
| The same commands in the same order | A script, with inputs for the parts that change |
| The same check at the same time most days | A scheduled job, if it only reads |
| The same goal, but with some thinking each time | A skill for your agent, written from your real commands |
| Work outside the terminal | A report on what AI could take over, and how |

**It checks itself.** It learns from the first 70% of your days, then counts how often each automation fits the days it had not seen. So you see whether a pattern is real before you keep it.

## Other ways to install

<details>
<summary>In the terminal, without any AI</summary>

```sh
curl -fsSL https://raw.githubusercontent.com/OmarNjadallah/secondshift/main/install.sh | sh    # Mac, Linux
irm https://raw.githubusercontent.com/OmarNjadallah/secondshift/main/install.ps1 | iex         # Windows PowerShell
```

```sh
secondshift                          # what you repeat
secondshift show lint-test-push      # read the script it wrote
secondshift approve lint-test-push   # keep it
```

</details>

<details>
<summary>As a Claude Code plugin</summary>

```
/plugin marketplace add OmarNjadallah/secondshift
/plugin install secondshift@secondshift
```

</details>

All of them need Node 20 or newer. There are no other dependencies.

## Where does the rest of your week go?

Most work is not in a terminal. Let secondshift note which apps and websites you use for a week, and it writes a report: where the time went, what AI could take over, what that costs, and how to do the work differently.

```sh
secondshift start --days 7
secondshift report --rate 40     # your hour is worth $40
```

![Top of a sample report for a made-up business owner: AI could save 3h 45m to 12h 25m in 14 days](docs/report.png)

<details>
<summary>See how it redesigns a process: getting paid and paying bills</summary>

![Getting paid and paying bills: how it runs today, and redesigned with AI](docs/process.png)

</details>

The samples are made up. Savings are estimates: where a good study exists, the report uses it and links to it. [How the numbers are worked out](docs/how-it-works.md)

## What do you carry between apps by hand?

A message becomes a ticket. An email becomes a row in a sheet. secondshift can find work like that in any apps, not from a fixed list. Both ways are off until you turn them on:

```sh
secondshift start --steps        # note steps such as "new invoice", and that you copied something
secondshift connect slack        # let your AI agent compare what is in the apps you choose
secondshift handwork --demo      # see it on made-up data
```

In the made-up data, all 10 tickets began as a message. Then ask your agent to take the work over. [How it works, and what it misses](docs/how-it-works.md#work-you-do-by-hand-in-any-app)

## Where does your team's work wait?

Run this inside a repository:

```sh
secondshift flow          # your team's last 30 merged pull requests
secondshift flow --demo   # a made-up team
```

It follows each change from first commit to release, shows which step takes longest, and suggests what to try first. In the made-up team, 93% of the time from first commit to merge was waiting.

It needs the [GitHub command line](https://cli.github.com), uses only what your team can already see on GitHub, saves nothing, and never times a person. It is new, and has not been tried on a real team yet.

## Hand work to a teammate's agent

Your agent drafts what was done and what is needed next. You read it and send it. Your teammate reads it and accepts it, and only then does their agent see it.

```sh
secondshift handoff setup ana ~/Shared/handoffs   # a folder your team already shares
secondshift handoff send <id>                     # read your agent's draft, then sign it
secondshift handoff accept <id>                   # read what arrived, then let your agent see it
```

Handoffs are signed files in that folder. They are **not encrypted**, so anyone who can open the folder can read them. This is new, and no real team has used it yet. [What it protects against, and what it does not](SECURITY.md#handoffs)

## What it sees

| It notes | It never records |
| --- | --- |
| Commands from your shell, Claude Code and Codex history | Commands that look like they hold a password or key |
| With tracking on: the app in front, and the website, such as `github.com` | Screenshots, or what you type |
| Only with `--steps`: a few common words from the address, such as "new invoice", and that you copied something | What you copied |
| With tracking on: how many files come in and go out, by type | File names, page titles or full web addresses |
| For the report: your browser history | Sites in private windows, or banks and password managers it recognises |

- **Your history is not sent anywhere.** The program has no network code, no account and no AI call. Only `flow` goes online: it reads the repository through your own `gh`. If you use it through an agent, the agent reads what it prints, and so does the AI service behind that agent. If you connect an app, they also see what the agent reads there, and secondshift keeps only counts.
- **Nothing runs until you approve it.** Drafts cannot run. Anything that changes files needs a second yes before it can be scheduled, and anything it recognises as able to delete or publish is never scheduled.
- **You can erase it.** Records go after 180 days, or right away with `secondshift forget`. They are not encrypted yet. [More on security](SECURITY.md)

The secret and risk checks are pattern matching, so read a script before you approve it.

## Coming next

In no fixed order:

- **More histories:** Cursor and other agents.
- **A shared memory for teams** of how work gets done. As with handoffs, each person approves what they share. It would also follow work outside GitHub, such as an invoice, from person to person.
- **Encrypted records.**

Missing something? [Ask for it](https://github.com/OmarNjadallah/secondshift/issues/new/choose), or [add it](CONTRIBUTING.md). A new source is one small parser.

## Good to know

- This is a first version and has run on few computers. Please [report what breaks](https://github.com/OmarNjadallah/secondshift/issues/new/choose).
- zsh and bash only save times if you turn that on. [Which history works, and how](docs/how-it-works.md#what-it-reads)
- App and website tracking is for Mac and Windows. Safari and Firefox count as apps, without the site, because they do not say which windows are private. Linux uses terminal and browser history.

MIT licensed. If it finds something you were tired of typing, a star helps the next person find it.
