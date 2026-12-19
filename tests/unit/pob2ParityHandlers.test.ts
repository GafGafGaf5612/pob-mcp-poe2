import { describe, it, expect } from '@jest/globals';
import {
  handlePob2Sets,
  handlePob2Loadouts,
  handlePob2Minions,
  handlePob2PowerReport,
  handlePob2Breakdown,
  handlePob2Compare,
  handleListTreeVersions,
  handleConvertTreeVersion,
  handleExportShareCode,
  handleImportCharacter,
  handlePob2Calcs,
  handlePob2ItemDb,
  handlePob2Runes,
  handlePob2Party,
  handlePob2Undo,
  handlePob2Audit,
  handlePob2Builds,
  handlePob2Craft,
  type Pob2HandlerContext,
} from '../../src/handlers/pob2ParityHandlers.js';
import { getLuaToolSchemas, getTradeToolSchemas } from '../../src/server/toolSchemas.js';
import { textOf } from '../helpers/response.js';
import zlib from 'node:zlib';

const ctx = (api: Record<string, unknown>): Pob2HandlerContext =>
  ({
    pobDirectory: 'builds/2026-07-07_test',
    luaEnabled: true,
    ensureLuaClient: async () => {},
    getLuaClient: () => api,
  }) as unknown as Pob2HandlerContext;

describe('pob2 parity tool schemas', () => {
  it('advertises every parity tool', () => {
    const names = new Set(getLuaToolSchemas().map((tool) => tool.name));
    for (const name of [
      'pob2_sets',
      'pob2_loadouts',
      'pob2_minions',
      'pob2_power_report',
      'pob2_breakdown',
      'pob2_compare',
      'list_tree_versions',
      'convert_tree_version',
      'export_share_code',
      'import_character',
      'pob2_calcs',
      'pob2_item_db',
      'pob2_runes',
      'pob2_party',
      'pob2_undo',
      'pob2_audit',
      'pob2_builds',
      'pob2_craft',
      'pob2_minion_library',
      'pob2_attribute_node',
      'pob2_simulate',
    ]) {
      expect(names.has(name)).toBe(true);
    }
    const tradeNames = new Set(getTradeToolSchemas().map((tool) => tool.name));
    for (const name of ['pob2_trade_band', 'pob2_price_item', 'pob2_craft_base']) {
      expect(tradeNames.has(name)).toBe(true);
    }
  });
});

describe('handlePob2Sets', () => {
  it('maps snake_case arguments and prints the returned list', async () => {
    let received: Record<string, unknown> | undefined;
    const api = {
      setManage: async (params: Record<string, unknown>) => {
        received = params;
        return { kind: 'item', label: 'Item', activeId: 2, sets: [
          { id: 1, title: 'Default', active: false },
          { id: 2, title: 'Probe', active: true },
        ] };
      },
    };
    const text = textOf(await handlePob2Sets(ctx(api), { kind: 'item', action: 'create', name: 'Probe', copy_from: 1, activate: true }));
    expect(received).toEqual({ kind: 'item', action: 'create', id: undefined, name: 'Probe', copyFrom: 1, activate: true });
    expect(text).toContain('[2] Probe');
    expect(text).toContain('Active: 2');
  });
});

describe('handlePob2Loadouts', () => {
  it('prints ids and marks the active loadout', async () => {
    const api = {
      loadoutManage: async () => ({ count: 1, loadouts: [
        { name: 'Bossing', specId: 2, itemSetId: 2, skillSetId: 2, configSetId: 2, active: true },
      ] }),
    };
    const text = textOf(await handlePob2Loadouts(ctx(api), { action: 'list' }));
    expect(text).toContain('* Bossing');
    expect(text).toContain('2/2/2/2');
  });
});

describe('handlePob2Minions', () => {
  it('lists minions and reports minion DPS', async () => {
    const api = {
      minionOptions: async () => ({
        activeSkill: 'Raise Zombie',
        groupIndex: 1,
        minionHasItemSet: false,
        minionList: [{ id: 'RaisedZombie', name: 'Raised Zombie' }],
        minionSkills: [],
        statSets: [],
        itemSets: [{ id: 1, title: 'Default' }],
        current: { minionId: 'RaisedZombie' },
        minionCombinedDPS: 25.02,
      }),
    };
    const text = textOf(await handlePob2Minions(ctx(api), { action: 'options' }));
    expect(text).toContain('* Raised Zombie (RaisedZombie)');
    expect(text).toContain('Minion Combined DPS: 25.0');
  });

  it('reports an empty minion list without inventing data', async () => {
    const api = {
      minionOptions: async () => ({
        activeSkill: 'Lightning Arrow', minionHasItemSet: false, minionList: [], minionSkills: [], statSets: [], itemSets: [], current: {},
      }),
    };
    const text = textOf(await handlePob2Minions(ctx(api), { action: 'options' }));
    expect(text).toContain('does not summon a minion');
  });
});

describe('handlePob2PowerReport', () => {
  it('lists power stats', async () => {
    const api = {
      powerReport: async () => ({ stats: [
        { label: 'Combined DPS', stat: 'CombinedDPS', combinedOffDef: false, ignoreForNodes: false, ignoreForItems: false, lowerIsBetter: false },
      ] }),
    };
    const text = textOf(await handlePob2PowerReport(ctx(api), { action: 'list' }));
    expect(text).toContain('Combined DPS (CombinedDPS)');
  });

  it('prints a ranked report with timing', async () => {
    const api = {
      powerReport: async () => ({
        label: 'Combined DPS', stat: 'CombinedDPS', combinedOffDef: false, total: 2, returned: 1, ms: 12.4, steps: 2,
        nodes: [{ id: 1, name: 'Test Node', type: 'Notable', power: 1.5, pathPower: 0.75, pathDist: 2, allocated: false }],
      }),
    };
    const text = textOf(await handlePob2PowerReport(ctx(api), { action: 'report', stat: 'CombinedDPS', limit: 1 }));
    expect(text).toContain('1 of 2');
    expect(text).toContain('12 ms');
    expect(text).toContain('Test Node (1)');
  });
});

describe('handlePob2Breakdown', () => {
  it('lists keys with their shape', async () => {
    const api = {
      breakdown: async () => ({ actor: 'player', count: 1, keys: [{ key: 'Life', lines: 5, radius: false, hasTable: true }] }),
    };
    const text = textOf(await handlePob2Breakdown(ctx(api), { action: 'list' }));
    expect(text).toContain('Life (5 line(s), table)');
  });

  it('prints text lines and table rows', async () => {
    const api = {
      breakdown: async () => ({
        actor: 'player', key: 'Life', lines: ['100 base', 'x 1.5 increased'], tables: [
          { kind: 'rows', label: 'Life', columns: [{ label: 'Value', key: 'value' }], rows: [{ value: 150 }] },
        ],
      }),
    };
    const text = textOf(await handlePob2Breakdown(ctx(api), { action: 'get', key: 'Life' }));
    expect(text).toContain('100 base');
    expect(text).toContain('Value');
    expect(text).toContain('150');
  });
});

describe('handlePob2Compare', () => {
  it('imports a code and lists the session', async () => {
    let received: Record<string, unknown> | undefined;
    const api = {
      compareManage: async (params: Record<string, unknown>) => {
        received = params;
        return { count: 1, activeIndex: 1, entries: [{ index: 1, label: 'copy', active: true }] };
      },
    };
    const text = textOf(await handlePob2Compare(ctx(api), { action: 'import_code', code: 'abc', label: 'copy' }));
    expect(received).toMatchObject({ action: 'import_code', code: 'abc', label: 'copy' });
    expect(text).toContain('[1] copy');
  });

  it('prints config differences', async () => {
    const api = {
      compareManage: async () => ({ label: 'copy', count: 1, changes: [{ key: 'enemyLevel', label: 'Enemy Level', primary: 83, compare: 84 }] }),
    };
    const text = textOf(await handlePob2Compare(ctx(api), { action: 'config_diff', index: 1 }));
    expect(text).toContain('Enemy Level (enemyLevel): 83 → 84');
  });

  it('rejects import_xml without a build name', async () => {
    const api = { compareManage: async () => ({}) };
    await expect(handlePob2Compare(ctx(api), { action: 'import_xml' })).rejects.toThrow(/build_name/);
  });

  it('reads an XML file from POB_DIRECTORY and passes the text to Lua', async () => {
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pob2-compare-'));
    await fs.writeFile(path.join(dir, 'other.xml'), '<PathOfBuilding2/>', 'utf-8');
    let received: Record<string, unknown> | undefined;
    const api = {
      compareManage: async (params: Record<string, unknown>) => {
        received = params;
        return { count: 1, activeIndex: 1, entries: [{ index: 1, label: 'other', active: true }] };
      },
    };
    const text = textOf(await handlePob2Compare(
      { ...ctx(api), pobDirectory: dir },
      { action: 'import_xml', build_name: 'other.xml' },
    ));
    expect(received).toMatchObject({ action: 'import_xml', xml: '<PathOfBuilding2/>', label: 'other' });
    expect(text).toContain('[1] other');
  });
});

describe('second-wave handlers', () => {
  it('exports a share code that decompresses back to the XML', async () => {
    const api = { exportBuildXml: async () => '<PathOfBuilding2/>' };
    const text = textOf(await handleExportShareCode(ctx(api), {}));
    const code = text.split('\n')[2];
    expect(zlib.inflateSync(Buffer.from(code, 'base64url')).toString('utf8')).toBe('<PathOfBuilding2/>');
  });

  it('imports a character JSON and reports the saved path', async () => {
    let received: unknown;
    const api = {
      importCharacterJson: async (character: unknown) => { received = character; return { xml: '<PathOfBuilding2/>' }; },
      loadBuildXml: async () => ({ ok: true }),
      saveBuild: async (file: string) => ({ path: file, size: 42 }),
    };
    const text = textOf(await handleImportCharacter(ctx(api), { character_json: { character: { level: 90 } }, build_name: 'x' }));
    expect(received).toEqual({ level: 90 });
    expect(text).toContain('Imported character');
  });

  it('prints labeled calcs rows', async () => {
    const api = {
      calcsRows: async () => ({ count: 1, sections: [{ id: 'a', label: 'Offence', subsections: [] }], rows: [
        { stat: 'CombinedDPS', label: 'Combined DPS', value: 1234, display: 1234 },
      ] }),
    };
    const text = textOf(await handlePob2Calcs(ctx(api), {}));
    expect(text).toContain('Combined DPS');
    expect(text).toContain('1,234');
    expect(text).toContain('Sections: Offence');
  });

  it('prints local item DB rows', async () => {
    const api = {
      itemDb: async () => ({ total: 1, returned: 1, items: [{ source: 'unique', name: 'Headhunter', baseName: 'Leather Belt' }] }),
    };
    const text = textOf(await handlePob2ItemDb(ctx(api), { source: 'unique' }));
    expect(text).toContain('[unique] Headhunter — Leather Belt');
  });

  it('prints rune sockets and valid runes', async () => {
    const api = {
      runes: async () => ({ slot: 'Helmet', item: 'Helm', socketCount: 2, runes: ['Iron Rune', 'None'], valid: [{ name: 'Iron Rune' }] }),
    };
    const text = textOf(await handlePob2Runes(ctx(api), { action: 'list', slot: 'Helmet' }));
    expect(text).toContain('[1] Iron Rune');
    expect(text).toContain('Valid runes:');
  });

  it('prints party fields', async () => {
    const api = {
      party: async () => ({ enableExportBuffs: false, data: { aura: 'Hatred' } }),
    };
    const text = textOf(await handlePob2Party(ctx(api), { action: 'get' }));
    expect(text).toContain('aura: Hatred');
  });

  it('lists bases and creates a crafted item', async () => {
    const api = {
      craft: async (params: Record<string, unknown>) => params.action === 'list_bases'
        ? { total: 1, returned: 1, bases: [{ name: 'Crimson Amulet', type: 'Amulet' }] }
        : { item: 'Probe', base: 'Crimson Amulet', rarity: 'RARE', id: 5, raw: 'Rarity: RARE\nProbe\nCrimson Amulet' },
    };
    const list = textOf(await handlePob2Craft(ctx(api), { action: 'list_bases', query: 'Crimson' }));
    expect(list).toContain('Crimson Amulet (Amulet)');
    const created = textOf(await handlePob2Craft(ctx(api), { action: 'create_item', base: 'Crimson Amulet' }));
    expect(created).toContain('Created Probe');
  });

  it('lists build files through buildService', async () => {
    const api = { buildService: { listBuilds: async () => ['a.xml', 'b.xml'] } };
    const text = textOf(await handlePob2Builds({ pobDirectory: '/tmp', buildService: api.buildService }, { action: 'list' }));
    expect(text).toContain('1. a.xml');
    expect(text).toContain('2. b.xml');
  });

  it('prints undo status and audits points/items/sockets/cost', async () => {
    const undoApi = {
      undoRedo: async () => ({ tab: 'items', canUndo: true, canRedo: false, undoDepth: 2, redoDepth: 0 }),
    };
    expect(textOf(await handlePob2Undo(ctx(undoApi), { tab: 'items', action: 'status' }))).toContain('can undo true');

    const auditApi = {
      getTree: async () => ({ pointsBudget: 123, commonPointsUsed: 120, ascendancyPointsUsed: 8, ascendancyPointsMax: 8 }),
      getBuildInfo: async () => ({ level: 93 }),
      getItems: async () => [
        { slot: 'Helmet', shown: true, raw: 'Rarity: RARE\nHelmet\nImplicits: 3\nSockets: S', name: 'Helm' },
        { slot: 'Body Armour', shown: true, raw: 'Rarity: RARE\nBody\nImplicits: 3\n{enchant}{rune}A\n{enchant}{rune}B\n+1 base\nSockets: S S', name: 'Body' },
      ],
      getSkills: async () => ({ groups: [{ slot: 'Helmet', enabled: true, gems: [{ name: 'A', enabled: true }] }] }),
      getStats: async () => ({ ManaPerSecondCost: 0, ManaRegenRecovery: 10, ManaLeechGainRate: 0, ManaOnHitRate: 0, ManaCost: 0, ManaUnreserved: 100, LifePerSecondCost: 0, LifeRegenRecovery: 0, LifeLeechGainRate: 0 }),
    };
    const text = textOf(await handlePob2Audit(ctx(auditApi), { action: 'all' }));
    expect(text).toContain('spare 3');
    expect(text).toContain('OK  Helmet');
    expect(text).toContain('Audit: PASS');
  });
});

describe('tree version handlers', () => {
  it('lists versions and marks the current one', async () => {
    const api = {
      listTreeVersions: async () => ({
        latest: '0_5', current: '0_5', versions: [
          { id: '0_4', display: '0.4', latest: false, current: false },
          { id: '0_5', display: '0.5', latest: true, current: true },
        ],
      }),
    };
    const text = textOf(await handleListTreeVersions(ctx(api)));
    expect(text).toContain('* 0_5');
    expect(text).toContain('(latest)');
  });

  it('converts and prints the spec list', async () => {
    const api = {
      convertTreeVersion: async () => ({
        version: '0_4', removed: false,
        specs: [{ index: 2, title: 'Converted', active: true, treeVersion: '0_4' }],
      }),
    };
    const text = textOf(await handleConvertTreeVersion(ctx(api), { version: '0_4', remove: false }));
    expect(text).toContain('old spec kept');
    expect(text).toContain('* [2] Converted — 0_4');
  });
});
