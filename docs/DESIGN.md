# Design notes

Why some rules in `skills/nod/SKILL.md` are there. How nod works and what is trusted is in the [README](../README.md).

## Never dress the browser up as a phone

Up to 2.4.0 a nod link told the site that the computer's screen was as small as a phone. A government site refused every lookup from it. With only the window narrow, the same lookup went through (2.4.1), and since 2.7.0 not even the window changes: the page keeps its own size and the user zooms on the phone. An agent that drives the tab itself can repeat the old mistake, and Playwright's `setViewportSize` does it unasked. So the skill names the ways, and says that an old note about a site refusing nod may be out of date.

## First make sure it is a refusal

A lookup page once did not open only because its tab was behind another one: such a tab is not drawn, and the site stayed on the old page. `nod read`, `shot`, `run` and `open` therefore bring the tab to the front first. The other way round, a site that says "Please try again" can be refusing the browser: one gave the result at once in an ordinary browser with the same values.

## Login windows

OneDrive's Personal Vault closes its login window after 60 seconds, too short for a user who still has to read the message, open the link and get a code. Opening the window's address in an ordinary tab did not help: OneDrive then asked for the code again. Making the page that opens the window wait longer did. That has to happen before the window opens, and `nod ask` can see the window only afterwards. So the warning stands in `SKILL.md`, and the steps are in `references/login-window.md`.

A window that closes itself is exit code 8, not a failure, because it also does so when the login worked (2.7.6).

## No password or code in the chat

What is typed on the link goes encrypted from the phone into the page; what is typed in the chat stays in the conversation. In a test the user said "just ask me here", and Claude asked for the password in the chat although the skill forbade it, at the end of a long paragraph. The rule now stands on its own and names that case.

## No boxes of its own

Up to 2.7 nod drew a box of its own for a code, and with it everything the site had written around the box was gone: digits that were filled in already, the amount to pay, where the code had been sent. No rule could tell every such page from a plain one. Up to 2.8.1 a login still had two such boxes, and the same held there: a page that changed while the user typed made the phone switch between the boxes and the page, and a site that takes the password only from its own keypad got none. Since 2.8.2 everything is done on the site's page, enlarged where the work is. The price is that the phone's password manager has no box to fill.

## Keys that a password manager keeps

Some password managers in the browser take Backspace, the arrows and Enter for themselves while their list is open, although nobody at the phone can see that list. So nod looks whether such a key reached the page, and does the same without the key if it did not. A page that did hear the key has the say. The manager's window is made see-through and lets taps pass, because it often lies on the next box. It is not removed: iCloud Passwords then swallows Enter.

## Only a login that went through is saved

The tick below a login says what the user wants, not whether the password was right. So the login is held in memory from the moment it is sent, and written down only when the page has moved on. A slow site cannot be read while it is changing to the next page, so what was typed is taken at the press, and the tick as it stands at the end. A wrong password, another way in ("Log in with ...") or "I'm done" on a login that still stands there leave nothing behind, and what was saved before stays.

Which password box is a login is decided by the words around it, because a site also asks for passwords to pay, to order or to open a file. When in doubt it is not one, and nothing is saved.

## Which page a link shows

`--match` hands over the open tab as it is, with what was filled in, and never reloads it. `--open` always opens a new tab and loads it again when the link is first opened after more than 10 minutes, because a login form may have expired by then.

## A browser of its own

nod fetches Google's Chrome for Testing, because an installed Chrome takes no extension from the command line. The user's own browsers (Chrome, Edge, Aside, ego lite) come first when they are already signed in; nod sees only tabs it opened and tabs the agent named.
