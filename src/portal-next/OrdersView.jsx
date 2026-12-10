// Історія замовлень на десктопі: ліворуч пошук за періодом і текстом, праворуч список.
import React, { useMemo, useState } from 'react';
import OrderHistory from '../OrderHistory.jsx';
import {
  filterOrders, itemMatchesQuery, presetRange, queryTokens, rangeFromDates, statusFacets,
} from '../utils/orderSearch.js';

const PRESETS = [
  { id: 'month', label: 'Цей місяць' },
  { id: '3m', label: '3 місяці' },
  { id: 'year', label: 'Рік' },
];

function formatDate(value) {
  const [y, m, d] = String(value || '').split('-');
  return y && m && d ? `${d}.${m}.${y}` : '';
}

export default function OrdersView({ session, onRepeat, focusOrderId }) {
  const { orders, hasMoreOrders, fetchOrdersInRange } = session;
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [statuses, setStatuses] = useState(() => new Set());
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [applied, setApplied] = useState(null);
  const [panelOpen, setPanelOpen] = useState(false);

  const tokens = useMemo(() => queryTokens(applied?.text), [applied]);
  const found = applied?.result?.orders || [];
  const rows = useMemo(
    () => (applied ? filterOrders(found, { query: applied.text, statuses }) : []),
    [applied, found, statuses]
  );
  const statusList = useMemo(() => statusFacets(found, { selected: statuses }), [found, statuses]);
  const matchedByOrder = useMemo(() => new Map(rows.map((row) => [row.order.id, row.matched])), [rows]);

  const submit = async (event) => {
    event.preventDefault();
    if (searching) return;
    const range = rangeFromDates(from, to);
    if (range.error) {
      setError(range.error);
      return;
    }
    setError('');
    setSearching(true);
    try {
      const result = await fetchOrdersInRange(range.fromMs, range.toMs);
      setStatuses(new Set());
      setApplied({ text: text.trim(), from, to, result });
      setPanelOpen(false);
    } catch {
      setError('Не вдалося завантажити замовлення. Спробуйте ще раз.');
    } finally {
      setSearching(false);
    }
  };

  const reset = () => {
    setFrom('');
    setTo('');
    setText('');
    setStatuses(new Set());
    setError('');
    setApplied(null);
  };

  const applyPreset = (kind) => {
    const [start, end] = presetRange(kind);
    setFrom(start);
    setTo(end);
    setError('');
  };

  const highlightItem = tokens.length ? (item) => itemMatchesQuery(item, tokens) : null;
  const orderExtra = tokens.length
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

  const inputClass = 'w-full rounded-xl border border-stone-200 px-3 py-1.5 text-sm outline-none focus:border-indigo-400';

  return (
    <div className="md:grid md:grid-cols-[clamp(15rem,19vw,19rem)_minmax(0,1fr)] md:gap-4">
      <aside className="mb-3 min-w-0 md:sticky md:top-32 md:mb-0 md:self-start">
        <button
          type="button"
          aria-expanded={panelOpen}
          onClick={() => setPanelOpen((v) => !v)}
          className="flex w-full items-center justify-between rounded-2xl border border-stone-200 bg-white px-4 py-3 text-left text-sm font-semibold text-stone-900 md:hidden"
        >
          <span>Пошук по замовленнях{applied ? ' · активний' : ''}</span>
          <span className="text-[10px] text-stone-400" aria-hidden="true">{panelOpen ? '▲' : '▼'}</span>
        </button>
        <form onSubmit={submit} className={`${panelOpen ? 'mt-2' : 'hidden'} max-h-[calc(100vh-9rem)] space-y-4 overflow-auto rounded-2xl border border-stone-200 bg-white p-3 md:mt-0 md:block`}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="hidden text-sm font-semibold text-stone-900 md:block">Пошук по замовленнях</h2>
            <button
              type="button"
              className="ml-auto text-sm text-stone-500 hover:text-stone-800 disabled:opacity-40"
              disabled={!applied && !from && !to && !text}
              onClick={reset}
            >
              Скинути
            </button>
          </div>

          <fieldset>
            <legend className="text-xs font-semibold uppercase tracking-wide text-stone-500">Період</legend>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <label className="text-[11px] text-stone-500">
                Від
                <input type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setError(''); }} className={`${inputClass} mt-0.5`} />
              </label>
              <label className="text-[11px] text-stone-500">
                До
                <input type="date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setError(''); }} className={`${inputClass} mt-0.5`} />
              </label>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-xs text-stone-700 hover:border-indigo-300"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </fieldset>

          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-stone-500" htmlFor="orders-text">Артикул або назва</label>
            <input
              id="orders-text"
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Необов’язково"
              className={`${inputClass} mt-1.5`}
            />
            <p className="mt-1 text-[11px] text-stone-400">Усі слова шукаються в одній позиції. Без тексту показуються всі замовлення за період.</p>
          </div>

          {error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}

          <button
            type="submit"
            disabled={searching}
            className="w-full rounded-xl bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-60"
          >
            {searching ? 'Шукаємо…' : 'Шукати'}
          </button>

          {applied && statusList.length > 1 ? (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Статус</h3>
              <div className="mt-1.5 space-y-0.5">
                {statusList.map((item) => (
                  <label key={item.status} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm text-stone-700 hover:bg-stone-50">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-stone-300 text-indigo-700"
                      checked={item.active}
                      onChange={() => setStatuses((cur) => {
                        const next = new Set(cur);
                        if (next.has(item.status)) next.delete(item.status);
                        else next.add(item.status);
                        return next;
                      })}
                    />
                    <span className="min-w-0 flex-1 truncate">{item.status}</span>
                    <span className="text-[11px] text-stone-400">{item.count}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}
        </form>
      </aside>

      <section className="min-w-0 max-w-[1100px]">
        {applied ? (
          <>
            <p className="mb-2 px-1 text-sm text-stone-600" aria-live="polite">
              {formatDate(applied.from)} – {formatDate(applied.to)}: знайдено {rows.length} із {found.length} замовлень
              {applied.text ? ` за запитом «${applied.text}»` : ''}.
              {applied.result.truncated ? ' Показано лише перші 600 замовлень періоду, звузьте період.' : ''}
            </p>
            <OrderHistory
              orders={rows.map((row) => row.order)}
              hasMore={false}
              selectedCurrency={session.selectedCurrency}
              uahRate={session.uahRate}
              onRepeat={onRepeat}
              focusOrderId={focusOrderId}
              title="Результати пошуку"
              emptyText="Нічого не знайдено. Змініть період або слова пошуку."
              orderExtra={orderExtra}
              highlightItem={highlightItem}
            />
          </>
        ) : (
          <OrderHistory
            orders={orders}
            onFetchMore={session.loadMoreOrders}
            hasMore={hasMoreOrders}
            isFetchingMore={session.isLoadingMoreOrders}
            selectedCurrency={session.selectedCurrency}
            uahRate={session.uahRate}
            onRepeat={onRepeat}
            focusOrderId={focusOrderId}
          />
        )}
      </section>
    </div>
  );
}
