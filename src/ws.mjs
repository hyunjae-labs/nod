// A small WebSocket server on top of node:http (RFC 6455: text frames, ping/pong, close, fragmented and large
// messages). No dependencies, so the same files run on macOS, Windows and Linux with only Node.
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX = 64 * 1024; // largest message accepted from a phone (form values, taps, keys)

export function acceptUpgrade(req, socket, onConnection, max = MAX) {
  const key = req.headers["sec-websocket-key"];
  if (!key || (req.headers.upgrade || "").toLowerCase() !== "websocket") {
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    return;
  }
  const accept = createHash("sha1").update(key + GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  socket.setNoDelay(true);
  onConnection(new Conn(socket, max));
}

class Conn extends EventEmitter {
  constructor(socket, max) {
    super();
    this.max = max;
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.parts = [];
    this.partsLen = 0;
    this.open = true;
    this.count = 0; // pieces heard so far
    socket.on("data", (d) => this._data(d));
    socket.on("close", () => this._closed());
    socket.on("error", () => this._closed());
    // Keeps proxies from idling it out, and finds connections that died without a word (a phone that lost its signal).
    this.heard = Date.now();
    this.alive = setInterval(() => { if (Date.now() - this.heard > 45000) { this.socket.destroy(); return this._closed(); } this._frame(0x9, Buffer.alloc(0)); }, 20000);
    this.alive.unref?.();
  }
  _closed() {
    if (!this.open) return;
    this.open = false;
    clearInterval(this.alive);
    this.emit("close");
  }
  _data(d) {
    if (!this.open) return;
    this.heard = Date.now();
    this.count++;
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0, op = b0 & 0x0f, masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); off = 10; }
      if (!masked || (op >= 0x8 && (len > 125 || !fin))) return this.close(1002);
      if (len > this.max || this.partsLen + len > this.max) return this.close(1009);
      const need = off + (masked ? 4 : 0) + len;
      if (this.buf.length < need) return;
      let payload = this.buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) {
        const m = this.buf.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3];
      }
      this.buf = this.buf.subarray(need);
      if (op === 0x8) return this.close();
      if (op === 0x9) { this._frame(0xa, payload); continue; }
      if (op === 0xa) continue;
      if (op === 0x1 || op === 0x2 || op === 0x0) {
        this.parts.push(payload);
        this.partsLen += payload.length;
        if (fin) {
          const msg = Buffer.concat(this.parts).toString("utf8");
          this.parts = [];
          this.partsLen = 0;
          this.emit("message", msg);
        }
      }
    }
  }
  _frame(op, payload) {
    if (!this.open) return;
    const n = payload.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
    if (n >= 126 && n < 65536) { head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(n, 2); }
    else if (n >= 65536) { head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    try { this.socket.write(Buffer.concat([head, payload])); } catch { this._closed(); }
  }
  // Is the other side still there? False when nothing is heard from it for that long.
  async answers(ms) {
    const asked = Date.now(), before = this.count;
    this._frame(0x9, Buffer.alloc(0));
    while (this.open && Date.now() - asked < ms) { await new Promise((r) => setTimeout(r, 50)); if (this.count > before) return true; }
    return false;
  }
  send(text) { this._frame(0x1, Buffer.from(text, "utf8")); }
  sendBytes(u8) { this._frame(0x2, Buffer.from(u8.buffer, u8.byteOffset, u8.length)); }
  close(code = 1000) {
    if (!this.open) return;
    const p = Buffer.alloc(2);
    p.writeUInt16BE(code, 0);
    this._frame(0x8, p);
    this.socket.end();
    this._closed();
  }
}
