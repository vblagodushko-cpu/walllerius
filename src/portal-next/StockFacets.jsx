// Блоки фільтрів пошуку по параметрах: спільні для мобільної вкладки СКЛАД і рядка фільтрів над результатами.
import React, { useMemo, useState } from 'react';
import useDebouncedValue from '../admin/hooks/useDebouncedValue.js';
import { groupToleranceChoices } from '../utils/tolerances.js';
import { toggleValue } from '../utils/catalogSearch.js';

export const EMPTY_SELECTION = { category: '', brands: [], viscosity: [], packs: [], tolerances: [], text: '' };

export function FacetChip({ active, count, title, onClick, children }) {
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

export function Section({ title, hint, children }) {
  return (
    <section>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">{title}</h3>
      {hint ? <p className="mt-0.5 text-[11px] text-stone-400">{hint}</p> : null}
      <div className="mt-2">{children}</div>
    </section>
  );
}

export function builtAtLabel(ms) {
  if (!ms) return '';
  const date = new Date(ms);
  const sameDay = date.toDateString() === new Date().toDateString();
  const time = date.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `сьогодні о ${time}` : `${date.toLocaleDateString('uk-UA')} о ${time}`;
}

export function scopeLabel(visibility) {
  const scope = visibility?.withPartners ? 'Мій склад і партнери' : 'Мій склад';
  return `${scope}${visibility?.inStockOnly ? ', лише наявні' : ''}`;
}

export function CategoryFacet({ result, onPatch }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {(result?.categories || []).map((item) => (
        <FacetChip
          key={item.name}
          active={item.active}
          count={item.count}
          onClick={() => onPatch({ category: item.active ? '' : item.name })}
        >
          {item.name}
        </FacetChip>
      ))}
    </div>
  );
}

export function BrandFacet({ result, selection, onPatch, listClassName = 'max-h-56', autoFocus = false, availableFirst = false }) {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 400);
  const brands = useMemo(() => {
    const list = result?.brands || [];
    const q = debouncedQuery.trim().toLowerCase();
    const found = q ? list.filter((item) => item.active || item.name.toLowerCase().includes(q)) : list;
    if (!availableFirst) return found;
    const usable = (item) => (item.active || item.count ? 0 : 1);
    return [...found].sort((a, b) => usable(a) - usable(b));
  }, [result, debouncedQuery, availableFirst]);

  return (
    <>
      <input
        type="search"
        value={query}
        autoFocus={autoFocus}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Пошук бренда"
        className="mb-1.5 w-full rounded-xl border border-stone-200 px-3 py-1.5 text-sm outline-none focus:border-indigo-400"
      />
      <div className={`${listClassName} space-y-0.5 overflow-auto rounded-xl border border-stone-100 p-1`}>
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
                onChange={() => onPatch({ brands: toggleValue(selection.brands, item.name) })}
              />
              <span className="min-w-0 flex-1 truncate">{item.name}</span>
              <span className="text-[11px] text-stone-400">{item.count}</span>
            </label>
          );
        })}
        {brands.length === 0 ? <p className="px-2 py-1 text-sm text-stone-500">Нічого не знайдено</p> : null}
      </div>
    </>
  );
}

export function ViscosityFacet({ result, selection, onPatch }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {(result?.viscosity || []).map((item) => (
        <FacetChip
          key={item.tag}
          active={item.active}
          count={item.count}
          onClick={() => onPatch({ viscosity: toggleValue(selection.viscosity, item.tag) })}
        >
          {item.label}
        </FacetChip>
      ))}
    </div>
  );
}

export function PackFacet({ result, selection, onPatch }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {(result?.packs || []).map((item) => (
        <FacetChip
          key={item.id}
          title={item.title}
          active={item.active}
          count={item.count}
          onClick={() => onPatch({ packs: toggleValue(selection.packs, item.id) })}
        >
          {item.label}
        </FacetChip>
      ))}
    </div>
  );
}

export function ToleranceFacet({ result, selection, onPatch }) {
  const [toleranceSystem, setToleranceSystem] = useState('');
  const systems = result?.tolerances || [];
  const activeTolerance = new Set(selection.tolerances || []);
  const systemWithPick = systems.find((group) => group.choices.some((choice) => activeTolerance.has(choice.tag)));
  const systemPick = systems.some((group) => group.system === toleranceSystem)
    ? toleranceSystem
    : (systemWithPick || systems.find((group) => group.count) || systems[0])?.system || '';
  const systemChoices = systems.find((group) => group.system === systemPick)?.choices || [];

  return (
    <>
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
                  onClick={() => onPatch({ tolerances: toggleValue(selection.tolerances, choice.tag) })}
                >
                  {choice.label}
                </FacetChip>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
