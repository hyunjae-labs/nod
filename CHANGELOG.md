# Changelog

[한국어](CHANGELOG.ko.md)

What changes for people who use nod, from 2.7.10 on. For earlier versions see the [commits](https://github.com/hyunjae-labs/nod/commits/main).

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
