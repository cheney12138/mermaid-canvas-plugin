/**
 * Lossless offline Mermaid source embedding & extraction for PNG (iTXt UTF-8 chunk)
 * and SVG (<metadata data-mermaid-canvas="source">) files.
 * Zero external dependencies.
 */

const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const METADATA_KEYWORD = 'mermaid-canvas-source';

// Standard IEEE 802.3 CRC-32 lookup table (used by PNG chunks)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIG[i]) return false;
  }
  return true;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function writeUint32BE(out: Uint8Array, offset: number, val: number): void {
  out[offset] = (val >>> 24) & 0xff;
  out[offset + 1] = (val >>> 16) & 0xff;
  out[offset + 2] = (val >>> 8) & 0xff;
  out[offset + 3] = val & 0xff;
}

/**
 * Embed Mermaid source code into a PNG Blob using a standard UTF-8 `iTXt` chunk
 * right before the `IEND` chunk. The resulting PNG remains 100% valid for all viewers.
 */
export async function embedSourceInPngBlob(pngBlob: Blob, sourceCode: string): Promise<Blob> {
  const clean = sourceCode.trim();
  if (!clean) return pngBlob;

  const buf = new Uint8Array(await pngBlob.arrayBuffer());
  if (!isPng(buf)) return pngBlob;

  // Locate IEND chunk
  let offset = 8;
  let iendOffset = -1;
  while (offset + 12 <= buf.length) {
    const len = readUint32BE(buf, offset);
    const type = String.fromCharCode(
      buf[offset + 4],
      buf[offset + 5],
      buf[offset + 6],
      buf[offset + 7],
    );
    if (type === 'IEND') {
      iendOffset = offset;
      break;
    }
    offset += 12 + len;
  }
  if (iendOffset < 0) return pngBlob;

  const enc = new TextEncoder();
  const keyBytes = enc.encode(METADATA_KEYWORD);
  const textBytes = enc.encode(clean);

  // iTXt layout: keyword + NUL + compressionFlag(0) + compressionMethod(0) + lang("") + NUL + translatedKey("") + NUL + utf8Text
  const dataLen = keyBytes.length + 5 + textBytes.length;
  const chunk = new Uint8Array(12 + dataLen);
  writeUint32BE(chunk, 0, dataLen);
  chunk[4] = 0x69; // 'i'
  chunk[5] = 0x54; // 'T'
  chunk[6] = 0x58; // 'X'
  chunk[7] = 0x74; // 't'
  chunk.set(keyBytes, 8);
  let p = 8 + keyBytes.length;
  chunk[p++] = 0; // NUL after keyword
  chunk[p++] = 0; // compression flag (uncompressed)
  chunk[p++] = 0; // compression method
  chunk[p++] = 0; // NUL after empty language tag
  chunk[p++] = 0; // NUL after empty translated keyword
  chunk.set(textBytes, p);

  const crc = crc32(chunk.subarray(4, 8 + dataLen));
  writeUint32BE(chunk, 8 + dataLen, crc);

  const out = new Uint8Array(buf.length + chunk.length);
  out.set(buf.subarray(0, iendOffset), 0);
  out.set(chunk, iendOffset);
  out.set(buf.subarray(iendOffset), iendOffset + chunk.length);

  return new Blob([out], { type: 'image/png' });
}

/** Extract embedded Mermaid source from PNG `iTXt` / `tEXt` chunk if present. */
export function extractSourceFromPngBytes(bytes: Uint8Array): string | null {
  if (!isPng(bytes)) return null;

  const dec = new TextDecoder('utf-8');
  let offset = 8;

  while (offset + 12 <= bytes.length) {
    const len = readUint32BE(bytes, offset);
    if (offset + 12 + len > bytes.length) break;

    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;

    if (type === 'iTXt' || type === 'tEXt') {
      const data = bytes.subarray(dataStart, dataEnd);
      const nulIdx = data.indexOf(0);
      if (nulIdx > 0) {
        const keyword = dec.decode(data.subarray(0, nulIdx));
        if (keyword === METADATA_KEYWORD) {
          if (type === 'tEXt') {
            return dec.decode(data.subarray(nulIdx + 1)).trim() || null;
          }
          // iTXt: skip compressionFlag(1), compressionMethod(1), languageTag + NUL, translatedKeyword + NUL
          let cursor = nulIdx + 1;
          if (cursor + 2 > data.length) return null;
          const compressed = data[cursor];
          cursor += 2; // skip flag + method
          if (compressed !== 0) return null;
          const langEnd = data.indexOf(0, cursor);
          if (langEnd < 0) return null;
          const transEnd = data.indexOf(0, langEnd + 1);
          if (transEnd < 0) return null;
          return dec.decode(data.subarray(transEnd + 1)).trim() || null;
        }
      }
    }

    if (type === 'IEND') break;
    offset += 12 + len;
  }

  return null;
}

/** Extract embedded Mermaid source from an exported SVG file if present. */
export function extractSourceFromSvgText(svgText: string): string | null {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    const meta = doc.querySelector('metadata[data-mermaid-canvas="source"], desc[data-mermaid-canvas="source"]');
    const content = meta?.textContent?.trim();
    return content || null;
  } catch {
    return null;
  }
}

/**
 * Inspect an uploaded/pasted/dropped image File or Blob for lossless embedded Mermaid source.
 * Returns null in <1ms if the file is an external screenshot without embedded metadata.
 */
export async function extractEmbeddedMermaidSource(file: Blob): Promise<string | null> {
  const mime = (file.type || '').toLowerCase();
  const name = 'name' in file && typeof (file as File).name === 'string' ? (file as File).name.toLowerCase() : '';

  if (mime.includes('svg') || name.endsWith('.svg')) {
    const text = await file.text();
    return extractSourceFromSvgText(text);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isPng(bytes)) {
    return extractSourceFromPngBytes(bytes);
  }

  // Fallback: SVG with empty/unknown MIME type
  if (bytes.length > 4) {
    const head = new TextDecoder('utf-8').decode(bytes.subarray(0, Math.min(256, bytes.length))).trimStart();
    if (head.startsWith('<svg') || head.startsWith('<?xml')) {
      return extractSourceFromSvgText(new TextDecoder('utf-8').decode(bytes));
    }
  }

  return null;
}
