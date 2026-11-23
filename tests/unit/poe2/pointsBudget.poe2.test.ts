import { checkPointBudget, remainingPoints } from "../../../src/services/pointBudget";

describe("PoE2 point budget", () => {
  test("123 common points and 8 ascendancy points are legal", () => {
    const result = checkPointBudget({
      commonPointsUsed: 123,
      pointsBudget: 123,
      ascendancyPointsUsed: 8,
      secondaryAscendancyPointsUsed: 0,
    });
    expect(result.legal).toBe(true);
    expect(result.spare).toBe(0);
    expect(result.overBy).toBe(0);
  });

  test("one extra common point is flagged", () => {
    const result = checkPointBudget({
      commonPointsUsed: 124,
      pointsBudget: 123,
      ascendancyPointsUsed: 8,
    });
    expect(result.legal).toBe(false);
    expect(result.overBy).toBe(1);
  });

  test("a ninth ascendancy point is flagged separately", () => {
    const result = checkPointBudget({
      commonPointsUsed: 100,
      pointsBudget: 123,
      ascendancyPointsUsed: 9,
      secondaryAscendancyPointsUsed: 8,
    });
    expect(result.legal).toBe(false);
    expect(result.ascendancyOverBy).toBe(1);
    expect(result.secondaryAscendancyOverBy).toBe(0);
  });

  test("remaining points never go below zero", () => {
    expect(remainingPoints(123, 120)).toBe(3);
    expect(remainingPoints(123, 123)).toBe(0);
    expect(remainingPoints(123, 10)).toBe(113);
  });
});
