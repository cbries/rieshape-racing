interface Competitor { rating: number; place: number; time: number | null }

export function eloChanges(drivers: readonly Competitor[]) {
  if (drivers.length < 2 || drivers.every(driver => driver.time === null)) return drivers.map(() => 0);
  return drivers.map((driver, i) => {
    let change = 0;
    for (const [j, opponent] of drivers.entries()) {
      if (i === j) continue;
      const observed = driver.time === opponent.time ? 0.5
        : driver.time === null ? 0 : opponent.time === null || driver.place < opponent.place ? 1 : 0;
      const expected = 1 / (1 + 10 ** ((opponent.rating - driver.rating) / 400));
      change += observed - expected;
    }
    return 32 * change / (drivers.length - 1);
  });
}
