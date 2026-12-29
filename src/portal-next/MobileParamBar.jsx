// Підбір по параметрах на телефоні: рядок кнопок, кожна відкриває нижню панель зі значеннями.
import React, { useEffect, useState } from 'react';
import useOverlayBack from '../hooks/useOverlayBack.js';
import {
  BrandFacet, CategoryFacet, PackFacet, ToleranceFacet, ViscosityFacet,
  builtAtLabel, scopeLabel,
} from './StockFacets.jsx';

const FACETS = [
  { id: 'category', label: 'Категорія', hint: 'Одна категорія' },
  { id: 'brands', label: 'Бренд', hint: 'Можна кілька брендів' },
  { id: 'viscosity', label: 'В’язкість', hint: 'Будь-яка з вибраних' },
  { id: 'packs', label: 'Фасовка, л', hint: 'Будь-яка з вибраних' },
  { id: 'tolerances', label: 'Допуски', hint: 'Кожен вибраний допуск обов’язковий' },
];

function selectedCount(selection, id) {
  if (id === 'category') return selection.category ? 1 : 0;
  return Array.isArray(selection[id]) ? selection[id].length : 0;
}

function facetEmpty(result, id) {
  if (!result) return false;
  if (id === 'category') return !result.categories?.length;
  if (id === 'brands') return !result.brands?.length;
  return !result[id]?.length;
}

function SheetBody({ id, result, selection, patch }) {
  if (id === 'category') return <CategoryFacet result={result} onPatch={patch} />;
  if (id === 'brands') return <BrandFacet result={result} selection={selection} onPatch={patch} listClassName="max-h-[48vh]" availableFirst />;
  if (id === 'viscosity') return <ViscosityFacet result={result} selection={selection} onPatch={patch} />;
  if (id === 'packs') return <PackFacet result={result} selection={selection} onPatch={patch} />;
  return <ToleranceFacet result={result} selection={selection} onPatch={patch} />;
}

export default function MobileParamBar({
  index, loading, error, onReload, result, selection, onChange, visibility,
}) {
  const [openId, setOpenId] = useState('');
  useOverlayBack(Boolean(openId), () => setOpenId(''));
  const patch = (next) => onChange((current) => ({ ...current, ...next }));
  const facet = FACETS.find((item) => item.id === openId);

  useEffect(() => {
    if (!openId) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event) => {
      if (event.key === 'Escape') setOpenId('');
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKey);
    };
  }, [openId]);

  const count = facet ? selectedCount(selection, facet.id) : 0;

  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Параметри підбору">
        {FACETS.map((item) => {
          const picked = selectedCount(selection, item.id);
          const caption = picked ? `${item.label} · ${picked}` : item.label;
          return (
            <button
              key={item.id}
              type="button"
              aria-haspopup="dialog"
              onClick={() => setOpenId(item.id)}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm ${
                picked
                  ? 'border-indigo-400 bg-indigo-50 font-medium text-indigo-800'
                  : 'border-stone-200 bg-white text-stone-700 active:bg-stone-50'
              }`}
            >
              <span className="truncate">{caption}</span>
              <span className="text-[10px] text-stone-400" aria-hidden="true">▼</span>
            </button>
          );
        })}
      </div>

      {facet ? (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={facet.label}>
          <button type="button" className="absolute inset-0 bg-stone-900/45" aria-label="Закрити" onClick={() => setOpenId('')} />
          <div className="absolute inset-x-0 bottom-0 flex max-h-[85vh] flex-col rounded-t-3xl bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 px-4 pt-4">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-stone-900">{facet.label}</h2>
                <p className="text-xs text-stone-400">{facet.hint}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  className="rounded-lg px-2 py-1.5 text-sm text-stone-500 disabled:opacity-40"
                  disabled={!count}
                  onClick={() => patch({ [facet.id]: facet.id === 'category' ? '' : [] })}
                >
                  Очистити
                </button>
                <button type="button" className="rounded-lg px-2 py-1 text-2xl leading-none text-stone-500" aria-label="Закрити" onClick={() => setOpenId('')}>×</button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 [&_button]:min-h-[2.25rem] [&_label]:py-2.5">
              {!index ? (
                <div className="py-2 text-sm">
                  {loading ? <p className="text-stone-500">Завантаження…</p> : null}
                  {error ? (
                    <div className="text-red-700">
                      <p>{error}</p>
                      {onReload ? <button type="button" className="mt-1 text-indigo-700" onClick={onReload}>Повторити</button> : null}
                    </div>
                  ) : null}
                </div>
              ) : facetEmpty(result, facet.id) ? (
                <p className="py-2 text-sm text-stone-500">Немає значень для цього вибору.</p>
              ) : (
                <SheetBody id={facet.id} result={result} selection={selection} patch={patch} />
              )}
              {index ? (
                <p className="mt-4 text-[11px] leading-snug text-stone-400">
                  {scopeLabel(visibility)}. Товари з майстер-карткою.
                  {index.builtAt ? ` Дані ${builtAtLabel(index.builtAt)}.` : ''}
                </p>
              ) : null}
            </div>
            <div className="border-t border-stone-100 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
              <button
                type="button"
                className="w-full rounded-2xl bg-indigo-700 px-4 py-3 text-base font-medium text-white active:bg-indigo-800"
                onClick={() => setOpenId('')}
              >
                {index ? `Показати · ${result?.total ?? 0}` : 'Готово'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
