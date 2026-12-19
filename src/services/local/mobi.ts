import { getString } from '@i18n/translations';

import { htmlToTextBlocks, type ParsedTextBook } from './parseDocument';

export interface MobiBook extends ParsedTextBook {
  cover?: { bytes: Uint8Array; extension: 'jpg' | 'png' };
}

const u16be = (bytes: Uint8Array, offset: number): number =>
  ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);

const u32be = (bytes: Uint8Array, offset: number): number =>
  ((bytes[offset] ?? 0) * 0x1000000 +
    ((bytes[offset + 1] ?? 0) << 16) +
    ((bytes[offset + 2] ?? 0) << 8) +
    (bytes[offset + 3] ?? 0)) >>>
  0;

const ascii = (bytes: Uint8Array, start: number, length: number): string => {
  let result = '';
  for (let i = start; i < start + length && i < bytes.length; i++) {
    result += String.fromCharCode(bytes[i] ?? 0);
  }
  return result;
};

export const latin1FromBytes = (bytes: Uint8Array): string => {
  let result = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    result += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return result;
};

export const decodeTextBytes = (bytes: Uint8Array): string => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return latin1FromBytes(bytes);
  }
};

/**
 * PalmDOC LZ77 decompression (compression type 2 in MOBI/AZW records).
 * See the PalmDOC format description: control bytes select literal runs,
 * literal bytes, space-prefixed bytes and back-references.
 */
export const decompressPalmDoc = (data: Uint8Array): Uint8Array => {
  const output: number[] = [];
  let index = 0;
  while (index < data.length) {
    const control = data[index++];
    if (control === 0) {
      output.push(0);
    } else if (control <= 0x08) {
      for (let i = 0; i < control && index < data.length; i++) {
        output.push(data[index++]);
      }
    } else if (control <= 0x7f) {
      output.push(control);
    } else if (control >= 0xc0) {
      output.push(0x20, control ^ 0x80);
    } else {
      const next = data[index++];
      if (next === undefined) {
        break;
      }
      const distance = (((control & 0x3f) << 8) | next) >> 2;
      const length = (next & 0x03) + 3;
      let start = output.length - distance - 1;
      if (start < 0) {
        start = 0;
      }
      for (let i = 0; i < length; i++) {
        output.push(output[start + i] ?? 0x20);
      }
    }
  }
  return Uint8Array.from(output);
};

interface ExthRecord {
  type: number;
  data: Uint8Array;
}

const parseExth = (
  record0: Uint8Array,
  mobiHeaderLength: number,
): Map<number, ExthRecord> => {
  const records = new Map<number, ExthRecord>();
  const start = 16 + mobiHeaderLength;
  if (ascii(record0, start, 4) !== 'EXTH') {
    return records;
  }
  const headerLength = u32be(record0, start + 4);
  const count = u32be(record0, start + 8);
  let offset = start + 12;
  const end = Math.min(record0.length, start + headerLength);
  for (let i = 0; i < count && offset + 8 <= end; i++) {
    const type = u32be(record0, offset);
    const length = u32be(record0, offset + 4);
    if (length < 8 || offset + length > end) {
      break;
    }
    records.set(type, {
      type,
      data: record0.subarray(offset + 8, offset + length),
    });
    offset += length;
  }
  return records;
};

const exthText = (
  records: Map<number, ExthRecord>,
  type: number,
): string | undefined => {
  const record = records.get(type);
  if (!record) {
    return undefined;
  }
  const end = record.data.indexOf(0);
  const slice = end >= 0 ? record.data.subarray(0, end) : record.data;
  const text = decodeTextBytes(slice)
    .replace(/\u0000/g, '')
    .trim();
  return text || undefined;
};

const exthUint = (
  records: Map<number, ExthRecord>,
  type: number,
): number | undefined => {
  const record = records.get(type);
  return record && record.data.length >= 4 ? u32be(record.data, 0) : undefined;
};

/**
 * Minimal MOBI (and classic AZW) reader: PalmDB records + PalmDOC
 * decompression + HTML flattening. KF8/AZW3 files whose content records
 * follow the same PalmDOC stream are handled by the same path; DRM-locked
 * books are rejected.
 */
export const parseMobiBook = (bytes: Uint8Array): MobiBook => {
  if (bytes.length < 78) {
    throw new Error(getString('localImport.corruptFile'));
  }
  const creator = ascii(bytes, 64, 4);
  const type = ascii(bytes, 60, 4);
  if (type !== 'BOOK' || creator !== 'MOBI') {
    throw new Error(getString('localImport.corruptFile'));
  }

  const recordCount = u16be(bytes, 76);
  const recordOffsets: number[] = [];
  for (let i = 0; i < recordCount; i++) {
    recordOffsets.push(u32be(bytes, 78 + i * 8));
  }
  const record = (index: number): Uint8Array | undefined => {
    const start = recordOffsets[index];
    if (start === undefined || start >= bytes.length) {
      return undefined;
    }
    const end = recordOffsets[index + 1] ?? bytes.length;
    return bytes.subarray(start, Math.min(end, bytes.length));
  };

  const record0 = record(0);
  if (!record0 || record0.length < 20) {
    throw new Error(getString('localImport.corruptFile'));
  }

  const compression = u16be(record0, 0);
  const textLength = u32be(record0, 4);
  const contentRecordCount = u16be(record0, 8);
  const encryption = u16be(record0, 12);
  if (encryption !== 0) {
    throw new Error(getString('localImport.encryptedBook'));
  }
  if (compression !== 1 && compression !== 2) {
    throw new Error(getString('localImport.corruptFile'));
  }

  const hasMobiHeader = ascii(record0, 16, 4) === 'MOBI';
  const mobiHeaderLength = hasMobiHeader ? u32be(record0, 20) : 0;
  const encoding = hasMobiHeader ? u32be(record0, 28) : 65001;
  const exth = hasMobiHeader ? parseExth(record0, mobiHeaderLength) : new Map();

  const fullName =
    hasMobiHeader && record0.length >= 204
      ? decodeTextBytes(
          record0.subarray(
            u32be(record0, 196),
            u32be(record0, 196) + u32be(record0, 200),
          ),
        ).trim()
      : '';
  const titleFromHeader =
    hasMobiHeader && record0.length >= 92
      ? decodeTextBytes(
          record0.subarray(
            u32be(record0, 84),
            u32be(record0, 84) + u32be(record0, 88),
          ),
        ).trim()
      : '';

  const chunks: Uint8Array[] = [];
  const availableContent = Math.min(contentRecordCount, recordCount - 1);
  for (let i = 1; i <= availableContent; i++) {
    const data = record(i);
    if (!data) {
      break;
    }
    chunks.push(compression === 2 ? decompressPalmDoc(data) : data);
  }
  let htmlBytes = new Uint8Array(
    chunks.reduce((sum, chunk) => sum + chunk.length, 0),
  );
  let target = 0;
  for (const chunk of chunks) {
    htmlBytes.set(chunk, target);
    target += chunk.length;
  }
  if (textLength > 0 && htmlBytes.length > textLength) {
    htmlBytes = htmlBytes.subarray(0, textLength);
  }

  let html: string;
  if (encoding === 65001) {
    html = decodeTextBytes(htmlBytes);
  } else {
    try {
      html = new TextDecoder('windows-1252').decode(htmlBytes);
    } catch {
      html = latin1FromBytes(htmlBytes);
    }
  }

  let cover: MobiBook['cover'];
  const firstImageIndex = hasMobiHeader ? u32be(record0, 108) : 0xffffffff;
  const coverOffset = exthUint(exth, 201);
  const coverRecordIndex =
    firstImageIndex !== 0xffffffff
      ? firstImageIndex + (coverOffset ?? 0)
      : undefined;
  if (coverRecordIndex !== undefined) {
    const image = record(coverRecordIndex);
    if (image && image.length > 8) {
      if (image[0] === 0xff && image[1] === 0xd8) {
        cover = { bytes: image, extension: 'jpg' };
      } else if (
        image[0] === 0x89 &&
        image[1] === 0x50 &&
        image[2] === 0x4e &&
        image[3] === 0x47
      ) {
        cover = { bytes: image, extension: 'png' };
      }
    }
  }

  return {
    title: fullName || titleFromHeader || exthText(exth, 503),
    author: exthText(exth, 100),
    text: htmlToTextBlocks(html),
    cover,
  };
};
