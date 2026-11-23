#!/usr/bin/env node
/**
 * Capture sanitized trade2 listings as test fixtures.
 *
 *   node tools/poe2/capture-trade2-fixtures.mjs
 *
 * Reads the session cookie from `.poe-session.env` (never printed), searches a
 * few item classes, and stores ONLY `result[i].item` — no `listing`, account,
 * whisper, id or note. Exits non-zero if a saved file contains any of them.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const league = "Forbidden Rites";
const base = "https://www.pathofexile.com/api/trade2";
const outDir = path.resolve("tests", "fixtures", "poe2", "trade2");

const envText = readFileSync(path.resolve(".poe-session.env"), "utf8");
const session = envText.match(/^\s*POE_SESSION_ID\s*=\s*(.+)\s*$/m)?.[1]?.trim();
if (!session) {
  console.error("capture-trade2-fixtures: POE_SESSION_ID is empty");
  process.exit(1);
}

const headers = {
  "Content-Type": "application/json",
  "User-Agent": "pob-mcp-poe2/1.0",
  Cookie: `POESESSID=${session}`,
  Accept: "application/json",
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function search(query) {
  const response = await fetch(`${base}/search/poe2/${encodeURIComponent(league)}`, {
    method: "POST",
    headers,
    body: JSON.stringify(query),
  });
  if (!response.ok) throw new Error(`search ${response.status}: ${await response.text()}`);
  return response.json();
}

async function fetchItems(ids, queryId) {
  const response = await fetch(`${base}/fetch/${ids.join(",")}?query=${queryId}&realm=poe2`, { headers });
  if (!response.ok) throw new Error(`fetch ${response.status}: ${await response.text()}`);
  return response.json();
}

function sanitize(item) {
  const copy = structuredClone(item);
  // Remove identifying fields at every level (socketed runes carry their own id).
  const scrub = (value) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const entry of value) scrub(entry);
      return;
    }
    delete value.id;
    delete value.note;
    for (const child of Object.values(value)) scrub(child);
  };
  scrub(copy);
  return copy;
}

const jobs = [
  {
    file: "item-bow.json",
    query: {
      query: {
        status: { option: "online" },
        filters: {
          type_filters: { filters: { category: { option: "weapon.bow" }, rarity: { option: "rare" } } },
          trade_filters: { filters: { price: { max: 5 } } },
        },
        stats: [{ type: "and", filters: [] }],
      },
      sort: { price: "asc" },
    },
  },
  {
    file: "item-runed-helmet.json",
    query: {
      query: {
        status: { option: "online" },
        filters: {
          type_filters: { filters: { category: { option: "armour.helmet" } } },
          equipment_filters: { filters: { rune_sockets: { min: 1 } } },
          trade_filters: { filters: { price: { max: 5 } } },
        },
        stats: [{ type: "and", filters: [{ id: "rune.stat_3299347043", value: { min: 10 } }] }],
      },
      sort: { price: "asc" },
    },
  },
  {
    file: "item-magic-helmet.json",
    query: {
      query: {
        status: { option: "online" },
        filters: {
          type_filters: { filters: { category: { option: "armour.helmet" }, rarity: { option: "magic" } } },
          trade_filters: { filters: { price: { max: 5 } } },
        },
        stats: [{ type: "and", filters: [] }],
      },
      sort: { price: "asc" },
    },
  },
  {
    file: "item-rare-ring.json",
    query: {
      query: {
        status: { option: "online" },
        filters: {
          type_filters: { filters: { category: { option: "accessory.ring" }, rarity: { option: "rare" } } },
          trade_filters: { filters: { price: { max: 5 } } },
        },
        stats: [{ type: "and", filters: [] }],
      },
      sort: { price: "asc" },
    },
  },
];

mkdirSync(outDir, { recursive: true });

for (const job of jobs) {
  const result = await search(job.query);
  const ids = (result.result ?? []).slice(0, 3);
  if (ids.length === 0) throw new Error(`${job.file}: search returned no results`);
  await sleep(1600);
  const fetched = await fetchItems(ids, result.id);
  const items = (fetched.result ?? []).map((row) => sanitize(row.item));
  const chosen =
    job.file === "item-rare-ring.json"
      ? items.find((item) => Array.isArray(item.implicitMods) && item.implicitMods.length > 0) ?? items[0]
      : items[0];
  if (!chosen) throw new Error(`${job.file}: fetch returned no items`);
  writeFileSync(path.join(outDir, job.file), JSON.stringify(chosen, null, 2) + "\n", "utf8");
  console.log(`${job.file}: ${chosen.rarity} ${chosen.typeLine ?? chosen.baseType} (${chosen.sockets?.length ?? 0} sockets)`);
  await sleep(4500);
}

for (const job of jobs) {
  const text = readFileSync(path.join(outDir, job.file), "utf8");
  for (const [label, banned] of [
    ['session cookie', session],
    ['POESESSID key', 'POESESSID'],
    ['account', '"account"'],
    ['whisper', '"whisper"'],
    ['note', '"note"'],
  ]) {
    if (text.includes(banned)) {
      // Never echo the value: this message can be redirected into a log.
      console.error(`capture-trade2-fixtures: ${job.file} contains a ${label}`);
      process.exit(1);
    }
  }
}
console.log("capture-trade2-fixtures: fixtures are sanitized");
