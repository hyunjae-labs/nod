# Login windows (a page opens a small window to sign in)

`nod` here is the command from SKILL.md: `~/.nod/bin/nod`, on Windows `~/.nod/bin/nod.cmd`.

Such a window closes itself when the login worked, so exit code 8 is not a failure: the page that opened it tells. But some sites also close it after a fixed time, whether the user was done or not. OneDrive's Personal Vault does so after 60 seconds, which is too short to read a message, open the link and get a code. `nod ask` says when the tab is such a window.

- **Does not work:** opening the window's address in an ordinary tab and signing in there. OneDrive then asked for the code again on the page itself.
- **Works:** make that one wait longer in the page that opens the window, right before you press its login button. Then hand over the window:

```
nod run "(() => { const s = window.setTimeout; window.setTimeout = (f, d, ...a) => s.call(window, f, d >= 45000 && d <= 90000 ? 1800000 : d, ...a); })()" --chrome --match <the page with the button>
```

This turns waits of 45 to 90 seconds into 30 minutes, until that page is loaded again. Leave out `--chrome` in nod's own browser. Press the button in the same page without reloading it, look whether the window is still there after the usual time, and only then send the link. Do this only for a login the user asked for.
