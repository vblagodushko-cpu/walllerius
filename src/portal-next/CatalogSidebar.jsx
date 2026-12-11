import React, { useMemo } from 'react';
import useDebouncedValue from '../admin/hooks/useDebouncedValue.js';
import StockSearchPanel from './StockSearchPanel.jsx';

const STOCK_TAB_LABEL = 'СКЛАД';

export default function CatalogSidebar({
  layout = null,
  mode: requestedMode,
  onMode,
  groups,
  expandedGroup,
  selectedGroup,
  selectedBrand,
  onOpenGroup,
  brands,
  brandSearch,
  onBrandSearch,
  onOpenBrand,
  stockPanel = null,
  onClose,
  inline = false,
}) {
  const mode = layout === 'search'
    ? 'stock'
    : layout === 'catalog'
      ? (requestedMode === 'brands' ? 'brands' : 'groups')
      : stockPanel || requestedMode !== 'stock' ? requestedMode : 'groups';
  const debouncedBrandSearch = useDebouncedValue(brandSearch, 400);
  const visibleBrands = useMemo(() => {
    const q = debouncedBrandSearch.trim().toLowerCase();
    if (!q) return brands;
    return brands.filter((b) => String(b.name || '').toLowerCase().includes(q));
  }, [brands, debouncedBrandSearch]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl border border-stone-200 bg-white p-3">
      {inline ? null : (
        <div className="mb-3 flex items-center justify-between gap-2 md:hidden">
          <span className="text-sm font-semibold text-stone-900">Каталог</span>
          <button type="button" className="rounded-lg px-2 py-1 text-lg leading-none text-stone-500 hover:bg-stone-100" onClick={onClose} aria-label="Закрити каталог">×</button>
        </div>
      )}
      {layout === 'search' ? (
        <p className="mb-2 px-1 text-sm font-semibold text-stone-900">Бренди</p>
      ) : (
        <div className={`mb-3 grid ${stockPanel && !layout ? 'grid-cols-3' : 'grid-cols-2'} gap-1 rounded-xl bg-stone-100 p-1`}>
          <button type="button" className={`rounded-lg px-2 py-1.5 text-sm font-medium ${mode === 'groups' ? 'bg-white text-indigo-700 shadow-sm' : 'text-stone-600'}`} onClick={() => onMode('groups')}>{layout ? 'За групами' : 'Групи'}</button>
          <button type="button" className={`rounded-lg px-2 py-1.5 text-sm font-medium ${mode === 'brands' ? 'bg-white text-indigo-700 shadow-sm' : 'text-stone-600'}`} onClick={() => onMode('brands')}>{layout ? 'Усі бренди' : 'Бренди'}</button>
          {stockPanel && !layout ? (
            <button type="button" className={`rounded-lg px-2 py-1.5 text-sm font-medium ${mode === 'stock' ? 'bg-white text-indigo-700 shadow-sm' : 'text-stone-600'}`} onClick={() => onMode('stock')}>{STOCK_TAB_LABEL}</button>
          ) : null}
        </div>
      )}

      {mode === 'groups' ? (
        <div className="min-h-0 flex-1 space-y-1 overflow-auto md:flex-none md:overflow-visible">
          {groups.map((group) => {
            const groupType = group.groupType || (group.filterType === 'category' ? 'category' : 'preset');
            const isExpanded = expandedGroup === group.id;
            const isSelected = selectedGroup === group.id || (groupType === 'preset' && group.brands?.length === 1 && selectedBrand === group.brands[0]);
            return (
              <div key={group.id} className="overflow-hidden rounded-xl border border-stone-200">
                <button
                  type="button"
                  className={`flex w-full items-center justify-between gap-2 px-3 py-3 text-left text-sm font-medium md:py-2 ${isSelected ? 'bg-indigo-50 text-indigo-800' : 'hover:bg-stone-50'}`}
                  onClick={() => onOpenGroup(group)}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{group.name || group.id}</span>
                    {group.badge ? (
                      <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none text-white ${
                        group.badgeColor === 'green' ? 'bg-green-500' :
                        group.badgeColor === 'orange' ? 'bg-orange-500' : 'bg-red-500'
                      }`}>{group.badge}</span>
                    ) : null}
                  </span>
                  {groupType === 'preset' && group.brands && group.brands.length > 1 ? (
                    <span className="text-[10px] text-stone-400">{isExpanded ? '▲' : '▼'}</span>
                  ) : null}
                </button>
                {isExpanded && groupType === 'preset' && group.brands && group.brands.length > 1 ? (
                  <div className="border-t border-stone-200">
                    {[...group.brands].sort((a, b) => String(a).localeCompare(String(b), 'uk')).map((brandName) => (
                      <button
                        key={brandName}
                        type="button"
                        className={`block w-full px-4 py-3 text-left text-sm md:py-2 ${selectedBrand === brandName ? 'bg-indigo-50 font-medium text-indigo-800' : 'hover:bg-stone-50'}`}
                        onClick={() => onOpenBrand(brandName)}
                      >
                        {brandName}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
          {groups.length === 0 ? <p className="px-2 py-3 text-sm text-stone-500">Групи не налаштовані</p> : null}
        </div>
      ) : mode === 'stock' ? (
        <StockSearchPanel {...stockPanel} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <input
            type="search"
            value={brandSearch}
            onChange={(e) => onBrandSearch(e.target.value)}
            placeholder="Пошук бренда"
            className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"
          />
          <div className={`min-h-0 flex-1 space-y-1 overflow-auto ${inline ? 'max-h-[60vh]' : ''}`}>
            {visibleBrands.map((b) => (
              <button
                key={b.id || b.name}
                type="button"
                className={`block w-full rounded-xl px-3 py-3 text-left text-sm md:py-2 ${selectedBrand === b.name ? 'bg-indigo-50 font-medium text-indigo-800' : 'hover:bg-stone-50'}`}
                onClick={() => onOpenBrand(b.name)}
              >
                {b.name}
              </button>
            ))}
            {visibleBrands.length === 0 ? <p className="px-2 py-3 text-sm text-stone-500">Нічого не знайдено</p> : null}
          </div>
        </div>
      )}
    </div>
  );
}
