# secondshift

**Find out what AI could take over in your business, from the work you really do.**

You know AI could save you time. You just don't know where to start. secondshift runs quietly on your computer for a week, sees which apps and websites the hours go into, and gives you a clear report: what to hand to AI, what that would cost, what it is worth, and how to run that work differently.

Free. No account. Nothing leaves your computer.

### [Download for Mac](https://github.com/OmarNjadallah/secondshift/releases/latest/download/secondshift-mac.dmg) &nbsp; · &nbsp; [Download for Windows](https://github.com/OmarNjadallah/secondshift/releases/latest/download/secondshift-windows.exe)

Your computer will show a warning the first time. [Here is why, and what to click](#the-first-time-you-open-it).

![Top of a sample report: AI could save 3h 45m to 12h 25m in 14 days](docs/report.png)

<sub>The top of a sample report, for a made-up person.</sub>

## What you get

1. **Today:** a rough first report, from the history you already have in Chrome, Edge, Brave or Arc.
2. **After a week or a month:** the full report. It shows your time by kind of work, a scorecard against other companies, and a 90-day plan. Tracking then stops by itself.
3. **For your biggest kinds of work:** a drawing of how you do it today, which steps you would keep if you started from zero, the new way of working, and how to automate it, with words to give an AI assistant.

![Getting paid and paying bills: how it runs today, and redesigned with AI](docs/process.png)

The money and time figures are estimates. Where a good study exists, the report uses it and links to it. The redesign targets are goals to test, not promises. [How it works](docs/how-it-works.md)

## The app

![The app on day 1 of 7, with today's time per app and website](docs/app.png)

It asks for your agreement before it records anything. Then it sits quietly beside your clock. You can pause it, leave out apps and sites, open an early report, or delete everything at any time.

## The first time you open it

Apple and Microsoft warn about apps from makers they do not know yet. secondshift is new and is not registered with them, so you will see this once. Only continue if you downloaded it from this page.

**On a Mac**

1. Open the downloaded file and drag secondshift into Applications.
2. Open secondshift. Your Mac says it could not check the app. Click **Done**, not Move to Trash.
3. Open System Settings, then Privacy & Security. Scroll down and click **Open Anyway**.
4. Confirm. From now on it opens normally.

**On Windows**

1. Open the downloaded file. If you see "Windows protected your PC", click **More info**, then **Run anyway**.
2. If there is no such button, Smart App Control is on and may block the app. We do not suggest turning it off for this.

On a work computer, ask whoever manages it first.

<details>
<summary>Comfortable with a terminal? Install with one line instead</summary>

These scripts download the newest release, check it and open it, normally without the warning. Read them first if you like: [install.sh](install.sh), [install.ps1](install.ps1).

Mac:

```sh
curl -fsSL https://raw.githubusercontent.com/OmarNjadallah/secondshift/main/install.sh | sh
```

Windows PowerShell:

```powershell
irm https://raw.githubusercontent.com/OmarNjadallah/secondshift/main/install.ps1 | iex
```

You can check that GitHub built a file from this code: `gh attestation verify <file> --repo OmarNjadallah/secondshift`.

</details>

## What it sees

| It notes | It never records |
| --- | --- |
| The app in front, and for how long | Screenshots |
| The website, such as `github.com` | What you type |
| The kind of work, such as email or spreadsheets | Browser tab titles, or full web addresses |
| How many files come in and go out, by type | File names |
| When you step away, so breaks do not count | Sites in private windows, or banks and password managers it recognises |
| For the report: the browser history on this computer, and commands typed in a terminal, if you use one | What is inside your files |

- **Nothing is sent anywhere.** Not to us, not to an AI company. The tracker has no network code.
- **Deleted after 180 days,** or whenever you choose.
- **Not encrypted by secondshift yet.** Other programs on your account could read the records. [More on security](SECURITY.md)
- **For your own computer.** If you want your team to use it, ask them first. Each person sees only their own report.

To leave out an app or a site, add it under Settings in the app.

## For developers

There is also a terminal version for Mac and Linux. It needs Node 20 or newer, and has no other dependencies. Beyond the report, it finds command sequences you keep repeating and writes scripts for them. They run only after you approve them.

```sh
curl -fsSL https://raw.githubusercontent.com/OmarNjadallah/secondshift/main/install.sh | sh -s -- --cli
secondshift demo report.html     # a report for a made-up person
secondshift report --rate 40     # you, at $40 an hour
secondshift --help               # everything else, such as start, stop and forget
```

To add an app or a kind of work it does not know yet, start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Limits

- This is a first version, and has run on few computers. Please [report what breaks](https://github.com/OmarNjadallah/secondshift/issues/new/choose).
- It knows which app and site you were in, not what you were doing there. Read the report as a list of places to look.
- Firefox does not share which website is open, so that time is not sorted.

If the report shows you something you did not expect, a star helps other business owners find it.

MIT licensed.
