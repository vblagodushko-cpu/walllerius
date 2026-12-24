export const NO_DIRECTION = "__none__";

export function clientDirection(address) {
  return String(address || "").trim();
}

export function directionOptions(rows) {
  const values = new Set();
  let hasEmpty = false;
  (rows || []).forEach((row) => {
    const direction = clientDirection(row?.address);
    if (direction) values.add(direction);
    else hasEmpty = true;
  });
  return {
    directions: [...values].sort((a, b) => a.localeCompare(b, "uk")),
    hasEmpty,
  };
}

export function rowMatchesDirection(row, direction) {
  if (!direction) return true;
  const value = clientDirection(row?.address);
  if (direction === NO_DIRECTION) return !value;
  return value === direction;
}

export function sumOwed(rows) {
  const totals = {};
  (rows || []).forEach((row) => {
    Object.entries(row?.owed || {}).forEach(([currency, amount]) => {
      totals[currency] = Math.round(((totals[currency] || 0) + Number(amount || 0)) * 100) / 100;
    });
  });
  return totals;
}
