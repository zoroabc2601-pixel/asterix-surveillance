# asterix-surveillance

Zero-dependency ASTERIX surveillance data block parser and encoder for
Node.js (>= 18), covering:

- **CAT021** — ADS-B target reports (edition 2.3/2.4 standard UAP)
- **CAT048** — monoradar target reports (edition 1.21+ standard UAP)

ASTERIX is the EUROCONTROL surveillance data exchange format used between
ATC sensors and processing systems. A data block is a category octet, a
16-bit length (including the 3-octet header), then one or more records.
Each record starts with an FSPEC bitmap (7 field reference numbers per
octet, low bit = extension flag) followed by the data items it announces.

## Install

```sh
npm install asterix-surveillance
```

## Usage

```js
import { parseBlocks, toGeoJSON } from 'asterix-surveillance';

const { blocks, diagnostics } = parseBlocks(bytes); // Uint8Array / Buffer / ArrayBuffer / number[]

for (const block of blocks) {
  for (const record of block.records) {
    const items = record.items;
    console.log(
      items['080']?.address,          // e.g. '406B90'
      items['170']?.identification,   // e.g. 'BAW123'
      items['130']?.latitude,         // degrees, WGS-84
      items['130']?.longitude,
      items['145']?.flightLevel,      // e.g. 350
    );
  }
}

const geojson = toGeoJSON({ blocks }); // FeatureCollection of Points
```

Malformed wire data never throws: truncated blocks/records, invalid
lengths, trailing bytes, spare/unknown FRNs, and unknown compound
subfields are reported in `diagnostics` (with `code`, `message`, and
offsets), and parsing stops only where resynchronisation is impossible.
Blocks of categories without a UAP here (e.g. CAT062) are returned raw
with an `unknown-category` diagnostic, because records cannot be split
without that category's UAP. Every decoded item keeps its exact wire
bytes in `item.raw`.

### Encoding

The encoder takes the same item shapes the parser produces (a bare items
object per record also works), generates the FSPEC, and is sufficient for
round-tripping the decoded core item set:

```js
import { encodeBlock } from 'asterix-surveillance';

const bytes = encodeBlock(21, [{
  items: {
    '010': { sac: 7, sic: 42 },
    '130': { latitude: 51.5, longitude: -0.12 },
    '080': { address: '406B90' },
    '170': { identification: 'BAW123' },
  },
}]);
```

An item given as `{ raw: Uint8Array }` alone is emitted verbatim.

### Helpers

`toGeoJSON(input)` (CAT021 records with I021/130 or /131 position),
`formatMode3A(code)` / `parseMode3A(text)`, and
`decodeIA5(bytes)` / `encodeIA5(text)` for the 6-bit aircraft
identification alphabet.

## Decoded items

CAT021: 010, 040 (incl. extensions), 161, 015, 071/072/073/075/077 times,
074/076 high-precision times, 130/131 WGS-84 position, 150 air speed
(IAS/Mach), 151 true airspeed, 080 target address, 140 geometric height,
090 quality indicators (incl. extensions), 210 MOPS version, 070 Mode 3/A,
230 roll angle, 145 flight level, 152 magnetic heading, 200 target
status, 155/157 vertical rates, 160 ground vector, 165 track angle rate,
170 target identification, 020 emitter category, 220 met information
(compound), 146/148 selected altitudes, 016 service management, 008
operational status, 271 surface capabilities, 132 message amplitude, 250
Mode S MB data (repetitive), 260 ACAS RA, 400 receiver ID, 295 data ages
(compound), RE/SP explicit fields. I021/110 trajectory intent is
length-skipped with raw bytes preserved (status/TCP count surfaced).

CAT048: 010, 140 time of day, 020 target report descriptor (incl.
extension), 040 slant polar position, 070 Mode 3/A, 090 flight level, 130
radar plot characteristics (compound), 220 aircraft address, 240 aircraft
identification, 250 Mode S MB data, 161 track number, 042 cartesian
position, 200 track velocity, 170 track status, 210 track quality, 030
warning/error codes, 080 Mode 3/A confidence, 100 Mode C code/confidence,
110 3D height, 120 radial doppler (calculated + raw), 230 comm/ACAS
capability, 260 ACAS RA, 055 Mode 1, 050 Mode 2, 065/060 confidence,
RE/SP explicit fields.

Item length rules for fixed, FX-extended, repetitive (REP), compound
(sub-FSPEC), and explicit (RE/SP) items are all honoured, so known items
are skipped correctly with raw bytes preserved even where only part of
their content is decoded.

## Honest limits

- CAT021 and CAT048 only. No CAT062 (system tracks), CAT034 (service
  messages), CAT010 (surface movement), or other categories yet; those
  blocks come back raw with a diagnostic.
- Standard UAPs only — no site-specific/non-standard UAP profiles.
- Reserved Expansion Field (REF) subfields are not decoded; RE/SP payloads
  are preserved raw.
- I021/110 trajectory intent is length-skipped, not decoded into TCPs.
- Some confidence/quality items (e.g. I048/080, /065, /060) expose raw
  values rather than interpreted subfields.
- CAT021 validated 2026-12-17 against a real public recording (Barcelona
  LEBL ADS-B, 2020-10-02, `SAMPLE_FILES` in the asterix-visualizer
  repository; not redistributed here): all 139,071 CAT021 blocks in the
  ADS-B file decode with no diagnostics (677 CAT023 service blocks in the
  same file come back raw), and all 397,619 CAT021 blocks in the combined
  SMR/MLAT/ADS-B file decode likewise (CAT010/CAT023 raw). That run found
  one sender setting the FX bit in I021/271's final defined octet; the
  parser now stops at that octet. CAT048 has no equivalent public capture
  yet and remains validated only against hand-constructed test vectors
  built from the published item layouts. Treat field semantics for
  safety-related use accordingly and verify against your ICD.
- `parseBlocks` materialises every block/record in memory; for multi-MB
  recordings, split the buffer on block boundaries (category + length)
  and parse incrementally.

## Development

```sh
npm test
```

## License

MIT. Not affiliated with or endorsed by EUROCONTROL; ASTERIX is their
specification, referenced here for interoperability.
