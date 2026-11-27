// Minimal WebSocket client (RFC 6455) over node:https, so TLS verification can be chosen
// per connection. Node's built-in WebSocket can't do that without turning off certificate
// checks for the whole process (NODE_TLS_REJECT_UNAUTHORIZED), which would also affect
// every other HTTPS request Glassboard makes.
import https from 'node:https';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 32 * 1024 * 1024;

export class WsConnection extends EventEmitter {
  constructor(socket, head) {
    super();
    this.socket = socket;
    this.open = true;
    this.buf = head?.length ? Buffer.from(head) : Buffer.alloc(0);
    this.fragments = [];
    this.fragmentSize = 0;
    socket.setNoDelay(true);
    socket.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this.#parse(); });
    socket.on('close', () => this.#closed());
    socket.on('error', (e) => { this.emit('error', e); this.#closed(); });
    if (this.buf.length) queueMicrotask(() => this.#parse());
  }

  #closed() {
    if (!this.open) return;
    this.open = false;
    this.emit('close');
  }

  #fail(msg) {
    this.emit('error', new Error(msg));
    this.socket.destroy();
    this.#closed();
  }

  #parse() {
    while (this.buf.length >= 2) {
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2); off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        const big = this.buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE)) return this.#fail('WebSocket message too large');
        len = Number(big); off = 10;
      }
      if (len > MAX_MESSAGE) return this.#fail('WebSocket message too large');
      const maskOff = off;
      if (masked) off += 4;
      if (this.buf.length < off + len) return;
      let payload = this.buf.subarray(off, off + len);
      if (masked) {
        const mask = this.buf.subarray(maskOff, maskOff + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buf = this.buf.subarray(off + len);

      if (opcode === 0x8) { // close
        this.#sendFrame(0x8, payload.subarray(0, 2));
        this.socket.end();
        this.#closed();
        return;
      }
      if (opcode === 0x9) { this.#sendFrame(0xA, payload); continue; } // ping -> pong
      if (opcode === 0xA) continue; // pong
      if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
        this.fragmentSize += payload.length;
        if (this.fragmentSize > MAX_MESSAGE) return this.#fail('WebSocket message too large');
        this.fragments.push(Buffer.from(payload));
        if (fin) {
          const msg = Buffer.concat(this.fragments).toString('utf8');
          this.fragments = []; this.fragmentSize = 0;
          this.emit('message', msg);
        }
        continue;
      }
      return this.#fail(`Unexpected WebSocket opcode ${opcode}`);
    }
  }

  #sendFrame(opcode, data) {
    if (!this.open || this.socket.destroyed) return;
    const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const len = payload.length;
    const header = Buffer.alloc(len < 126 ? 2 : len < 65536 ? 4 : 10);
    header[0] = 0x80 | opcode;
    if (len < 126) header[1] = 0x80 | len;
    else if (len < 65536) { header[1] = 0x80 | 126; header.writeUInt16BE(len, 2); }
    else { header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(len), 2); }
    const mask = crypto.randomBytes(4); // clients must mask every frame
    const out = Buffer.from(payload);
    for (let i = 0; i < out.length; i++) out[i] ^= mask[i & 3];
    this.socket.write(Buffer.concat([header, mask, out]));
  }

  send(text) {
    if (!this.open) throw new Error('WebSocket is closed');
    this.#sendFrame(0x1, Buffer.from(String(text), 'utf8'));
  }

  close() {
    if (!this.open) return;
    const code = Buffer.alloc(2); code.writeUInt16BE(1000);
    this.#sendFrame(0x8, code);
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 1000).unref();
    this.#closed();
  }
}

// Opens a wss:// connection. Resolves with a WsConnection once the handshake succeeds.
export function connectWebSocket(url, { rejectUnauthorized = true, timeout = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'wss:') { reject(new Error('Only wss:// is supported')); return; }
    const key = crypto.randomBytes(16).toString('base64');
    const req = https.request({
      host: u.hostname.replace(/^\[|\]$/g, ''),
      port: u.port || 443,
      path: `${u.pathname}${u.search}`,
      method: 'GET',
      rejectUnauthorized,
      timeout,
      headers: {
        Host: u.host,
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': key,
        'Sec-WebSocket-Version': '13',
      },
    });
    req.on('upgrade', (res, socket, head) => {
      const expected = crypto.createHash('sha1').update(key + GUID).digest('base64');
      if (res.headers['sec-websocket-accept'] !== expected) {
        socket.destroy();
        reject(new Error('WebSocket handshake failed'));
        return;
      }
      socket.setTimeout(0);
      resolve(new WsConnection(socket, head));
    });
    req.on('response', (res) => {
      res.resume();
      reject(new Error(`WebSocket upgrade refused (HTTP ${res.statusCode})`));
    });
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', reject);
    req.end();
  });
}
