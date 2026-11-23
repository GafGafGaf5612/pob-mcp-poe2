/**
 * One shape for "this tool exists but the mechanic is absent in PoE2".
 *
 * Plan 3's acceptance requires every tool either to work or to say
 * `notSupported` with a reason; a thrown error reads as a bug.
 */
export function notSupported(
  tool: string,
  reason: string,
): { content: Array<{ type: 'text'; text: string }> } {
  return {
    content: [{ type: 'text', text: `notSupported: ${tool} — ${reason}` }],
  };
}
