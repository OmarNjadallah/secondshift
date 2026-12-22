# Releasing

1. Set the version in `package.json` and write `docs/releases/v<version>.md`.
2. Push that to a branch called `release/v<version>`, which builds both apps. Download them from the workflow run and install them on real computers.
3. Merge, then push the tag: `git tag v<version> && git push origin v<version>`.
4. Before the first release, remove the "Not released yet" note from the README.
5. The workflow makes a **draft** release. Read it, then press Publish.

## Mac signing

Without these repository secrets the Mac app is built unsigned, and people have to unblock it by hand. With `MAC_CERTIFICATE` set, the build signs and notarizes the app, and fails if it cannot.

| Secret | What it is |
| --- | --- |
| `MAC_CERTIFICATE` | Your "Developer ID Application" certificate, exported as .p12, then `base64 -i certificate.p12` |
| `MAC_CERTIFICATE_PASSWORD` | The password you chose when exporting it |
| `APPLE_KEY` | The text of an App Store Connect API key file (.p8) |
| `APPLE_KEY_ID` | That key's ID |
| `APPLE_ISSUER_ID` | The issuer ID shown above the keys |

Add them in the repository under Settings > Secrets and variables > Actions. Never put them in a file or a chat.

Do not change the app id, `io.github.omarnjadallah.secondshift`. macOS permissions belong to it.

## Windows signing

The installer is not signed yet. A certificate would not remove the SmartScreen warning at first, because new apps have to earn a reputation either way. The Microsoft Store signs apps for free, and is the planned next step.
