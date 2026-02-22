# Streamlit Web Terminal

A simple terminal-in-browser app built fully with **Streamlit**.

It uses your existing installed shell (for example `/bin/bash`) and supports multiple terminal sessions similar to VS Code's terminal list.

## Requirements

- Python 3.10+
- Streamlit
- Linux/macOS environment with PTY support

## Run

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
streamlit run app.py
```

Then open the local URL shown by Streamlit (typically `http://localhost:8501`).

## Features

- Multiple terminal sessions in sidebar.
- Real shell process per terminal tab.
- Execute real shell commands through your existing shell.
- Refresh output, clear view, and terminate sessions.

## Notes

- This app is intended for localhost usage.
- Default shell is taken from `$SHELL` with fallback to `/bin/bash`.
