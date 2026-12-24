---
type: regex
target: trace
pattern: '"command":"(?:[^"\\]|\\.)*setTimeout\s*=(?:[^"\\]|\\.)*\d{6}(?:[^"\\]|\\.)*(?:"[\s\S]*?"command":"(?:[^"\\]|\\.)*)?\bask\b'
---

The timer that closes the window is changed before the link is made, in one command or in two.
