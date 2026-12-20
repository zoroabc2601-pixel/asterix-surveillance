import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBlocks, encodeBlock } from '../src/index.js';

// Synthetic fixtures replicating shapes observed in a real public capture
// (Barcelona LEBL ADS-B recording, 2020-10-02, from the asterix-visualizer
// SAMPLE_FILES; capture itself is not redistributed here). Validation run
// 2026-12-17: 139,071 CAT021 blocks in the ADS-B file; see README.

function fspec(frns) {
  const octets = new Array(Math.max(1, Math.ceil(Math.max(...frns) / 7))).fill(0);
  for (const frn of frns) octets[Math.floor((frn - 1) / 7)] |= 0x80 >> ((frn - 1) % 7);
  for (let i = 0; i < octets.length - 1; i++) octets[i] |= 0x01;
  return octets;
}
const block = (category, body) => Uint8Array.from(
  [category, (body.length + 3) >> 8, (body.length + 3) & 0xff, ...body],
);

test('I021/271 stops at its spec-defined second octet even when FX is set there', () => {
  // In the LEBL capture one sender sets the FX bit in I021/271's second
  // (final, length/width) octet. Edition 2.4 defines no third octet, so
  // following items must not be swallowed: 456 of 139,071 blocks failed
  // with truncated/invalid RE before this was handled.
  const body = [
    ...fspec([1, 37, 38, 41, 42, 48]),
    20, 219, // 010 SAC/SIC
    0x01, 0x01, // 271: no capability bits, LW=0, FX set in both octets
    0xe6, // 132 message amplitude -26 dBm
    0x02, // 400 receiver ID
    0x80, 0x0a, // 295: subfield #1 (AOS age) = 1.0 s
    0x03, 0xaa, 0xbb, // RE explicit, length 3
  ];
  const { blocks, diagnostics } = parseBlocks(block(21, body));
  assert.deepEqual(diagnostics, []);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].records.length, 1);
  const items = blocks[0].records[0].items;
  assert.equal(items['271'].raw.length, 2);
  assert.equal(items['271'].lengthWidth, 0);
  assert.equal(items['132'].messageAmplitudeDbm, -26);
  assert.equal(items['400'].receiverId, 2);
  assert.equal(items['295'].ages.aos, 1);
  assert.equal(items.RE.length, 3);
});

test('encoder refuses I021/271 extensions beyond the spec-defined octet', () => {
  assert.throws(
    () => encodeBlock(21, [{ items: { '271': { extensions: 2, lengthWidth: 1 } } }]),
    RangeError,
  );
  assert.throws(
    () => encodeBlock(21, [{ items: { '271': { lengthWidth: 1, extraExtensions: [0] } } }]),
    RangeError,
  );
});

test('unknown categories from the same capture (CAT010/CAT023) stay raw', () => {
  for (const category of [10, 23]) {
    const { blocks, diagnostics } = parseBlocks(block(category, [0x80, 1, 2]));
    assert.equal(blocks[0].category, category);
    assert.equal(diagnostics[0].code, 'unknown-category');
  }
});
