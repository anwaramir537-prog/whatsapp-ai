'use strict';

// Pure-JS WebM(Opus) -> Ogg(Opus) remux.
//
// Microsoft Edge TTS returns Opus audio in a WebM container, but WhatsApp
// voice notes (PTT) need Opus in an Ogg container. Render's free Node
// environment has no ffmpeg, and bundling ffmpeg-static adds ~77MB to the
// install, so we repackage the Opus packets ourselves: the audio frames are
// copied untouched, only the container changes.

function readVint(buf, pos, keepMarker) {
  const first = buf[pos];
  if (!first) throw new Error('invalid EBML vint');
  let len = 1;
  let mask = 0x80;
  while (!(first & mask)) {
    len++;
    mask >>= 1;
  }
  let value = keepMarker ? first : first & (mask - 1);
  for (let i = 1; i < len; i++) value = value * 256 + buf[pos + i];
  const unknown = !keepMarker && value === Math.pow(2, 7 * len) - 1;
  return { value, len, unknown };
}

function parseBlockPackets(buf, start, end, packets) {
  let p = start;
  const track = readVint(buf, p, false);
  p += track.len + 2; // track number + int16 timestamp
  const flags = buf[p];
  p += 1;
  const lacing = (flags >> 1) & 3;
  if (lacing === 0) {
    packets.push(buf.slice(p, end));
    return;
  }
  const nFrames = buf[p] + 1;
  p += 1;
  const sizes = [];
  if (lacing === 2) {
    // Fixed-size lacing: every frame is the same size.
    const each = (end - p) / nFrames;
    for (let i = 0; i < nFrames; i++) sizes.push(each);
  } else if (lacing === 1) {
    // Xiph lacing: sizes stored as runs of 255 + remainder.
    for (let i = 0; i < nFrames - 1; i++) {
      let s = 0;
      while (buf[p] === 255) {
        s += 255;
        p++;
      }
      s += buf[p];
      p++;
      sizes.push(s);
    }
    const used = sizes.reduce((a, b) => a + b, 0);
    sizes.push(end - p - used);
  } else {
    // EBML lacing: first size unsigned, rest signed deltas.
    const first = readVint(buf, p, false);
    p += first.len;
    sizes.push(first.value);
    let prev = first.value;
    for (let i = 1; i < nFrames - 1; i++) {
      const v = readVint(buf, p, false);
      p += v.len;
      const bias = Math.pow(2, 7 * v.len - 1) - 1;
      const s = prev + (v.value - bias);
      sizes.push(s);
      prev = s;
    }
    const used = sizes.reduce((a, b) => a + b, 0);
    sizes.push(end - p - used);
  }
  for (const s of sizes) {
    packets.push(buf.slice(p, p + s));
    p += s;
  }
}

function parseWebmOpus(buf) {
  let codecPrivate = null;
  const packets = [];
  // Master elements we descend into: EBML, Segment, Tracks, TrackEntry, Cluster.
  const masterIds = new Set(['1a45dfa3', '18538067', '1654ae6b', 'ae', '1f43b675']);
  function walk(start, end) {
    let pos = start;
    while (pos < end) {
      const id = readVint(buf, pos, true);
      pos += id.len;
      const size = readVint(buf, pos, false);
      pos += size.len;
      const dataEnd = size.unknown ? end : Math.min(end, pos + size.value);
      const idHex = id.value.toString(16);
      if (masterIds.has(idHex)) {
        walk(pos, dataEnd);
      } else if (idHex === '63a2') {
        codecPrivate = buf.slice(pos, dataEnd); // OpusHead
      } else if (idHex === 'a3' || idHex === 'a1') {
        parseBlockPackets(buf, pos, dataEnd, packets);
      }
      pos = dataEnd;
    }
  }
  walk(0, buf.length);
  return { codecPrivate, packets };
}

// Ogg CRC32: polynomial 0x04c11db7, non-reflected, init 0.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    table[i] = r >>> 0;
  }
  return table;
})();

function oggCrc(buf) {
  let crc = 0;
  for (const b of buf) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ b) & 0xff]) >>> 0;
  return crc >>> 0;
}

function oggPage(serial, seq, granule, headerType, segments) {
  const segTable = [];
  for (const seg of segments) {
    let remaining = seg.length;
    while (remaining >= 255) {
      segTable.push(255);
      remaining -= 255;
    }
    segTable.push(remaining);
  }
  const header = Buffer.alloc(27 + segTable.length);
  header.write('OggS', 0, 'ascii');
  header[4] = 0; // stream structure version
  header[5] = headerType;
  header.writeBigUInt64LE(BigInt(granule), 6);
  header.writeUInt32LE(serial, 14);
  header.writeUInt32LE(seq, 18);
  header.writeUInt32LE(0, 22); // CRC placeholder
  header[26] = segTable.length;
  segTable.forEach((s, i) => {
    header[27 + i] = s;
  });
  const page = Buffer.concat([header, ...segments]);
  page.writeUInt32LE(oggCrc(page), 22);
  return page;
}

// Opus frame duration (ms) by TOC config 0..31 (RFC 6716 Table 2).
const FRAME_MS = [
  10, 20, 40, 60, 10, 20, 40, 60, 10, 20, 40, 60, 10, 20, 10, 20,
  2.5, 5, 10, 20, 2.5, 5, 10, 20, 2.5, 5, 10, 20, 2.5, 5, 10, 20,
];

function opusPacketSamples(pkt) {
  const toc = pkt[0];
  const frameMs = FRAME_MS[toc >> 3];
  const code = toc & 3;
  let frames = 1;
  if (code === 1 || code === 2) frames = 2;
  else if (code === 3) frames = pkt[1] & 0x3f;
  return Math.round(frameMs * frames * 48); // 48 samples per ms at 48 kHz
}

function webmOpusToOgg(buf) {
  const { codecPrivate, packets } = parseWebmOpus(buf);
  if (!codecPrivate || packets.length === 0) {
    throw new Error('no Opus track found in WebM audio');
  }
  const serial = 0x57524150; // "WRAP"
  let seq = 0;
  const pages = [];
  pages.push(oggPage(serial, seq++, 0, 0x02, [codecPrivate])); // BOS + OpusHead
  const vendor = Buffer.from('WrapAI', 'utf8');
  const tags = Buffer.alloc(8 + 4 + vendor.length + 4);
  tags.write('OpusTags', 0, 'ascii');
  tags.writeUInt32LE(vendor.length, 8);
  vendor.copy(tags, 12);
  tags.writeUInt32LE(0, 12 + vendor.length);
  pages.push(oggPage(serial, seq++, 0, 0x00, [tags]));

  let granule = 0;
  let batch = [];
  const flush = (last) => {
    if (!batch.length) return;
    pages.push(oggPage(serial, seq++, granule, last ? 0x04 : 0x00, batch));
    batch = [];
  };
  packets.forEach((pkt, i) => {
    granule += opusPacketSamples(pkt);
    batch.push(pkt);
    if (batch.length >= 50 || i === packets.length - 1) flush(i === packets.length - 1);
  });
  return Buffer.concat(pages);
}

module.exports = { webmOpusToOgg, parseWebmOpus, opusPacketSamples };
