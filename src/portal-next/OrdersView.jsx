// Історія замовлень на десктопі: ліворуч пошук і фільтри, праворуч список.
import React, { useEffect, useMemo, useState } from 'react';
import OrderHistory from '../OrderHistory.jsx';
import useDebouncedValue from '../admin/hooks/useDebouncedValue.js';
import {
  brandFacets, brandKey, filterOrders, orderTimeMs, periodStartMs, queryTokens, itemMatchesQuery, statusFacets,
} from '../utils/orderSearch.js';

const PERIODS = [
  { id: '0', label: 'Весь час' },
  { id: '3', label: '3 місяці' },
  { id: '6', label: '6 місяців' },
  { id: '12', label: '12 місяців' },
];

function toggleInSet(set, value) {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

export default function OrdersView({ session, onRepeat, focusOrderId }) {
  const { orders, hasMoreOrders, isDeepLoadingOrders, loadOrdersDeep } = session;
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState('0');
  const [brands, setBrands] = useState(() => new Set());
  const [statuses, setStatuses] = useState(() => new Set());
  const debouncedQuery = useDebouncedValue(query, 400);

  const tokens = useMemo(() => queryTokens(debouncedQuery), [debouncedQuery]);
  const sinceMs = useMemo(() => periodStartMs(period), [period]);
  const active = Boolean(tokens.length || brands.size || statuses.size || sinceMs);
  const itemFilterActive = Boolean(tokens.length || brands.size);

  useEffect(() => {
    if (active) loadOrdersDeep({ sinceMs });
  }, [active, sinceMs, loadOrdersDeep]);

  const rows = useMemo(
    () => filterOrders(orders, { query: debouncedQuery, brands, statuses, sinceMs }),
    [orders, debouncedQuery, brands, statuses, sinceMs]
  );
  const brandList = useMemo(
    () => brandFacets(orders, { query: debouncedQuery, statuses, sinceMs, selected: brands }),
    [orders, debouncedQuery, statuses, sinceMs, brands]
  );
  const statusList = useMemo(() => statusFacets(orders, { selected: statuses }), [orders, statuses]);
  const matchedByOrder = useMemo(() => new Map(rows.map((row) => [row.order.id, row.matched])), [rows]);

  const oldest = orderTimeMs(orders[orders.length - 1]);
  const canSearchDeeper = active && hasMoreOrders && !isDeepLoadingOrders && !(sinceMs && oldest && oldest < sinceMs);

  const highlightItem = itemFilterActive
    ? (item) => (!brands.size || brands.has(brandKey(item.brand))) && itemMatchesQuery(item, tokens)
    : null;

  const orderExtra = itemFilterActive
    ? (order) => {
      const matched = matchedByOrder.get(order.id) || [];
      if (!matched.length) return null;
      const shown = matched.slice(0, 3);
      return (
        <p className="mt-1 text-sm text-amber-800">
          {shown.map((item) => {
            const name = String(item.name || item.id || '');
            const brand = String(item.brand || '');
            return brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${name}` : name;
          }).join(' · ')}
          {matched.length > shown.length ? ` · ще ${matched.length - shown.length}` : ''}
        </p>
      );
    }
    : null;

  const reset = () => {
    setQuery('');
    setPeriod('0');
    setBrands(new Set());
    setStatuses(new Set());
  };

  return (
    <div className="md:grid md:grid-cols-[clamp(15rem,19vw,19rem)_minmax(0,1fr)] md:gap-4">
      <aside className="min-w-0 md:sticky md:top-32 md:self-start">
        <div className="max-h-[calc(100vh-9rem)] space-y-4 overflow-auto rounded-2xl border border-stone-200 bg-white p-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-stone-900">Пошук по замовленнях</h2>
            <button type="button" className="text-sm text-stone-500 hover:text-stone-800 disabled:opacity-40" disabled={!query && !brands.size && !statuses.size && period === '0'} onClick={reset}>
              Скинути
            </button>
          </div>

          <div>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Бренд, артикул або назва"
              aria-label="Пошук по замовленнях"
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"
            />
            <p className="mt-1 text-[11px] text-stone-400">Усі слова шукаються в одній позиції. Також можна ввести номер замовлення.</p>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Період</h3>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-stone-200 px-2 py-1.5 text-sm"
            >
              {PERIODS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </div>

          {statusList.length > 1 ? (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Статус</h3>
              <div className="mt-1.5 space-y-0.5">
                {statusList.map((item) => (
                  <label key={item.status} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm text-stone-700 hover:bg-stone-50">
                    <input type="checkbox" className="h-4 w-4 rounded border-stone-300 text-indigo-700" checked={item.active} onChange={() => setStatuses((cur) => toggleInSet(cur, item.status))} />
                    <span className="min-w-0 flex-1 truncate">{item.status}</span>
                    <span className="text-[11px] text-stone-400">{item.count}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          {brandList.length ? (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Бренд</h3>
              <div className="mt-1.5 max-h-64 space-y-0.5 overflow-auto rounded-xl border border-stone-100 p-1">
                {brandList.map((item) => {
                  const empty = !item.active && !item.count;
                  return (
                    <label key={item.key} className={`flex items-center gap-2 rounded-lg px-2 py-1 text-sm ${empty ? 'cursor-not-allowed text-stone-300' : 'cursor-pointer text-stone-700 hover:bg-stone-50'}`}>
                      <input type="checkbox" className="h-4 w-4 rounded border-stone-300 text-indigo-700" checked={item.active} disabled={empty} onChange={() => setBrands((cur) => toggleInSet(cur, item.key))} />
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      <span className="text-[11px] text-stone-400">{item.count}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </aside>

      <section className="min-w-0 max-w-[1100px]">
        <p className="mb-2 px-1 text-sm text-stone-600" aria-live="polite">
          {isDeepLoadingOrders
            ? `Шукаємо в історії… знайдено ${rows.length}`
            : active
              ? `Знайдено замовлень: ${rows.length} (перевірено ${orders.length})`
              : `Показано ${orders.length}${hasMoreOrders ? '+' : ''} замовлень`}
        </p>
        <OrderHistory
          orders={rows.map((row) => row.order)}
          onFetchMore={session.loadMoreOrders}
          hasMore={!active && hasMoreOrders}
          isFetchingMore={session.isLoadingMoreOrders}
          selectedCurrency={session.selectedCurrency}
          uahRate={session.uahRate}
          onRepeat={onRepeat}
          focusOrderId={focusOrderId}
          title={active ? 'Результати пошуку' : 'Історія замовлень'}
          emptyText={active ? 'Нічого не знайдено. Змініть слова пошуку або зніміть частину фільтрів.' : 'У вас ще немає жодного замовлення.'}
          orderExtra={orderExtra}
          highlightItem={highlightItem}
        />
        {canSearchDeeper ? (
          <div className="mt-3 rounded-2xl border border-dashed border-stone-300 bg-white px-4 py-3 text-center text-sm text-stone-600">
            Перевірено останні {orders.length} замовлень, є старіші.
            <button type="button" className="ml-2 font-medium text-indigo-700 hover:underline" onClick={() => loadOrdersDeep({ sinceMs })}>
              Шукати глибше
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
