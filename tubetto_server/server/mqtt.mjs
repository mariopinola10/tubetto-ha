/** Client MQTT 3.1.1 minimo (QoS 0), senza dipendenze: basta per pubblicare entità e ricevere i comandi. */
import net from 'node:net';
import tls from 'node:tls';

const str = (s) => { const b = Buffer.from(String(s)); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); };

function packet(first, body) {
  const len = [];
  let n = body.length;
  do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; len.push(b); } while (n > 0);
  return Buffer.concat([Buffer.from([first, ...len]), body]);
}

export class Mqtt {
  /** o: host, port, username, password, ssl, clientId, will: {topic, payload}; onConnect(), onMessage(topic, testo) */
  constructor(o) { this.o = o; this.up = false; this.closed = false; this.wait = 2000; this.open(); }

  open() {
    const { host, port, ssl } = this.o;
    let buf = Buffer.alloc(0);
    const s = ssl ? tls.connect({ host, port, rejectUnauthorized: false }) : net.connect({ host, port });
    this.s = s;
    s.setNoDelay(true);
    s.on(ssl ? 'secureConnect' : 'connect', () => {
      const { username, password, will, clientId } = this.o;
      let flags = 0x02;
      const parts = [str(clientId)];
      if (will) { flags |= 0x04 | 0x20; parts.push(str(will.topic), str(will.payload)); }
      if (username) { flags |= 0x80; parts.push(str(username)); }
      if (username && password) { flags |= 0x40; parts.push(str(password)); }
      s.write(packet(0x10, Buffer.concat([str('MQTT'), Buffer.from([4, flags, 0, 60]), ...parts])));
    });
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        let len = 0, mul = 1, i = 1;
        for (;;) {
          if (i >= buf.length) return;
          const b = buf[i++];
          len += (b & 127) * mul; mul *= 128;
          if (!(b & 128)) break;
          if (i > 4) { s.destroy(new Error('pacchetto non valido')); return; }
        }
        if (buf.length < i + len) return;
        const first = buf[0], body = buf.subarray(i, i + len);
        buf = buf.subarray(i + len);
        this.handle(first, body);
      }
    });
    s.on('error', (e) => { this.err = e.message; });
    s.on('close', () => {
      const was = this.up;
      this.up = false;
      clearInterval(this.ping);
      if (this.closed) return;
      if (was) this.wait = 2000;
      if (this.o.onClose) this.o.onClose(this.err || 'connessione chiusa');
      setTimeout(() => !this.closed && this.open(), this.wait);
      this.wait = Math.min(this.wait * 2, 300000);
    });
  }

  handle(first, body) {
    const type = first >> 4;
    if (type === 2) {
      if (body[1] !== 0) { this.err = 'accesso rifiutato dal broker (codice ' + body[1] + ')'; this.s.destroy(); return; }
      this.up = true;
      this.err = null;
      this.ping = setInterval(() => this.up && this.s.write(Buffer.from([0xc0, 0])), 30000);
      if (this.o.onConnect) this.o.onConnect();
    } else if (type === 3) {
      const tl = body.readUInt16BE(0);
      const from = 2 + tl + ((first & 6) ? 2 : 0);
      if (this.o.onMessage) this.o.onMessage(body.toString('utf8', 2, 2 + tl), body.toString('utf8', from), !!(first & 1));
    }
  }

  publish(topic, payload, retain = false) {
    if (this.up) this.s.write(packet(0x30 | (retain ? 1 : 0), Buffer.concat([str(topic), Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload))])));
  }

  subscribe(...topics) {
    this.pid = ((this.pid || 0) % 65535) + 1;
    const id = Buffer.alloc(2); id.writeUInt16BE(this.pid);
    this.s.write(packet(0x82, Buffer.concat([id, ...topics.flatMap((t) => [str(t), Buffer.from([0])])])));
  }

  close() { this.closed = true; if (this.up) this.s.end(Buffer.from([0xe0, 0])); else this.s.destroy(); }
}
