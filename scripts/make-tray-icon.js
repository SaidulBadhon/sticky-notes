// Generates assets/trayTemplate.png (+ @2x) — a small sticky-note glyph with a
// folded corner. No image dependencies: writes the PNG bytes directly.
// Run: node scripts/make-tray-icon.js

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(size, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  const stride = 1 + size * 4;
  const raw = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    rgba.copy(raw, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawNote(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const margin = Math.round(size * 0.13);
  const lo = margin;
  const hi = size - 1 - margin;
  const radius = Math.round(size * 0.17);
  const fold = Math.round(size * 0.42);
  const fill = [255, 200, 70];
  const flap = [214, 158, 36];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let inside = x >= lo && x <= hi && y >= lo && y <= hi;
      if (inside) {
        // round the top-left, top-right and bottom-left corners
        const rounded = [
          [lo + radius, lo + radius, x < lo + radius && y < lo + radius],
          [hi - radius, lo + radius, x > hi - radius && y < lo + radius],
          [lo + radius, hi - radius, x < lo + radius && y > hi - radius],
        ];
        for (const [cx, cy, active] of rounded) {
          if (active && (x - cx) ** 2 + (y - cy) ** 2 > radius * radius) {
            inside = false;
          }
        }
      }
      let color = null;
      if (inside) {
        const cornerDist = hi - x + (hi - y); // toward bottom-right corner
        if (cornerDist >= fold) color = fill;
        else if (cornerDist >= fold / 2) color = flap; // folded edge
        // else: the tip is folded away (transparent)
      }
      if (color) {
        const i = (y * size + x) * 4;
        rgba[i] = color[0];
        rgba[i + 1] = color[1];
        rgba[i + 2] = color[2];
        rgba[i + 3] = 255;
      }
    }
  }
  return rgba;
}

const assetsDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

for (const [size, name] of [[16, 'trayTemplate.png'], [32, 'trayTemplate@2x.png']]) {
  fs.writeFileSync(path.join(assetsDir, name), encodePng(size, drawNote(size)));
  console.log('wrote assets/' + name + ' (' + size + 'x' + size + ')');
}
