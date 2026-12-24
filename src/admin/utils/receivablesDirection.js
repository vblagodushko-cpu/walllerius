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

export function hasAmounts(map) {
  return Object.keys(map || {}).length > 0;
}

export function listReceivableRows(rows, includeCredit) {
  return (rows || []).filter((row) => hasAmounts(row?.owed) || (includeCredit && hasAmounts(row?.credit)));
}

function sumAmounts(rows, key) {
  const totals = {};
  (rows || []).forEach((row) => {
    Object.entries(row?.[key] || {}).forEach(([currency, amount]) => {
      totals[currency] = Math.round(((totals[currency] || 0) + Number(amount || 0)) * 100) / 100;
    });
  });
  return totals;
}

export function sumOwed(rows) {
  return sumAmounts(rows, "owed");
}

export function sumCredit(rows) {
  return sumAmounts(rows, "credit");
}

export function receivableSortValue(row, currency, includeCredit) {
  const owed = Number(row?.owed?.[currency] || 0);
  if (owed) return owed;
  if (includeCredit) return -Number(row?.credit?.[currency] || 0);
  return 0;
}
