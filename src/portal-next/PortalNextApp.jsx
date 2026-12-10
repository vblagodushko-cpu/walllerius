import React, { useEffect, useMemo, useRef, useState } from 'react';
import ProductCatalog from '../components/ProductCatalog.jsx';
import PortalNewsNotice, { PortalListFilter, PriceNewsMark } from '../components/PortalNewsNotice.jsx';
import CatalogFilters from '../components/CatalogFilters.jsx';
import { productMatchesCatalogFilters } from '../utils/catalogFilters.js';
import { productMatchesListQuery } from '../utils/articleMatch.js';
import { EMPTY_STOCK_SEARCH, searchStockIndex, stockSearchCount } from '../utils/catalogSearch.js';
import FeaturedProductCards from '../components/FeaturedProductCards.jsx';
import OrdersView from './OrdersView.jsx';
import SettlementsPage from '../SettlementsPage.jsx';
import useDebouncedValue from '../admin/hooks/useDebouncedValue.js';
import { FEATURED_GROUP_ID, usePortalSession } from './usePortalSession.js';
import CatalogSidebar from './CatalogSidebar.jsx';
import CatalogEdgeHandle from './CatalogEdgeHandle.jsx';
import ParamFilterControls, { ParamSelectionRow } from './ParamFilterBar.jsx';
import MobileParamBar from './MobileParamBar.jsx';
import useIsDesktop from './useIsDesktop.js';
import MasterSearchBox from './MasterSearchBox.jsx';
import CartSheet from './CartSheet.jsx';
import ProfilePanel from './ProfilePanel.jsx';

const VIEWS = [
  { id: 'products', label: 'Товари' },
  { id: 'orders', label: 'Замовлення' },
  { id: 'settlements', label: 'Звірка' },
  { id: 'profile', label: 'Профіль' },
];

function BalanceChip({ code, amount, known, onOpen }) {
  if (!known) {
    return <span className="shrink-0 whitespace-nowrap rounded-full bg-stone-100 px-3 py-1 text-xs text-stone-500">Баланс ще не синхронізовано</span>;
  }
  const value = Number(amount || 0);
  const tone = value < 0 ? 'text-red-700 bg-red-50' : value > 0 ? 'text-emerald-800 bg-emerald-50' : 'text-stone-700 bg-stone-100';
  const word = value < 0 ? 'борг' : value > 0 ? 'переплата' : 'нуль';
  return (
    <button type="button" onClick={onOpen} className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-left text-xs font-medium ${tone}`}>
      {code} {Math.abs(value).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · {word}
    </button>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-stone-700">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="relative h-6 w-11 rounded-full bg-stone-300 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:bg-indigo-700 peer-checked:after:translate-x-5" />
      {label}
    </label>
  );
}

const SWIPE_FROM_LEFT_MAX_PX = 148;
const SWIPE_OPEN_MIN_DX_PX = 36;
const SWIPE_HORIZONTAL_DOMINANCE = 1.12;
const SWIPE_MAX_MS = 950;

const SECTION_KEY = 'portalNextSection';
const SECTIONS = [
  { id: 'catalog', label: 'Каталог', hint: 'Усі товари за групами та брендами' },
  { id: 'search', label: 'Підбір', hint: 'Пошук по параметрах: категорія, бренд, в’язкість, фасовка, допуски' },
];

function readSection() {
  if (typeof window !== 'undefined' && window.matchMedia && !window.matchMedia('(min-width: 768px)').matches) return 'catalog';
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('section');
    if (SECTIONS.some((item) => item.id === fromUrl)) return fromUrl;
    const saved = localStorage.getItem(SECTION_KEY);
    if (SECTIONS.some((item) => item.id === saved)) return saved;
  } catch { /* недоступне сховище */ }
  return 'catalog';
}

export default function PortalNextApp() {
  const session = usePortalSession();
  const [view, setViewState] = useState(() => {
    const initial = new URLSearchParams(window.location.search).get('view');
    return VIEWS.some((item) => item.id === initial) ? initial : 'products';
  });
  const setView = (id) => {
    setViewState(id);
    const url = new URL(window.location.href);
    if (id === 'products') url.searchParams.delete('view');
    else url.searchParams.set('view', id);
    window.history.replaceState(null, '', url);
  };
  const [section, setSectionState] = useState(readSection);
  const [cartOpen, setCartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState('groups');
  const swipeRef = useRef(null);
  const [toast, setToast] = useState(null);
  const [notice, setNotice] = useState(null);
  const [focusOrderId, setFocusOrderId] = useState(null);
  const [ledgerCurrency, setLedgerCurrency] = useState(null);
  const [ledgerNonce, setLedgerNonce] = useState(0);
  const [listQuery, setListQuery] = useState('');
  const [catalogFilters, setCatalogFilters] = useState({ packBucket: '', viscosityTag: '', toleranceTag: '' });
  const [repeating, setRepeating] = useState(false);
  const [stockSelection, setStockSelection] = useState(EMPTY_STOCK_SEARCH);
  const isDesktop = useIsDesktop();
  const debouncedListQuery = useDebouncedValue(listQuery, 400);

  const stockResult = useMemo(() => (
    session.catalogIndex
      ? searchStockIndex(session.catalogIndex, stockSelection, {
        inStockOnly: session.showOnlyInStock,
        withPartners: session.showOnlyPartners,
      })
      : null
  ), [session.catalogIndex, stockSelection, session.showOnlyInStock, session.showOnlyPartners]);
  const stockCount = stockSearchCount(stockSelection);
  const stockKey = stockResult && stockCount ? `q:${stockResult.docIds.join('|')}` : '';
  const debouncedStockKey = useDebouncedValue(stockKey, 400);
  const shownStockKeyRef = useRef('');
  const prevPanelModeRef = useRef(false);

  // Розділ «Підбір»: десктоп — рядок фільтрів, мобільний — кнопки з нижніми панелями.
  const searchActive = section === 'search';
  useEffect(() => {
    const enteredStock = searchActive && !prevPanelModeRef.current;
    prevPanelModeRef.current = searchActive;
    if (!searchActive) {
      shownStockKeyRef.current = '';
      return;
    }
    if (!debouncedStockKey) {
      if (shownStockKeyRef.current) session.clearStockResults();
      shownStockKeyRef.current = '';
      return;
    }
    if (!enteredStock && shownStockKeyRef.current === debouncedStockKey) return;
    shownStockKeyRef.current = debouncedStockKey;
    session.showStockResults(debouncedStockKey.slice(2).split('|').filter(Boolean));
  }, [debouncedStockKey, searchActive]);

  const lastCatalogTabRef = useRef('groups');
  useEffect(() => {
    if (session.smartPanelMode !== 'stock') lastCatalogTabRef.current = session.smartPanelMode;
  }, [session.smartPanelMode]);
  useEffect(() => {
    if (section === 'search' && session.smartPanelMode !== 'stock') session.setSmartPanelMode('stock');
    if (section === 'catalog' && session.smartPanelMode === 'stock') session.setSmartPanelMode(lastCatalogTabRef.current);
  }, [section, session.smartPanelMode]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDrawerOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  useEffect(() => {
    if (isDesktop || view !== 'products') setDrawerOpen(false);
  }, [isDesktop, view]);

  const swipeEnabled = !isDesktop && view === 'products' && !drawerOpen && !cartOpen;
  const onSwipeStart = (e) => {
    if (!swipeEnabled || e.touches.length !== 1) return;
    if (e.target.closest?.('[role="dialog"]')) return;
    const t = e.touches[0];
    if (t.clientX > SWIPE_FROM_LEFT_MAX_PX) return;
    swipeRef.current = { x0: t.clientX, y0: t.clientY, t0: Date.now() };
  };
  const onSwipeEnd = (e) => {
    const st = swipeRef.current;
    swipeRef.current = null;
    if (!st || !swipeEnabled || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - st.x0;
    const dy = t.clientY - st.y0;
    if (dx < SWIPE_OPEN_MIN_DX_PX) return;
    if (Math.abs(dy) > dx / SWIPE_HORIZONTAL_DOMINANCE) return;
    if (Date.now() - st.t0 > SWIPE_MAX_MS) return;
    setDrawerOpen(true);
  };

  const setSection = (id) => {
    if (id === section) return;
    setSectionState(id);
    setDrawerOpen(false);
    if (window.matchMedia('(min-width: 768px)').matches) {
      try { localStorage.setItem(SECTION_KEY, id); } catch { /* приватний режим */ }
      const url = new URL(window.location.href);
      url.searchParams.set('section', id);
      window.history.replaceState(null, '', url);
    }
    session.resetCatalogSelection();
    setListQuery('');
  };

  const stockMode = session.stockSearchActive;
  const legacyFilters = !isDesktop;

  const toggleMobileSearch = () => {
    if (section === 'search') {
      setStockSelection(EMPTY_STOCK_SEARCH);
      setSection('catalog');
    } else {
      setSection('search');
    }
  };

  const showParamResults = () => {
    if (!stockResult) return;
    shownStockKeyRef.current = stockKey;
    session.showStockResults(stockResult.docIds);
  };

  const showToast = (message) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 4000);
  };

  const openLedger = (currency) => {
    setLedgerCurrency(currency);
    setLedgerNonce((n) => n + 1);
    setView('settlements');
  };

  const visibleProducts = useMemo(() => {
    return session.products.filter((p) => (
      productMatchesListQuery(p, debouncedListQuery)
      && (stockMode || !legacyFilters || productMatchesCatalogFilters(p, catalogFilters))
    ));
  }, [session.products, debouncedListQuery, catalogFilters, stockMode, legacyFilters]);

  const visibleFeatured = useMemo(() => {
    return session.featuredProductsData.filter((p) => (
      productMatchesListQuery(p, debouncedListQuery)
      && (!legacyFilters || productMatchesCatalogFilters(p, catalogFilters))
    ));
  }, [session.featuredProductsData, debouncedListQuery, catalogFilters, legacyFilters]);

  const showFeaturedBlock = session.showFeatured && (
    session.selectedGroup === FEATURED_GROUP_ID
    || (!session.selectedBrand && !session.selectedGroup && !session.selectedCategory && !session.isArticleSearchActive && !stockMode)
  );

  const catalogTitle = stockMode
    ? `Пошук по параметрах · ${stockResult?.total ?? 0}`
    : session.isArticleSearchActive
    ? `Пошук «${session.articleSearch.trim()}»`
    : session.selectedBrand
      || (session.selectedGroup && session.selectedGroup !== FEATURED_GROUP_ID
        ? session.sidebarProductGroups.find((g) => g.id === session.selectedGroup)?.name
        : '');

  const onAddToCart = (product, price, quantity) => {
    const { isNew, name } = session.addToCart(product, price, quantity);
    showToast(isNew ? `«${name}» додано в кошик` : `Кількість «${name}» оновлено`);
  };

  const onPlaceOrder = async (note) => {
    const result = await session.placeOrder(note);
    if (result.cancelled) return result;
    if (!result.ok) return result;
    setCartOpen(false);
    setFocusOrderId(result.orderId);
    setView('orders');
    setNotice({
      tone: 'ok',
      text: result.orderNumber
        ? `Замовлення №${result.orderNumber} відправлено.`
        : 'Замовлення відправлено.',
    });
    return result;
  };

  const onRepeat = async (order) => {
    if (repeating) return;
    setRepeating(true);
    try {
      const stats = await session.repeatOrder(order);
      setCartOpen(true);
      const bits = [`У кошик додано ${stats.added}`];
      if (stats.skipped) bits.push(`пропущено ${stats.skipped}`);
      if (stats.stalePrice) bits.push(`без свіжої ціни ${stats.stalePrice}`);
      showToast(bits.join(', '));
    } finally {
      setRepeating(false);
    }
  };

  const runArticleSearch = async (article) => {
    setView('products');
    const result = await session.searchArticle(article);
    if (result?.error) setNotice({ tone: 'err', text: result.error });
    else if (result && result.ok === false) setNotice({ tone: 'err', text: 'Нічого не знайдено.' });
    else setNotice(null);
  };

  const pickMasterProduct = (item) => {
    session.setArticleSearch(item.id);
    runArticleSearch(item.id);
  };

  if (session.booting) {
    return <div className="grid min-h-screen place-items-center bg-stone-100 text-stone-500">Відкриваємо портал…</div>;
  }

  const qtyCount = session.cart.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

  const stockVisibility = { inStockOnly: session.showOnlyInStock, withPartners: session.showOnlyPartners };
  const hasCatalogSelection = Boolean(session.selectedBrand || session.selectedGroup || session.isArticleSearchActive || session.selectedCategory);
  const categorySelect = (
    <select
      className="rounded-xl border border-stone-200 px-2 py-2 text-sm md:py-1.5"
      value={session.selectedCategory || ''}
      onChange={(e) => session.setSelectedCategory(e.target.value || null)}
    >
      <option value="">Усі категорії</option>
      {session.categories.map((cat) => (
        <option key={cat.id} value={cat.name || cat.id}>{cat.name || cat.id}</option>
      ))}
    </select>
  );
  const sidebarProps = {
    mode: session.smartPanelMode,
    onMode: session.setSmartPanelMode,
    groups: session.sidebarProductGroups,
    expandedGroup: session.expandedGroup,
    selectedGroup: session.selectedGroup,
    selectedBrand: session.selectedBrand,
    brands: session.allBrands,
    stockPanel: {
      brandsOnly: true,
      index: session.catalogIndex,
      loading: session.catalogIndexLoading,
      error: session.catalogIndexError,
      onReload: session.reloadCatalogIndex,
      result: stockResult,
      selection: stockSelection,
      onChange: setStockSelection,
      visibility: stockVisibility,
    },
    brandSearch: session.brandSearch,
    onBrandSearch: session.setBrandSearch,
    onOpenGroup: (group) => {
      const outcome = session.openGroup(group);
      if (!isDesktop && outcome === 'close') setDrawerOpen(false);
    },
    onOpenBrand: (name) => {
      session.openBrand(name);
      if (!isDesktop) setDrawerOpen(false);
    },
  };

  const leaveSearchForCatalog = () => {
    if (section !== 'search') return;
    setStockSelection(EMPTY_STOCK_SEARCH);
    setSection('catalog');
  };
  const drawerProps = {
    ...sidebarProps,
    mode: drawerTab,
    onMode: setDrawerTab,
    onOpenGroup: (group) => {
      leaveSearchForCatalog();
      const outcome = session.openGroup(group);
      if (outcome === 'close') setDrawerOpen(false);
    },
    onOpenBrand: (name) => {
      leaveSearchForCatalog();
      session.openBrand(name);
      setDrawerOpen(false);
    },
  };

  return (
    <div
      className="min-h-screen bg-stone-100 pb-24 text-stone-900 md:pb-8"
      onTouchStart={onSwipeStart}
      onTouchEnd={onSwipeEnd}
      onTouchCancel={() => { swipeRef.current = null; }}
    >
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1760px] items-center gap-2 px-3 py-2 md:flex-wrap md:gap-3 md:px-4 md:py-3 lg:px-6">
          <button
            type="button"
            className="hidden shrink-0 md:block"
            aria-label="OLIMP, на головну"
            onClick={() => { setView('products'); session.clearArticleSearch(); setNotice(null); }}
          >
            <img src="/olimp-logo.png" alt="OLIMP" className="h-9 w-auto" />
          </button>
          <MasterSearchBox
            value={session.articleSearch}
            onChange={session.setArticleSearch}
            onSearch={() => runArticleSearch()}
            onPick={pickMasterProduct}
            searching={session.isSearchingArticle}
            showReset={Boolean(session.articleSearch || session.isArticleSearchActive)}
            onReset={() => { session.clearArticleSearch(); setNotice(null); }}
          />
          <button
            type="button"
            className="relative shrink-0 rounded-xl bg-indigo-700 px-3.5 py-2.5 text-sm font-medium text-white active:bg-indigo-800 md:hidden"
            aria-label={qtyCount ? `Кошик, позицій: ${qtyCount}` : 'Кошик'}
            onClick={() => setCartOpen(true)}
          >
            Кошик
            {qtyCount ? <span className="absolute -right-1.5 -top-1.5 min-w-[1.25rem] rounded-full bg-amber-400 px-1 text-center text-xs font-semibold leading-5 text-stone-900">{qtyCount}</span> : null}
          </button>
          <div className="relative hidden md:block">
            <button type="button" className="rounded-xl bg-stone-100 px-3 py-2 text-sm hover:bg-stone-200" onClick={() => setMenuOpen((v) => !v)}>
              {session.client?.name || 'Профіль'}
            </button>
            {menuOpen ? (
              <div className="absolute right-0 z-40 mt-2 w-52 rounded-2xl border border-stone-200 bg-white p-2 text-sm shadow-lg">
                <button type="button" className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left hover:bg-stone-50" onClick={() => { setView('profile'); setMenuOpen(false); }}>
                  Профіль і пароль
                  <PriceNewsMark />
                </button>
                <button type="button" className="block w-full rounded-xl px-3 py-2 text-left text-red-700 hover:bg-red-50" onClick={session.logout}>Вийти</button>
              </div>
            ) : null}
          </div>
        </div>
        <div className="mx-auto flex max-w-[1760px] items-center gap-2 overflow-x-auto px-3 pb-2 [scrollbar-width:none] md:flex-wrap md:overflow-visible md:px-4 md:pb-3 lg:px-6 [&::-webkit-scrollbar]:hidden">
          <nav className="hidden items-center gap-1 md:flex">
            {VIEWS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm ${view === item.id ? 'bg-indigo-700 text-white' : 'text-stone-600 hover:bg-stone-100'}`}
              >
                {item.label}
                {item.id === 'profile' ? <PriceNewsMark /> : null}
              </button>
            ))}
          </nav>
          <BalanceChip code="UAH" amount={session.balances.UAH} known={session.hasBalances} onOpen={() => openLedger('UAH')} />
          <BalanceChip code="EUR" amount={session.balances.EUR} known={session.hasBalances} onOpen={() => openLedger('EUR')} />
          {session.uahRate ? <span className="shrink-0 whitespace-nowrap text-xs text-stone-500">Курс {Number(session.uahRate).toFixed(2)}</span> : null}
          <div className="flex shrink-0 items-center justify-end gap-2 md:ml-auto md:flex-wrap">
            <a
              href="https://olimp-auto.biz/"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden whitespace-nowrap rounded-lg md:inline-block border border-indigo-200 bg-white px-2.5 py-1 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
            >
              Сайт запчастин
            </a>
            <a
              href="https://www.fuchs.com/ua/uk/pidbir-olivi/"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden whitespace-nowrap rounded-lg md:inline-block border border-indigo-200 bg-white px-2.5 py-1 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
            >
              Підбір оливи
            </a>
            <div className="flex items-center gap-2">
              <div className="flex rounded-xl bg-stone-100 p-1 text-sm">
                {['EUR', 'UAH'].map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => session.setSelectedCurrency(code)}
                    className={`rounded-lg px-3 py-1 ${session.selectedCurrency === code ? 'bg-white font-medium text-indigo-700 shadow-sm' : 'text-stone-600'}`}
                  >
                    {code}
                  </button>
                ))}
              </div>
              <button type="button" className="hidden whitespace-nowrap rounded-lg bg-indigo-700 px-2.5 py-1 text-sm font-medium text-white hover:bg-indigo-800 md:inline-block" onClick={() => setCartOpen(true)}>
                Кошик{qtyCount ? ` · ${qtyCount}` : ''}
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1760px] px-4 py-4 lg:px-6">
        {notice ? (
          <div className={`mb-4 flex items-start justify-between gap-3 rounded-2xl px-4 py-3 text-sm ${notice.tone === 'ok' ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800'}`}>
            <span>{notice.text}</span>
            <button type="button" className="text-xs uppercase tracking-wide" onClick={() => setNotice(null)}>Закрити</button>
          </div>
        ) : null}

        {view === 'products' ? (
          <>
            <PortalNewsNotice onOpenProfile={() => setView('profile')} />
            {isDesktop ? (
            <div className="mb-3 rounded-2xl border border-stone-200 bg-white px-3 py-2">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-xl bg-stone-100 p-1" role="tablist" aria-label="Розділ каталогу">
                {SECTIONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={section === item.id}
                    title={item.hint}
                    onClick={() => setSection(item.id)}
                    className={`rounded-lg px-3 py-1 text-sm font-medium ${section === item.id ? 'bg-white text-indigo-700 shadow-sm' : 'text-stone-600 hover:text-stone-900'}`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <Toggle checked={session.showOnlyInStock} onChange={session.setShowOnlyInStock} label="Наявні" />
              <Toggle checked={session.showOnlyPartners} onChange={session.setShowOnlyPartners} label="Партнери" />
              {session.categories.length > 0 && !stockMode && section === 'catalog' ? categorySelect : null}
              {section === 'search' ? (
                <ParamFilterControls
                  index={session.catalogIndex}
                  loading={session.catalogIndexLoading}
                  error={session.catalogIndexError}
                  onReload={session.reloadCatalogIndex}
                  onEnsureIndex={session.ensureCatalogIndex}
                  result={stockResult}
                  selection={stockSelection}
                  onChange={setStockSelection}
                  visibility={stockVisibility}
                />
              ) : (
                <PortalListFilter
                  value={listQuery}
                  onChange={setListQuery}
                  className="w-full sm:w-auto sm:min-w-[12rem] sm:flex-1"
                />
              )}
            </div>
            {section === 'search' ? (
              <ParamSelectionRow
                index={session.catalogIndex}
                result={stockResult}
                selection={stockSelection}
                onChange={setStockSelection}
                active={stockMode}
                onShowResults={showParamResults}
              />
            ) : null}
            </div>
            ) : (
            <div className="mb-3 space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-stone-200 bg-white px-3 py-2.5">
                <Toggle checked={session.showOnlyInStock} onChange={session.setShowOnlyInStock} label="Наявні" />
                <Toggle checked={session.showOnlyPartners} onChange={session.setShowOnlyPartners} label="Партнери" />
                <button
                  type="button"
                  aria-pressed={section === 'search'}
                  onClick={toggleMobileSearch}
                  className={`ml-auto rounded-xl px-3 py-1.5 text-sm font-semibold ${section === 'search' ? 'bg-indigo-700 text-white' : 'bg-indigo-50 text-indigo-700 active:bg-indigo-100'}`}
                >
                  Підбір
                </button>
                {session.categories.length > 0 && !stockMode && section === 'catalog' ? categorySelect : null}
              </div>
              {section === 'search' ? (
                <div className="rounded-2xl border border-stone-200 bg-white px-3 py-2.5">
                  <MobileParamBar
                    index={session.catalogIndex}
                    loading={session.catalogIndexLoading}
                    error={session.catalogIndexError}
                    onReload={session.reloadCatalogIndex}
                    result={stockResult}
                    selection={stockSelection}
                    onChange={setStockSelection}
                    visibility={stockVisibility}
                  />
                  <ParamSelectionRow
                    index={session.catalogIndex}
                    result={stockResult}
                    selection={stockSelection}
                    onChange={setStockSelection}
                    active={stockMode}
                    onShowResults={showParamResults}
                  />
                </div>
              ) : hasCatalogSelection ? (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-white px-3 py-2.5">
                  <PortalListFilter value={listQuery} onChange={setListQuery} className="w-full" />
                  {stockMode ? null : (
                    <CatalogFilters
                      category={session.selectedCategory}
                      value={catalogFilters}
                      onChange={setCatalogFilters}
                    />
                  )}
                </div>
              ) : null}
            </div>
            )}
            <div className="md:grid md:grid-cols-[clamp(15rem,19vw,19rem)_minmax(0,1fr)] md:gap-4">
              {isDesktop ? (
                <aside className="md:flex md:min-w-0 md:max-h-[calc(100vh-8rem)]">
                  <CatalogSidebar layout={section} {...sidebarProps} />
                </aside>
              ) : null}
              <section className="min-w-0">
                {catalogTitle || session.selectedBrand || session.selectedGroup || session.isArticleSearchActive ? (
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h1 className="text-lg font-semibold">{catalogTitle}</h1>
                  {isDesktop || section === 'catalog' ? (
                  <button
                    type="button"
                    className="shrink-0 py-1 text-sm text-indigo-700"
                    onClick={() => {
                      if (stockMode) setStockSelection(EMPTY_STOCK_SEARCH);
                      session.resetCatalogSelection();
                    }}
                  >
                    {isDesktop ? 'До початку' : '← До каталогу'}
                  </button>
                  ) : null}
                </div>
                ) : null}
                {session.isFetchingProducts ? <p className="py-8 text-center text-sm text-stone-500">Завантаження товарів…</p> : null}
                {showFeaturedBlock ? (
                  <FeaturedProductCards
                    wide
                    appId={session.appId}
                    items={visibleFeatured}
                    client={session.client}
                    clientPricingRules={session.clientPricingRules}
                    selectedCurrency={session.selectedCurrency}
                    uahRate={session.uahRate}
                    showOnlyInStock={session.showOnlyInStock}
                    showOnlyPartners={session.showOnlyPartners}
                    onAddToCart={onAddToCart}
                  />
                ) : null}
                {stockMode && !session.isFetchingProducts && session.products.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-stone-300 bg-white px-4 py-8 text-center text-sm text-stone-500">Під такий вибір нічого немає. Зніміть частину галочок.</p>
                ) : stockMode && session.isFetchingProducts ? null : session.isArticleSearchActive || stockMode || session.selectedBrand || (session.selectedGroup && session.selectedGroup !== FEATURED_GROUP_ID) || session.selectedCategory || visibleProducts.length > 0 ? (
                <ProductCatalog
                  wide
                  appId={session.appId}
                  products={visibleProducts}
                  client={session.client}
                  suppliers={session.suppliers}
                  onAddToCart={onAddToCart}
                  showOnlyInStock={session.showOnlyInStock}
                  showOnlyPartners={session.showOnlyPartners}
                  selectedCategory={stockMode ? null : session.selectedCategory}
                  clientPricingRules={session.clientPricingRules}
                  selectedCurrency={session.selectedCurrency}
                  uahRate={session.uahRate}
                  isArticleSearchActive={session.isArticleSearchActive}
                  excludeDocIds={showFeaturedBlock ? visibleFeatured.map((p) => p.docId).filter(Boolean) : []}
                />
                ) : !session.isFetchingProducts && !showFeaturedBlock ? (
                  <div className="rounded-2xl border border-dashed border-stone-300 bg-white px-4 py-8 text-center text-sm text-stone-500">
                    <p>{section === 'search' ? (isDesktop ? 'Оберіть параметри угорі та бренди ліворуч, або знайдіть товар за артикулом.' : 'Оберіть параметри вище, або знайдіть товар за артикулом.') : 'Оберіть групу або бренд у каталозі, або знайдіть товар за артикулом.'}</p>
                    {!isDesktop ? (
                      <div className="mt-3 flex flex-wrap justify-center gap-2">
                        <button type="button" className="rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-medium text-white active:bg-indigo-800" onClick={() => setDrawerOpen(true)}>
                          Відкрити каталог
                        </button>
                        {section === 'catalog' ? (
                          <button type="button" className="rounded-xl bg-indigo-50 px-5 py-2.5 text-sm font-medium text-indigo-700 active:bg-indigo-100" onClick={toggleMobileSearch}>
                            Підбір по параметрах
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {(stockMode ? session.stockHasMore : (session.phraseHasMore || session.hasMore)) && !session.isFetchingProducts ? (
                  <div className="mt-4 text-center">
                    <button
                      type="button"
                      className="rounded-xl bg-indigo-700 px-5 py-2 text-sm text-white disabled:opacity-50"
                      disabled={session.isLoadingMore}
                      onClick={stockMode ? session.loadMoreStock : session.phraseHasMore ? session.loadMorePhrase : session.loadMoreProducts}
                    >
                      {session.isLoadingMore ? 'Завантаження…' : 'Завантажити ще'}
                    </button>
                  </div>
                ) : null}
              </section>
            </div>
          </>
        ) : null}

        {view === 'orders' ? (
          <OrdersView session={session} onRepeat={onRepeat} focusOrderId={focusOrderId} />
        ) : null}

        {view === 'settlements' ? (
          <SettlementsPage
            balances={session.balances}
            client={session.client}
            user={session.user}
            initialCurrency={ledgerCurrency || session.selectedCurrency}
            currencyNonce={ledgerNonce}
            showPresets
          />
        ) : null}

        {view === 'profile' ? (
          <ProfilePanel
            client={session.client}
            user={session.user}
            onChangePassword={session.changePassword}
            changing={session.changingPwd}
            onLogout={session.logout}
          />
        ) : null}
      </main>

      {!isDesktop && view === 'products' ? (
        <>
          {drawerOpen ? null : <CatalogEdgeHandle onOpen={() => setDrawerOpen(true)} label="Каталог" />}
          {drawerOpen ? (
            <button type="button" aria-label="Закрити каталог" className="fixed inset-0 z-40 bg-black/40" onClick={() => setDrawerOpen(false)} />
          ) : null}
          <aside
            aria-hidden={!drawerOpen}
            className={`fixed inset-y-0 left-0 z-50 flex w-[min(90vw,21rem)] flex-col bg-stone-100 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-3 pr-2 pt-3 shadow-xl transition-transform duration-200 ease-out ${drawerOpen ? 'translate-x-0' : 'pointer-events-none -translate-x-full'}`}
          >
            <CatalogSidebar layout="catalog" {...drawerProps} onClose={() => setDrawerOpen(false)} />
          </aside>
        </>
      ) : null}

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-stone-200 bg-white md:hidden">
        {VIEWS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setView(item.id)}
            className={`flex flex-col items-center justify-end gap-0.5 px-2 pb-2 pt-1 text-xs font-medium ${view === item.id ? 'text-indigo-700' : 'text-stone-500'}`}
          >
            {item.id === 'profile' ? <PriceNewsMark /> : <span className="h-3.5" aria-hidden />}
            {item.label}
          </button>
        ))}
      </nav>

      {toast ? (
        <div className="animate-slide-in-right fixed right-4 top-24 z-50 max-w-sm rounded-2xl border border-stone-200 bg-white p-3 text-sm shadow-lg">
          <p>{toast}</p>
          <button type="button" className="mt-1 text-indigo-700" onClick={() => { setCartOpen(true); setToast(null); }}>Відкрити кошик</button>
        </div>
      ) : null}

      <CartSheet
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        items={session.cart}
        currency={session.selectedCurrency}
        uahRate={session.uahRate}
        onChangeQty={session.setLineQty}
        onRemove={session.removeLine}
        onPlaceOrder={onPlaceOrder}
        placing={session.placingOrder}
      />
    </div>
  );
}
