# secondshift

**Your computer runs for a week. Then it tells you what AI could take off your hands.**

secondshift watches which apps and websites you work in, then writes a report: where your time went, what AI could do instead, what it would cost, and how to rebuild the work around it. It is free, open source, and nothing leaves your computer.

![Top of a sample report: AI could save 2h 5m to 12h 35m in 14 days, at a cost of $61](docs/report.png)

<sub>The top of a sample report, for a made-up person.</sub>

## Install

**Mac**

```sh
curl -fsSL https://raw.githubusercontent.com/OmarNjadallah/secondshift/main/install.sh | sh
```

**Windows** (in PowerShell)

```powershell
irm https://raw.githubusercontent.com/OmarNjadallah/secondshift/main/install.ps1 | iex
```

**Linux** gets the [terminal version](#in-the-terminal), without app and window tracking. Use the Mac command. It needs Node 20 or newer.

Run the same command again to update. Read the scripts first if you like: [install.sh](install.sh), [install.ps1](install.ps1).

<details>
<summary>I would rather download an installer</summary>

Get it from the [latest release](https://github.com/OmarNjadallah/secondshift/releases/latest). The apps are not signed with a paid Apple or Windows certificate, so your computer will warn you about a browser download:

- **Mac:** open the app once, then go to System Settings > Privacy & Security and click Open Anyway.
- **Windows:** click More info, then Run anyway. If Smart App Control is on, Windows may block the app however you install it.

Every release lists SHA-256 checksums, and you can check that GitHub built the file from this code: `gh attestation verify <file> --repo OmarNjadallah/secondshift`.

</details>

## What you get

1. **Today:** a rough first report from the browser and terminal history you already have.
2. **After a week or a month:** the full report, with your time by kind of work, a scorecard and a 90-day plan.
3. **Along the way:** scripts for terminal routines you keep repeating. They only run after you approve them.

For your biggest kinds of work it draws how you do it today, asks which steps would exist if you started from zero, and draws the new version:

![A process drawn as it runs today, and redesigned with AI](docs/process.png)

Savings come from published studies where a good one exists, with a link. The rest are marked as estimates, and the redesign targets are goals to test, not promises. [How it works](docs/how-it-works.md)

## What it sees

| It notes | It never records |
| --- | --- |
| The app in front, and for how long | Screenshots |
| The website, such as `github.com` | What you type |
| The kind of work, such as email or spreadsheets | Browser tab titles, or full web addresses |
| How many files come in and go out, by type | File names |
| When you step away, so breaks do not count | Titles or sites from private windows, password managers and banks it recognises |

- **No account, no AI call, nothing sent.** The tracker has no network code.
- **Deleted after 180 days,** or right away with `secondshift forget`.
- **Not encrypted by secondshift.** Other programs running as you could read the records. [More on security](SECURITY.md)

To leave out an app or a site, put this in `.secondshift/config.json` in your home folder:

```json
{ "exclude": ["Messages", "example.com"] }
```

## In the terminal

The terminal version needs Node 20 or newer. On a Mac, install it by adding `--cli`:

```sh
curl -fsSL https://raw.githubusercontent.com/OmarNjadallah/secondshift/main/install.sh | sh -s -- --cli
```

```sh
secondshift demo report.html     # a report for a made-up person
secondshift report --rate 40     # you, at $40 an hour
secondshift start --days 7       # keep tracking
secondshift list                 # routines it wrote scripts for
secondshift stop                 # stop tracking
secondshift forget               # delete what it recorded
```

It tests itself, too. It learns routines from the first 70% of your days, then counts how often they fit the days it had not seen.

## Limits

- This is a first version, and has run on few computers. Please [report what breaks](https://github.com/OmarNjadallah/secondshift/issues/new/choose).
- It knows which app and site you were in, not what you were doing there. Read the report as a list of places to look.
- Firefox does not share which website is open, so that time is not sorted.

## Help build it

The most useful thing to add is an app or a kind of work it does not know yet. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

If the report shows you something you did not expect, a star helps other people find it.

MIT licensed.
