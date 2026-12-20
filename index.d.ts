export const CATEGORY_CAT021: 21;
export const CATEGORY_CAT048: 48;
/** Standard UAP item ids by FRN (index 0 = FRN 1); null = spare FRN. */
export const CAT021_UAP: readonly (string | null)[];
export const CAT048_UAP: readonly (string | null)[];

export interface Diagnostic {
  code: string;
  message: string;
  category?: number;
  frn?: number;
  item?: string;
  offset?: number;
}

/** A decoded data item. Field names depend on the item; see README. */
export interface AsterixItem {
  raw: Uint8Array;
  [field: string]: unknown;
}

export interface AsterixRecord {
  category: number;
  offset: number;
  frns: number[];
  items: Record<string, AsterixItem>;
  diagnostics: Diagnostic[];
}

export interface AsterixBlock {
  category: number;
  /** Declared block length in octets, including the 3-octet header. */
  length: number;
  offset: number;
  records: AsterixRecord[];
  diagnostics: Diagnostic[];
  /** Present for unknown categories: the whole block, unparsed. */
  raw?: Uint8Array;
}

export interface ParseResult {
  blocks: AsterixBlock[];
  diagnostics: Diagnostic[];
}

export type ByteInput = Uint8Array | ArrayBuffer | ArrayBufferView | number[];

export function parseBlocks(input: ByteInput): ParseResult;
export function parseBlock(input: ByteInput): AsterixBlock | null;

/** Record accepted by the encoder: parsed shape or a bare items object. */
export type EncodableRecord =
  | { items: Record<string, Record<string, unknown>> }
  | Record<string, Record<string, unknown>>;

export function encodeRecord(category: 21 | 48, record: EncodableRecord): Uint8Array;
export function encodeBlock(category: 21 | 48, records: EncodableRecord[]): Uint8Array;
export function encodeCat021Block(records: EncodableRecord[]): Uint8Array;
export function encodeCat048Block(records: EncodableRecord[]): Uint8Array;
export function encodeBlocks(
  blocks: { category: 21 | 48; records: EncodableRecord[] }[],
): Uint8Array;

export interface GeoJsonFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: Record<string, string | number>;
}
export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}
/** Accepts a parse result, blocks, records, or a single CAT021 record. */
export function toGeoJSON(input: unknown): GeoJsonFeatureCollection;

export function decodeIA5(bytes: ByteInput): string;
export function encodeIA5(text: string): Uint8Array;
export function formatMode3A(code: number | string): string;
export function parseMode3A(text: string): number;
