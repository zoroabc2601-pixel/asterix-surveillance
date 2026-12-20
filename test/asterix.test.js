import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBlocks, parseBlock, encodeBlock, encodeBlocks, toGeoJSON,
  formatMode3A, parseMode3A, decodeIA5, encodeIA5,
} from '../src/index.js';

// ---- Independent test-side encoder -------------------------------------
// Fixtures below are built by hand from the ASTERIX layouts (FSPEC bit
// positions, item scales), not by calling the library encoder, so decode
// assertions check the library against separately computed bytes.

function fspec(frns) {
  const octets = new Array(Math.max(1, Math.ceil(Math.max(...frns) / 7))).fill(0);
  for (const frn of frns) octets[Math.floor((frn - 1) / 7)] |= 0x80 >> ((frn - 1) % 7);
  for (let i = 0; i < octets.length - 1; i++) octets[i] |= 0x01;
  return octets;
}
const u16 = (v) => [(v >> 8) & 0xff, v & 0xff];
const i16 = (v) => u16(v & 0xffff);
const u24 = (v) => [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
const i24 = (v) => u24(v & 0xffffff);
const u32 = (v) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
const block = (category, ...records) => {
  const body = records.flat();
  return Uint8Array.from([category, ...u16(body.length + 3), ...body]);
};
function ia5(text) {
  const codes = [...text.padEnd(8, ' ')].map((ch) => (
    ch === ' ' ? 32 : ch >= '0' && ch <= '9' ? ch.charCodeAt(0) : ch.charCodeAt(0) - 64
  ));
  let value = 0n;
  for (const c of codes) value = (value << 6n) | BigInt(c);
  return Array.from({ length: 6 }, (_, i) => Number((value >> BigInt((5 - i) * 8)) & 0xffn));
}
const close = (actual, expected, eps = 1e-6) => assert.ok(
  Math.abs(actual - expected) <= eps, `${actual} !~= ${expected}`,
);

// CAT021 FRNs: 010=1 040=2 130=6 150=9 080=11 140=16 090=17 070=19
//              145=21 152=22 077=28 170=29
function cat021CoreRecord() {
  const latRaw = Math.round(51.5 / (180 / 2 ** 23));
  const lonRaw = Math.round(-0.12 / (180 / 2 ** 23));
  const iasRaw = Math.round((250 / 3600) * 2 ** 14); // 250 kt IAS
  const items = [
    [1, [7, 42]], // SAC/SIC
    [2, [0x05, 0x42]], // 040: RC set + FX; ext: GBS set, CL=1
    [6, [...i24(latRaw), ...i24(lonRaw)]], // 130
    [9, u16(iasRaw)], // 150 IAS (IM=0)
    [11, [0x40, 0x6b, 0x90]], // 080 address 406B90
    [16, i16(5600)], // 140: 5600 * 6.25 = 35000 ft
    [17, [((2 << 5) | (9 << 1) | 1), ((1 << 7) | (3 << 5) | (10 << 1))]], // 090 ext
    [19, [0x0e, 0x00]], // 070 Mode 3/A 7000 octal
    [21, i16(1400)], // 145: 1400/4 = FL350
    [22, u16(16384)], // 152: 90 degrees
    [28, u24(3600.5 * 128)], // 077 time
    [29, ia5('BAW123')], // 170
  ];
  items.sort((a, b) => a[0] - b[0]);
  return [...fspec(items.map(([frn]) => frn)), ...items.flatMap(([, b]) => b)];
}

// CAT048 FRNs: 010=1 140=2 020=3 040=4 070=5 090=6 220=8 240=9
//              161=11 042=12 200=13
function cat048CoreRecord() {
  const items = [
    [1, [12, 3]],
    [2, u24(43200 * 128)], // 140 noon
    [3, [5 << 5]], // 020 TYP=5 single Mode S roll-call
    [4, [...u16(50 * 256), ...u16(16384)]], // 040 rho 50 NM, theta 90 deg
    [5, [0xce, 0x00]], // 070 V+G, Mode 3/A 7000
    [6, i16(1400)], // 090 FL350
    [8, [0x3c, 0x64, 0x4b]], // 220 address 3C644B
    [9, ia5('DLH2A')], // 240
    [11, u16(123)], // 161 track number
    [12, [...i16(1344), ...i16(-416)]], // 042 x=10.5 NM, y=-3.25 NM
    [13, [...u16(2048), ...u16(32768)]], // 200 450 kt, heading 180
  ];
  items.sort((a, b) => a[0] - b[0]);
  return [...fspec(items.map(([frn]) => frn)), ...items.flatMap(([, b]) => b)];
}

test('CAT021 core record decodes with correct scales', () => {
  const { blocks, diagnostics } = parseBlocks(block(21, cat021CoreRecord()));
  assert.deepEqual(diagnostics, []);
  const r = blocks[0].records[0];
  assert.deepEqual(r.items['010'], { sac: 7, sic: 42, raw: Uint8Array.of(7, 42) });
  assert.equal(r.items['040'].rc, true);
  assert.equal(r.items['040'].gbs, true);
  assert.equal(r.items['040'].cl, 1);
  assert.equal(r.items['040'].extensions, 1);
  close(r.items['130'].latitude, 51.5, 180 / 2 ** 23);
  close(r.items['130'].longitude, -0.12, 180 / 2 ** 23);
  close(r.items['150'].knots, 250, 0.25);
  assert.equal(r.items['150'].type, 'ias');
  assert.equal(r.items['080'].address, '406B90');
  assert.equal(r.items['140'].geometricHeightFt, 35000);
  assert.equal(r.items['090'].nucrNacv, 2);
  assert.equal(r.items['090'].nucpNic, 9);
  assert.equal(r.items['090'].nicBaro, 1);
  assert.equal(r.items['090'].sil, 3);
  assert.equal(r.items['090'].nacp, 10);
  assert.equal(r.items['070'].mode3a, '7000');
  assert.equal(r.items['145'].flightLevel, 350);
  assert.equal(r.items['145'].altitudeFt, 35000);
  assert.equal(r.items['152'].magneticHeadingDeg, 90);
  assert.equal(r.items['077'].seconds, 3600.5);
  assert.equal(r.items['170'].identification, 'BAW123');
  assert.equal(r.items['170'].identificationRaw, 'BAW123  ');
});

test('CAT048 core record decodes with correct scales', () => {
  const { blocks, diagnostics } = parseBlocks(block(48, cat048CoreRecord()));
  assert.deepEqual(diagnostics, []);
  const r = blocks[0].records[0];
  assert.equal(r.items['010'].sac, 12);
  assert.equal(r.items['140'].seconds, 43200);
  assert.equal(r.items['020'].typ, 5);
  assert.equal(r.items['040'].rhoNm, 50);
  assert.equal(r.items['040'].thetaDeg, 90);
  assert.equal(r.items['070'].v, true);
  assert.equal(r.items['070'].g, true);
  assert.equal(r.items['070'].mode3a, '7000');
  assert.equal(r.items['090'].flightLevel, 350);
  assert.equal(r.items['220'].address, '3C644B');
  assert.equal(r.items['240'].identification, 'DLH2A');
  assert.equal(r.items['161'].trackNumber, 123);
  assert.equal(r.items['042'].xNm, 10.5);
  assert.equal(r.items['042'].yNm, -3.25);
  assert.equal(r.items['200'].groundSpeedKt, 450);
  assert.equal(r.items['200'].headingDeg, 180);
});

test('multiple records per block and multiple blocks per stream', () => {
  const stream = Uint8Array.from([
    ...block(21, cat021CoreRecord(), cat021CoreRecord()),
    ...block(48, cat048CoreRecord()),
  ]);
  const { blocks, diagnostics } = parseBlocks(stream);
  assert.deepEqual(diagnostics, []);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].records.length, 2);
  assert.equal(blocks[1].category, 48);
  assert.equal(blocks[1].records[0].items['240'].identification, 'DLH2A');
});

test('unknown category is returned raw with a diagnostic', () => {
  const { blocks, diagnostics } = parseBlocks(block(62, [0x80, 1, 2]));
  assert.equal(blocks[0].category, 62);
  assert.deepEqual(blocks[0].records, []);
  assert.deepEqual([...blocks[0].raw], [62, 0, 6, 0x80, 1, 2]);
  assert.equal(diagnostics[0].code, 'unknown-category');
});

test('truncated block, invalid length, and trailing bytes are diagnostics', () => {
  const good = block(21, cat021CoreRecord());
  const truncated = parseBlocks(good.subarray(0, good.length - 4));
  assert.equal(truncated.diagnostics[0].code, 'truncated-block');

  const invalid = parseBlocks(Uint8Array.of(21, 0, 2, 0x80));
  assert.equal(invalid.diagnostics[0].code, 'invalid-length');
  assert.equal(invalid.blocks.length, 0);

  const trailing = parseBlocks(Uint8Array.from([...good, 0x15]));
  assert.equal(trailing.blocks.length, 1);
  assert.equal(trailing.diagnostics.at(-1).code, 'trailing-bytes');

  assert.deepEqual(parseBlocks(new Uint8Array(0)), { blocks: [], diagnostics: [] });
  assert.equal(parseBlock(new Uint8Array(0)), null);
});

test('truncated record item stops the record with a diagnostic', () => {
  // FSPEC claims FRN 6 (I021/130, 6 octets) but only 3 octets follow.
  const bytes = block(21, [...fspec([6]), 1, 2, 3]);
  const { blocks, diagnostics } = parseBlocks(bytes);
  assert.equal(diagnostics[0].code, 'truncated-item');
  assert.equal(diagnostics[0].item, '130');
  assert.deepEqual(blocks[0].records[0].items, {});
});

test('FSPEC extension across octets reaches high FRNs', () => {
  // Only I021/170 (FRN 29): FSPEC needs 5 octets.
  const record = [...fspec([29]), ...ia5('KLM1023')];
  assert.equal(fspec([29]).length, 5);
  const { blocks, diagnostics } = parseBlocks(block(21, record));
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(blocks[0].records[0].frns, [29]);
  assert.equal(blocks[0].records[0].items['170'].identification, 'KLM1023');
});

test('repetitive I021/250 Mode S MB data', () => {
  const entry = [0x20, 0, 0, 0, 0, 0, 0, 0x20]; // 7 data octets + BDS 20
  const record = [...fspec([1, 39]), 7, 42, 2, ...entry, ...entry];
  const { blocks, diagnostics } = parseBlocks(block(21, record));
  assert.deepEqual(diagnostics, []);
  const mb = blocks[0].records[0].items['250'];
  assert.equal(mb.entries.length, 2);
  assert.equal(mb.entries[0].bds, '20');
  assert.equal(mb.entries[0].hex, '2000000000000020');
});

test('compound I021/295 data ages with multi-octet sub-FSPEC', () => {
  // Subfields: aos(1), gh(7), scc(23) -> sub-FSPEC spans 4 octets.
  const subFspec = [0x80 | 0x02 | 1, 1, 1, 0x40]; // aos+gh, -, -, scc
  const record = [...fspec([42]), ...subFspec, 5, 12, 255];
  const { blocks, diagnostics } = parseBlocks(block(21, record));
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(blocks[0].records[0].items['295'].ages, { aos: 0.5, gh: 1.2, scc: 25.5 });
});

test('compound I048/130 radar plot characteristics', () => {
  // Subfields srl, sam, rpd present: bits 8, 6, 2.
  const record = [...fspec([7]), 0b10100100, 20, (-70) & 0xff, 64];
  const { blocks, diagnostics } = parseBlocks(block(48, record));
  assert.deepEqual(diagnostics, []);
  const plot = blocks[0].records[0].items['130'];
  assert.equal(plot.ssrRunLength, 20);
  assert.equal(plot.ssrAmplitudeDbm, -70);
  assert.equal(plot.rangeDifferenceNm, 0.25);
});

test('explicit RE/SP fields keep raw payload', () => {
  // CAT021 RE=FRN48, SP=FRN49.
  const record = [...fspec([48, 49]), 4, 0xaa, 0xbb, 0xcc, 2, 0x01];
  const { blocks, diagnostics } = parseBlocks(block(21, record));
  assert.deepEqual(diagnostics, []);
  assert.deepEqual([...blocks[0].records[0].items.RE.data], [0xaa, 0xbb, 0xcc]);
  assert.deepEqual([...blocks[0].records[0].items.SP.data], [0x01]);

  const bad = parseBlocks(block(21, [...fspec([48]), 0]));
  assert.equal(bad.diagnostics[0].code, 'invalid-explicit-length');
});

test('spare and unknown FRNs produce diagnostics and stop the record', () => {
  const spare = parseBlocks(block(21, [...fspec([1, 43]), 7, 42]));
  assert.equal(spare.diagnostics[0].code, 'spare-frn');
  assert.equal(spare.diagnostics[0].frn, 43);
  assert.equal(spare.blocks[0].records[0].items['010'].sac, 7);

  const unknown = parseBlocks(block(48, [...fspec([40]), 0]));
  assert.equal(unknown.diagnostics[0].code, 'unknown-frn');
  assert.equal(unknown.diagnostics[0].frn, 40);
});

test('unknown compound subfield cannot be skipped safely', () => {
  // I021/220 has 4 subfields; subfield 5 bit set.
  const record = [...fspec([31]), 0b00001000, 0];
  const { diagnostics } = parseBlocks(block(21, record));
  assert.equal(diagnostics[0].code, 'unknown-compound-subfield');
});

test('CAT021 extended/secondary items decode', () => {
  const items = [
    [4, [9]], // 015 service id
    [5, u24(100 * 128)], // 071
    [7, [...u32(Math.round(51.5 / (180 / 2 ** 30))), ...u32(Math.round(-0.12 / (180 / 2 ** 30)) & 0xffffffff)]], // 131
    [10, u16(0x8000 | 460)], // 151 TAS range exceeded, 460 kt
    [13, u32((1 << 30) | 2 ** 29)], // 074 FSI=1, fraction 0.5 s
    [18, [(2 << 3) | 2]], // 210 VN=2 LTT=2
    [20, i16(-1500)], // 230 roll -15 deg
    [23, [0b01001011]], // 200 lnav, PS=2, SS=3
    [24, u16((-2000 / 6.25) & 0x7fff)], // 155 -2000 ft/min
    [26, [...u16(Math.round((480 / 3600) * 2 ** 14)), ...u16(49152)]], // 160 480kt, 270deg
    [27, u16((-64) & 0x3ff)], // 165 -2 deg/s
    [30, [5]], // 020 emitter category
    [31, [0b11110000, ...u16(45), ...u16(270), ...i16(-200), 3]], // 220 met
    [32, u16((1 << 15) | (2 << 13) | 1400)], // 146 SAS, source 2, 35000 ft
    [33, u16((1 << 15) | 1200)], // 148 MV, 30000 ft
    [35, [10]], // 016 report period 5 s
    [36, [0b10010100]], // 008 RA, TS, CDTI/A
    [37, [0b00101011, (9 << 4)]], // 271 POA, B2LOW, IDENT + FX; LW=9
    [38, [(-80) & 0xff]], // 132 -80 dBm
    [41, [17]], // 400 receiver id
  ];
  items.sort((a, b) => a[0] - b[0]);
  const record = [...fspec(items.map(([f]) => f)), ...items.flatMap(([, b]) => b)];
  const { blocks, diagnostics } = parseBlocks(block(21, record));
  assert.deepEqual(diagnostics, []);
  const r = blocks[0].records[0].items;
  assert.equal(r['015'].serviceId, 9);
  assert.equal(r['071'].seconds, 100);
  close(r['131'].latitude, 51.5, 180 / 2 ** 30);
  assert.equal(r['151'].rangeExceeded, true);
  assert.equal(r['151'].trueAirspeedKt, 460);
  assert.equal(r['074'].fsi, 1);
  assert.equal(r['074'].fractionSeconds, 0.5);
  assert.equal(r['210'].versionNumber, 2);
  assert.equal(r['210'].linkTechnologyType, 2);
  assert.equal(r['230'].rollAngleDeg, -15);
  assert.equal(r['200'].lnav, true);
  assert.equal(r['200'].priorityStatus, 2);
  assert.equal(r['200'].surveillanceStatus, 3);
  assert.equal(r['155'].verticalRateFtMin, -2000);
  close(r['160'].groundSpeedKt, 480, 0.25);
  assert.equal(r['160'].trackAngleDeg, 270);
  assert.equal(r['165'].trackAngleRateDegPerSec, -2);
  assert.equal(r['020'].emitterCategory, 5);
  assert.deepEqual(
    (({ raw, ...rest }) => rest)(r['220']),
    { windSpeedKt: 45, windDirectionDeg: 270, temperatureC: -50, turbulence: 3 },
  );
  assert.equal(r['146'].selectedAltitudeFt, 35000);
  assert.equal(r['146'].source, 2);
  assert.equal(r['148'].mv, true);
  assert.equal(r['148'].selectedAltitudeFt, 30000);
  assert.equal(r['016'].reportPeriodSeconds, 5);
  assert.equal(r['008'].ra, true);
  assert.equal(r['271'].poa, true);
  assert.equal(r['271'].lengthWidth, 9);
  assert.equal(r['132'].messageAmplitudeDbm, -80);
  assert.equal(r['400'].receiverId, 17);
});

test('I021/150 Mach, I021/260 ACAS RA fields', () => {
  const mach = [...fspec([9]), ...u16(0x8000 | 820)];
  const r1 = parseBlocks(block(21, mach)).blocks[0].records[0].items['150'];
  assert.equal(r1.type, 'mach');
  close(r1.mach, 0.82, 1e-9);

  // 260: TYP=28, STYP=2, ARA=0x1234>>2... build via BigInt fields.
  let v = 0n;
  v |= 28n << 51n; v |= 2n << 48n; v |= 0x2abcn << 34n; v |= 5n << 30n;
  v |= 1n << 29n; v |= 2n << 26n; v |= 0x406b90n;
  const acas = Array.from({ length: 7 }, (_, i) => Number((v >> BigInt((6 - i) * 8)) & 0xffn));
  const r2 = parseBlocks(block(21, [...fspec([40]), ...acas])).blocks[0].records[0].items['260'];
  assert.equal(r2.typ, 28);
  assert.equal(r2.styp, 2);
  assert.equal(r2.ara, 0x2abc);
  assert.equal(r2.rac, 5);
  assert.equal(r2.rat, 1);
  assert.equal(r2.tti, 2);
  assert.equal(r2.tid, 0x406b90);
});

test('I021/110 trajectory intent is length-skipped, parsing continues', () => {
  // Sub-FSPEC: TIS+TI present. TIS 1 octet, TI REP=1 + 15 octets.
  const ti = [0xc0, 0x00, 1, ...new Array(15).fill(0)];
  const record = [...fspec([34, 35]), ...ti, 10]; // then I021/016
  const { blocks, diagnostics } = parseBlocks(block(21, record));
  assert.deepEqual(diagnostics, []);
  const r = blocks[0].records[0];
  assert.equal(r.items['110'].rawOnly, true);
  assert.equal(r.items['110'].tcpCount, 1);
  assert.equal(r.items['016'].reportPeriodSeconds, 5);
});

test('CAT048 secondary items decode', () => {
  const items = [
    [3, [(5 << 5) | 1, 0b10001010]], // 020 ext: TST, MI, FOE/FRI=1
    [14, [0b01001011, 0b10100000]], // 170 RAD=2 MAH CDM=1; ext TRE SUP
    [15, [128, 64, 10, 20]], // 210 track quality
    [16, [(3 << 1) | 1, 15 << 1]], // 030 codes 3, 15
    [17, u16(0x1234)], // 080 confidence raw
    [18, [...u16(0x8000 | 0x0abc), ...u16(0xffff)]], // 100 Mode C
    [19, u16(1400)], // 110 height 35000 ft
    [20, [0b11000000, ...u16((-120) & 0x3ff), 1, ...u16(100), ...u16(200), ...u16(1030)]], // 120 CAL+RDS
    [21, [(1 << 5) | (5 << 2) | 2, 0b11110101]], // 230
    [23, [0b11000101]], // 055 V G code 5
    [24, [0x8e, 0x00]], // 050 V, Mode 2 7000
    [25, [0x5a]], // 065
    [26, u16(0xbeef)], // 060
  ];
  items.sort((a, b) => a[0] - b[0]);
  const record = [...fspec(items.map(([f]) => f)), ...items.flatMap(([, b]) => b)];
  const { blocks, diagnostics } = parseBlocks(block(48, record));
  assert.deepEqual(diagnostics, []);
  const r = blocks[0].records[0].items;
  assert.equal(r['020'].tst, true);
  assert.equal(r['020'].mi, true);
  assert.equal(r['020'].foeFri, 1);
  assert.equal(r['170'].rad, 2);
  assert.equal(r['170'].mah, true);
  assert.equal(r['170'].cdm, 1);
  assert.equal(r['170'].tre, true);
  assert.equal(r['210'].sigmaXNm, 1);
  assert.equal(r['210'].sigmaYNm, 0.5);
  assert.deepEqual(r['030'].codes, [3, 15]);
  assert.equal(r['080'].value, 0x1234);
  assert.equal(r['100'].modeCCode, 0x0abc);
  assert.equal(r['110'].heightFt, 35000);
  assert.equal(r['120'].calculated.dopplerSpeedMps, -120);
  assert.equal(r['120'].rawDoppler.entries[0].transmitterFrequencyMhz, 1030);
  assert.equal(r['230'].com, 1);
  assert.equal(r['230'].stat, 5);
  assert.equal(r['230'].si, true);
  assert.equal(r['230'].b1b, 5);
  assert.equal(r['055'].mode1, '05');
  assert.equal(r['050'].mode2, '7000');
  assert.equal(r['065'].value, 0x5a);
  assert.equal(r['060'].value, 0xbeef);
});

test('GeoJSON export for CAT021 records with position', () => {
  const parsed = parseBlocks(block(21, cat021CoreRecord()));
  const geo = toGeoJSON(parsed);
  assert.equal(geo.type, 'FeatureCollection');
  assert.equal(geo.features.length, 1);
  const [lon, lat] = geo.features[0].geometry.coordinates;
  close(lat, 51.5, 1e-4);
  close(lon, -0.12, 1e-4);
  assert.equal(geo.features[0].properties.address, '406B90');
  assert.equal(geo.features[0].properties.callsign, 'BAW123');
  assert.equal(geo.features[0].properties.altitudeFt, 35000);
  close(geo.features[0].properties.speedKt, 250, 0.25);
  assert.equal(geo.features[0].properties.headingDeg, 90);
  assert.deepEqual(toGeoJSON(parseBlocks(block(48, cat048CoreRecord()))).features, []);
});

test('encoder round-trip: CAT021 parsed items re-encode identically', () => {
  const original = parseBlocks(block(21, cat021CoreRecord()));
  const reEncoded = encodeBlock(21, original.blocks[0].records);
  const again = parseBlocks(reEncoded);
  assert.deepEqual(again.diagnostics, []);
  assert.deepEqual(again.blocks[0].records[0].items, original.blocks[0].records[0].items);
});

test('encoder round-trip: CAT048 parsed items re-encode identically', () => {
  const original = parseBlocks(block(48, cat048CoreRecord()));
  const reEncoded = encodeBlock(48, original.blocks[0].records);
  const again = parseBlocks(reEncoded);
  assert.deepEqual(again.diagnostics, []);
  assert.deepEqual(again.blocks[0].records[0].items, original.blocks[0].records[0].items);
});

test('encoder builds records from plain item objects', () => {
  const bytes = encodeBlocks([
    {
      category: 21,
      records: [{
        items: {
          '010': { sac: 7, sic: 42 },
          '130': { latitude: 51.5, longitude: -0.12 },
          '080': { address: '406B90' },
          '170': { identification: 'BAW123' },
          '295': { ages: { aos: 0.5, scc: 25.5 } },
          RE: { data: Uint8Array.of(1, 2, 3) },
        },
      }],
    },
    { category: 48, records: [{ '010': { sac: 1, sic: 2 }, '090': { flightLevel: 350 } }] },
  ]);
  const { blocks, diagnostics } = parseBlocks(bytes);
  assert.deepEqual(diagnostics, []);
  const r = blocks[0].records[0].items;
  close(r['130'].latitude, 51.5, 1e-4);
  assert.equal(r['080'].address, '406B90');
  assert.equal(r['170'].identification, 'BAW123');
  assert.deepEqual(r['295'].ages, { aos: 0.5, scc: 25.5 });
  assert.deepEqual([...r.RE.data], [1, 2, 3]);
  assert.equal(blocks[1].records[0].items['090'].flightLevel, 350);
  assert.throws(() => encodeBlock(62, []), RangeError);
  assert.throws(() => encodeBlock(21, [{ items: { '999': {} } }]), RangeError);
});

test('IA5 and Mode 3/A helpers', () => {
  assert.equal(decodeIA5(encodeIA5('DLH2A')), 'DLH2A   ');
  assert.deepEqual([...encodeIA5('KLM1023')], ia5('KLM1023'));
  assert.throws(() => encodeIA5('TOOLONGCALL'), RangeError);
  assert.throws(() => encodeIA5('BAD!'), RangeError);
  assert.equal(formatMode3A(0o7000), '7000');
  assert.equal(formatMode3A('1200'), '1200');
  assert.equal(parseMode3A('7000'), 0o7000);
  assert.throws(() => formatMode3A('7890'), RangeError);
});

test('accepts ArrayBuffer and number[] input', () => {
  const bytes = block(21, cat021CoreRecord());
  assert.equal(parseBlocks(bytes.buffer).blocks.length, 1);
  assert.equal(parseBlocks([...bytes]).blocks.length, 1);
  assert.throws(() => parseBlocks('nope'), TypeError);
});
