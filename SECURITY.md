# Security

secondshift can see which apps and websites you use, so please report problems privately.

**Report a problem:** open the repository's Security tab and choose "Report a vulnerability". Please do not open a public issue, and do not attach your own `~/.secondshift` folder.

Reports about these are especially welcome:

- Data leaving the computer in any way.
- Activity recorded from private windows, password managers, banks or anything in `exclude`.
- A secret ending up in a saved command or script.
- A name, a number, a title or a key ending up in a step, or item text from a connected app being saved.
- An automation running without approval, or a risky command judged as safe.

Only the newest release gets fixes.

## What protects you today

- The program has no network code. Only `secondshift flow` goes online: it reads the repository through your own `gh` command, and saves nothing. If you use it through an AI agent, that agent and its AI service see what the program prints.
- Files in `~/.secondshift` are readable only by your user account.
- Records are deleted after 180 days, or right away with `secondshift forget`.
- **Steps** (`start --steps`) are off by default. When on, the full address is read in memory and reduced to a few common words from a fixed list, such as "new invoice". Private windows, banks and anything in `exclude` get no step, and neither does a browser that does not say whether a window is private, such as Safari. For copying, it reads the computer's counter of copies, never what was copied.
- **Connected apps** are off by default, one yes per app. secondshift does not connect to them. Your AI agent reads them with the access you gave it, and `secondshift trace` compares the items in memory. Only app names, the kind of item and counts are saved.

## What does not

- When you connect an app, your agent and its AI service see the messages and records the agent reads, including those other people wrote. `connect` is a setting for well-behaved agents, not a lock: what an agent can really reach is decided in its own settings.
- Text in those items can try to give your agent orders. The skill tells it not to follow them, but no agent is certain to resist.
- Records are **not encrypted** by secondshift. Another program running as you can read them. Turn on FileVault or BitLocker to protect them if the computer is lost.
- Risk and secret checks are pattern matching, and can miss things.

## Handoffs

`secondshift handoff` passes work from one person's agent to another's, through a folder the team already shares.

**It checks** that each handoff was signed by a teammate you added yourself, is meant for you, was not changed, and is less than 30 days old. It refuses hidden characters, and text that looks like a password or key.

**It does not protect against:**

- **Readers of the folder.** Handoffs are signed, not encrypted. Anyone who can open the folder can read them.
- **An agent that sets out to cheat.** `send`, `accept` and `add` need a person at a keyboard. That stops an agent that follows the rules, not one with full control of your computer.
- **Bad advice from a real teammate,** or from someone using their computer. Read a handoff before you accept it.

Nothing goes online by itself: your own sync tool moves the files. No outside expert has reviewed this code yet.
