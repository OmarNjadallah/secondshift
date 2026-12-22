# Security

secondshift can see which apps and websites you use, so please report problems privately.

**Report a problem:** open the repository's Security tab and choose "Report a vulnerability". Please do not open a public issue, and do not attach your own `~/.secondshift` folder.

Reports about these are especially welcome:

- Data leaving the computer in any way.
- Activity recorded from private windows, password managers, banks or anything in `exclude`.
- A secret ending up in a saved command or script.
- An automation running without approval, or a risky command judged as safe.

Only the newest release gets fixes.

## What protects you today

- The tracker has no network code, and the app blocks its own browser engine from reaching the network.
- Files in `~/.secondshift` are readable only by your user account.
- Records are deleted after 180 days, or right away with "Delete recordings" in the app or `secondshift forget`.

## What does not

- Records are **not encrypted** by secondshift. Another program running as you can read them. Turn on FileVault or BitLocker to protect them if the computer is lost.
- Risk and secret checks are pattern matching, and can miss things.
