import React, { useRef, useState } from 'react';
import { stockSearchCount } from '../utils/catalogSearch.js';
import {
  BrandFacet, CategoryFacet, EMPTY_SELECTION, PackFacet, Section, ToleranceFacet, ViscosityFacet,
  builtAtLabel, scopeLabel,
} from './StockFacets.jsx';

export default function StockSearchPanel({ index, loading, error, onReload, result, selection, onChange, visibility, onShow, brandsOnly = false }) {
  const [resetNonce, setResetNonce] = useState(0);
  const bodyRef = useRef(null);
  const selected = stockSearchCount(selection);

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

  if (brandsOnly) {
    const picked = selection.brands?.length || 0;
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-baseline justify-between gap-2 px-1">
          <p className="text-sm font-semibold text-stone-900">
            {selected ? `Знайдено ${result?.total ?? 0}` : `Усього ${result?.total ?? 0}`}
          </p>
          <button
            type="button"
            className="text-sm text-stone-500 hover:text-stone-800 disabled:opacity-40"
            disabled={!picked}
            onClick={() => {
              patch({ brands: [] });
              setResetNonce((n) => n + 1);
            }}
          >
            Очистити
          </button>
        </div>
        <p className="mb-2 px-1 text-[11px] leading-snug text-stone-400">
          {picked ? `Вибрано брендів: ${picked}` : 'Можна кілька брендів'}. Інші параметри у рядку фільтрів угорі.
        </p>
        <BrandFacet key={resetNonce} result={result} selection={selection} onPatch={patch} listClassName="min-h-0 flex-1" availableFirst />
      </div>
    );
  }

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
            onChange(() => ({ ...EMPTY_SELECTION }));
            setResetNonce((n) => n + 1);
            bodyRef.current?.scrollTo({ top: 0 });
          }}
        >
          Скинути
        </button>
      </div>
      <p className="px-1 text-[11px] leading-snug text-stone-400">
        {scopeLabel(visibility)}. Товари з майстер-карткою.
        {index.builtAt ? ` Дані ${builtAtLabel(index.builtAt)}.` : ''}
      </p>

      <div ref={bodyRef} className="mt-3 min-h-0 flex-1 space-y-4 overflow-auto pb-3 pr-1">
        <Section title="Категорія">
          <CategoryFacet result={result} onPatch={patch} />
        </Section>

        <Section title="Бренд" hint={selection.brands?.length ? `Вибрано: ${selection.brands.length}` : 'Можна кілька'}>
          <BrandFacet key={resetNonce} result={result} selection={selection} onPatch={patch} />
        </Section>

        {result?.viscosity?.length ? (
          <Section title="В’язкість" hint="Будь-яка з вибраних">
            <ViscosityFacet result={result} selection={selection} onPatch={patch} />
          </Section>
        ) : null}

        {result?.packs?.length ? (
          <Section title="Фасовка, л" hint="Будь-яка з вибраних">
            <PackFacet result={result} selection={selection} onPatch={patch} />
          </Section>
        ) : null}

        {result?.tolerances?.length ? (
          <Section title="Допуски" hint="Кожен вибраний допуск обов’язковий">
            <ToleranceFacet result={result} selection={selection} onPatch={patch} />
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
