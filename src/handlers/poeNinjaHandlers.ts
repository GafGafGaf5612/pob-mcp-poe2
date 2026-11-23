import { wrapHandler } from '../utils/errorHandling.js';
import { notSupported } from '../utils/notSupported.js';
import { PoeNinjaClient } from '../services/poeNinjaClient.js';

interface PoeNinjaContext {
  ninjaClient: PoeNinjaClient;
}

/**
 * Get current currency exchange rates (PoE2 economy).
 *
 * Rates are shown as "units per 1 <primary>" because the feed's primary is not
 * fixed (Divine in the 2026-11-23 snapshot, Exalted in earlier ones).
 */
export async function handleGetCurrencyRates(
  context: PoeNinjaContext,
  args: {
    league: string;
  }
): Promise<{
  content: Array<{
    type: string;
    text: string;
  }>;
}> {
  return wrapHandler('get currency rates', async () => {
    const { league } = args;
    const overview = await context.ninjaClient.getEconomyOverview(league);
    const nameById = new Map(overview.items.map((item) => [item.id, item.name]));

    let output = `=== PoE2 Currency Exchange Rates ===\n`;
    output += `League: ${league}\n`;
    output += `Primary currency: ${overview.primary} (secondary: ${overview.secondary || 'n/a'})\n`;
    output += `Last Updated: ${new Date().toISOString()}\n\n`;
    output += `1 ${overview.primary} buys:\n`;

    const rows = overview.lines
      .filter((line) => line.id !== overview.primary)
      .map((line) => ({
        name: nameById.get(line.id) ?? line.id,
        units: line.unitsPerPrimary,
      }))
      .sort((a, b) => b.units - a.units);

    for (const row of rows) {
      if (row.units >= 1) {
        output += `  ${row.units.toFixed(4)} ${row.name}\n`;
      } else {
        output += `  ${row.units.toFixed(8)} ${row.name}\n`;
      }
    }

    output += `\nTotal currencies: ${overview.lines.length}\n`;
    output += `\nNote: rates are from poe.ninja's PoE2 exchange and update hourly. `;
    output += `The feed quotes one rate per currency against ${overview.primary}; it is not a bid/ask spread.\n`;

    return {
      content: [
        {
          type: 'text',
          text: output,
        },
      ],
    };
  });
}

/**
 * Find currency arbitrage opportunities.
 *
 * The PoE2 exchange feed has a single rate per currency, so every round trip is
 * exactly 1.0 by construction. Reporting "opportunities" from it would be
 * fabricated; say so instead.
 */
export async function handleFindArbitrage(
  _context: PoeNinjaContext,
  _args: {
    league: string;
    min_profit_percent?: number;
  }
): Promise<{
  content: Array<{
    type: string;
    text: string;
  }>;
}> {
  return notSupported(
    'find_arbitrage_opportunities',
    'the PoE2 poe.ninja feed publishes one rate per currency (no bid/ask spread)',
  );
}

/**
 * Calculate profit for a specific trading chain.
 */
export async function handleCalculateTradingProfit(
  context: PoeNinjaContext,
  args: {
    league: string;
    currency_chain: string[];
    start_amount?: number;
  }
): Promise<{
  content: Array<{
    type: string;
    text: string;
  }>;
}> {
  return wrapHandler('calculate trading profit', async () => {
    const { league, currency_chain, start_amount = 1 } = args;

    if (currency_chain.length < 2) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Error: Currency chain must have at least 2 currencies.',
          },
        ],
      };
    }

    const overview = await context.ninjaClient.getEconomyOverview(league);
    const rateMap = await context.ninjaClient.getExchangeMap(league);

    let output = `=== Trading Chain Profit Calculation ===\n`;
    output += `League: ${league}\n`;
    output += `Chain: ${currency_chain.join(' → ')}\n`;
    output += `Starting Amount: ${start_amount}\n`;
    output += `Rates are poe.ninja's single-rate quotes against ${overview.primary}.\n\n`;

    let currentAmount = start_amount;
    let currentCurrency = currency_chain[0];
    output += `Start: ${currentAmount.toFixed(4)} ${currentCurrency}\n\n`;

    let chainBroken = false;
    for (let i = 1; i < currency_chain.length; i++) {
      const toCurrency = currency_chain[i];
      const fromRate = rateMap.get(currentCurrency);
      const toRate = rateMap.get(toCurrency);

      if (!fromRate) {
        output += `❌ Error: Currency "${currentCurrency}" not found in rate data.\n`;
        chainBroken = true;
        break;
      }
      if (!toRate) {
        output += `❌ Error: Currency "${toCurrency}" not found in rate data.\n`;
        chainBroken = true;
        break;
      }

      const primaryValue = currentAmount / fromRate;
      const newAmount = primaryValue * toRate;
      output += `${i}. ${currentCurrency} → ${toCurrency}\n`;
      output += `   ${currentAmount.toFixed(4)} ${currentCurrency} ÷ ${fromRate.toFixed(6)} = ${primaryValue.toFixed(6)} ${overview.primary}\n`;
      output += `   ${primaryValue.toFixed(6)} ${overview.primary} × ${toRate.toFixed(6)} = ${newAmount.toFixed(4)} ${toCurrency}\n\n`;

      currentAmount = newAmount;
      currentCurrency = toCurrency;
    }

    if (chainBroken) {
      output += `\nChain incomplete: conversion stopped at ${currentCurrency}. No final result.\n`;
      return { content: [{ type: 'text', text: output }] };
    }

    const finalCurrency = currency_chain[currency_chain.length - 1];
    const startCurrency = currency_chain[0];
    output += `Result: ${currentAmount.toFixed(4)} ${finalCurrency}\n\n`;

    if (startCurrency === finalCurrency) {
      const profit = currentAmount - start_amount;
      const profitPercent = ((currentAmount / start_amount - 1) * 100);
      output += `=== Profit Analysis ===\n`;
      output += `Started with: ${start_amount} ${startCurrency}\n`;
      output += `Ended with:   ${currentAmount.toFixed(4)} ${finalCurrency}\n`;
      output += `Profit:       ${profit.toFixed(4)} ${finalCurrency} (${profitPercent.toFixed(2)}%)\n\n`;
      output += `This is a rate conversion, not an executable spread: the PoE2 feed has no bid/ask.\n`;
    }

    return {
      content: [
        {
          type: 'text',
          text: output,
        },
      ],
    };
  });
}
