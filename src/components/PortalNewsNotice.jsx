import React, { useEffect, useState } from 'react';

const SEEN_KEY = 'portalNewsSeen';
const NEWS_ID = 'client-price-download';
const NEWS_EVENT = 'portal-price-news';
const FILTER_USED_KEY = 'portalFilterUsed';
const TILES_USED_KEY = 'portalTilesUsed';

function readFlag(key, expected) {
  try {
    return localStorage.getItem(key) === expected;
  } catch {
    return false;
  }
}

function writeFlag(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* приватний режим браузера */
  }
}

export function tilesNewsAlreadyUsed() {
  return readFlag(TILES_USED_KEY, '1') || readFlag('portalCatalogLayout', 'tiles');
}

export function markTilesNewsUsed() {
  writeFlag(TILES_USED_KEY, '1');
}

export function dismissPriceNews() {
  writeFlag(SEEN_KEY, NEWS_ID);
  window.dispatchEvent(new Event(NEWS_EVENT));
}

export function usePriceNewsPending() {
  const [pending, setPending] = useState(() => !readFlag(SEEN_KEY, NEWS_ID));
  useEffect(() => {
    const sync = () => setPending(!readFlag(SEEN_KEY, NEWS_ID));
    window.addEventListener(NEWS_EVENT, sync);
    return () => window.removeEventListener(NEWS_EVENT, sync);
  }, []);
  return pending;
}

export function PriceNewsMark({ className = '' }) {
  const pending = usePriceNewsPending();
  if (!pending) return null;
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none text-amber-950 ${className}`}>
      нове
    </span>
  );
}

export default function PortalNewsNotice({ onOpenProfile }) {
  const pending = usePriceNewsPending();
  if (!pending) return null;

  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <p>
        <b>Нове.</b>{' '}
        <span className="md:hidden">Прайс Excel із вашою ціною — у <b>Профілі</b>.</span>
        <span className="hidden md:inline">Прайс Excel із вашою ціною можна скачати в <b>Профілі</b>: бренд, код, назва і залишок складу. Колонку «Заказ» заповнюєте у файлі.</span>
      </p>
      <div className="flex shrink-0 gap-2">
        {onOpenProfile ? (
          <button
            type="button"
            className="rounded-lg bg-amber-400 px-3 py-1.5 text-sm font-medium text-amber-950 hover:bg-amber-300"
            onClick={onOpenProfile}
          >
            У профіль
          </button>
        ) : null}
        <button
          type="button"
          className="rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-amber-900 shadow-sm hover:bg-amber-100"
          onClick={dismissPriceNews}
        >
          Зрозуміло
        </button>
      </div>
    </div>
  );
}

export function PortalListFilter({ value, onChange, className = '' }) {
  const [showNew, setShowNew] = useState(() => !readFlag(FILTER_USED_KEY, '1'));

  return (
    <div className={`relative ${className}`}>
      {showNew ? (
        <span className="pointer-events-none absolute -top-2 right-2 z-10 rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none text-white">
          нове
        </span>
      ) : null}
      <input
        type="search"
        value={value}
        onChange={(e) => {
          const next = e.target.value;
          onChange(next);
          if (next.trim() && showNew) {
            writeFlag(FILTER_USED_KEY, '1');
            setShowNew(false);
          }
        }}
        placeholder="Фільтр списку: назва, вʼязкість"
        className="w-full rounded-xl border border-stone-200 px-3 py-1.5 text-sm outline-none focus:border-indigo-400"
      />
    </div>
  );
}
