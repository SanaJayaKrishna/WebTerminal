const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const HOST = '0.0.0.0';
const PORT = Number(process.env.PORT || 4173);
const SHELL = process.env.SHELL || '/bin/bash';

const terminals = new Map();
let terminalCount = 0;

function createTerminal() {
  terminalCount += 1;
  const id = `terminal-${terminalCount}`;
  const proc = spawn('script', ['-qfec', `${SHELL} -i`, '/dev/null'], {
    env: { ...process.env, TERM: 'xterm-256color' },
  });

  const terminal = {
    id,
    name: id,
    proc,
    sockets: new Set(),
  };

  proc.on('exit', () => {
    terminal.sockets.forEach((socket) => {
      if (!socket.destroyed) {
        sendWsText(socket, '\r\n[process exited]\r\n');
        socket.end();
      }
    });
    terminals.delete(id);
  });

  proc.stdout.on('data', (chunk) => {
    const data = chunk.toString('utf8');
    terminal.sockets.forEach((socket) => {
      if (!socket.destroyed) {
        sendWsText(socket, data);
      }
    });
  });

  proc.stderr.on('data', (chunk) => {
    const data = chunk.toString('utf8');
    terminal.sockets.forEach((socket) => {
      if (!socket.destroyed) {
        sendWsText(socket, data);
      }
    });
  });

  terminals.set(id, terminal);
  return { id, name: id };
}

function sendJson(res, statusCode, payload) {
  const data = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(data),
  });
  res.end(data);
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'text/javascript; charset=utf-8';
  return 'text/plain; charset=utf-8';
}

function serveStatic(res, pathname) {
  const base = path.join(__dirname, 'public');
  const resolved = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(base, path.normalize(resolved));

  if (!filePath.startsWith(base)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    res.writeHead(200, { 'Content-Type': contentType(filePath) });
    res.end(data);
  });
}

function wsAcceptKey(key) {
  const magic = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
  return crypto.createHash('sha1').update(key + magic).digest('base64');
}

function sendWsText(socket, text) {
  const payload = Buffer.from(text, 'utf8');
  let header;

  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  }

  socket.write(Buffer.concat([header, payload]));
}

function decodeFrames(buffer) {
  const messages = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const b1 = buffer[offset];
    const b2 = buffer[offset + 1];
    const opcode = b1 & 0x0f;
    const masked = (b2 & 0x80) !== 0;
    let length = b2 & 0x7f;
    let cursor = offset + 2;

    if (length === 126) {
      if (cursor + 2 > buffer.length) break;
      length = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (length === 127) {
      break;
    }

    const maskBytes = masked ? 4 : 0;
    if (cursor + maskBytes + length > buffer.length) break;

    const mask = masked ? buffer.slice(cursor, cursor + 4) : null;
    cursor += maskBytes;
    const payload = buffer.slice(cursor, cursor + length);

    if (masked) {
      for (let i = 0; i < payload.length; i += 1) {
        payload[i] ^= mask[i % 4];
      }
    }

    if (opcode === 0x8) {
      messages.push({ type: 'close' });
    } else if (opcode === 0x1) {
      messages.push({ type: 'text', data: payload.toString('utf8') });
    }

    offset = cursor + length;
  }

  return { messages, remaining: buffer.slice(offset) };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/api/terminals') {
    const list = Array.from(terminals.values()).map((terminal) => ({
      id: terminal.id,
      name: terminal.name,
    }));
    sendJson(res, 200, list);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/terminals') {
    sendJson(res, 201, createTerminal());
    return;
  }

  if (req.method === 'GET') {
    serveStatic(res, url.pathname);
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const match = url.pathname.match(/^\/ws\/(terminal-\d+)$/);
  if (!match) {
    socket.destroy();
    return;
  }

  const terminal = terminals.get(match[1]);
  if (!terminal) {
    socket.destroy();
    return;
  }

  const wsKey = req.headers['sec-websocket-key'];
  if (!wsKey) {
    socket.destroy();
    return;
  }

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${wsAcceptKey(wsKey)}`,
      '\r\n',
    ].join('\r\n')
  );

  terminal.sockets.add(socket);

  let buffered = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    const { messages, remaining } = decodeFrames(buffered);
    buffered = remaining;

    messages.forEach((message) => {
      if (message.type === 'close') {
        socket.end();
      }
      if (message.type === 'text') {
        terminal.proc.stdin.write(message.data);
      }
    });
  });

  socket.on('close', () => {
    terminal.sockets.delete(socket);
  });

  socket.on('error', () => {
    terminal.sockets.delete(socket);
  });
});

process.on('SIGINT', () => {
  terminals.forEach((terminal) => terminal.proc.kill('SIGKILL'));
  process.exit(0);
});

if (terminals.size === 0) {
  createTerminal();
}

server.listen(PORT, HOST, () => {
  console.log(`Terminal server running at http://${HOST}:${PORT}`);
});
