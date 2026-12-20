# Changelog

## 0.1.1

- Real-capture validation (2026-12-17) against the Barcelona LEBL ADS-B
  recording in asterix-visualizer's `SAMPLE_FILES`: 139,071 CAT021 blocks
  (ADS-B file) and 397,619 CAT021 blocks (combined file) decode with no
  diagnostics; CAT010/CAT023 blocks are returned raw as before. Capture
  data is not redistributed; synthetic fixtures replicating the observed
  shapes live in `test/real-world.test.js`.
- Fix: I021/271 (surface capabilities) now stops at its spec-defined
  second octet even when a sender sets the FX bit there, instead of
  swallowing following items (456 blocks in the capture previously
  reported truncated/invalid RE). The encoder likewise refuses I021/271
  extensions beyond that octet.

## 0.1.0

- Initial release.
- CAT021 (ADS-B target reports, edition 2.3/2.4 UAP) and CAT048
  (monoradar target reports, edition 1.21+ UAP) data block parsing with
  tolerant diagnostics, raw preservation for unknown categories and
  RE/SP fields, and length-skipping of I021/110 trajectory intent.
- Core item decoding for both categories (position, velocity, identity,
  quality, status, compound/repetitive/explicit items).
- Encoder for CAT021/CAT048 core records with FSPEC generation.
- GeoJSON export for CAT021 records, Mode 3/A and 6-bit IA5 helpers.
- Hand-written TypeScript declarations; zero runtime dependencies.
