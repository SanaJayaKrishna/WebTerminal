import os
import pty
import select
import signal
import subprocess
import time
from dataclasses import dataclass, field

import streamlit as st


@dataclass
class TerminalSession:
    id: str
    name: str
    pid: int
    fd: int
    buffer: str = ""
    alive: bool = True
    created_at: float = field(default_factory=time.time)


SHELL = os.environ.get("SHELL", "/bin/bash")


def create_terminal(term_id: int) -> TerminalSession:
    pid, fd = pty.fork()

    if pid == 0:
        os.environ["TERM"] = "xterm-256color"
        os.execv(SHELL, [SHELL, "-i"])

    os.set_blocking(fd, False)
    return TerminalSession(
        id=f"terminal-{term_id}",
        name=f"terminal-{term_id}",
        pid=pid,
        fd=fd,
    )


def read_terminal_output(session: TerminalSession) -> None:
    if not session.alive:
        return

    chunks = []
    for _ in range(200):
        ready, _, _ = select.select([session.fd], [], [], 0)
        if not ready:
            break
        try:
            data = os.read(session.fd, 4096)
        except OSError:
            session.alive = False
            break

        if not data:
            session.alive = False
            break

        chunks.append(data.decode("utf-8", errors="replace"))

    if chunks:
        session.buffer += "".join(chunks)


def send_input(session: TerminalSession, text: str) -> None:
    if not session.alive:
        return
    os.write(session.fd, text.encode("utf-8", errors="replace"))


def cleanup_terminals() -> None:
    terminals = st.session_state.get("terminals", {})
    for terminal in terminals.values():
        if terminal.alive:
            try:
                os.kill(terminal.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            terminal.alive = False


def ensure_state() -> None:
    if "terminals" not in st.session_state:
        st.session_state.terminals = {}
        st.session_state.terminal_count = 0
        st.session_state.active_terminal_id = None
        add_terminal()


def add_terminal() -> None:
    st.session_state.terminal_count += 1
    terminal = create_terminal(st.session_state.terminal_count)
    st.session_state.terminals[terminal.id] = terminal
    st.session_state.active_terminal_id = terminal.id


def terminal_sidebar() -> None:
    st.sidebar.title("Terminals")

    if st.sidebar.button("+ New terminal", use_container_width=True):
        add_terminal()

    for term_id, terminal in st.session_state.terminals.items():
        label = terminal.name
        if not terminal.alive:
            label += " (exited)"
        if st.sidebar.button(
            label,
            key=f"switch-{term_id}",
            use_container_width=True,
            type="primary" if term_id == st.session_state.active_terminal_id else "secondary",
        ):
            st.session_state.active_terminal_id = term_id

    st.sidebar.divider()
    if st.sidebar.button("Stop all terminals", use_container_width=True):
        cleanup_terminals()


def terminal_view() -> None:
    active_id = st.session_state.active_terminal_id
    if not active_id:
        st.warning("No terminal available.")
        return

    terminal = st.session_state.terminals[active_id]
    read_terminal_output(terminal)

    st.subheader(f"Active: {terminal.name}")
    if not terminal.alive:
        st.error("This shell process has exited.")

    st.text_area(
        "Terminal",
        terminal.buffer,
        height=500,
        key=f"output-{active_id}",
        disabled=True,
        label_visibility="collapsed",
    )

    with st.form(key=f"command-form-{active_id}", clear_on_submit=True):
        cmd = st.text_input("Command", placeholder="Type a command, e.g. ls -la")
        submitted = st.form_submit_button("Send")

    if submitted and cmd.strip():
        send_input(terminal, cmd + "\n")
        time.sleep(0.05)
        read_terminal_output(terminal)
        st.rerun()

    cols = st.columns(3)
    if cols[0].button("Refresh output"):
        read_terminal_output(terminal)
        st.rerun()

    if cols[1].button("Clear view"):
        terminal.buffer = ""
        st.rerun()

    if cols[2].button("Terminate terminal"):
        if terminal.alive:
            os.kill(terminal.pid, signal.SIGKILL)
            terminal.alive = False
        st.rerun()


def main() -> None:
    st.set_page_config(page_title="Streamlit Web Terminal", layout="wide")
    st.title("Web Terminal on Localhost")
    st.caption("Runs your installed shell directly inside a Streamlit app.")

    ensure_state()
    terminal_sidebar()
    terminal_view()


if __name__ == "__main__":
    main()
