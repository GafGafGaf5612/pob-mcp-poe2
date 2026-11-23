import {
  TradeQuery,
  StatFilterGroup,
  ResistanceRequirements,
  SearchOptions,
} from '../types/tradeTypes.js';

/**
 * Builder class for constructing Path of Exile Trade API queries
 *
 * Provides a fluent API for building complex trade queries with:
 * - Item type and name filtering
 * - Price ranges
 * - Stat requirements
 * - Socket/link requirements
 * - Resistance requirements
 * - Online-only filtering
 */
export class TradeQueryBuilder {
  private query: TradeQuery = {
    query: {
      status: { option: 'available' },
      filters: {},
    },
  };

  /**
   * Set item name filter
   */
  withName(name: string): this {
    this.query.query.name = name;
    return this;
  }

  /**
   * Set item type filter (base type or category)
   */
  withType(type: string): this {
    // Map generic PoE2 categories to trade2 category ids.
    const categoryMap: Record<string, string> = {
      'boots': 'armour.boots',
      'gloves': 'armour.gloves',
      'helmet': 'armour.helmet',
      'body armour': 'armour.chest',
      'chest': 'armour.chest',
      'shield': 'armour.shield',
      'buckler': 'armour.buckler',
      'focus': 'armour.focus',
      'quiver': 'armour.quiver',
      'ring': 'accessory.ring',
      'amulet': 'accessory.amulet',
      'belt': 'accessory.belt',
      'jewel': 'jewel',
      'life flask': 'flask.life',
      'mana flask': 'flask.mana',
      'charm': 'flask.charm',
      'flask': 'flask',
      'bow': 'weapon.bow',
      'crossbow': 'weapon.crossbow',
      'claw': 'weapon.claw',
      'dagger': 'weapon.dagger',
      'wand': 'weapon.wand',
      'sceptre': 'weapon.sceptre',
      'staff': 'weapon.staff',
      'quarterstaff': 'weapon.warstaff',
      'warstaff': 'weapon.warstaff',
      'spear': 'weapon.spear',
      'flail': 'weapon.flail',
      'one hand sword': 'weapon.onesword',
      'two hand sword': 'weapon.twosword',
      'one hand axe': 'weapon.oneaxe',
      'two hand axe': 'weapon.twoaxe',
      'one hand mace': 'weapon.onemace',
      'two hand mace': 'weapon.twomace',
      'waystone': 'map.waystone',
      'tablet': 'map.tablet',
      'talisman': 'weapon.talisman',
      'rod': 'weapon.rod',
      'active gem': 'gem.activegem',
      'support gem': 'gem.supportgem',
      'meta gem': 'gem.metagem',
      'sanctum relic': 'sanctum.relic',
      'fragment': 'map.fragment',
      'breachstone': 'map.breachstone',
      'rune': 'currency.rune',
      'soul core': 'currency.soulcore',
      'omen': 'currency.omen',
    };

    const typeLower = type.toLowerCase();
    const category = categoryMap[typeLower];

    if (category) {
      // Use category filter for generic types
      this.withCategory(category);
    } else {
      // Use specific base type
      this.query.query.type = type;
    }

    return this;
  }

  /**
   * Set item category filter
   */
  withCategory(category: string): this {
    if (!this.query.query.filters) {
      this.query.query.filters = {};
    }
    if (!this.query.query.filters.type_filters) {
      this.query.query.filters.type_filters = {};
    }
    if (!this.query.query.filters.type_filters.filters) {
      this.query.query.filters.type_filters.filters = {};
    }

    this.query.query.filters.type_filters.filters.category = {
      option: category,
    };

    return this;
  }

  /**
   * Set search term (generic search)
   */
  withTerm(term: string): this {
    this.query.query.term = term;
    return this;
  }

  /**
   * Filter by online status
   * - 'available': Shows both instant buyout and in-person trade items (recommended)
   * - 'online': Only shows items from currently online sellers
   * - 'onlineleague': Only shows items from sellers online in the same league
   * - 'any': Shows all items regardless of seller status
   */
  withOnlineStatus(status: 'available' | 'online' | 'onlineleague' | 'securable' | 'any'): this {
    this.query.query.status = { option: status };
    return this;
  }

  /**
   * Set sale type filter
   */
  withSaleType(saleType: 'priced' | 'unpriced' | 'any' = 'any'): this {
    if (!this.query.query.filters) {
      this.query.query.filters = {};
    }
    if (!this.query.query.filters.trade_filters) {
      this.query.query.filters.trade_filters = {};
    }
    if (!this.query.query.filters.trade_filters.filters) {
      this.query.query.filters.trade_filters.filters = {};
    }

    // Only set sale_type if not 'any' - omitting it allows all types
    if (saleType !== 'any') {
      this.query.query.filters.trade_filters.filters.sale_type = {
        option: saleType,
      };
    }

    return this;
  }

  /**
   * Set price range filter.
   *
   * PoE2: omitting `currency` means "Exalted Orb Equivalent"; `'chaos'` is the
   * Chaos Orb, not an alias for Exalted.
   */
  withPriceRange(min?: number, max?: number, currency?: string): this {
    if (!this.query.query.filters) {
      this.query.query.filters = {};
    }
    if (!this.query.query.filters.trade_filters) {
      this.query.query.filters.trade_filters = {};
    }
    if (!this.query.query.filters.trade_filters.filters) {
      this.query.query.filters.trade_filters.filters = {};
    }

    this.query.query.filters.trade_filters.filters.price = {
      min,
      max,
      ...(currency !== undefined ? { option: currency } : {}),
    };

    return this;
  }

  /** Set the requested rarity without broadening it to all non-unique items. */
  withRarity(rarity: 'normal' | 'magic' | 'rare' | 'unique' | 'any'): this {
    if (!this.query.query.filters) {
      this.query.query.filters = {};
    }
    if (!this.query.query.filters.type_filters) {
      this.query.query.filters.type_filters = {};
    }
    if (!this.query.query.filters.type_filters.filters) {
      this.query.query.filters.type_filters.filters = {};
    }

    this.query.query.filters.type_filters.filters.rarity = {
      option: rarity,
    };

    return this;
  }

  /**
   * Set item level range
   */
  withItemLevel(min?: number, max?: number): this {
    if (!this.query.query.filters) {
      this.query.query.filters = {};
    }
    if (!this.query.query.filters.type_filters) {
      this.query.query.filters.type_filters = {};
    }
    if (!this.query.query.filters.type_filters.filters) {
      this.query.query.filters.type_filters.filters = {};
    }

    this.query.query.filters.type_filters.filters.ilvl = {
      min,
      max,
    };

    return this;
  }

  /**
   * Set link requirement
   */
  withLinks(_min?: number, _max?: number): this {
    throw new Error('PoE2 items have no links; use support slots');
  }

  /**
   * PoE2 sockets are rune sockets, not coloured gem sockets.
   */
  withSockets(_r?: number, _g?: number, _b?: number, _w?: number): this {
    throw new Error('PoE2 sockets are rune sockets; use withRuneSockets');
  }

  /**
   * Set weapon DPS requirement
   */
  withDPS(min?: number, max?: number): this {
    return this.withEquipment({ dps: { min, max } });
  }

  /**
   * Set physical DPS requirement
   */
  withPDPS(min?: number, max?: number): this {
    return this.withEquipment({ pdps: { min, max } });
  }

  /**
   * Set elemental DPS requirement
   */
  withEDPS(min?: number, max?: number): this {
    return this.withEquipment({ edps: { min, max } });
  }

  /**
   * Add armour/evasion/ES requirements
   */
  withDefenses(armour?: { min?: number; max?: number }, evasion?: { min?: number; max?: number }, es?: { min?: number; max?: number }): this {
    const filters: Record<string, { min?: number; max?: number }> = {};
    if (armour) filters.ar = armour;
    if (evasion) filters.ev = evasion;
    if (es) filters.es = es;
    return this.withEquipment(filters);
  }

  /** PoE2 Spirit on an item (buffs, sceptres, etc.). */
  withSpirit(min?: number, max?: number): this {
    return this.withEquipment({ spirit: { min, max } });
  }

  /** PoE2 rune/augment sockets on an item. */
  withRuneSockets(min?: number, max?: number): this {
    return this.withEquipment({ rune_sockets: { min, max } });
  }

  private withEquipment(filters: Record<string, { min?: number; max?: number }>): this {
    if (!this.query.query.filters) {
      this.query.query.filters = {};
    }
    if (!this.query.query.filters.equipment_filters) {
      this.query.query.filters.equipment_filters = {};
    }
    if (!this.query.query.filters.equipment_filters.filters) {
      this.query.query.filters.equipment_filters.filters = {};
    }
    Object.assign(this.query.query.filters.equipment_filters.filters, filters);
    return this;
  }

  /**
   * Add stat requirements (uses stat IDs from Trade API)
   */
  withStats(stats: Array<{ id: string; min?: number; max?: number }>): this {
    const statFilters: StatFilterGroup = {
      type: 'and',
      filters: stats.map(stat => ({
        id: stat.id,
        value: {
          min: stat.min,
          max: stat.max,
        },
      })),
    };

    if (!this.query.query.stats) {
      this.query.query.stats = [];
    }

    this.query.query.stats.push(statFilters);
    return this;
  }

  /**
   * Add resistance requirements
   * Uses pseudo stats for total resistances
   */
  withResistances(resists: ResistanceRequirements): this {
    const resistStats: Array<{ id: string; min?: number }> = [];

    if (resists.fire > 0) {
      resistStats.push({
        id: 'pseudo.pseudo_total_fire_resistance',
        min: resists.fire,
      });
    }
    if (resists.cold > 0) {
      resistStats.push({
        id: 'pseudo.pseudo_total_cold_resistance',
        min: resists.cold,
      });
    }
    if (resists.lightning > 0) {
      resistStats.push({
        id: 'pseudo.pseudo_total_lightning_resistance',
        min: resists.lightning,
      });
    }
    if (resists.chaos && resists.chaos > 0) {
      resistStats.push({
        id: 'pseudo.pseudo_total_chaos_resistance',
        min: resists.chaos,
      });
    }

    return this.withStats(resistStats);
  }

  /**
   * Set sort order
   */
  withSort(field: 'price', order: 'asc' | 'desc'): this {
    this.query.sort = {
      [field]: order,
    };
    return this;
  }

  /**
   * Apply common search options
   */
  applyOptions(options: SearchOptions): this {
    if (options.onlineOnly !== false) {
      // Default to 'available' (both instant-buyout and in-person trade items).
      // Callers that want to restrict to instant-buyout-from-online-seller can
      // pass onlineStatus: 'securable' explicitly.
      this.withOnlineStatus(options.onlineStatus ?? 'available');
    }

    // Note: We intentionally do NOT set sale_type filter here.
    // By omitting it, we search for ALL items (both priced instant-buyout items AND unpriced negotiable items).
    // This gives users the full range of available items.

    if (options.minPrice !== undefined || options.maxPrice !== undefined) {
      this.withPriceRange(options.minPrice, options.maxPrice, options.priceCurrency);
    }

    if (options.sort) {
      const [field, order] = options.sort.split('_') as ['price', 'asc' | 'desc'];
      this.withSort(field, order);
    }

    return this;
  }

  /**
   * Build and return the final query
   */
  build(): TradeQuery {
    return JSON.parse(JSON.stringify(this.query)); // Deep clone
  }
}
