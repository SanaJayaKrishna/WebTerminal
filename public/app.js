const listEl = document.getElementById('terminal-list');
const newBtn = document.getElementById('new-terminal');
const activeNameEl = document.getElementById('active-terminal-name');

const term = new Terminal({
  cursorBlink: true,
  theme: {
    background: '#101414',
    foreground: '#d8e1e1',
  },
});
term.open(document.getElementById('terminal'));

let terminals = [];
let activeTerminalId = null;
let activeSocket = null;

async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }
  return response.json();
}

function renderTabs() {
  listEl.innerHTML = '';
  terminals.forEach((terminal) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.className = `terminal-tab ${terminal.id === activeTerminalId ? 'active' : ''}`.trim();
    button.textContent = terminal.name;
    button.type = 'button';
    button.addEventListener('click', () => connectTerminal(terminal.id));
    li.appendChild(button);
    listEl.appendChild(li);
  });
}

function connectTerminal(id) {
  const terminal = terminals.find((item) => item.id === id);
  if (!terminal) {
    return;
  }

  activeTerminalId = id;
  activeNameEl.textContent = terminal.name;
  renderTabs();

  if (activeSocket) {
    activeSocket.close();
    activeSocket = null;
  }

  term.clear();
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  activeSocket = new WebSocket(`${protocol}//${window.location.host}/ws/${id}`);

  activeSocket.onmessage = (event) => {
    term.write(event.data);
  };

  activeSocket.onclose = () => {
    term.writeln('\r\n[disconnected]');
  };
}

term.onData((data) => {
  if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
    activeSocket.send(data);
  }
});

async function createTerminal() {
  const created = await api('/api/terminals', { method: 'POST' });
  terminals.push(created);
  connectTerminal(created.id);
}

async function loadTerminals() {
  terminals = await api('/api/terminals');
  renderTabs();
  if (terminals.length > 0) {
    connectTerminal(terminals[0].id);
  }
}

newBtn.addEventListener('click', createTerminal);

loadTerminals().catch((error) => {
  term.writeln(`Failed to load terminals: ${error.message}`);
});
