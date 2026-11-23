// Legacy PoE1 unit tests predate POB_GAME. Keep their default game as PoE1 so
// they keep using the PoE1 checkout/mac layouts; PoE2 tests pass explicit roots
// (resolvePoE2Layout) or set POB_GAME=poe2 themselves.
if (!process.env.POB_GAME) process.env.POB_GAME = "poe1";
