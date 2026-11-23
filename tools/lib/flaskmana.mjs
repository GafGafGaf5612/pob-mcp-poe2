// Mana two full mana flasks give at the start of a fight: best mana flask base the character can use (PoB Data/Bases/flask.lua),
// uses = floor(max charges / charges per use). Campaign fights: flasks refill on kills, so this is the budget for one long fight.
const T = [[1, 50, 24, 6], [3, 70, 30, 7], [6, 90, 35, 8], [12, 120, 36, 9], [18, 170, 30, 7], [24, 250, 36, 8], [30, 350, 38, 8], [36, 480, 35, 7], [42, 700, 30, 6], [50, 1100, 35, 7], [60, 1400, 42, 8], [65, 1800, 42, 8]];
export function flaskMana(L, n = 2) { let b = T[0]; for (const r of T) if (r[0] <= L) b = r; return n * b[1] * Math.floor(b[2] / b[3]); }
