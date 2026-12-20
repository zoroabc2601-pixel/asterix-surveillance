// asterix-surveillance — zero-dependency ASTERIX CAT021 / CAT048 codec.
// EUROCONTROL ASTERIX data blocks: category octet + 16-bit length (incl.
// header), then records, each starting with an FSPEC (7 FRNs per octet,
// low bit = FX extension flag). See README for scope and honest limits.

export const CATEGORY_CAT021 = 21;
export const CATEGORY_CAT048 = 48;

// Standard UAPs. Index 0 = FRN 1. null = spare FRN (no item defined).
export const CAT021_UAP = Object.freeze([
  '010', '040', '161', '015', '071', '130', '131', // FRN 1-7
  '072', '150', '151', '080', '073', '074', '075', // 8-14
  '076', '140', '090', '210', '070', '230', '145', // 15-21
  '152', '200', '155', '157', '160', '165', '077', // 22-28
  '170', '020', '220', '146', '148', '110', '016', // 29-35
  '008', '271', '132', '250', '260', '400', '295', // 36-42
  null, null, null, null, null, 'RE', 'SP', //        43-49
]);

export const CAT048_UAP = Object.freeze([
  '010', '140', '020', '040', '070', '090', '130', // FRN 1-7
  '220', '240', '250', '161', '042', '200', '170', // 8-14
  '210', '030', '080', '100', '110', '120', '230', // 15-21
  '260', '055', '050', '065', '060', 'RE', 'SP', //   22-28
]);

const UAPS = new Map([[21, CAT021_UAP], [48, CAT048_UAP]]);

// Item length rules. kind: fixed | extended (FX-chained octets) |
// repetitive (REP octet + REP * size) | compound (sub-FSPEC + subfields) |
// explicit (length octet, RE/SP) | trajectory (I021/110, length-skipped).
const F = (length) => ({ kind: 'fixed', length });
const EXT = { kind: 'extended' };
// FX-extended item with a spec-defined final octet: parsing stops there
// even if a sender sets the FX bit in that octet (observed in the wild
// for I021/271, whose second octet is the last defined; see
// test/real-world.test.js).
const extMax = (max) => ({ kind: 'extended', max });
const REP8 = { kind: 'repetitive', size: 8 };
const EXPLICIT = { kind: 'explicit' };
const compound = (subfields) => ({ kind: 'compound', subfields });
const sub = (name, size) => ({ name, size });

const DATA_AGE_SUBFIELDS = [
  'aos', 'trd', 'm3a', 'qi', 'ti', 'mam', 'gh', 'fl', 'sal', 'fsa', 'as',
  'tas', 'mh', 'bvr', 'gvr', 'gv', 'tar', 'tid', 'ts', 'met', 'roa', 'ara',
  'scc',
].map((name) => sub(name, 1));

const ITEM_DEFS = new Map([
  [21, new Map(Object.entries({
    '010': F(2), '040': EXT, '161': F(2), '015': F(1), '071': F(3),
    '130': F(6), '131': F(8), '072': F(3), '150': F(2), '151': F(2),
    '080': F(3), '073': F(3), '074': F(4), '075': F(3), '076': F(4),
    '140': F(2), '090': EXT, '210': F(1), '070': F(2), '230': F(2),
    '145': F(2), '152': F(2), '200': F(1), '155': F(2), '157': F(2),
    '160': F(4), '165': F(2), '077': F(3), '170': F(6), '020': F(1),
    '220': compound([sub('ws', 2), sub('wd', 2), sub('tmp', 2), sub('trb', 1)]),
    '146': F(2), '148': F(2), '110': { kind: 'trajectory' }, '016': F(1),
    '008': F(1), '271': extMax(2), '132': F(1), '250': REP8, '260': F(7),
    '400': F(1), '295': compound(DATA_AGE_SUBFIELDS),
    RE: EXPLICIT, SP: EXPLICIT,
  }))],
  [48, new Map(Object.entries({
    '010': F(2), '140': F(3), '020': EXT, '040': F(4), '070': F(2),
    '090': F(2),
    '130': compound(['srl', 'srr', 'sam', 'prl', 'pam', 'rpd', 'apd'].map((n) => sub(n, 1))),
    '220': F(3), '240': F(6), '250': REP8, '161': F(2), '042': F(4),
    '200': F(4), '170': EXT, '210': F(4), '030': EXT, '080': F(2),
    '100': F(4), '110': F(2),
    // I048/120: CAL is 2 octets; RDS is REP + REP * 6 octets.
    '120': compound([sub('cal', 2), { name: 'rds', repetitiveSize: 6 }]),
    '230': F(2), '260': F(7), '055': F(1), '050': F(2), '065': F(1),
    '060': F(2), RE: EXPLICIT, SP: EXPLICIT,
  }))],
]);

// ---------- byte helpers ----------

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (Array.isArray(input)) return Uint8Array.from(input);
  throw new TypeError('expected Uint8Array, ArrayBuffer, or number[]');
}

const u16 = (b, o = 0) => (b[o] << 8) | b[o + 1];
const u24 = (b, o = 0) => (b[o] << 16) | (b[o + 1] << 8) | b[o + 2];
const u32 = (b, o = 0) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

function signExtend(value, bits) {
  const sign = 1 << (bits - 1);
  return (value & sign) ? value - (1 << bits) : value;
}
const i8 = (b, o = 0) => signExtend(b[o], 8);
const i16 = (b, o = 0) => signExtend(u16(b, o), 16);
const i24 = (b, o = 0) => signExtend(u24(b, o), 24);
const i32 = (b, o = 0) => u32(b, o) | 0;

const hex = (bytes) => [...bytes].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
const bit = (byte, mask) => (byte & mask) !== 0;

function checkRange(name, value, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} must be between ${min} and ${max}, got ${value}`);
  }
  return value;
}
const encU = (name, value, bits) => {
  checkRange(name, Math.round(value), 0, 2 ** bits - 1);
  return Math.round(value);
};
const encI = (name, value, bits) => {
  checkRange(name, Math.round(value), -(2 ** (bits - 1)), 2 ** (bits - 1) - 1);
  return Math.round(value) & (2 ** bits - 1);
};
function bytesOf(value, byteCount) {
  const out = new Uint8Array(byteCount);
  let v = value >>> 0;
  for (let i = byteCount - 1; i >= 0; i--) { out[i] = v & 0xff; v >>>= 8; }
  return out;
}
const concat = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

// ---------- IA5 (6-bit) and Mode 3/A helpers ----------

// ICAO 6-bit IA5: A-Z = 1-26, space = 32, 0-9 = 48-57 (low 6 bits of ASCII).
export function decodeIA5(bytes) {
  const b = toBytes(bytes);
  if (b.length !== 6) throw new RangeError(`IA5 field must be 6 octets, got ${b.length}`);
  let value = 0n;
  for (const byte of b) value = (value << 8n) | BigInt(byte);
  let out = '';
  for (let i = 0; i < 8; i++) {
    const c = Number((value >> BigInt(42 - i * 6)) & 0x3fn);
    if (c >= 1 && c <= 26) out += String.fromCharCode(64 + c);
    else if (c === 32) out += ' ';
    else if (c >= 48 && c <= 57) out += String.fromCharCode(c);
    else out += '#'; // unused code point, preserved as a visible placeholder
  }
  return out;
}

export function encodeIA5(text) {
  const s = String(text).toUpperCase().padEnd(8, ' ');
  if (s.length > 8) throw new RangeError(`IA5 identification is at most 8 characters: ${text}`);
  let value = 0n;
  for (const ch of s) {
    let code;
    if (ch >= 'A' && ch <= 'Z') code = ch.charCodeAt(0) - 64;
    else if (ch === ' ') code = 32;
    else if (ch >= '0' && ch <= '9') code = ch.charCodeAt(0);
    else throw new RangeError(`character not in 6-bit IA5 set: ${JSON.stringify(ch)}`);
    value = (value << 6n) | BigInt(code);
  }
  const out = new Uint8Array(6);
  for (let i = 5; i >= 0; i--) { out[i] = Number(value & 0xffn); value >>= 8n; }
  return out;
}

/** Format a Mode 3/A code (number 0-4095, or octal string) as 4 octal digits. */
export function formatMode3A(code) {
  if (typeof code === 'string') {
    if (!/^[0-7]{1,4}$/.test(code)) throw new RangeError(`invalid Mode 3/A octal code: ${code}`);
    return code.padStart(4, '0');
  }
  checkRange('Mode 3/A code', code, 0, 4095);
  return Math.round(code).toString(8).padStart(4, '0');
}

export function parseMode3A(text) {
  return parseInt(formatMode3A(text), 8);
}

// ---------- item length determination ----------

// Returns { length } or { diagnostic } when the item cannot be skipped safely.
function itemLength(category, itemId, bytes, offset, end) {
  const def = ITEM_DEFS.get(category).get(itemId);
  const remaining = end - offset;
  const truncated = (what) => ({
    diagnostic: {
      code: 'truncated-item', category, item: itemId, offset,
      message: `I0${category}/${itemId} ${what} runs past end of data block`,
    },
  });
  switch (def.kind) {
    case 'fixed':
      return remaining >= def.length ? { length: def.length } : truncated('fixed-length item');
    case 'extended': {
      let i = offset;
      while (i < end) {
        if ((bytes[i] & 0x01) === 0) return { length: i - offset + 1 };
        if (def.max !== undefined && i - offset + 1 >= def.max) {
          return { length: def.max };
        }
        i++;
      }
      return truncated('FX-extended item (no terminating octet)');
    }
    case 'repetitive': {
      if (remaining < 1) return truncated('repetitive item (missing REP)');
      const length = 1 + bytes[offset] * def.size;
      return remaining >= length ? { length } : truncated('repetitive item');
    }
    case 'explicit': {
      if (remaining < 1) return truncated('explicit item (missing length octet)');
      const length = bytes[offset];
      if (length < 1) {
        return {
          diagnostic: {
            code: 'invalid-explicit-length', category, item: itemId, offset,
            message: `I0${category}/${itemId} explicit length octet is ${length}`,
          },
        };
      }
      return remaining >= length ? { length } : truncated('explicit item');
    }
    case 'compound':
      return compoundLength(category, itemId, def, bytes, offset, end, truncated);
    case 'trajectory':
      return trajectoryLength(bytes, offset, end, truncated);
    default:
      throw new Error(`unknown item kind ${def.kind}`);
  }
}

function compoundLength(category, itemId, def, bytes, offset, end, truncated) {
  let i = offset;
  const present = [];
  let position = 0;
  for (;;) {
    if (i >= end) return truncated('compound sub-FSPEC');
    const octet = bytes[i++];
    for (let b = 0; b < 7; b++, position++) {
      if (octet & (0x80 >> b)) present.push(position);
    }
    if ((octet & 0x01) === 0) break;
  }
  let length = i - offset;
  for (const index of present) {
    const sf = def.subfields[index];
    if (!sf) {
      return {
        diagnostic: {
          code: 'unknown-compound-subfield', category, item: itemId, offset,
          message: `I0${category}/${itemId} subfield ${index + 1} is not defined; ` +
            'its length is unknown so the record cannot be skipped safely',
        },
      };
    }
    if (sf.repetitiveSize) {
      if (offset + length >= end) return truncated('repetitive compound subfield');
      length += 1 + bytes[offset + length] * sf.repetitiveSize;
    } else {
      length += sf.size;
    }
  }
  return offset + length <= end ? { length, present, subFspecLength: i - offset } : truncated('compound item');
}

// I021/110 Trajectory Intent: compound of TIS (FX-extended) and TI
// (repetitive, 15 octets per TCP). Length-skipped, raw bytes preserved.
function trajectoryLength(bytes, offset, end, truncated) {
  if (offset >= end) return truncated('trajectory intent (missing sub-FSPEC)');
  const subFspec = bytes[offset];
  if (subFspec & 0x01) {
    return {
      diagnostic: {
        code: 'unsupported-item', category: 21, item: '110', offset,
        message: 'I021/110 with extended sub-FSPEC cannot be length-skipped safely',
      },
    };
  }
  if (subFspec & 0x3e) { // spare subfield bits 6-2 set
    return {
      diagnostic: {
        code: 'unknown-compound-subfield', category: 21, item: '110', offset,
        message: 'I021/110 spare subfield bit set; length unknown',
      },
    };
  }
  let i = offset + 1;
  if (subFspec & 0x80) { // TIS, FX-extended
    while (i < end && (bytes[i] & 0x01)) i++;
    if (i >= end) return truncated('trajectory intent status');
    i++;
  }
  if (subFspec & 0x40) { // TI, REP + REP * 15
    if (i >= end) return truncated('trajectory intent data (missing REP)');
    i += 1 + bytes[i] * 15;
  }
  return i <= end ? { length: i - offset } : truncated('trajectory intent');
}

// ---------- item decoders ----------

const sacSic = (b) => ({ sac: b[0], sic: b[1] });
const time24 = (b) => ({ seconds: u24(b) / 128 });
const address24 = (b) => ({ address: hex(b.subarray(0, 3)), addressValue: u24(b) });
const identification = (b) => {
  const raw = decodeIA5(b);
  return { identification: raw.trimEnd(), identificationRaw: raw };
};
const explicit = (b) => ({ length: b[0], data: b.slice(1) });

function modeSmb(b) {
  const entries = [];
  for (let i = 0; i < b[0]; i++) {
    const entry = b.subarray(1 + i * 8, 1 + (i + 1) * 8);
    entries.push({
      bds: entry[7].toString(16).padStart(2, '0').toUpperCase(),
      bdsValue: entry[7],
      data: entry.slice(0, 7),
      hex: hex(entry),
    });
  }
  return { entries };
}

function acasRa(b) {
  let value = 0n;
  for (const byte of b) value = (value << 8n) | BigInt(byte);
  const field = (shift, bits) => Number((value >> BigInt(shift)) & ((1n << BigInt(bits)) - 1n));
  return {
    typ: field(51, 5), styp: field(48, 3), ara: field(34, 14),
    rac: field(30, 4), rat: field(29, 1), mte: field(28, 1),
    tti: field(26, 2), tid: field(0, 26),
  };
}

function verticalRate(b) {
  return {
    rangeExceeded: bit(b[0], 0x80),
    verticalRateFtMin: signExtend(u16(b) & 0x7fff, 15) * 6.25,
  };
}

function decodeCat021(itemId, b, meta) {
  switch (itemId) {
    case '010': return sacSic(b);
    case '040': {
      const out = {
        atp: b[0] >> 5, arc: (b[0] >> 3) & 0x03,
        rc: bit(b[0], 0x04), rab: bit(b[0], 0x02), extensions: b.length - 1,
      };
      if (b.length > 1) {
        Object.assign(out, {
          dcr: bit(b[1], 0x80), gbs: bit(b[1], 0x40), sim: bit(b[1], 0x20),
          tst: bit(b[1], 0x10), saa: bit(b[1], 0x08), cl: (b[1] >> 1) & 0x03,
        });
      }
      if (b.length > 2) {
        Object.assign(out, {
          llc: bit(b[2], 0x40), ipc: bit(b[2], 0x20), nogo: bit(b[2], 0x10),
          cpr: bit(b[2], 0x08), ldpj: bit(b[2], 0x04), rcf: bit(b[2], 0x02),
        });
      }
      if (b.length > 3) out.extraExtensions = [...b.subarray(3)];
      return out;
    }
    case '161': return { trackNumber: u16(b) & 0x0fff };
    case '015': return { serviceId: b[0] };
    case '071': case '072': case '073': case '075': case '077': return time24(b);
    case '130':
      return { latitude: i24(b, 0) * (180 / 2 ** 23), longitude: i24(b, 3) * (180 / 2 ** 23) };
    case '131':
      return { latitude: i32(b, 0) * (180 / 2 ** 30), longitude: i32(b, 4) * (180 / 2 ** 30) };
    case '150': {
      const im = bit(b[0], 0x80) ? 1 : 0;
      const raw = u16(b) & 0x7fff;
      return im
        ? { im, type: 'mach', value: raw * 0.001, mach: raw * 0.001 }
        : {
            im, type: 'ias', value: raw / 2 ** 14,
            nmPerSecond: raw / 2 ** 14, knots: (raw / 2 ** 14) * 3600,
          };
    }
    case '151':
      return { rangeExceeded: bit(b[0], 0x80), trueAirspeedKt: u16(b) & 0x7fff };
    case '080': return address24(b);
    case '074': case '076': {
      const v = u32(b);
      return { fsi: v >>> 30, fractionSeconds: (v & 0x3fffffff) / 2 ** 30, rawFraction: v & 0x3fffffff };
    }
    case '140': return { geometricHeightFt: i16(b) * 6.25 };
    case '090': {
      const out = {
        nucrNacv: b[0] >> 5, nucpNic: (b[0] >> 1) & 0x0f, extensions: b.length - 1,
      };
      if (b.length > 1) {
        Object.assign(out, {
          nicBaro: b[1] >> 7, sil: (b[1] >> 5) & 0x03, nacp: (b[1] >> 1) & 0x0f,
        });
      }
      if (b.length > 2) {
        Object.assign(out, {
          silSupplement: (b[2] >> 5) & 0x01, sda: (b[2] >> 3) & 0x03,
          gva: (b[2] >> 1) & 0x03,
        });
      }
      if (b.length > 3) {
        Object.assign(out, { pic: b[3] >> 4, picSource: (b[3] >> 3) & 0x01 });
      }
      if (b.length > 4) out.extraExtensions = [...b.subarray(4)];
      return out;
    }
    case '210':
      return { vns: bit(b[0], 0x40), versionNumber: (b[0] >> 3) & 0x07, linkTechnologyType: b[0] & 0x07 };
    case '070': {
      const code = u16(b) & 0x0fff;
      return { mode3a: formatMode3A(code), code };
    }
    case '230': return { rollAngleDeg: i16(b) * 0.01 };
    case '145': {
      const flightLevel = i16(b) / 4;
      return { flightLevel, altitudeFt: flightLevel * 100 };
    }
    case '152': return { magneticHeadingDeg: u16(b) * (360 / 65536) };
    case '200':
      return {
        icf: bit(b[0], 0x80), lnav: bit(b[0], 0x40), militaryEmergency: bit(b[0], 0x20),
        priorityStatus: (b[0] >> 2) & 0x07, surveillanceStatus: b[0] & 0x03,
      };
    case '155': case '157': return verticalRate(b);
    case '160': {
      const speed = (u16(b) & 0x7fff) / 2 ** 14;
      return {
        rangeExceeded: bit(b[0], 0x80), groundSpeedNmPerSec: speed,
        groundSpeedKt: speed * 3600, trackAngleDeg: u16(b, 2) * (360 / 65536),
      };
    }
    case '165':
      return { trackAngleRateDegPerSec: signExtend(u16(b) & 0x03ff, 10) / 32 };
    case '170': return identification(b);
    case '020': return { emitterCategory: b[0] };
    case '220': return decodeCompound(b, meta, (name, sf) => {
      if (name === 'ws') return ['windSpeedKt', u16(sf)];
      if (name === 'wd') return ['windDirectionDeg', u16(sf)];
      if (name === 'tmp') return ['temperatureC', i16(sf) * 0.25];
      return ['turbulence', sf[0]];
    });
    case '146':
      return {
        sas: bit(b[0], 0x80), source: (b[0] >> 5) & 0x03,
        selectedAltitudeFt: signExtend(u16(b) & 0x1fff, 13) * 25,
      };
    case '148':
      return {
        mv: bit(b[0], 0x80), ah: bit(b[0], 0x40), am: bit(b[0], 0x20),
        selectedAltitudeFt: signExtend(u16(b) & 0x1fff, 13) * 25,
      };
    case '110': {
      const out = { rawOnly: true };
      let i = 1;
      if (b[0] & 0x80) { // TIS
        out.trajectoryIntentStatus = { nav: bit(b[i], 0x80), nvb: bit(b[i], 0x40) };
        while ((b[i] & 0x01) && i < b.length - 1) i++;
        i++;
      }
      if ((b[0] & 0x40) && i < b.length) out.tcpCount = b[i];
      return out;
    }
    case '016': return { reportPeriodSeconds: b[0] * 0.5 };
    case '008':
      return {
        ra: bit(b[0], 0x80), tc: (b[0] >> 5) & 0x03, ts: bit(b[0], 0x10),
        arv: bit(b[0], 0x08), cdtia: bit(b[0], 0x04), notTcas: bit(b[0], 0x02),
        spareBit: bit(b[0], 0x01),
      };
    case '271': {
      const out = {
        poa: bit(b[0], 0x20), cdtis: bit(b[0], 0x10), b2low: bit(b[0], 0x08),
        ras: bit(b[0], 0x04), ident: bit(b[0], 0x02), extensions: b.length - 1,
      };
      if (b.length > 1) out.lengthWidth = b[1] >> 4;
      return out;
    }
    case '132': return { messageAmplitudeDbm: i8(b) };
    case '250': return modeSmb(b);
    case '260': return acasRa(b);
    case '400': return { receiverId: b[0] };
    case '295': {
      const ages = {};
      decodeCompound(b, meta, (name, sf) => { ages[name] = sf[0] / 10; return null; });
      return { ages };
    }
    case 'RE': case 'SP': return explicit(b);
    default: return {};
  }
}

function decodeCat048(itemId, b, meta) {
  switch (itemId) {
    case '010': return sacSic(b);
    case '140': return time24(b);
    case '020': {
      const out = {
        typ: b[0] >> 5, sim: bit(b[0], 0x10), rdp: bit(b[0], 0x08),
        spi: bit(b[0], 0x04), rab: bit(b[0], 0x02), extensions: b.length - 1,
      };
      if (b.length > 1) {
        Object.assign(out, {
          tst: bit(b[1], 0x80), xpp: bit(b[1], 0x20), me: bit(b[1], 0x10),
          mi: bit(b[1], 0x08), foeFri: (b[1] >> 1) & 0x03,
        });
      }
      if (b.length > 2) out.extraExtensions = [...b.subarray(2)];
      return out;
    }
    case '040':
      return { rhoNm: u16(b, 0) / 256, thetaDeg: u16(b, 2) * (360 / 65536) };
    case '070': {
      const code = u16(b) & 0x0fff;
      return { v: bit(b[0], 0x80), g: bit(b[0], 0x40), mode3a: formatMode3A(code), code };
    }
    case '090': {
      const flightLevel = signExtend(u16(b) & 0x3fff, 14) / 4;
      return {
        v: bit(b[0], 0x80), g: bit(b[0], 0x40), flightLevel,
        altitudeFt: flightLevel * 100,
      };
    }
    case '130': return decodeCompound(b, meta, (name, sf) => {
      switch (name) {
        case 'srl': return ['ssrRunLength', sf[0]];
        case 'srr': return ['ssrReplies', sf[0]];
        case 'sam': return ['ssrAmplitudeDbm', i8(sf)];
        case 'prl': return ['psrRunLength', sf[0]];
        case 'pam': return ['psrAmplitudeDbm', i8(sf)];
        case 'rpd': return ['rangeDifferenceNm', i8(sf) / 256];
        case 'apd': return ['azimuthDifferenceDeg', i8(sf) * (360 / 16384)];
        default: return null;
      }
    });
    case '220': return address24(b);
    case '240': return identification(b);
    case '250': return modeSmb(b);
    case '161': return { trackNumber: u16(b) & 0x0fff };
    case '042': return { xNm: i16(b, 0) / 128, yNm: i16(b, 2) / 128 };
    case '200': {
      const speed = u16(b, 0) / 2 ** 14;
      return {
        groundSpeedNmPerSec: speed, groundSpeedKt: speed * 3600,
        headingDeg: u16(b, 2) * (360 / 65536),
      };
    }
    case '170': {
      const out = {
        cnf: bit(b[0], 0x80), rad: (b[0] >> 5) & 0x03, dou: bit(b[0], 0x10),
        mah: bit(b[0], 0x08), cdm: (b[0] >> 1) & 0x03, extensions: b.length - 1,
      };
      if (b.length > 1) {
        Object.assign(out, {
          tre: bit(b[1], 0x80), gho: bit(b[1], 0x40),
          sup: bit(b[1], 0x20), tcc: bit(b[1], 0x10),
        });
      }
      if (b.length > 2) out.extraExtensions = [...b.subarray(2)];
      return out;
    }
    case '210':
      return {
        sigmaXRaw: b[0], sigmaYRaw: b[1], sigmaVRaw: b[2], sigmaHRaw: b[3],
        sigmaXNm: b[0] / 128, sigmaYNm: b[1] / 128,
      };
    case '030':
      return { codes: [...b].map((x) => x >> 1), extensions: b.length - 1 };
    case '080': return { value: u16(b) };
    case '100':
      return {
        v: bit(b[0], 0x80), g: bit(b[0], 0x40),
        modeCCode: u16(b) & 0x0fff, modeCConfidence: u16(b, 2),
      };
    case '110': {
      const rawValue = signExtend(u16(b) & 0x3fff, 14);
      return { heightFt: rawValue * 25, rawValue };
    }
    case '120': return decodeCompound(b, meta, (name, sf) => {
      if (name === 'cal') {
        return ['calculated', {
          doubtful: bit(sf[0], 0x80),
          dopplerSpeedMps: signExtend(u16(sf) & 0x03ff, 10),
        }];
      }
      const entries = [];
      for (let i = 0; i < sf[0]; i++) {
        const o = 1 + i * 6;
        entries.push({
          dopplerSpeedMps: u16(sf, o), ambiguityRangeMps: u16(sf, o + 2),
          transmitterFrequencyMhz: u16(sf, o + 4),
        });
      }
      return ['rawDoppler', { entries }];
    });
    case '230':
      return {
        com: b[0] >> 5, stat: (b[0] >> 2) & 0x07, si: bit(b[0], 0x02),
        mssc: bit(b[1], 0x80), arc: bit(b[1], 0x40), aic: bit(b[1], 0x20),
        b1a: bit(b[1], 0x10), b1b: b[1] & 0x0f,
      };
    case '260': return acasRa(b);
    case '055': {
      const code = b[0] & 0x1f;
      return { v: bit(b[0], 0x80), g: bit(b[0], 0x40), mode1Code: code, mode1: code.toString(8).padStart(2, '0') };
    }
    case '050': {
      const code = u16(b) & 0x0fff;
      return { v: bit(b[0], 0x80), g: bit(b[0], 0x40), mode2: formatMode3A(code), code };
    }
    case '065': return { value: b[0] };
    case '060': return { value: u16(b) };
    case 'RE': case 'SP': return explicit(b);
    default: return {};
  }
}

// Walk a compound item's present subfields; fn(name, subfieldBytes) may
// return [key, value] to collect into the result object.
function decodeCompound(b, meta, fn) {
  const out = {};
  let offset = meta.subFspecLength;
  for (const index of meta.present) {
    const sf = meta.def.subfields[index];
    const size = sf.repetitiveSize ? 1 + b[offset] * sf.repetitiveSize : sf.size;
    const pair = fn(sf.name, b.subarray(offset, offset + size));
    if (pair) out[pair[0]] = pair[1];
    offset += size;
  }
  return out;
}

function decodeItem(category, itemId, bytes, meta) {
  const decoded = category === 21
    ? decodeCat021(itemId, bytes, meta)
    : decodeCat048(itemId, bytes, meta);
  decoded.raw = bytes.slice();
  return decoded;
}

// ---------- block / record parser ----------

function parseRecord(category, bytes, offset, end, diagnostics) {
  const uap = UAPS.get(category);
  const record = { category, offset, frns: [], items: {}, diagnostics: [] };
  const fail = (diagnostic) => {
    record.diagnostics.push(diagnostic);
    diagnostics.push(diagnostic);
    return { record, nextOffset: null }; // cannot resync within the block
  };

  // FSPEC
  const frns = [];
  let i = offset;
  for (;;) {
    if (i >= end) {
      return fail({
        code: 'truncated-fspec', category, offset,
        message: `CAT0${category} record FSPEC runs past end of data block`,
      });
    }
    const octet = bytes[i++];
    const base = frns.length === 0 && i - offset === 1 ? 0 : (i - offset - 1) * 7;
    for (let b = 0; b < 7; b++) {
      if (octet & (0x80 >> b)) frns.push(base + b + 1);
    }
    if ((octet & 0x01) === 0) break;
  }
  record.frns = frns;

  for (const frn of frns) {
    const itemId = uap[frn - 1];
    if (itemId === undefined) {
      return fail({
        code: 'unknown-frn', category, frn, offset: i,
        message: `FRN ${frn} is beyond the CAT0${category} standard UAP; ` +
          'item length unknown, record stopped',
      });
    }
    if (itemId === null) {
      return fail({
        code: 'spare-frn', category, frn, offset: i,
        message: `FRN ${frn} is spare in the CAT0${category} standard UAP; ` +
          'item length unknown, record stopped',
      });
    }
    const sized = itemLength(category, itemId, bytes, i, end);
    if (sized.diagnostic) {
      sized.diagnostic.frn = frn;
      return fail(sized.diagnostic);
    }
    const itemBytes = bytes.subarray(i, i + sized.length);
    const meta = {
      def: ITEM_DEFS.get(category).get(itemId),
      present: sized.present, subFspecLength: sized.subFspecLength,
    };
    record.items[itemId] = decodeItem(category, itemId, itemBytes, meta);
    i += sized.length;
  }
  return { record, nextOffset: i };
}

/**
 * Parse a stream of ASTERIX data blocks. Never throws on malformed wire
 * data: problems are reported as diagnostics and parsing stops only where
 * resynchronisation is impossible. Unknown categories are returned raw
 * (records cannot be split without that category's UAP).
 *
 * @returns {{ blocks: object[], diagnostics: object[] }}
 */
export function parseBlocks(input) {
  const bytes = toBytes(input);
  const blocks = [];
  const diagnostics = [];
  let offset = 0;

  while (offset < bytes.length) {
    const remaining = bytes.length - offset;
    if (remaining < 3) {
      diagnostics.push({
        code: 'trailing-bytes', offset,
        message: `${remaining} trailing byte(s) too short for a data block header`,
      });
      break;
    }
    const category = bytes[offset];
    const length = u16(bytes, offset + 1);
    if (length < 3) {
      diagnostics.push({
        code: 'invalid-length', category, offset,
        message: `data block length ${length} is smaller than the 3-octet header; cannot resynchronise`,
      });
      break;
    }
    const blockEnd = Math.min(offset + length, bytes.length);
    const block = {
      category, length, offset, records: [], diagnostics: [],
    };
    if (offset + length > bytes.length) {
      const d = {
        code: 'truncated-block', category, offset,
        message: `CAT0${category} block declares ${length} octets but only ${remaining} remain`,
      };
      block.diagnostics.push(d);
      diagnostics.push(d);
    }

    if (!UAPS.has(category)) {
      const d = {
        code: 'unknown-category', category, offset,
        message: `category ${category} has no UAP in this library; block returned raw`,
      };
      block.raw = bytes.slice(offset, blockEnd);
      block.diagnostics.push(d);
      diagnostics.push(d);
    } else {
      let i = offset + 3;
      while (i < blockEnd) {
        const { record, nextOffset } = parseRecord(category, bytes, i, blockEnd, diagnostics);
        block.records.push(record);
        block.diagnostics.push(...record.diagnostics);
        if (nextOffset === null) break;
        i = nextOffset;
      }
    }
    blocks.push(block);
    if (offset + length > bytes.length) break;
    offset += length;
  }
  return { blocks, diagnostics };
}

/** Parse the first data block in `input`, or null for empty input. */
export function parseBlock(input) {
  return parseBlocks(input).blocks[0] ?? null;
}

// ---------- GeoJSON ----------

function collectCat021Records(input, out = []) {
  if (!input || typeof input !== 'object') return out;
  if (Array.isArray(input)) {
    for (const entry of input) collectCat021Records(entry, out);
  } else if (Array.isArray(input.blocks)) {
    collectCat021Records(input.blocks, out);
  } else if (Array.isArray(input.records)) {
    if (input.category === 21) out.push(...input.records);
  } else if (input.items && (input.category === 21 || input.category === undefined)) {
    out.push(input);
  }
  return out;
}

/**
 * Export CAT021 records that carry a WGS-84 position (I021/130 or /131)
 * as a GeoJSON FeatureCollection of Points.
 */
export function toGeoJSON(input) {
  const features = [];
  for (const record of collectCat021Records(input)) {
    const items = record.items ?? {};
    const position = items['131'] ?? items['130'];
    if (!position) continue;
    const properties = {};
    const put = (key, value) => { if (value !== undefined) properties[key] = value; };
    put('address', items['080']?.address);
    put('callsign', items['170']?.identification || undefined);
    put('altitudeFt', items['140']?.geometricHeightFt ?? items['145']?.altitudeFt);
    put('speedKt', items['160']?.groundSpeedKt ?? items['150']?.knots ?? items['151']?.trueAirspeedKt);
    put('headingDeg', items['160']?.trackAngleDeg ?? items['152']?.magneticHeadingDeg);
    put('trackNumber', items['161']?.trackNumber);
    put('sac', items['010']?.sac);
    put('sic', items['010']?.sic);
    put('timeSeconds', items['077']?.seconds ?? items['071']?.seconds);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [position.longitude, position.latitude] },
      properties,
    });
  }
  return { type: 'FeatureCollection', features };
}

// ---------- encoder ----------
// Input records use the same item shapes the parser produces:
//   encodeBlock(21, [{ items: { '010': { sac: 7, sic: 1 }, ... } }])
// A bare items object ({ '010': {...} }) is also accepted per record.
// An item given as { raw: Uint8Array } alone is emitted verbatim, which is
// how I021/110 (length-skipped on parse) round-trips.

const flag = (v) => (v ? 1 : 0);

function extendedBytes(octets, extraExtensions = []) {
  const all = [...octets, ...extraExtensions];
  return Uint8Array.from(all.map((octet, i) => (octet & 0xfe) | (i < all.length - 1 ? 1 : 0)));
}

function compoundBytes(category, itemId, presentBytes) {
  // presentBytes: Map<subfieldName, Uint8Array>
  const def = ITEM_DEFS.get(category).get(itemId);
  const indices = [...presentBytes.keys()].map((name) => {
    const index = def.subfields.findIndex((sf) => sf.name === name);
    if (index < 0) throw new RangeError(`unknown I0${category}/${itemId} subfield: ${name}`);
    return index;
  });
  const octetCount = Math.max(1, Math.ceil((Math.max(-1, ...indices) + 1) / 7));
  const subFspec = new Uint8Array(octetCount);
  for (const index of indices) {
    subFspec[Math.floor(index / 7)] |= 0x80 >> (index % 7);
  }
  for (let i = 0; i < octetCount - 1; i++) subFspec[i] |= 0x01;
  const parts = [subFspec];
  for (const index of indices.sort((a, b) => a - b)) {
    parts.push(presentBytes.get(def.subfields[index].name));
  }
  return concat(parts);
}

function encodeModeSmb(value) {
  const entries = value.entries ?? [];
  checkRange('Mode S MB entry count', entries.length, 0, 255);
  const parts = [Uint8Array.of(entries.length)];
  for (const entry of entries) {
    if (entry.hex && !entry.data) { parts.push(Uint8Array.from(entry.hex.match(/../g).map((h) => parseInt(h, 16)))); continue; }
    const data = toBytes(entry.data ?? new Uint8Array(7));
    if (data.length !== 7) throw new RangeError('Mode S MB entry data must be 7 octets');
    const bds = entry.bdsValue ?? (entry.bds ? parseInt(entry.bds, 16) : 0);
    parts.push(concat([data, Uint8Array.of(encU('BDS code', bds, 8))]));
  }
  return concat(parts);
}

function encodeAcasRa(v) {
  let value = 0n;
  const put = (field, shift, bits) => {
    value |= BigInt(encU('ACAS RA field', field ?? 0, bits)) << BigInt(shift);
  };
  put(v.typ, 51, 5); put(v.styp, 48, 3); put(v.ara, 34, 14); put(v.rac, 30, 4);
  put(v.rat, 29, 1); put(v.mte, 28, 1); put(v.tti, 26, 2); put(v.tid, 0, 26);
  const out = new Uint8Array(7);
  for (let i = 6; i >= 0; i--) { out[i] = Number(value & 0xffn); value >>= 8n; }
  return out;
}

const encodeAddress = (v) => {
  const value = v.addressValue ?? (v.address ? parseInt(v.address, 16) : 0);
  return bytesOf(encU('target address', value, 24), 3);
};
const encodeTime24 = (v) => bytesOf(encU('time', (v.seconds ?? 0) * 128, 24), 3);
const encodeExplicit = (v) => {
  const data = toBytes(v.data ?? []);
  if (data.length + 1 > 255) throw new RangeError('explicit RE/SP field exceeds 255 octets');
  return concat([Uint8Array.of(data.length + 1), data]);
};
const hasAny = (v, keys) => keys.some((k) => v[k] !== undefined);

function encodeCat021Item(itemId, v) {
  switch (itemId) {
    case '010': return Uint8Array.of(encU('sac', v.sac ?? 0, 8), encU('sic', v.sic ?? 0, 8));
    case '040': {
      const octets = [(encU('atp', v.atp ?? 0, 3) << 5) | (encU('arc', v.arc ?? 0, 2) << 3)
        | (flag(v.rc) << 2) | (flag(v.rab) << 1)];
      const ext = Math.max(v.extensions ?? 0,
        hasAny(v, ['llc', 'ipc', 'nogo', 'cpr', 'ldpj', 'rcf']) ? 2
          : hasAny(v, ['dcr', 'gbs', 'sim', 'tst', 'saa', 'cl']) ? 1 : 0);
      if (ext >= 1) {
        octets.push((flag(v.dcr) << 7) | (flag(v.gbs) << 6) | (flag(v.sim) << 5)
          | (flag(v.tst) << 4) | (flag(v.saa) << 3) | (encU('cl', v.cl ?? 0, 2) << 1));
      }
      if (ext >= 2) {
        octets.push((flag(v.llc) << 6) | (flag(v.ipc) << 5) | (flag(v.nogo) << 4)
          | (flag(v.cpr) << 3) | (flag(v.ldpj) << 2) | (flag(v.rcf) << 1));
      }
      return extendedBytes(octets, v.extraExtensions);
    }
    case '161': return bytesOf(encU('trackNumber', v.trackNumber ?? 0, 12), 2);
    case '015': return Uint8Array.of(encU('serviceId', v.serviceId ?? 0, 8));
    case '071': case '072': case '073': case '075': case '077': return encodeTime24(v);
    case '130': return concat([
      bytesOf(encI('latitude', (v.latitude ?? 0) / (180 / 2 ** 23), 24), 3),
      bytesOf(encI('longitude', (v.longitude ?? 0) / (180 / 2 ** 23), 24), 3),
    ]);
    case '131': return concat([
      bytesOf(encI('latitude', (v.latitude ?? 0) / (180 / 2 ** 30), 32), 4),
      bytesOf(encI('longitude', (v.longitude ?? 0) / (180 / 2 ** 30), 32), 4),
    ]);
    case '150': {
      const im = v.im ?? (v.type === 'mach' || v.mach !== undefined ? 1 : 0);
      const raw = im
        ? encU('mach', (v.mach ?? v.value ?? 0) / 0.001, 15)
        : encU('ias', (v.nmPerSecond ?? (v.knots !== undefined ? v.knots / 3600 : v.value ?? 0)) * 2 ** 14, 15);
      return bytesOf((im << 15) | raw, 2);
    }
    case '151':
      return bytesOf((flag(v.rangeExceeded) << 15) | encU('trueAirspeedKt', v.trueAirspeedKt ?? 0, 15), 2);
    case '080': return encodeAddress(v);
    case '074': case '076':
      return bytesOf(((encU('fsi', v.fsi ?? 0, 2) << 30)
        | encU('fraction', v.rawFraction ?? (v.fractionSeconds ?? 0) * 2 ** 30, 30)) >>> 0, 4);
    case '140': return bytesOf(encI('geometricHeightFt', (v.geometricHeightFt ?? 0) / 6.25, 16), 2);
    case '090': {
      const octets = [(encU('nucrNacv', v.nucrNacv ?? 0, 3) << 5)
        | (encU('nucpNic', v.nucpNic ?? 0, 4) << 1)];
      const ext = Math.max(v.extensions ?? 0,
        hasAny(v, ['pic', 'picSource']) ? 3
          : hasAny(v, ['silSupplement', 'sda', 'gva']) ? 2
            : hasAny(v, ['nicBaro', 'sil', 'nacp']) ? 1 : 0);
      if (ext >= 1) {
        octets.push((encU('nicBaro', v.nicBaro ?? 0, 1) << 7)
          | (encU('sil', v.sil ?? 0, 2) << 5) | (encU('nacp', v.nacp ?? 0, 4) << 1));
      }
      if (ext >= 2) {
        octets.push((encU('silSupplement', v.silSupplement ?? 0, 1) << 5)
          | (encU('sda', v.sda ?? 0, 2) << 3) | (encU('gva', v.gva ?? 0, 2) << 1));
      }
      if (ext >= 3) {
        octets.push((encU('pic', v.pic ?? 0, 4) << 4) | (encU('picSource', v.picSource ?? 0, 1) << 3));
      }
      return extendedBytes(octets, v.extraExtensions);
    }
    case '210':
      return Uint8Array.of((flag(v.vns) << 6) | (encU('versionNumber', v.versionNumber ?? 0, 3) << 3)
        | encU('linkTechnologyType', v.linkTechnologyType ?? 0, 3));
    case '070': return bytesOf(encU('mode3a code', v.code ?? parseMode3A(v.mode3a ?? '0000'), 12), 2);
    case '230': return bytesOf(encI('rollAngleDeg', (v.rollAngleDeg ?? 0) / 0.01, 16), 2);
    case '145': return bytesOf(encI('flightLevel', (v.flightLevel ?? (v.altitudeFt ?? 0) / 100) * 4, 16), 2);
    case '152':
      return bytesOf(encU('magneticHeadingDeg', ((v.magneticHeadingDeg ?? 0) % 360) / (360 / 65536), 16), 2);
    case '200':
      return Uint8Array.of((flag(v.icf) << 7) | (flag(v.lnav) << 6)
        | (flag(v.militaryEmergency) << 5)
        | (encU('priorityStatus', v.priorityStatus ?? 0, 3) << 2)
        | encU('surveillanceStatus', v.surveillanceStatus ?? 0, 2));
    case '155': case '157':
      return bytesOf((flag(v.rangeExceeded) << 15)
        | encI('verticalRateFtMin', (v.verticalRateFtMin ?? 0) / 6.25, 15), 2);
    case '160': {
      const speed = v.groundSpeedNmPerSec ?? (v.groundSpeedKt ?? 0) / 3600;
      return concat([
        bytesOf((flag(v.rangeExceeded) << 15) | encU('groundSpeed', speed * 2 ** 14, 15), 2),
        bytesOf(encU('trackAngleDeg', ((v.trackAngleDeg ?? 0) % 360) / (360 / 65536), 16), 2),
      ]);
    }
    case '165':
      return bytesOf(encI('trackAngleRateDegPerSec', (v.trackAngleRateDegPerSec ?? 0) * 32, 10), 2);
    case '170': return encodeIA5(v.identificationRaw ?? v.identification ?? '');
    case '020': return Uint8Array.of(encU('emitterCategory', v.emitterCategory ?? 0, 8));
    case '220': {
      const present = new Map();
      if (v.windSpeedKt !== undefined) present.set('ws', bytesOf(encU('windSpeedKt', v.windSpeedKt, 16), 2));
      if (v.windDirectionDeg !== undefined) present.set('wd', bytesOf(encU('windDirectionDeg', v.windDirectionDeg, 16), 2));
      if (v.temperatureC !== undefined) present.set('tmp', bytesOf(encI('temperatureC', v.temperatureC / 0.25, 16), 2));
      if (v.turbulence !== undefined) present.set('trb', Uint8Array.of(encU('turbulence', v.turbulence, 8)));
      return compoundBytes(21, '220', present);
    }
    case '146':
      return bytesOf((flag(v.sas) << 15) | (encU('source', v.source ?? 0, 2) << 13)
        | encI('selectedAltitudeFt', (v.selectedAltitudeFt ?? 0) / 25, 13), 2);
    case '148':
      return bytesOf((flag(v.mv) << 15) | (flag(v.ah) << 14) | (flag(v.am) << 13)
        | encI('selectedAltitudeFt', (v.selectedAltitudeFt ?? 0) / 25, 13), 2);
    case '110':
      if (v.raw) return toBytes(v.raw).slice();
      throw new TypeError('I021/110 encoding requires raw bytes (it is length-skipped on parse)');
    case '016': return Uint8Array.of(encU('reportPeriodSeconds', (v.reportPeriodSeconds ?? 0) / 0.5, 8));
    case '008':
      return Uint8Array.of((flag(v.ra) << 7) | (encU('tc', v.tc ?? 0, 2) << 5)
        | (flag(v.ts) << 4) | (flag(v.arv) << 3) | (flag(v.cdtia) << 2)
        | (flag(v.notTcas) << 1) | flag(v.spareBit ?? v.sa));
    case '271': {
      const octets = [(flag(v.poa) << 5) | (flag(v.cdtis) << 4) | (flag(v.b2low) << 3)
        | (flag(v.ras) << 2) | (flag(v.ident) << 1)];
      const ext = Math.max(v.extensions ?? 0, v.lengthWidth !== undefined ? 1 : 0);
      if (ext > 1 || (v.extraExtensions?.length ?? 0) > 0) {
        throw new RangeError('I021/271 has at most one extension octet');
      }
      if (ext >= 1) octets.push(encU('lengthWidth', v.lengthWidth ?? 0, 4) << 4);
      return extendedBytes(octets);
    }
    case '132': return Uint8Array.of(encI('messageAmplitudeDbm', v.messageAmplitudeDbm ?? 0, 8));
    case '250': return encodeModeSmb(v);
    case '260': return encodeAcasRa(v);
    case '400': return Uint8Array.of(encU('receiverId', v.receiverId ?? 0, 8));
    case '295': {
      const present = new Map();
      for (const [name, seconds] of Object.entries(v.ages ?? {})) {
        present.set(name, Uint8Array.of(encU(`data age ${name}`, seconds * 10, 8)));
      }
      return compoundBytes(21, '295', present);
    }
    case 'RE': case 'SP': return encodeExplicit(v);
    default: throw new RangeError(`unknown CAT021 item: ${itemId}`);
  }
}

function encodeCat048Item(itemId, v) {
  switch (itemId) {
    case '010': return Uint8Array.of(encU('sac', v.sac ?? 0, 8), encU('sic', v.sic ?? 0, 8));
    case '140': return encodeTime24(v);
    case '020': {
      const octets = [(encU('typ', v.typ ?? 0, 3) << 5) | (flag(v.sim) << 4)
        | (flag(v.rdp) << 3) | (flag(v.spi) << 2) | (flag(v.rab) << 1)];
      const ext = Math.max(v.extensions ?? 0,
        hasAny(v, ['tst', 'xpp', 'me', 'mi', 'foeFri']) ? 1 : 0);
      if (ext >= 1) {
        octets.push((flag(v.tst) << 7) | (flag(v.xpp) << 5) | (flag(v.me) << 4)
          | (flag(v.mi) << 3) | (encU('foeFri', v.foeFri ?? 0, 2) << 1));
      }
      return extendedBytes(octets, v.extraExtensions);
    }
    case '040': return concat([
      bytesOf(encU('rhoNm', (v.rhoNm ?? 0) * 256, 16), 2),
      bytesOf(encU('thetaDeg', ((v.thetaDeg ?? 0) % 360) / (360 / 65536), 16), 2),
    ]);
    case '070':
      return bytesOf((flag(v.v) << 15) | (flag(v.g) << 14)
        | encU('mode3a code', v.code ?? parseMode3A(v.mode3a ?? '0000'), 12), 2);
    case '090':
      return bytesOf((flag(v.v) << 15) | (flag(v.g) << 14)
        | encI('flightLevel', (v.flightLevel ?? (v.altitudeFt ?? 0) / 100) * 4, 14), 2);
    case '130': {
      const present = new Map();
      const put = (name, value, bytes) => { if (value !== undefined) present.set(name, bytes); };
      put('srl', v.ssrRunLength, Uint8Array.of(encU('ssrRunLength', v.ssrRunLength ?? 0, 8)));
      put('srr', v.ssrReplies, Uint8Array.of(encU('ssrReplies', v.ssrReplies ?? 0, 8)));
      put('sam', v.ssrAmplitudeDbm, Uint8Array.of(encI('ssrAmplitudeDbm', v.ssrAmplitudeDbm ?? 0, 8)));
      put('prl', v.psrRunLength, Uint8Array.of(encU('psrRunLength', v.psrRunLength ?? 0, 8)));
      put('pam', v.psrAmplitudeDbm, Uint8Array.of(encI('psrAmplitudeDbm', v.psrAmplitudeDbm ?? 0, 8)));
      put('rpd', v.rangeDifferenceNm, Uint8Array.of(encI('rangeDifferenceNm', (v.rangeDifferenceNm ?? 0) * 256, 8)));
      put('apd', v.azimuthDifferenceDeg, Uint8Array.of(encI('azimuthDifferenceDeg', (v.azimuthDifferenceDeg ?? 0) / (360 / 16384), 8)));
      return compoundBytes(48, '130', present);
    }
    case '220': return encodeAddress(v);
    case '240': return encodeIA5(v.identificationRaw ?? v.identification ?? '');
    case '250': return encodeModeSmb(v);
    case '161': return bytesOf(encU('trackNumber', v.trackNumber ?? 0, 12), 2);
    case '042': return concat([
      bytesOf(encI('xNm', (v.xNm ?? 0) * 128, 16), 2),
      bytesOf(encI('yNm', (v.yNm ?? 0) * 128, 16), 2),
    ]);
    case '200': {
      const speed = v.groundSpeedNmPerSec ?? (v.groundSpeedKt ?? 0) / 3600;
      return concat([
        bytesOf(encU('groundSpeed', speed * 2 ** 14, 16), 2),
        bytesOf(encU('headingDeg', ((v.headingDeg ?? 0) % 360) / (360 / 65536), 16), 2),
      ]);
    }
    case '170': {
      const octets = [(flag(v.cnf) << 7) | (encU('rad', v.rad ?? 0, 2) << 5)
        | (flag(v.dou) << 4) | (flag(v.mah) << 3) | (encU('cdm', v.cdm ?? 0, 2) << 1)];
      const ext = Math.max(v.extensions ?? 0,
        hasAny(v, ['tre', 'gho', 'sup', 'tcc']) ? 1 : 0);
      if (ext >= 1) {
        octets.push((flag(v.tre) << 7) | (flag(v.gho) << 6)
          | (flag(v.sup) << 5) | (flag(v.tcc) << 4));
      }
      return extendedBytes(octets, v.extraExtensions);
    }
    case '210':
      return Uint8Array.of(
        encU('sigmaXRaw', v.sigmaXRaw ?? (v.sigmaXNm ?? 0) * 128, 8),
        encU('sigmaYRaw', v.sigmaYRaw ?? (v.sigmaYNm ?? 0) * 128, 8),
        encU('sigmaVRaw', v.sigmaVRaw ?? 0, 8),
        encU('sigmaHRaw', v.sigmaHRaw ?? 0, 8),
      );
    case '030': {
      const codes = v.codes ?? [];
      if (codes.length === 0) throw new RangeError('I048/030 needs at least one code');
      return extendedBytes(codes.map((c) => encU('warning/error code', c, 7) << 1));
    }
    case '080': return bytesOf(encU('value', v.value ?? 0, 16), 2);
    case '100':
      return concat([
        bytesOf((flag(v.v) << 15) | (flag(v.g) << 14) | encU('modeCCode', v.modeCCode ?? 0, 12), 2),
        bytesOf(encU('modeCConfidence', v.modeCConfidence ?? 0, 16), 2),
      ]);
    case '110':
      return bytesOf(encI('heightFt', v.rawValue ?? (v.heightFt ?? 0) / 25, 14), 2);
    case '120': {
      const present = new Map();
      if (v.calculated) {
        present.set('cal', bytesOf((flag(v.calculated.doubtful) << 15)
          | encI('dopplerSpeedMps', v.calculated.dopplerSpeedMps ?? 0, 10), 2));
      }
      if (v.rawDoppler) {
        const entries = v.rawDoppler.entries ?? [];
        const parts = [Uint8Array.of(encU('raw doppler count', entries.length, 8))];
        for (const e of entries) {
          parts.push(concat([
            bytesOf(encU('dopplerSpeedMps', e.dopplerSpeedMps ?? 0, 16), 2),
            bytesOf(encU('ambiguityRangeMps', e.ambiguityRangeMps ?? 0, 16), 2),
            bytesOf(encU('transmitterFrequencyMhz', e.transmitterFrequencyMhz ?? 0, 16), 2),
          ]));
        }
        present.set('rds', concat(parts));
      }
      return compoundBytes(48, '120', present);
    }
    case '230':
      return Uint8Array.of(
        (encU('com', v.com ?? 0, 3) << 5) | (encU('stat', v.stat ?? 0, 3) << 2) | (flag(v.si) << 1),
        (flag(v.mssc) << 7) | (flag(v.arc) << 6) | (flag(v.aic) << 5)
          | (flag(v.b1a) << 4) | encU('b1b', v.b1b ?? 0, 4),
      );
    case '260': return encodeAcasRa(v);
    case '055':
      return Uint8Array.of((flag(v.v) << 7) | (flag(v.g) << 6)
        | encU('mode1Code', v.mode1Code ?? parseInt(v.mode1 ?? '0', 8), 5));
    case '050':
      return bytesOf((flag(v.v) << 15) | (flag(v.g) << 14)
        | encU('mode2 code', v.code ?? parseMode3A(v.mode2 ?? '0000'), 12), 2);
    case '065': return Uint8Array.of(encU('value', v.value ?? 0, 8));
    case '060': return bytesOf(encU('value', v.value ?? 0, 16), 2);
    case 'RE': case 'SP': return encodeExplicit(v);
    default: throw new RangeError(`unknown CAT048 item: ${itemId}`);
  }
}

function encodeItem(category, itemId, value) {
  if (!value || typeof value !== 'object') {
    throw new TypeError(`I0${category}/${itemId} value must be an object`);
  }
  const keys = Object.keys(value);
  if (value.raw && keys.every((k) => k === 'raw')) return toBytes(value.raw).slice();
  return category === 21 ? encodeCat021Item(itemId, value) : encodeCat048Item(itemId, value);
}

/** Encode one record (FSPEC + items) for category 21 or 48. */
export function encodeRecord(category, record) {
  const uap = UAPS.get(category);
  if (!uap) throw new RangeError(`unsupported category for encoding: ${category}`);
  const items = record?.items ?? record ?? {};
  const present = Object.keys(items)
    .map((itemId) => {
      const index = uap.indexOf(itemId);
      if (index < 0) throw new RangeError(`item ${itemId} is not in the CAT0${category} UAP`);
      return { itemId, frn: index + 1 };
    })
    .sort((a, b) => a.frn - b.frn);

  const fspecLength = Math.max(1, Math.ceil((present.at(-1)?.frn ?? 1) / 7));
  const fspec = new Uint8Array(fspecLength);
  for (const { frn } of present) {
    fspec[Math.floor((frn - 1) / 7)] |= 0x80 >> ((frn - 1) % 7);
  }
  for (let i = 0; i < fspecLength - 1; i++) fspec[i] |= 0x01;

  return concat([fspec, ...present.map(({ itemId }) => encodeItem(category, itemId, items[itemId]))]);
}

/** Encode a whole data block (header + records) for category 21 or 48. */
export function encodeBlock(category, records) {
  if (!UAPS.has(category)) throw new RangeError(`unsupported category for encoding: ${category}`);
  const body = concat(records.map((record) => encodeRecord(category, record)));
  const length = body.length + 3;
  if (length > 65535) throw new RangeError(`data block too large: ${length} octets`);
  return concat([Uint8Array.of(category, length >> 8, length & 0xff), body]);
}

export const encodeCat021Block = (records) => encodeBlock(21, records);
export const encodeCat048Block = (records) => encodeBlock(48, records);

/** Encode several blocks: [{ category, records }, ...] -> one byte stream. */
export function encodeBlocks(blocks) {
  return concat(blocks.map(({ category, records }) => encodeBlock(category, records)));
}
