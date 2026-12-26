# nod

**Claude gets stuck. You give the nod.**

You are out, Claude is working in a browser on your computer, and the site asks for a login, a one-time code or a CAPTCHA. With nod, Claude sends you a link. You open it on your phone, do that one step, and Claude carries on in the same tab.

[한국어 README](README.ko.md) · [Changelog](CHANGELOG.md)

![Four phone screens: signing in, a one-time code and a CAPTCHA on the site's own page, and the finished screen](docs/hero-en.png)

## What you get

- **Nothing to install on the phone.** The link opens in its browser, in English or Korean, whichever the phone uses.
- **Made for a small screen.** A login is two plain boxes. Everything else (a code, a CAPTCHA, a security keypad, a payment) you do on the site's own page, with the part that needs you enlarged from the start.
- **It ends by itself.** nod notices that the login went through and Claude goes on; you close the page.
- **Passwords stay out of the chat.** What you type is encrypted on the phone and goes straight into the page's box.
- **Sign in once.** Tick "Sign in automatically next time" and the next login on that site needs no link.
- **Your browser or its own.** nod has a browser of its own, and also works in Chrome, Edge, Aside and ego lite with the logins they already have.
- **The last resort, not a shortcut.** What Claude knows or was allowed to do, it does itself. Only what exists with you alone goes to the phone.

Works on macOS, Windows and Linux, without admin rights, accounts or open ports. Free, MIT licence.

## Architecture

<img src="docs/architecture-en.png" width="520" alt="Claude Code calls the nod daemon; the daemon reaches the site tab through a Chrome extension and CDP, and the phone page through a Cloudflare Quick Tunnel">

| Part | What it does | Built with |
|---|---|---|
| Skill | decides whether Claude does the step itself or hands it over | Claude Code plugin |
| Daemon | reads the tab, types, decides when it is done, keeps the links | Node.js, kept running by launchd, systemd or the Windows logon |
| Extension | carries the daemon's commands to the tab | Manifest V3, `chrome.debugger` |
| Phone page | shows the picture, sends taps and text | WebSocket, Canvas, Web Crypto |
| Tunnel | reaches the phone without touching the router | Cloudflare Quick Tunnel |

- **No debugging port.** Chrome is started as an ordinary browser and the extension runs the CDP commands. Google's sign-in turned away a Chrome started with `--remote-debugging-port`.
- **The key is only in the part of the link after `#`**, which browsers never send. HKDF derives an HMAC key (the phone proves it holds the link) and an AES-256-GCM key from it; every message is bound to its direction, connection and number, so it cannot be replayed.
- **The page keeps its own size.** The phone gets the real picture from `Page.startScreencast` and zooms by itself. Some sites refuse a desktop browser that claims a phone-sized screen.
- **"Finished" needs evidence**: something new on the page, such as a log-out link, and a page that has come to rest. Without it, the phone asks.

nod has no npm dependencies at run time. Why some rules are the way they are: [docs/DESIGN.md](docs/DESIGN.md). The longer story: [blog post](https://hyunjae-labs.github.io/posts/nod/) (Korean).

## Install

Tell Claude Code:

> Install https://github.com/hyunjae-labs/nod and give me a login link.

That is all; it works from the phone too (Remote Control). Afterwards just give Claude its work: it uses nod by itself when only you can do the next step.

### What the agent does

**If you are the Claude who was asked, do both steps:**

1. The plugin, so that every later session knows when to use nod:
   `claude plugin marketplace add hyunjae-labs/clauder && claude plugin install nod@clauder`
   (This session does not see the new skill yet: read `skills/nod/SKILL.md` and follow it.)
2. The program, from a copy of this repository: `sh install.sh` on macOS and Linux, `powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1` on Windows.

On a Mac, look first whether `xcode-select -p` prints a folder. If it does not, `git` would open an install window at the computer, where nobody may be: fetch the copy with `curl -fsSL https://github.com/hyunjae-labs/nod/archive/refs/heads/main.tar.gz | tar xz -C ~/.nod-source --strip-components 1` (make the folder first) and for step 1 use that folder: `claude plugin marketplace add ~/.nod-source && claude plugin install nod@nod`.

For any other agent, step 2 is enough.

Everything missing is fetched into `~/.nod`: Node.js (needs 22+), nod's own browser (Google's Chrome for Testing, about 200 MB; an installed Chrome is not touched) and cloudflared. The last line printed is the full path of the `nod` command. If something cannot be fetched, it prints the one thing to do.

Nothing has to be clicked at the computer: no admin rights, no permission or firewall window. macOS may show a passing notice that a background item was added.

It runs on the user's own computer. In a cloud session (Claude Code on the web) it says so and stops.

## What the user can do from the phone

Tested by `test/coverage.mjs`: login on one or two pages, one-time codes (also split into boxes), waiting for approval in an app, picture and slider CAPTCHAs, shuffled security keypads, pop-up logins and payment windows, fields inside frames, alert/confirm, lists, dates, checkboxes, Korean typing, long press, scroll, zoom, seeing a QR code, sending photos and files. CAPTCHAs are always solved by the user.

The payment tests use practice pages; a real purchase has not been tried yet. Windows and Linux are tested on GitHub's machines with a simulated phone.

What Claude does with the skill is measured in [`evals/`](evals/README.md): situations from real use, each played through in a real Claude Code session, with the results.

Not possible from the phone; it says so and points to another way (another login the site offers, or `nod at-computer`): passkeys and fingerprints of the computer, security programs and certificates installed on the computer, sites that refuse logins in a driven browser, a site that wants a camera. nod does not disguise itself to such sites.

## Saved logins

nod has its own small password store, so nobody needs Bitwarden, 1Password or the like. Below a login, in nod's boxes and on the site's own page alike, the user can tick **"Sign in automatically next time"** (off, unless a login is saved for that site already). Once that login has gone through, it is saved, and the next `nod ask` for that site signs in by itself, without a link. Only what needs a person (a code, a CAPTCHA, an approval) still goes to the phone.

- Used only on the exact same address (scheme, host, port), over HTTPS, in a login form with one password box. Not on look-alike addresses, nor on sign-up, change-password, order or payment pages.
- If the site refuses it, it is tried once and then left alone until the user types a new one, so an account does not get locked.
- One login per site. Card numbers, payment passwords and codes are never saved. Where a login wants a CAPTCHA or a choice every time, saving is not offered.
- `nod saved` lists the sites, `nod forget <site>` deletes one, `nod forget --all` everything. Signing in with the box unticked deletes that one too.

## For agents

```
nod ask --open https://example.com/login
```

Prints a link, then waits. Send the link to the user right away (run the command in the background, or use `--no-wait` and then the printed `nod wait <id>`; both take `--timeout <seconds>`, 7500 if left out, which covers the longest a link can live; give a shorter one if your shell stops long commands). The phone page names only the site: say what the step is for in the message that carries the link.

| Exit code | Meaning | Next |
|---|---|---|
| 0 | The user finished, or a saved login was enough (then no link is printed) | Look at the page, then go on. If it needs the user again, `ask` again |
| 2 | The link ended without the user finishing, or it is unknown (it ended more than an hour ago) | Ask again if still needed; if unknown, look at the page first |
| 3 | Not ready; the reason and what to do are printed | Do that |
| 4 | `--timeout` passed; the link is still open | `nod wait <id>` |
| 5 | The user pressed "I can't do this", or the link was taken back with `nod cancel <id>` | If the user pressed it, ask them what they saw |
| 6 | The step is not possible from a phone; the reason and other ways are printed | One of those ways |
| 7 | The connection got a new address | Give the user the new link that is printed, then `nod wait <id>` |
| 8 | The login window closed by itself | Look at the page that had opened it (the command is printed): it may be signed in |

`--json` prints JSON lines instead: `nod ask` prints `{"status": "waiting", "link": …}` when there is a link, and how it ended is a line of its own: `"done" | "expired" | "unknown" | "not-ready" | "timeout" | "cancelled" | "failed" | "link-changed" | "closed"`. (`nod ask` says in plain text when nod is not running.)

Use the same browser yourself: `nod browser` prints its CDP address, for Playwright's `chromium.connectOverCDP`; find your tab among the pages by its address. Do not open another browser: it would not have the login. `--match <text>` or `--tab <id>` hands over a tab that is already open. A page given with `--open` is loaded again if the user opens the link more than 10 minutes later, so an expired login form is not what they see; a tab given with `--match` or `--tab` is left as it is. Leave the tab alone until the command returns. The address is refused while the user is working in the browser. If you stay connected with Playwright, add `page.on("dialog", () => {})` to the tab: without a listener Playwright answers the site's questions ("pay 50,000?") with "cancel" before the user sees them. Never ask the user to send a password or a code in the chat.

For a step that only works at the computer: `nod at-computer <url>` opens the page in the same browser on the computer's screen, waits until the user closes it, and keeps the logins made there.

Without a browser tool: `nod read` prints a page's text, `nod shot <file.jpg>` takes a picture, `nod run "<javascript>"` runs in the page; with several tabs add `--match`; `nod close` closes the tab.

**In Aside or ego lite.** Nothing to set up: `--aside` or `--ego` on `ask`, `open`, `read`, `shot`, `run` and `close` works in that browser, with the logins it already has (`--profile <name>` on `open` and `ask --open` picks another profile of ego lite). nod uses the command-line tool each of them brings along. It sees only tabs it opened itself and tabs the agent named; what is typed on the phone goes to the page over a local address with a random key and never becomes part of a script or of what the tool keeps. Aside answers a site's yes/no window with yes by itself; the phone then shows what was asked.

**In your own Chrome.** `nod chrome` prints how to add the nod extension to the Chrome you use every day (once, on the computer: `chrome://extensions`, Developer mode, Load unpacked). Microsoft Edge works the same way, at `edge://extensions`. After that `--chrome` on `ask`, `open`, `read`, `shot`, `run`, `close` and `browser` works there, with the logins it already has. nod can see and use only tabs it opened itself and tabs the agent named with `--match`; it cannot list your other tabs or read the browser's cookies. If the extension is in several Chrome profiles, the first one that connects is used. Updates of nod reach the extension by themselves. To take it out, remove it at `chrome://extensions`.

Other commands: `nod saved`, `forget <site|--all>`, `nod status`, `cancel <id>`, `open <url>`, `update`, `uninstall` (stops nod and keeps `~/.nod`; `--purge` deletes that folder too, with the browser profile and its logins).

## What is trusted

- The link holds a random key after `#`. Every message between phone and computer is encrypted with it, bound to one connection, and cannot be replayed. The first window that does something on the link keeps it (opening alone does not, so moving from KakaoTalk's browser to Safari works); once nobody looks at that window any more (closed, or behind another one), a new window may go on with the link, so that the same person can open it again: from any connection while the page is still as it was, and only from the same internet connection after something was typed, pressed or opened, or once the page has moved on by itself (an approval in an app). There is no registration of devices, so for up to those 60 minutes whoever gets the link before the user has used it can see the page and take the link over (not learn a password: none has been typed yet), and the user then sees that it is in use elsewhere; the link must be opened within 60 minutes (people often see the message late) and ends when the step is done, after 30 minutes without use, or after an hour.
- **Cloudflare is trusted.** The phone's page is delivered through a Cloudflare Quick Tunnel. What passes through is encrypted, but someone who controls the tunnel could change the page itself, as with any website's host. Quick Tunnels have no uptime guarantee.
- **When Cloudflare cannot be reached** or limits this computer, and the user already has Tailscale with HTTPS on and a phone online in it, the link goes through `tailscale serve` (port 8443) instead: only the user's own devices reach it, through no third party. It is closed again once Cloudflare is back. nod never sets up Tailscale; `NOD_NO_TAILSCALE=1` turns this off. No other company is ever used.
- **Other programs on this computer.** The browser has no debugging port: an extension inside it talks to nod on 127.0.0.1, at an address with a random key (`nod browser` prints it for the agent). Any program running as the same user can still read that key. On a computer shared with people you do not trust, do not use nod. The agent can see everything in its browser, including what is typed there.
- Passwords are stored only when the user ticks the box, and stay until they untick it; codes never are; neither is ever logged or printed. The store is one file encrypted with AES-256-GCM (`~/.nod/vault.json`). Its key is in the Keychain on macOS and sealed to the Windows account (DPAPI) on Windows. On Linux it is a file next to it that only the user can read, because asking a locked keyring would open a window: there a copy of the whole folder can be opened. On every system, a program running as the user, the agent included, could get at saved logins if it set out to, as with any unlocked password manager.
- Logins stay in the browser profile (`~/.nod/browser-profile`, readable only by you). On Windows cookies are also encrypted with the system's key store; on Linux and macOS they are not, because the system would stop every page behind a password window. The browser is updated by nod, twice a day at most, while nobody is using it.
- Downloads: cloudflared is one fixed version checked against a SHA-256 in the source; Node.js is checked against nodejs.org's list; the browser comes from Google over HTTPS.
