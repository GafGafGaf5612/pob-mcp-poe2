// Read Path of Exile 2 Steam Bundles2 data without touching the game install.
//
// The format is the same one verified by the C# probe in
// builds/2026-11-23_poe2-port/client-bundle-probe: a bundle header plus Oodle
// chunks, and _.index.bin holding bundle names, file records, directory
// records and a compressed path table.
import fs from "node:fs";
import path from "node:path";
import { decompress } from "ooz-wasm";

const FILE_RECORD_SIZE = 20;
const HEADER_CHUNK_COUNT = 36;
const HEADER_GRANULARITY = 40;
const HEADER_CHUNK_SIZES = 60;
const MURMUR_M = 0xc6a4a7935bd1e995n;
const MURMUR_R = 47n;
const MURMUR_SEED = 0x1337b33fn;
const MASK64 = (1n << 64n) - 1n;

function decompressBundle(buffer) {
  const decompressedSize = buffer.readInt32LE(0);
  const chunkCount = buffer.readInt32LE(HEADER_CHUNK_COUNT);
  const granularity = buffer.readInt32LE(HEADER_GRANULARITY);
  if (decompressedSize < 0 || chunkCount < 0 || granularity <= 0) {
    throw new Error("invalid bundle header");
  }
  const sizes = [];
  for (let i = 0; i < chunkCount; i++) sizes.push(buffer.readInt32LE(HEADER_CHUNK_SIZES + i * 4));
  const dataStart = HEADER_CHUNK_SIZES + chunkCount * 4;
  const out = Buffer.allocUnsafe(decompressedSize);
  let source = dataStart;
  let target = 0;
  for (let i = 0; i < chunkCount; i++) {
    const size = sizes[i];
    const rawSize = Math.min(granularity, decompressedSize - target);
    if (size < 0 || source + size > buffer.length || rawSize < 0) throw new Error(`invalid chunk ${i}`);
    const chunk = decompress(buffer.subarray(source, source + size), rawSize);
    Buffer.from(chunk).copy(out, target);
    source += size;
    target += rawSize;
  }
  if (target !== decompressedSize) throw new Error(`bundle size mismatch: ${target} vs ${decompressedSize}`);
  return out;
}

function murmurHash64(data) {
  let h = MURMUR_SEED ^ (BigInt(data.length) * MURMUR_M & MASK64);
  const aligned = data.length & ~7;
  for (let i = 0; i < aligned; i += 8) {
    let k = data.readBigUInt64LE(i);
    k = (k * MURMUR_M) & MASK64;
    k ^= k >> MURMUR_R;
    k = (k * MURMUR_M) & MASK64;
    h ^= k;
    h = (h * MURMUR_M) & MASK64;
  }
  const tail = aligned;
  const left = data.length & 7;
  if (left >= 7) h ^= BigInt(data[tail + 6]) << 48n;
  if (left >= 6) h ^= BigInt(data[tail + 5]) << 40n;
  if (left >= 5) h ^= BigInt(data[tail + 4]) << 32n;
  if (left >= 4) h ^= BigInt(data[tail + 3]) << 24n;
  if (left >= 3) h ^= BigInt(data[tail + 2]) << 16n;
  if (left >= 2) h ^= BigInt(data[tail + 1]) << 8n;
  if (left >= 1) {
    h ^= BigInt(data[tail]);
    h = (h * MURMUR_M) & MASK64;
  }
  h ^= h >> MURMUR_R;
  h = (h * MURMUR_M) & MASK64;
  h ^= h >> MURMUR_R;
  return h;
}

function parseIndex(indexContent) {
  let offset = 0;
  const readI32 = () => {
    const value = indexContent.readInt32LE(offset);
    offset += 4;
    return value;
  };
  const bundleCount = readI32();
  const bundleFiles = [];
  for (let i = 0; i < bundleCount; i++) {
    const nameLength = readI32();
    const name = indexContent.toString("utf8", offset, offset + nameLength);
    offset += nameLength;
    readI32(); // decompressed size
    const file = name.endsWith(".bundle.bin") ? name : `${name}.bundle.bin`;
    bundleFiles.push(file.startsWith("Bundles2/") ? file : `Bundles2/${file}`);
  }
  const fileCount = readI32();
  const filesInfo = indexContent.subarray(offset, offset + fileCount * FILE_RECORD_SIZE);
  offset += fileCount * FILE_RECORD_SIZE;
  const directoryCount = readI32();
  const directories = [];
  for (let i = 0; i < directoryCount; i++) {
    const record = indexContent.subarray(offset + i * FILE_RECORD_SIZE, offset + (i + 1) * FILE_RECORD_SIZE);
    directories.push({ offset: record.readInt32LE(8), size: record.readInt32LE(12) });
  }
  offset += directoryCount * FILE_RECORD_SIZE;
  const pathTableBundle = indexContent.subarray(offset);
  const fileHashes = new BigUint64Array(fileCount);
  for (let i = 0; i < fileCount; i++) {
    fileHashes[i] = filesInfo.readBigUInt64LE(i * FILE_RECORD_SIZE);
  }
  let order = null;
  const ensureOrder = () => {
    if (order) return order;
    order = Array.from({ length: fileCount }, (_, i) => i);
    order.sort((a, b) => {
      const ha = fileHashes[a];
      const hb = fileHashes[b];
      return ha < hb ? -1 : ha > hb ? 1 : a - b;
    });
    return order;
  };
  const fileLocation = (filePath) => {
    const wanted = murmurHash64(Buffer.from(filePath.toLowerCase(), "utf8"));
    const sorted = ensureOrder();
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (fileHashes[sorted[mid]] < wanted) lo = mid + 1;
      else hi = mid;
    }
    if (lo >= sorted.length || fileHashes[sorted[lo]] !== wanted) return null;
    const record = sorted[lo] * FILE_RECORD_SIZE;
    const bundle = filesInfo.readInt32LE(record + 8);
    const fileOffset = filesInfo.readInt32LE(record + 12);
    const size = filesInfo.readInt32LE(record + 16);
    if (bundle < 0 || bundle >= bundleFiles.length) return null;
    return { bundle, bundleFile: bundleFiles[bundle], offset: fileOffset, size };
  };
  return { fileCount, bundleFiles, directories, pathTableBundle, fileLocation };
}

function readPathTable(index) {
  const table = decompressBundle(Buffer.from(index.pathTableBundle));
  const paths = [];
  for (const directory of index.directories) {
    const bases = [];
    let baseMode = false;
    let pos = directory.offset;
    const end = directory.offset + directory.size;
    while (pos + 4 <= end) {
      const n = table.readInt32LE(pos);
      pos += 4;
      if (n === 0) {
        baseMode = !baseMode;
        if (baseMode) bases.length = 0;
        continue;
      }
      const zero = table.indexOf(0, pos);
      if (zero < 0 || zero >= end) break;
      let value = table.toString("utf8", pos, zero);
      pos = zero + 1;
      if (n - 1 < bases.length) value = bases[n - 1] + value;
      if (baseMode) bases.push(value);
      else paths.push(value);
    }
  }
  return paths;
}

function readIndexedFile(index, gameRoot, cache, filePath) {
  const location = index.fileLocation(filePath);
  if (!location) throw new Error(`file not in index: ${filePath}`);
  let bundle = cache.get(location.bundle);
  if (!bundle) {
    const absolute = path.join(gameRoot, location.bundleFile);
    bundle = fs.readFileSync(absolute);
    cache.set(location.bundle, bundle);
  }
  const decompressedSize = bundle.readInt32LE(0);
  const chunkCount = bundle.readInt32LE(HEADER_CHUNK_COUNT);
  const granularity = bundle.readInt32LE(HEADER_GRANULARITY);
  const sizes = [];
  for (let i = 0; i < chunkCount; i++) sizes.push(bundle.readInt32LE(HEADER_CHUNK_SIZES + i * 4));
  if (location.size < 0 || location.offset < 0 || location.offset + location.size > decompressedSize) {
    throw new Error(`invalid slice for ${filePath}`);
  }
  const first = Math.floor(location.offset / granularity);
  const last = Math.floor((location.offset + location.size - 1) / granularity);
  const out = Buffer.allocUnsafe(location.size);
  let written = 0;
  let source = HEADER_CHUNK_SIZES + chunkCount * 4;
  for (let i = 0; i < chunkCount; i++) {
    const size = sizes[i];
    if (i >= first && i <= last) {
      const rawSize = Math.min(granularity, decompressedSize - i * granularity);
      const chunk = Buffer.from(decompress(bundle.subarray(source, source + size), rawSize));
      const chunkStart = i * granularity;
      const begin = Math.max(location.offset - chunkStart, 0);
      const end = Math.min(location.offset + location.size - chunkStart, chunk.length);
      if (end > begin) {
        chunk.copy(out, written, begin, end);
        written += end - begin;
      }
    }
    source += size;
  }
  if (written !== location.size) throw new Error(`read ${written} of ${location.size} bytes for ${filePath}`);
  return out;
}

export async function openClient({ gameRoot = process.env.POE2_CLIENT || "D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2" } = {}) {
  const indexPath = path.join(gameRoot, "Bundles2", "_.index.bin");
  const indexRaw = fs.readFileSync(indexPath);
  const indexContent = decompressBundle(indexRaw);
  const index = parseIndex(indexContent);
  const paths = readPathTable(index);
  const cache = new Map();
  return {
    gameRoot,
    index,
    paths,
    readFile: (filePath) => readIndexedFile(index, gameRoot, cache, filePath),
  };
}
