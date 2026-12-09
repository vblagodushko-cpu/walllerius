import React, { useMemo, useRef, useState } from 'react';
import useDebouncedValue from '../admin/hooks/useDebouncedValue.js';
import { groupToleranceChoices } from '../utils/tolerances.js';
import { stockSearchCount, toggleValue } from '../utils/catalogSearch.js';

function FacetChip({ active, count, title, onClick, children }) {
  const empty = !active && !count;
  const tone = active
    ? 'border-indigo-700 bg-indigo-700 text-white'
    : empty
      ? 'cursor-not-allowed border-stone-100 bg-stone-50 text-stone-300'
      : 'border-stone-200 bg-white text-stone-700 hover:border-indigo-300';
  return (
    <button
      type="button"
      title={title || undefined}
      aria-pressed={active}
      disabled={empty}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-sm ${tone}`}
    >
      <span>{children}</span>
      <span className={`text-[11px] ${active ? 'text-indigo-100' : 'text-stone-400'}`}>{count}</span>
    </button>
  );
}

function Section({ title, hint, children }) {
  return (
    <section>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">{title}</h3>
      {hint ? <p className="mt-0.5 text-[11px] text-stone-400">{hint}</p> : null}
      <div className="mt-2">{children}</div>
    </section>
  );
}

function builtAtLabel(ms) {
  if (!ms) return '';
  const date = new Date(ms);
  const sameDay = date.toDateString() === new Date().toDateString();
  const time = date.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `сьогодні о ${time}` : `${date.toLocaleDateString('uk-UA')} о ${time}`;
}

export default function StockSearchPanel({ index, loading, error, onReload, result, selection, onChange, visibility, onShow }) {
  const [brandQuery, setBrandQuery] = useState('');
  const [toleranceSystem, setToleranceSystem] = useState('');
  const bodyRef = useRef(null);
  const debouncedBrandQuery = useDebouncedValue(brandQuery, 400);
  const selected = stockSearchCount(selection);

  const brands = useMemo(() => {
    const list = result?.brands || [];
    const q = debouncedBrandQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) => item.active || item.name.toLowerCase().includes(q));
  }, [result, debouncedBrandQuery]);

  if (!index) {
    return (
      <div className="px-2 py-3 text-sm">
        {loading ? <p className="text-stone-500">Завантаження…</p> : null}
        {error ? (
          <div className="text-red-700">
            <p>{error}</p>
            {onReload ? <button type="button" className="mt-1 text-indigo-700" onClick={onReload}>Повторити</button> : null}
          </div>
        ) : null}
      </div>
    );
  }

  const patch = (next) => onChange((current) => ({ ...current, ...next }));
  const systems = result?.tolerances || [];
  const activeTolerance = new Set(selection.tolerances || []);
  const systemWithPick = systems.find((group) => group.choices.some((choice) => activeTolerance.has(choice.tag)));
  const systemPick = systems.some((group) => group.system === toleranceSystem)
    ? toleranceSystem
    : (systemWithPick || systems.find((group) => group.count) || systems[0])?.system || '';
  const systemChoices = systems.find((group) => group.system === systemPick)?.choices || [];
  const scope = visibility?.withPartners ? 'Мій склад і партнери' : 'Мій склад';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-baseline justify-between gap-2 px-1">
        <p className="text-sm font-semibold text-stone-900">
          {selected ? `Знайдено ${result?.total ?? 0}` : `Усього ${result?.total ?? 0}`}
        </p>
        <button
          type="button"
          className="text-sm text-stone-500 hover:text-stone-800 disabled:opacity-40"
          disabled={!selected}
          onClick={() => {
            onChange(() => ({ category: '', brands: [], viscosity: [], packs: [], tolerances: [] }));
            setBrandQuery('');
            bodyRef.current?.scrollTo({ top: 0 });
          }}
        >
          Скинути
        </button>
      </div>
      <p className="px-1 text-[11px] leading-snug text-stone-400">
        {scope}{visibility?.inStockOnly ? ', лише наявні' : ''}. Товари з майстер-карткою.
        {index.builtAt ? ` Дані ${builtAtLabel(index.builtAt)}.` : ''}
      </p>

      <div ref={bodyRef} className="mt-3 min-h-0 flex-1 space-y-4 overflow-auto pb-3 pr-1">
        <Section title="Категорія">
          <div className="flex flex-wrap gap-1.5">
            {(result?.categories || []).map((item) => (
              <FacetChip
                key={item.name}
                active={item.active}
                count={item.count}
                onClick={() => patch({ category: item.active ? '' : item.name })}
              >
                {item.name}
              </FacetChip>
            ))}
          </div>
        </Section>

        <Section title="Бренд" hint={selection.brands?.length ? `Вибрано: ${selection.brands.length}` : 'Можна кілька'}>
          <input
            type="search"
            value={brandQuery}
            onChange={(e) => setBrandQuery(e.target.value)}
            placeholder="Пошук бренда"
            className="mb-1.5 w-full rounded-xl border border-stone-200 px-3 py-1.5 text-sm outline-none focus:border-indigo-400"
          />
          <div className="max-h-56 space-y-0.5 overflow-auto rounded-xl border border-stone-100 p-1">
            {brands.map((item) => {
              const empty = !item.active && !item.count;
              return (
                <label
                  key={item.name}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1 text-sm ${empty ? 'cursor-not-allowed text-stone-300' : 'cursor-pointer text-stone-700 hover:bg-stone-50'}`}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-stone-300 text-indigo-700"
                    checked={item.active}
                    disabled={empty}
                    onChange={() => patch({ brands: toggleValue(selection.brands, item.name) })}
                  />
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  <span className="text-[11px] text-stone-400">{item.count}</span>
                </label>
              );
            })}
            {brands.length === 0 ? <p className="px-2 py-1 text-sm text-stone-500">Нічого не знайдено</p> : null}
          </div>
        </Section>

        {result?.viscosity?.length ? (
          <Section title="В’язкість" hint="Будь-яка з вибраних">
            <div className="flex flex-wrap gap-1.5">
              {result.viscosity.map((item) => (
                <FacetChip
                  key={item.tag}
                  active={item.active}
                  count={item.count}
                  onClick={() => patch({ viscosity: toggleValue(selection.viscosity, item.tag) })}
                >
                  {item.label}
                </FacetChip>
              ))}
            </div>
          </Section>
        ) : null}

        {result?.packs?.length ? (
          <Section title="Фасовка, л" hint="Будь-яка з вибраних">
            <div className="flex flex-wrap gap-1.5">
              {result.packs.map((item) => (
                <FacetChip
                  key={item.id}
                  title={item.title}
                  active={item.active}
                  count={item.count}
                  onClick={() => patch({ packs: toggleValue(selection.packs, item.id) })}
                >
                  {item.label}
                </FacetChip>
              ))}
            </div>
          </Section>
        ) : null}

        {systems.length ? (
          <Section title="Допуски" hint="Кожен вибраний допуск обов’язковий">
            <div className="flex flex-wrap gap-1">
              {systems.map((group) => (
                <button
                  key={group.system}
                  type="button"
                  title={group.label}
                  onClick={() => setToleranceSystem(group.system)}
                  className={`rounded-lg px-2 py-1 text-xs font-medium ${
                    group.system === systemPick
                      ? 'bg-stone-900 text-white'
                      : group.count
                        ? 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                        : 'bg-stone-50 text-stone-300'
                  }`}
                >
                  {group.system}
                  {group.choices.some((choice) => choice.active) ? ' •' : ''}
                </button>
              ))}
            </div>
            <div className="mt-2 space-y-2">
              {groupToleranceChoices(systemChoices).map((group) => (
                <div key={group.name || 'codes'}>
                  {group.name ? (
                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">{group.name}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-1.5">
                    {group.choices.map((choice) => (
                      <FacetChip
                        key={choice.tag}
                        title={choice.title}
                        active={choice.active}
                        count={choice.count}
                        onClick={() => patch({ tolerances: toggleValue(selection.tolerances, choice.tag) })}
                      >
                        {choice.label}
                      </FacetChip>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Section>
        ) : null}
      </div>

      <div className="border-t border-stone-100 pt-2 md:hidden">
        <button
          type="button"
          className="w-full rounded-xl bg-indigo-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          disabled={!selected}
          onClick={onShow}
        >
          {selected ? `Показати ${result?.total ?? 0}` : 'Оберіть параметри'}
        </button>
      </div>
    </div>
  );
}
