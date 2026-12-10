// Рядок фільтрів над результатами (лише десктоп): пошук по параметрах по всьому складу з майстер-картками.
import React, { useEffect, useRef, useState } from 'react';
import { stockSearchChips } from '../utils/catalogSearch.js';
import {
  CategoryFacet, EMPTY_SELECTION, PackFacet, ToleranceFacet, ViscosityFacet,
  builtAtLabel, scopeLabel,
} from './StockFacets.jsx';

const FACETS = [
  { id: 'category', label: 'Категорія', hint: 'Одна категорія', width: 'w-80' },
  { id: 'viscosity', label: 'В’язкість', hint: 'Будь-яка з вибраних', width: 'w-80' },
  { id: 'packs', label: 'Фасовка', hint: 'Будь-яка з вибраних, літри', width: 'w-72' },
  { id: 'tolerances', label: 'Допуски', hint: 'Кожен вибраний допуск обов’язковий', width: 'w-[28rem]', alignRight: true },
];

function facetSelected(selection, id) {
  if (id === 'category') return selection.category ? 1 : 0;
  return Array.isArray(selection[id]) ? selection[id].length : 0;
}

function facetEmpty(result, id) {
  if (!result) return false;
  if (id === 'category') return !result.categories?.length;
  return !result[id]?.length;
}

export default function ParamFilterBar({
  index, loading, error, onReload, onEnsureIndex, result, selection, onChange, visibility, active, onShowResults,
}) {
  const [openId, setOpenId] = useState('');
  const [draft, setDraft] = useState(selection.text || '');
  const textReady = !index || index.hasText;
  const rootRef = useRef(null);
  const patch = (next) => onChange((current) => ({ ...current, ...next }));

  useEffect(() => {
    if (!openId) return undefined;
    const onPointer = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpenId('');
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setOpenId('');
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [openId]);

  useEffect(() => {
    setDraft(selection.text || '');
  }, [selection.text]);

  const applyText = (event) => {
    event.preventDefault();
    onEnsureIndex?.();
    setOpenId('');
    patch({ text: draft.replace(/\s+/g, ' ').trim() });
  };

  const toggle = (id) => {
    onEnsureIndex?.();
    setOpenId((current) => (current === id ? '' : id));
  };

  const renderFacet = (id) => {
    if (id === 'category') return <CategoryFacet result={result} onPatch={patch} />;
    if (id === 'viscosity') return <ViscosityFacet result={result} selection={selection} onPatch={patch} />;
    if (id === 'packs') return <PackFacet result={result} selection={selection} onPatch={patch} />;
    return <ToleranceFacet result={result} selection={selection} onPatch={patch} />;
  };

  const chips = stockSearchChips(selection);
  const hint = `Шукає по всьому складу серед товарів з майстер-карткою. Бренди вибираються зліва. ${scopeLabel(visibility)}${index?.builtAt ? `. Дані ${builtAtLabel(index.builtAt)}` : ''}.`;

  return (
    <div ref={rootRef} className="mb-3 rounded-2xl border border-stone-200 bg-white px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-semibold text-stone-900" title={hint}>Підбір по параметрах</span>
        {FACETS.map((facet) => {
          const count = facetSelected(selection, facet.id);
          const open = openId === facet.id;
          const caption = facet.id === 'category' && selection.category
            ? selection.category
            : count ? `${facet.label} · ${count}` : facet.label;
          return (
            <div key={facet.id} className="relative">
              <button
                type="button"
                aria-expanded={open}
                aria-haspopup="dialog"
                onClick={() => toggle(facet.id)}
                className={`inline-flex max-w-[14rem] items-center gap-1 rounded-xl border px-3 py-1.5 text-sm ${
                  count
                    ? 'border-indigo-400 bg-indigo-50 font-medium text-indigo-800'
                    : open
                      ? 'border-stone-300 bg-stone-50 text-stone-800'
                      : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300'
                }`}
              >
                <span className="truncate">{caption}</span>
                <span className="text-[10px] text-stone-400" aria-hidden="true">{open ? '▲' : '▼'}</span>
              </button>
              {open ? (
                <div
                  role="dialog"
                  aria-label={facet.label}
                  className={`absolute top-full z-30 mt-2 max-w-[calc(100vw-2rem)] ${facet.width} ${facet.alignRight ? 'right-0' : 'left-0'} flex max-h-[60vh] flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xl`}
                >
                  <div className="flex items-baseline justify-between gap-2 px-3 pt-3">
                    <p className="text-[11px] text-stone-400">{facet.hint}</p>
                    <button
                      type="button"
                      className="text-xs text-stone-500 hover:text-stone-800 disabled:opacity-40"
                      disabled={!count}
                      onClick={() => patch({ [facet.id]: facet.id === 'category' ? '' : [] })}
                    >
                      Очистити
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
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
                      renderFacet(facet.id)
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-stone-100 px-3 py-2">
                    <span className="text-xs text-stone-500">{index ? `Знайдено ${result?.total ?? 0}` : ''}</span>
                    <button
                      type="button"
                      className="rounded-lg bg-indigo-700 px-3 py-1 text-sm font-medium text-white hover:bg-indigo-800"
                      onClick={() => setOpenId('')}
                    >
                      Готово
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
        <form onSubmit={applyText} className="flex items-center gap-1.5">
          <input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={!textReady}
            aria-label="Слово в назві або артикул"
            title={textReady ? 'Усі слова мають бути в назві чи артикулі картки. Діє після натискання «Застосувати» або Enter.' : 'Індекс ще без назв товарів, зачекайте на оновлення'}
            placeholder={textReady ? 'Слово в назві або артикул' : 'Текст недоступний до оновлення індексу'}
            className="w-52 rounded-xl border border-stone-200 px-3 py-1.5 text-sm outline-none focus:border-indigo-400 disabled:bg-stone-50 disabled:text-stone-400"
          />
          <button
            type="submit"
            disabled={!textReady || draft.trim() === (selection.text || '')}
            className="rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-40"
          >
            Застосувати
          </button>
        </form>
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={() => onChange((current) => ({ ...current, ...chip.patch }))}
            className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-sm text-indigo-800 hover:bg-indigo-100"
          >
            {chip.label}
            <span aria-hidden="true">×</span>
            <span className="sr-only">прибрати</span>
          </button>
        ))}
        {chips.length ? (
          <div className="ml-auto flex items-center gap-3">
            {!active && index ? (
              <button
                type="button"
                className="rounded-xl bg-indigo-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-800"
                onClick={onShowResults}
              >
                Показати · {result?.total ?? 0}
              </button>
            ) : null}
            <button
              type="button"
              className="text-sm text-stone-500 hover:text-stone-800"
              onClick={() => {
                setOpenId('');
                onChange(() => ({ ...EMPTY_SELECTION }));
              }}
            >
              Скинути
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
