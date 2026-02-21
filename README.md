# Web Terminal (Real Shell Integration)

This project exposes your **installed shell** (for example `/bin/bash`) inside a browser tab on localhost.

It is intentionally simple, but unlike a mocked demo, each tab is a real interactive shell session started on the host.

## Run

```bash
node server.js
```

Then open `http://localhost:4173`.

## What this does

- Shows a terminal list (similar idea to VS Code terminal tabs).
- Creates multiple terminal sessions from the web UI.
- Connects each tab to an actual shell process running on your machine.

## Notes

- This is intended for localhost development usage.
- Default shell is taken from `$SHELL` (fallback `/bin/bash`).
