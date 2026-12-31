# Changelog

[한국어](CHANGELOG.ko.md)

What changes for people who use nod, from 2.7.10 on. For earlier versions see the [commits](https://github.com/hyunjae-labs/nod/commits/main).

## [2.8.4] - 2026-12-31

**Coming back from another app no longer shows "disconnected" for a moment.**

### What was wrong

- When you approved a login in another app and came back, the phone could show "Lost connection to your computer" for about two seconds although it was already connected again: it waited for the next page to load before it counted as connected.
- A phone that had been showing another app could show that screen at once on return, before it had tried to connect.

### How it is fixed

- The computer now says "connected" right away, before it reads the page.
- The screen appears only after three seconds of looking at the page without a connection. If the computer is really off, it still appears.

### How to update

In a terminal, run `claude plugin marketplace update` and then `claude plugin update nod@clauder` (`nod@nod` if you installed it from this repository). The next time Claude uses nod in a new session, it brings the program up to date.

## [2.8.3] - 2026-12-29

**Files reach the site whole, a late answer counts only for the question you saw, and nothing closes the browser while you are signing in.**

### What was wrong

- When the connection dropped while a photo or file was being sent and you chose it again, the site could get a broken file.
- If you answered a site's question late, the answer could go to a newer question that you had not seen.
- The browser's own update could close it in the middle of a login.

### How it is fixed

- A file that is chosen again is sent from its beginning. More than 20 files at once are refused with a message instead of getting lost.
- Every question has its own number, and an answer to one that is over is ignored.
- The update looks again after its download whether anybody is using the browser, and waits if so.

### Also fixed

- After "I'm done" the phone stays on that page. Two requests for the same page at the same moment give one link.
- A saved login is no longer marked wrong because the site is slow.
- When the internet is not there yet after a start, nod tries again by itself to get what it needs for links and for its own browser.
- A site's alert during `nod run`, `nod read` or `nod shot` no longer blocks the page; a question is answered with "cancel", and Claude is told. A script that is too long is refused instead of not being run silently.
- `nod at-computer`, run again, waits for the window that is open instead of disturbing it.
- Aside and ego lite: several requests while they start, or at the same moment, no longer get in each other's way.
- Installing over a running nod on Linux starts the new version, and `nod uninstall` on a Mac also ends a nod that runs without launchd.

### How to update

In a terminal, run `claude plugin marketplace update` and then `claude plugin update nod@clauder` (`nod@nod` if you installed it from this repository). The next time Claude uses nod in a new session, it brings the program up to date.

## [2.8.2] - 2026-12-29

**You now see the site's own page from the start, and typing on it from a computer's keyboard works as it should: Backspace, the arrows, select all.**

### What was wrong

For a login nod drew two boxes of its own. On some sites the phone switched between them and the page while you were typing, and where a site takes the password only from a keypad on its page, such as Culture Land, the login failed even with the right password. In ego lite, iCloud Passwords kept Backspace and the arrows to itself as long as its list was open.

### How it is fixed

- nod's own login boxes are gone. The site's page is there at once, enlarged where you type. "Sign in automatically next time" stands below it.
- Backspace and Enter work also when a password manager holds on to those keys, and its window no longer lies over the next box.
- New with a computer's keyboard: the arrows, Home, End, Delete, Tab and select all. A box that has the cursor already can be typed into without a click.
- When you tap a box again on the letters in it, the cursor goes behind that word, so that Backspace has something to erase.
- When a site opens a keypad of its own, you see all of it, down to its delete key, with a note that you enter and erase there.
- If the page goes to another site while you type, nothing more is typed until you have tapped a box there.
- A message such as "wrong password" no longer covers the boxes you need again.
- When Cloudflare is slow to give a new address, after the installation or a restart of the computer, nod keeps waiting for it instead of starting over. If you have Tailscale, the link comes through it meanwhile, now also when port 8443 is taken.

### Changed

- The phone's saved passwords can no longer be filled in from the keyboard. A copied password goes in with "Paste".

### How to update

In a terminal, run `claude plugin marketplace update` and then `claude plugin update nod@clauder` (`nod@nod` if you installed it from this repository). The next time Claude uses nod in a new session, it brings the program up to date.

## [2.8.1] - 2026-12-26

**In ego lite the phone's keyboard no longer closes in payment windows, and two fingers enlarge the picture wherever they are on the screen.**

- In a payment window with a long address, such as one from Toss Payments, the keyboard closed about a quarter of a second after each tap, so nothing could be typed. ego lite gives such an address in short, and nod took it for another window. If nod cannot tell what was tapped, the keyboard now stays as it is.
- In ego lite, too, nod now sees into a payment window of another site: its boxes are enlarged from the start, a box for a number brings up the number keyboard, and lists open as the phone's own.
- Two fingers only worked when both were on the picture. A computer's wide page is a narrow strip on a phone, so one finger often landed beside it and nothing happened. Now they work anywhere on the screen, also above a button, and the browser no longer enlarges nod's page instead.

### How to update

In a terminal, run `claude plugin marketplace update` and then `claude plugin update nod@nod`. The next time Claude uses nod in a new session, it brings the program up to date.

## [2.8.0] - 2026-12-24

**Codes, checks and payments are now done on the site's own page, enlarged where the work is. Only the login keeps nod's own boxes.**

### What was wrong

For a code nod drew a box of its own, without what stood around it on the page. When a site showed the last digits of a phone number and asked for the missing ones, the phone showed only a box for a code, and it was hard to tell what to type. Pages that were shown as they are came up small.

### How it is fixed

- For a code, a phone number to confirm, a CAPTCHA, a keypad or a payment you see the site's own page, with the part that needs you enlarged from the start. Pinch to see the rest. A code you have copied goes in with "Paste", at the top while you type; from a whole message it takes only the code.
- A login with an id and a password keeps nod's two boxes. When the page wants more than that (a company code, a CAPTCHA), you see the page.
- "Sign in automatically next time" is now below the site's own login page too, so a login typed there can also be saved. It is saved once it has gone through. Card numbers, payment passwords and codes are never saved.

### Also fixed

- nod no longer says that it is done while the site still asks for something after the login (terms, a way to verify), when a login window was cancelled, or on an error page. It ends by itself also when the next page has a search box.
- A saved login is no longer typed into another password box of the same site, such as the one that confirms an order. It also stays saved when the site asks for a new password after it.
- A site that takes long to answer gets up to a minute, and the phone says that it is waiting. Before, nod could take the page for stuck and load it again.
- Only what the site says went wrong is red. Other notices, such as "We sent you a code", are gray. When one appears, the picture stays in place under your finger.
- The keyboard opens on PIN boxes drawn as dots. Codes with letters or more than six digits go in whole, also over a wrong code that is still there.
- "I'm not done yet" brings the page back. It could stay at "Loading the page".

### Changed

- When the nod program is older than the skill, Claude installs it again. An update of the plugin now brings both.

### How to update

In a terminal, run `claude plugin marketplace update` and then `claude plugin update nod@nod`. The next time Claude uses nod in a new session, it brings the program up to date.

## [2.7.10] - 2026-12-24

**Even when you say "just ask me here", Claude does not ask for your password in the chat. It sends a link to your phone.**

### What was wrong

"If you need anything, just ask me here in the chat" could be read as permission to take the password there too. There was a rule against passwords in the chat, but it did not say what to do when the user says this.

### How it is fixed

- The rule now stands on its own and covers codes as well: questions go to the chat, a password or a code is typed on the page behind the link. The only exception is a code for a page that no nod link can show.
- Claude reads how to use nod before it asks for a password or a code, and when a page needs a browser and there is no other browser tool.

### Also fixed

- What Claude has filled in is there on the phone too: it hands over the page it has open instead of opening it again.
- For a page that opens only on a phone, Claude gives you the address of the page instead of a nod link.
- When you press "I can't do this", Claude asks what you saw before it sends another link.
- When an old note says that a site refuses nod, Claude still tries it once.

### Changed

- The text that Claude reads is shorter. How to handle a login window that closes by itself is read only when there is one. So Claude still has all of the text after a long conversation has been summarized.
- The README's section for agents now covers all exit codes and the output of `--json`.
- New: [`evals/`](evals/README.md), 15 situations on invented websites that check whether Claude does what the skill says, and [`docs/DESIGN.md`](docs/DESIGN.md), why some of the rules are there.

### How to update

In a terminal, run `claude plugin marketplace update` and then `claude plugin update nod@nod` (without the first one it says that the old version is the latest). In a session that is open, `/reload-plugins` loads it. The nod program itself has not changed.
