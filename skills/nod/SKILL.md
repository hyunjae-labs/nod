---
name: nod
description: Last step for web work that only the user can finish - hand it to their phone with a link. First do everything yourself, with whatever the user gave or allowed (ids, passport numbers, addresses, saved passwords, agreeing to notices, pressing buttons). Use nod when what is missing exists only with the user - a code sent to their phone, a CAPTCHA, an approval in an app, a password nobody gave or saved, a security keypad - or when the user asks to install nod or wants a login link. Korean triggers - "로그인 링크", "휴대폰으로 로그인", "인증번호", "캡차", "결제창", "넘겨받기", "nod 설치".
---

# nod

The user opens a link on their phone, does the one step in the real page, and you carry on in the same tab. Assume they are away from the computer and only have the phone.

## 0. Be on the user's side: do it yourself first

nod is for the piece that is left over, not a way to hand work back. What the user asked for or allowed, you do, to the end. Every link costs them time, so it has to be the only way left.

**You do, without asking again:**
- Opening pages, menus, forms, searches, "confirm and continue", notices and terms that belong to what the user asked for.
- Typing whatever the user gave you or told you to use, or that is in a place they let you read: names, birth dates, passport and ID numbers, addresses, phone numbers, booking numbers. If you know the value, never send a link for it and never list values for the user to type in.
- Signing in with a password the user gave you or keeps where they told you to look (a password manager, a key store, a settings file), or with a login saved in nod. Put it straight into the page; never print it.
- A code that arrives in a mailbox or place the user lets you read, for something they asked for.
- Payments, orders, messages and cancellations the user asked for, as far as they said.

**Which browser:** start in the one you already have, not in nod's: a browser the user is signed in to, or the Claude app's built-in browser. nod's own browser is for when a link is needed, because a link can only show a page that is open there or in a browser of the user that nod can reach (section 6). `nod status` tells which: "the user's Chrome: connected" (`--chrome`), "also on this computer: Aside (--aside), ego lite (--ego)". Then start there, because the user is already signed in to their sites. With several of them, take the first that fits: the one the user names; the one you are already working in; the one that is signed in to this site; Aside or ego lite (made for agents); the user's Chrome, which they may be using themselves. Otherwise, if you can see from the start that a login or payment needs the user's phone, open that site in nod's browser at once: a login does not carry over from one browser to another. With no other browser (a terminal session), nod's is fine for everything.

**A link is right for** what exists only with the user: a code sent to their phone, a CAPTCHA (never solve or get around one yourself), an approval in an app, a fingerprint, a security keypad, a password nobody gave you or saved. Also when the user says they want to do it themselves.

**Before you send one, check:**
1. Did this work before? Use the same way and the same browser as then: look in the conversation and your notes. A browser the user is already signed in to comes before nod's.
2. Did you try it in another browser you have? "The site blocks it" is only true after that (section 5).
3. Is everything you can fill in filled in, so that only the one thing is left?

Then say in one line what you tried and what exactly is left. Never blame the site or a rule for something you have not tried. If you did a thing for the user before, do it again now. If an instruction of your own really stops you from one thing, say so plainly at once, in one sentence, do all the rest yourself, and hand over only that thing: no wrong reasons and no detours. Never ask the user to send a password in the chat.

## 1. The command

- macOS, Linux: `~/.nod/bin/nod`
- Windows (Git Bash): `~/.nod/bin/nod.cmd`

Run it with `status`. If the file is missing or it says it is not running, install (no admin rights, nothing to click; the first time downloads up to about 200 MB, so run it with a timeout of 10 minutes). Tell the user in one line that you are setting it up.

- macOS, Linux: `sh "${CLAUDE_PLUGIN_ROOT}/install.sh"`
- Windows: `powershell -NoProfile -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}/install.ps1"`

It ends with "installed and running". Anything else it prints says the one thing to do: do it, or pass it on to the user. If it says this Claude runs in the cloud, tell the user that in their language and stop.

## 2. Give the link

Only after section 0. First open the step yourself and look: some sites refuse nod's browser (section 5), and then the link would only show the user an error.

```
~/.nod/bin/nod ask --open <address of the login page> --no-wait
```

The phone page is Korean on a Korean phone and English on any other, and names only the site: what the step is for goes into your message. Use the address of the page that needs the login, not the site's front page. For a page already open in nod's browser use `--match <part of its address or title>` instead of `--open`.

**Send the link to the user at once, as the last thing in your message**, whole, with everything after `#`, on its own line. Say what they will do there and that it can be opened for 60 minutes, on one phone.

**No link printed, but "done: signed in with the login the user saved"?** The user ticked "Sign in automatically next time" ("다음부터 자동으로 로그인") on the phone earlier, and nod signed in by itself. Do not send anything and do not run `wait`: look at the page and go on. If a link comes with the note that the saved login was typed in already, tell the user only the rest is left (a code, a CAPTCHA, an approval); if it says the site did not take it, tell them to type the current password.

Then run the printed `nod wait <id>` **in the background** (Bash `run_in_background`), so your message reaches the user and you wake up when they are done. Do not touch that tab until then. No answer from the user is needed: `wait` tells you.

**The user says the link is in use somewhere else** ("이미 다른 곳에서 쓰고 있는 링크예요")? It stays with the window that used it first. Run `nod ask` again for the same page (`--match` or `--tab`, not `--open`): it gives a new link, and what was typed is still there.

## 3. When `wait` ends

| Exit code | Meaning | Do |
|---|---|---|
| 0 | The user pressed done, or it went through | Look at the page: did it really move on? Then go on. If not, find out why and try it yourself before you `ask` again |
| 2 | Not opened in time, or left | Ask whether to send a new link |
| 3 | Not ready | Do what it printed |
| 4 | Still waiting | `wait <id>` again |
| 5 | The user pressed "I can't do this" ("못 하겠어요") | Ask what they saw |
| 6 | Not possible from a phone | Offer the other ways it printed, first those that need only the phone |
| 7 | The link changed | Send the new link it printed, then `wait <id>` |
| 8 | The login window closed by itself | Look at the page that had opened it first (it prints the command): it may be signed in. If not, see "Login windows" below |

### Login windows (a page opens a small window to sign in)

Such a window closes itself when the login worked, so exit code 8 is not a failure: the page that opened it tells. But some sites also close it after a fixed time, whether the user was done or not. OneDrive's Personal Vault does so after 60 seconds, which is too short to read a message, open the link and get a code. `nod ask` says when the tab is such a window.

- **Does not work:** opening the window's address in an ordinary tab and signing in there. OneDrive then asked for the code again on the page itself.
- **Works:** make that one wait longer in the page that opens the window, right before you press its login button. Then hand over the window:

```
nod run "(() => { const s = window.setTimeout; window.setTimeout = (f, d, ...a) => s.call(window, f, d >= 45000 && d <= 90000 ? 1800000 : d, ...a); })()" --chrome --match <the page with the button>
```

This turns waits of 45 to 90 seconds into 30 minutes, until that page is loaded again. Leave out `--chrome` in nod's own browser. Press the button in the same page without reloading it, look whether the window is still there after the usual time, and only then send the link. Do this only for a login the user asked for.

## 4. Go on in the same browser

The login exists only in the browser where it was made: nod's own, or the user's browser if you asked with `--chrome`, `--aside` or `--ego`. Keep the same flag on every command that follows.

- `nod read` prints the page's text, `nod shot page.jpg` takes a picture, `nod run "<javascript>"` runs in the page (click, fill in, follow a link), `nod open <url>` opens a page, `nod close` closes the tab. With several tabs add `--match <text>` or `--tab <id>`.
- With Playwright: `nod browser` prints the address for `chromium.connectOverCDP`. Add `page.on("dialog", () => {})`, or Playwright answers the site's questions before the user can.
- Driving a tab over CDP yourself: bring it to the front first (`Page.bringToFront`; Playwright `page.bringToFront()`). A tab behind another is not drawn, and a site can then stay on the old page as if it refused you. `nod read`, `shot`, `run` and `open` do this for you.
- **Never dress the browser up as a phone**, neither to see the phone's view nor to get past a refusal: no device preset, no `mobile: true`, no other user agent, no phone-sized screen. Playwright's `setViewportSize` does it too: it changes `screen.width` along with the window. A Mac or Windows browser that claims a phone's screen contradicts itself, and a site can turn it away for that. A nod link shows the page at its own size; the user enlarges it on the phone.
- Before you make a link for a page, look at it with `nod shot`: the right page, nothing lying over it (a notice, a dark layer), and only the one thing left to do. Fix that first, then make the link, once.

Saved logins: `nod saved` lists the sites (never passwords), `nod forget <site>` or `nod forget --all` deletes them; do that when the user asks. `nod ask --no-saved` gives a link without trying the saved one, for example to sign in with another account. A login gets into nod only when the user ticks the box on the phone; never read a password out of the page or nod's files.

Logins are kept, so look first whether the page is still logged in before asking the user again. Then finish the job yourself: do not send the user back for steps you can do.

## 5. When the site turns nod's browser away

nod uses a browser of its own (Google's Chrome for Testing, fetched at install, nothing for the user to set up). Google's sign-in lets it in, but no site is promised: one may refuse a single step although its other pages open: "Access Denied", 403, an endless check, or a login that fails with the right password. If the computer could not get that browser, nod uses the installed Chrome, which more sites turn away (`nod status` shows which; `nod install` tries again).

**First make sure it is a refusal.** A page that just does not move on is usually something else: the tab is behind another one, a notice or dark layer covers it, or the click missed. Look with `nod shot`, bring the tab to the front, try again. One lookup page did not open only because the tab was hidden. An "Access Denied", a 403, or the same failure twice with the tab in front counts as a refusal, also when it reads like a passing fault ("Please try again").

**Sometimes the cause is on our side.** Up to version 2.4.0 a nod link told the site that the computer's screen was as small as a phone, and one site answered every lookup with an error until that was fixed in 2.4.1. So a note from before then that a site refuses nod may no longer hold: open the step once and look. Check too that nothing you did yourself dressed the browser up as a phone (section 4).

**A site that refused a step once gets no second link for that step.** And before any link, check that the answer is not already in your notes or an earlier session, and that you cannot do the step yourself: a lookup whose values you all know needs no phone.

So go to the step itself first, with `nod open` or `nod run` and look with `nod read` or `nod shot`. If it is refused, do not reload it over and over and do not try to disguise the browser. In this order:

1. **Another browser tool you have** (the Claude app's built-in browser, Claude in Chrome). It may be let in where nod is not. Do everything you can there, typing in what you know included (section 0). If nod reaches a browser of the user (section 6), try the step there with its flag. A login made in nod does not carry over, and a nod link cannot show any other browser: if a step only the user can do is left, have them do it in that window if they are at the computer, otherwise go on to 2 and 3.
2. **Another way the site offers** that you can do: another login method, its other booking page.
3. **An ordinary link to the page for the user's own phone browser**, with everything the address can hold already filled in (date, time, number of people), and the few taps left, in order. This is not a nod link: you will not see when they are done, so ask them to tell you, then check the result yourself (confirmation page or mail).
4. **At the computer**: `nod at-computer <url>`, only if they are there.

Tell the user in one line what refused and which way you took. Do not hand them a step you can still do in another browser.

## 6. The user's own browser (`--chrome`, `--aside`, `--ego`)

A browser the user already uses can be handed over too, with the logins it already has. Nothing has to be signed in to again, and nod's own browser goes on working beside it.

| Browser | Setup | Flag |
|---|---|---|
| Aside, ego lite | None. nod uses the tool each of them brings along | `--aside`, `--ego` |
| Chrome or Edge | The nod extension, once (below) | `--chrome` |

- `nod open <url> --aside` opens a tab there. `nod read`, `shot`, `run`, `ask` and `close` take the flag too (`browser` only `--chrome`).
- For a tab that is already open: `nod ask --aside --match <part of its address or title> ...`. If several fit, nod names only those; choose with `--tab <id>`.
- nod sees only tabs it opened and tabs you named this way. **Name only the tab the task is about**, never try words to find out what else is open. Leave the user's other tabs alone, and close only tabs you opened.

**Aside:**
- Working in a tab with Aside's own tool? Name it with `--match` and it goes to the phone as it is. Do not touch it until the link is done.
- Aside says yes to a site's confirm window by itself, at once. The phone then shows what was asked. So before a link for a step where a yes cannot be taken back (pay, send, delete), look at what the button does, or use another browser.
- A tab nod opened there closes when nod lets go of Aside (after hours without use, or when nod restarts); a tab you named stays, and can only be closed by the tool that opened it.
- While the link is live, the page there sees a small screen along with the small window. If a site refuses the step for that, use Chrome or nod's own browser.

**ego lite:**
- It keeps logins per profile. nod uses the first one; if the user is not signed in there, add `--profile <name>` (a wrong name prints the list).
- nod sees the tabs of agent tasks, not the user's own windows.

"Cannot be reached": the browser is closed or its tool is missing. Open it on this computer and try again; until then use nod's own browser.

**Chrome:**
- While you work in a tab, Chrome shows a bar that nod is debugging it. That is normal.

**Setting it up** (once; only when the user wants it, or agrees when you offer it because their logins are needed): run `nod chrome`. It prints the folder and the three steps at `chrome://extensions` (Edge: `edge://extensions`). They have to be done on the computer, in the Chrome profile whose logins are to be used: do them yourself if you can control the screen and the user agreed, otherwise the user does. If they are away from the computer, use nod's own browser for now. `nod chrome` says "connected" when it worked. Updates of nod reach the extension by themselves.

"The user's Chrome does not answer": Chrome is closed. Open it on this computer (macOS `open -g -a "Google Chrome"`), wait half a minute, try again.

More: `${CLAUDE_PLUGIN_ROOT}/README.md`.
