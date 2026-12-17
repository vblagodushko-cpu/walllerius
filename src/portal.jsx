// src/portal.jsx — PUBLIC catalog + restored Profile (with change password), balances header, Cart
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  collection, getDocs, doc, getDoc, query, where, orderBy, limit, startAfter
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import './index.css';
import { auth, db, functions } from './firebase-config.js';
import ProductCatalog from './components/ProductCatalog.jsx';
import PortalNewsNotice, { PortalListFilter, PriceNewsMark } from './components/PortalNewsNotice.jsx';
import CatalogFilters from './components/CatalogFilters.jsx';
import MasterSearchBox from './portal-next/MasterSearchBox.jsx';
import PortalNextApp from './portal-next/PortalNextApp.jsx';
import { productMatchesCatalogFilters } from './utils/catalogFilters.js';
import { productMatchesListQuery } from './utils/articleMatch.js';
import FeaturedProductCards from './components/FeaturedProductCards.jsx';
import OrderHistory from './OrderHistory.jsx';
import SettlementsPage from './SettlementsPage.jsx';
import { logger } from './utils/logger.js';
import useDebouncedValue from './admin/hooks/useDebouncedValue.js';
import ClientPriceDownload from './components/ClientPriceDownload.jsx';
import {
  isWarehouseLine,
  getCartLineStock,
  buildStockWarningLines,
  confirmStockOverOrder,
  warehouseStockFromProductDoc,
  availableStock,
  WAREHOUSE_SUPPLIER,
} from './utils/cartStockWarning.js';

const FEATURED_GROUP_ID = '__featured__';

function FilterToggle({ checked, onChange, label }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-stone-700">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="relative h-6 w-11 rounded-full bg-stone-300 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:bg-indigo-700 peer-checked:after:translate-x-5" />
      {label}
    </label>
  );
}

/** Нові пропозиції: лише товари з залишком > 0 на «Мій склад». */
function filterFeaturedWithWarehouseStock(products) {
  return (products || [])
    .map((product) => {
      const warehouseOffer = (product.offers || []).find(
        (o) => o.supplier === WAREHOUSE_SUPPLIER
      );
      if (!warehouseOffer || availableStock(product, warehouseOffer) <= 0) return null;
      return { ...product, bestOffer: warehouseOffer };
    })
    .filter(Boolean);
}
import { findBrandMeta, fetchProductsByBrandNames, PRODUCT_PAGE_SIZE } from './utils/brandQuery.js';

const appId = import.meta.env.VITE_PROJECT_ID;
if (!appId) {
  console.error("VITE_PROJECT_ID environment variable is required");
}

/** Свайп справа по полотну товарів (дотик починається біля лівого краю екрана) відкриває каталог на мобілці. */
const CANVAS_SWIPE_FROM_LEFT_MAX_PX = 148;
/** Мінімальний хід праворуч — менше значення = легше відкрити каталог одним свайпом. */
const CANVAS_SWIPE_OPEN_MIN_DX_PX = 36;
/** Чим менше — тим більш «діагональний» свайп ще проходить (занадто мало збільшує ризик при вертикальному скролі). */
const CANVAS_SWIPE_HORIZONTAL_DOMINANCE = 1.12;

const PORTAL_CATALOG_EDGE_LS_KEY = 'portalCatalogEdgeTopPx';
/** Утримувати ручку перед перетягуванням (тап коротший за це завжди відкриває каталог). */
const CATALOG_EDGE_HOLD_MS = 480;
/** Зміщення по Y після утримування, щоб зафіксувати позицію (не відкривати каталог). */
const CATALOG_EDGE_DRAG_COMMIT_PX = 10;

function clampCatalogEdgeTop(px, vh) {
  const half = 56;
  const lo = half;
  const hi = Math.max(lo + 1, vh - half);
  return Math.min(Math.max(px, lo), hi);
}

/** Profile (with Change Password) */
function ProfileTab({ client, user, onChangePassword, changing }) {
  const safe = client || { name: user?.displayName || user?.phoneNumber || 'Клієнт', priceType: 'роздріб' };

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState(null); // {type:'success'|'error', text}

  const submit = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (newPassword.length < 6) { setMsg({type:'error', text:'Новий пароль має містити щонайменше 6 символів.'}); return; }
    if (newPassword !== confirmPassword) { setMsg({type:'error', text:'Паролі не співпадають.'}); return; }
    try {
      await onChangePassword(currentPassword, newPassword, confirmPassword);
      setMsg({type:'success', text:'Пароль змінено!'});
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
    } catch (e) {
      setMsg({type:'error', text: e?.message || 'Не вдалося змінити пароль.'});
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-lg shadow-md space-y-3">
        <h2 className="text-xl font-semibold">Профіль</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="text-sm text-gray-500">Імʼя</div>
            <div className="font-medium">{safe.name}</div>
          </div>
          <div>
            <div className="text-sm text-gray-500">Телефон</div>
            <div className="font-medium">{safe.phone || user?.phoneNumber || '—'}</div>
          </div>
          <div>
            <div className="text-sm text-gray-500">Email</div>
            <div className="font-medium">{user?.email || '—'}</div>
          </div>
        </div>
        <p className="text-sm text-gray-500 mt-3">
          Пароль використовується для входу в портал (логін — ваш номер телефону у форматі 050XXXXXXX).
        </p>
      </div>

      <ClientPriceDownload />

      <form onSubmit={submit} className="bg-white p-6 rounded-lg shadow-md">
        <h3 className="text-lg font-semibold mb-3">Змінити пароль</h3>
        {msg && (
          <div className={`mb-3 p-2 rounded ${msg.type==='success' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
            {msg.text}
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-sm text-gray-600">Поточний пароль</span>
            <input
              type={show ? 'text' : 'password'}
              className="mt-1 w-full border rounded-lg p-2"
              value={currentPassword}
              onChange={(e)=>setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <div className="flex items-end">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none">
              <input type="checkbox" checked={show} onChange={(e)=>setShow(e.target.checked)} />
              Показати паролі
            </label>
          </div>

          <label className="block">
            <span className="text-sm text-gray-600">Новий пароль</span>
            <input
              type={show ? 'text' : 'password'}
              className="mt-1 w-full border rounded-lg p-2"
              value={newPassword}
              onChange={(e)=>setNewPassword(e.target.value)}
              minLength={6}
              autoComplete="new-password"
              required
            />
          </label>
          <label className="block">
            <span className="text-sm text-gray-600">Підтвердити новий пароль</span>
            <input
              type={show ? 'text' : 'password'}
              className="mt-1 w-full border rounded-lg p-2"
              value={confirmPassword}
              onChange={(e)=>setConfirmPassword(e.target.value)}
              minLength={6}
              autoComplete="new-password"
              required
            />
          </label>
        </div>
        <div className="mt-4">
          <button
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60"
            disabled={changing}
            type="submit"
          >
            {changing ? 'Зберігаємо…' : 'Змінити пароль'}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Toast notification component */
function Toast({ message, onClose, onViewCart }) {
  return (
    <div className="fixed top-4 right-4 z-50 animate-slide-in-right">
      <div className="bg-white rounded-lg shadow-lg border border-gray-200 p-4 min-w-[320px] max-w-md">
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 mt-0.5">
            <svg className="w-6 h-6 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <div className="flex-1">
            <p className="text-sm font-medium text-gray-900">{message}</p>
            {onViewCart && (
              <button
                onClick={onViewCart}
                className="mt-2 text-sm text-indigo-600 hover:text-indigo-800 font-medium"
              >
                Переглянути кошик →
              </button>
            )}
          </div>
          <button
            onClick={onClose}
            className="flex-shrink-0 text-gray-400 hover:text-gray-600"
            aria-label="Закрити"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

/** Cart drawer */
function CartDrawer({ open, onClose, items, onChangeQty, onRemove, onPlaceOrder, placing, selectedCurrency = 'EUR', uahRate = null }) {
  const currencySymbol = selectedCurrency === 'EUR' ? '€' : '₴';
  const [note, setNote] = useState('');
  
  // Конвертуємо ціни при відображенні
  const getDisplayPrice = (basePriceEUR) => {
    if (selectedCurrency === 'UAH' && uahRate && uahRate > 0) {
      return Math.round(basePriceEUR * uahRate * 100) / 100;
    }
    return basePriceEUR;
  };
  
  const total = useMemo(() => {
    return items.reduce((s, i) => {
      const displayPrice = getDisplayPrice(Number(i.price || 0));
      return s + displayPrice * Number(i.quantity || 0);
    }, 0);
  }, [items, selectedCurrency, uahRate]);
  
  return (
    <div className={`fixed inset-0 z-40 ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      <div className={`absolute inset-0 bg-black/30 transition-opacity ${open ? 'opacity-100' : 'opacity-0'}`} onClick={onClose}/>
      <div className={`absolute right-0 top-0 h-full w-full sm:w-[420px] bg-white shadow-xl p-4 transition-transform ${open ? 'translate-x-0' : 'translate-x-full'}`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-semibold">Кошик</h3>
          <button className="px-3 py-1 rounded-xl bg-gray-100 hover:bg-gray-200" onClick={onClose}>Закрити</button>
        </div>

        {items.length === 0 ? (
          <p className="text-gray-500">Кошик порожній.</p>
        ) : (
          <div className="space-y-3 overflow-y-auto h-[70vh] pr-1">
            {items.map((it, idx) => {
              const displayPrice = getDisplayPrice(Number(it.price || 0));
              const warehouse = isWarehouseLine(it);
              const stock = warehouse ? getCartLineStock(it) : null;
              const qty = Math.max(1, Number(it.quantity) || 1);
              const overStock = warehouse && stock !== null && qty > stock;
              return (
                <div key={it.docId + ':' + idx} className="border rounded-lg p-3">
                  <div className="flex justify-between gap-3">
                    <div>
                      <div className="font-medium">{it.brand} — {it.name}</div>
                      <div className="text-xs text-gray-500">арт. {it.id}</div>
                      <div className="text-sm mt-1">Ціна: <b>{displayPrice.toFixed(2)} {currencySymbol}</b></div>
                      {warehouse && stock !== null ? (
                        <div className="text-xs text-gray-500 mt-1">На складі: {stock}</div>
                      ) : null}
                    </div>
                    <button className="text-red-600 text-sm" onClick={() => onRemove(it.docId)}>× Видалити</button>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button className="px-2 py-1 rounded bg-gray-100" onClick={() => onChangeQty(it.docId, Math.max(1, (it.quantity||1)-1))}>−</button>
                    <input type="number" className="w-16 p-1 border rounded text-center" value={it.quantity||1} min={1}
                      onChange={(e)=> onChangeQty(it.docId, Math.max(1, Number(e.target.value)||1))}/>
                    <button className="px-2 py-1 rounded bg-gray-100" onClick={() => onChangeQty(it.docId, (it.quantity||1)+1)}>+</button>
                  </div>
                  {overStock ? (
                    <p className="mt-2 text-xs font-medium text-orange-500">
                      Замовлено більше, ніж на складі
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-4 border-t pt-3">
          <label className="mb-3 block text-sm font-medium text-gray-800">
            Примітка до замовлення
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 2000))}
              rows={2}
              placeholder="Напишіть побажання до цього замовлення"
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
            />
          </label>
          <div className="flex items-center justify-between text-lg">
            <span>Разом:</span>
            <b>{total.toFixed(2)} {currencySymbol}</b></div>
          <button
            className="mt-3 w-full px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60"
            disabled={items.length === 0 || placing}
            onClick={() => onPlaceOrder(items, total, note)}
          >{placing ? 'Відправлення…' : 'Оформити замовлення'}</button>
        </div>
      </div>
    </div>
  );
}

function PortalApp() {
  const [user, setUser] = useState(null);
  const [clientData, setClientData] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [lastOrderDoc, setLastOrderDoc] = useState(null);
  const [hasMoreOrders, setHasMoreOrders] = useState(false);
  const [isLoadingMoreOrders, setIsLoadingMoreOrders] = useState(false);
  const [balances, setBalances] = useState({ UAH: 0, EUR: 0 });
  const [selectedCurrency, setSelectedCurrency] = useState(() => localStorage.getItem('selectedCurrency') || 'EUR');
  const [uahRate, setUahRate] = useState(null);
  const [hasBalances, setHasBalances] = useState(false);
  const [view, setView] = useState('products');
  const [clientPricingRules, setClientPricingRules] = useState(null);

  // Featured products
  const [featuredProducts, setFeaturedProducts] = useState([]);
  const [featuredProductsData, setFeaturedProductsData] = useState([]);
  const [showFeatured, setShowFeatured] = useState(false);

  // Товари
  const [products, setProducts] = useState([]);
  const [isFetchingProducts, setIsFetchingProducts] = useState(false);
  const [lastDocSnap, setLastDocSnap] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // Смарт-панель
  const [smartPanelMode, setSmartPanelMode] = useState('groups'); // 'groups' | 'brands'
  const [selectedGroup, setSelectedGroup] = useState(null); // groupId
  const [selectedBrand, setSelectedBrand] = useState(null); // brandName
  const [expandedGroup, setExpandedGroup] = useState(null); // groupId або null
  const [brandSearch, setBrandSearch] = useState(""); // Пошук брендів у режимі "Всі бренди"
  /** На мобілці смарт-панель у drawer зліва; на md+ завжди видима в сітці. */
  const [mobileSmartPanelOpen, setMobileSmartPanelOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  /** Вертикальна позиція ручки «Каталог» (px від верху вьюпорту); перетягувати після утримування. */
  const [catalogEdgeTopPx, setCatalogEdgeTopPx] = useState(() => {
    if (typeof window === 'undefined') return 260;
    const vh = window.innerHeight;
    try {
      const raw = localStorage.getItem(PORTAL_CATALOG_EDGE_LS_KEY);
      if (raw != null) {
        const n = Number(raw);
        if (Number.isFinite(n)) return clampCatalogEdgeTop(n, vh);
      }
    } catch (_) { /* ignore */ }
    return clampCatalogEdgeTop(vh * 0.36, vh);
  });

  const catalogEdgeFabRef = useRef(null);
  const catalogEdgeHoldRef = useRef(null);
  const catalogEdgeSuppressClickRef = useRef(false);
  /** Слухач touchmove на window з passive:false — знімає прокрутку сторінки під час drag ручки. */
  const catalogEdgeTouchLockRef = useRef(null);

  /** Свайп справа від лівого краю по полотні товарів (мобілка). */
  const productCanvasSwipeRef = useRef(null);

  const closeMobileSmartPanel = useCallback(() => {
    setMobileSmartPanelOpen(false);
  }, []);

  const unblockPageScrollAfterCatalogDrag = useCallback(() => {
    const fn = catalogEdgeTouchLockRef.current;
    if (!fn) return;
    window.removeEventListener('touchmove', fn, { passive: false, capture: true });
    catalogEdgeTouchLockRef.current = null;
  }, []);

  const blockPageScrollDuringCatalogDrag = useCallback(() => {
    if (catalogEdgeTouchLockRef.current) return;
    const fn = (ev) => {
      ev.preventDefault();
    };
    catalogEdgeTouchLockRef.current = fn;
    window.addEventListener('touchmove', fn, { passive: false, capture: true });
  }, []);

  const endCatalogEdgeGesture = useCallback(
    (e) => {
      try {
        const st = catalogEdgeHoldRef.current;
        if (!st || e.pointerId !== st.pointerId) return;

        const dy = e.clientY - st.startY;
        const finalTop = clampCatalogEdgeTop(st.startTop + dy, window.innerHeight);

        if (st.longPressTimer != null) {
          window.clearTimeout(st.longPressTimer);
          st.longPressTimer = null;
        }

        const el = catalogEdgeFabRef.current;
        if (st.captureActive && el) {
          try {
            el.releasePointerCapture(e.pointerId);
          } catch (_) { /* ignore */ }
        }

        catalogEdgeHoldRef.current = null;

        if (st.dragActivated && st.didDrag) {
          catalogEdgeSuppressClickRef.current = true;
          setCatalogEdgeTopPx(finalTop);
          try {
            localStorage.setItem(PORTAL_CATALOG_EDGE_LS_KEY, String(finalTop));
          } catch (_) { /* ignore */ }
          return;
        }

        if (st.dragActivated && !st.didDrag) {
          setCatalogEdgeTopPx(st.startTop);
        }
      } finally {
        unblockPageScrollAfterCatalogDrag();
      }
    },
    [unblockPageScrollAfterCatalogDrag]
  );

  const onCatalogEdgePointerDown = useCallback(
    (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      catalogEdgeSuppressClickRef.current = false;

      const st = {
        pointerId: e.pointerId,
        startY: e.clientY,
        startTop: catalogEdgeTopPx,
        dragActivated: false,
        didDrag: false,
        longPressTimer: null,
        captureActive: false,
      };

      st.longPressTimer = window.setTimeout(() => {
        const cur = catalogEdgeHoldRef.current;
        if (!cur || cur.pointerId !== st.pointerId) return;
        cur.dragActivated = true;
        blockPageScrollDuringCatalogDrag();
        try {
          if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(12);
        } catch (_) { /* ignore */ }
        const btn = catalogEdgeFabRef.current;
        if (btn) {
          try {
            btn.setPointerCapture(cur.pointerId);
            cur.captureActive = true;
          } catch (_) { /* ignore */ }
        }
      }, CATALOG_EDGE_HOLD_MS);

      catalogEdgeHoldRef.current = st;
    },
    [catalogEdgeTopPx, blockPageScrollDuringCatalogDrag]
  );

  const onCatalogEdgePointerMove = useCallback((e) => {
    const st = catalogEdgeHoldRef.current;
    if (!st || e.pointerId !== st.pointerId) return;
    if (!st.dragActivated) return;
    try {
      e.preventDefault();
    } catch (_) { /* ignore */ }
    const dy = e.clientY - st.startY;
    if (Math.abs(dy) > CATALOG_EDGE_DRAG_COMMIT_PX) st.didDrag = true;
    setCatalogEdgeTopPx(clampCatalogEdgeTop(st.startTop + dy, window.innerHeight));
  }, []);

  const onCatalogEdgePointerUp = useCallback(
    (e) => {
      endCatalogEdgeGesture(e);
    },
    [endCatalogEdgeGesture]
  );

  const onCatalogEdgeClick = useCallback((e) => {
    if (catalogEdgeSuppressClickRef.current) {
      catalogEdgeSuppressClickRef.current = false;
      e.preventDefault();
      return;
    }
    setMobileSmartPanelOpen(true);
  }, []);

  const onCatalogEdgeLostPointerCapture = useCallback((e) => {
    const st = catalogEdgeHoldRef.current;
    if (!st || e.pointerId !== st.pointerId) return;
    if (st.longPressTimer != null) {
      window.clearTimeout(st.longPressTimer);
      st.longPressTimer = null;
    }
    /* Не обнуляємо catalogEdgeHoldRef — завершення жесту на pointerup/cancel. */
  }, []);

  const onProductCanvasTouchStart = useCallback(
    (e) => {
      if (mobileSmartPanelOpen) return;
      if (typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches) return;
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX > CANVAS_SWIPE_FROM_LEFT_MAX_PX) return;
      productCanvasSwipeRef.current = { x0: t.clientX, y0: t.clientY, t0: Date.now() };
    },
    [mobileSmartPanelOpen]
  );

  const onProductCanvasTouchEnd = useCallback(
    (e) => {
      const st = productCanvasSwipeRef.current;
      productCanvasSwipeRef.current = null;
      if (!st || mobileSmartPanelOpen) return;
      if (typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches) return;
      if (e.changedTouches.length !== 1) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - st.x0;
      const dy = t.clientY - st.y0;
      if (dx < CANVAS_SWIPE_OPEN_MIN_DX_PX) return;
      if (Math.abs(dy) > dx / CANVAS_SWIPE_HORIZONTAL_DOMINANCE) return;
      if (Date.now() - st.t0 > 950) return;
      setMobileSmartPanelOpen(true);
    },
    [mobileSmartPanelOpen]
  );

  const onProductCanvasTouchCancel = useCallback(() => {
    productCanvasSwipeRef.current = null;
  }, []);

  // Групи та бренди
  const [productGroups, setProductGroups] = useState([]); // Групи з brandFolders
  const [allBrands, setAllBrands] = useState([]); // [{id, name}] з meta/brands
  const [categories, setCategories] = useState([]); // [{id, name, slug, order}]

  // Сайдбар: базові групи + «Нові пропозиції» внизу (useMemo — без race з ініціалізацією)
  const sidebarProductGroups = useMemo(() => {
    const base = productGroups.filter((g) => g.id !== FEATURED_GROUP_ID);
    if (showFeatured && featuredProductsData.length > 0) {
      return [
        ...base,
        {
          id: FEATURED_GROUP_ID,
          name: 'Нові пропозиції',
          groupType: 'featured',
          order: 99999,
        },
      ];
    }
    return base;
  }, [productGroups, showFeatured, featuredProductsData.length]);

  // Фільтри для відображення товарів (клієнтська дорізка)
  const [showOnlyInStock, setShowOnlyInStock] = useState(() => {
    const saved = localStorage.getItem('showOnlyInStock');
    return saved === 'true';
  });
  const [showOnlyPartners, setShowOnlyPartners] = useState(() => {
    const saved = localStorage.getItem('showOnlyPartners');
    return saved === 'true';
  });
  const [selectedCategory, setSelectedCategory] = useState(null); // Категорія для фільтрації
  const [listQuery, setListQuery] = useState('');
  const [catalogFilters, setCatalogFilters] = useState({ packBucket: '', viscosityTag: '', toleranceTag: '' });
  const debouncedListQuery = useDebouncedValue(listQuery, 400);
  const [isArticleSearchActive, setIsArticleSearchActive] = useState(false);

  const matchesListFilters = useCallback((product) => {
    if (!productMatchesListQuery(product, debouncedListQuery)) return false;
    return productMatchesCatalogFilters(product, catalogFilters);
  }, [debouncedListQuery, catalogFilters]);

  const visibleProducts = useMemo(
    () => products.filter(matchesListFilters),
    [products, matchesListFilters]
  );

  const visibleFeatured = useMemo(
    () => featuredProductsData.filter(matchesListFilters),
    [featuredProductsData, matchesListFilters]
  );

  // Кеш товарів по брендах (ключ: brandName, значення: { products, lastDoc, hasMore })
  const brandCacheRef = useRef(new Map());
  // Кеш товарів по category-групах (ключ: groupId, значення: { products, lastDoc, hasMore })
  const categoryGroupCacheRef = useRef(new Map());

  // cart
  const [cart, setCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem('shoppingCart') || '[]'); } catch { return []; }
  });
  useEffect(() => { localStorage.setItem('shoppingCart', JSON.stringify(cart)); }, [cart]);
  const [isCartVisible, setIsCartVisible] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [changingPwd, setChangingPwd] = useState(false);
  const [toast, setToast] = useState(null);

  // Пошук по артикулу
  const [articleSearch, setArticleSearch] = useState('');
  const [isSearchingArticle, setIsSearchingArticle] = useState(false);
  const [phraseHasMore, setPhraseHasMore] = useState(false);
  const phraseOffsetRef = useRef(0);


  const safeClient = useMemo(() => clientData || { name: user?.displayName || user?.phoneNumber || 'Клієнт', priceType: 'роздріб' }, [clientData, user]);

  // Уніфікована функція завантаження товарів по бренду (з кешуванням та пагінацією)
  const loadProductsByBrand = useCallback(async (brandName, loadMore = false) => {
    if (!brandName) {
      setProducts([]);
      setLastDocSnap(null);
      setHasMore(false);
      setIsFetchingProducts(false);
      setIsArticleSearchActive(false);
      return;
    }

    // Перевіряємо кеш (тільки для першого завантаження)
    if (!loadMore) {
      const cached = brandCacheRef.current.get(brandName);
      if (cached) {
        setProducts(cached.products);
        setLastDocSnap(cached.lastDoc);
        setHasMore(cached.hasMore);
        setIsFetchingProducts(false);
        return;
      }
    }

    if (loadMore) {
      setIsLoadingMore(true);
        } else {
      setIsFetchingProducts(true);
        }

    try {
      const brandMeta = findBrandMeta(allBrands, brandName);
      const { items, lastDoc: newLastDoc, hasMore: newHasMore } = await fetchProductsByBrandNames(
        db,
        appId,
        brandMeta ? [brandMeta.name, ...(brandMeta.variants || [])] : [brandName],
        { pageSize: PRODUCT_PAGE_SIZE, lastDocSnap: loadMore ? lastDocSnap : null, loadMore }
      );
    
      if (loadMore) {
        // Додаємо до існуючих
        const updatedProducts = [...products, ...items];
        setProducts(updatedProducts);
        setLastDocSnap(newLastDoc);
        setHasMore(newHasMore);
    
        // Оновлюємо кеш - додаємо нові товари до існуючих
        const cached = brandCacheRef.current.get(brandName);
        if (cached) {
          brandCacheRef.current.set(brandName, {
            products: updatedProducts,
            lastDoc: newLastDoc,
            hasMore: newHasMore
          });
        }
      } else {
        // Перше завантаження
        setProducts(items);
        setLastDocSnap(newLastDoc);
        setHasMore(newHasMore);
        
        // Зберігаємо в кеш
        brandCacheRef.current.set(brandName, { 
          products: items, 
          lastDoc: newLastDoc, 
          hasMore: newHasMore 
        });
      }
    } catch (e) {
      logger.error("Помилка завантаження товарів", e);
      if (!loadMore) {
        setProducts([]);
      }
    } finally {
      setIsFetchingProducts(false);
      setIsLoadingMore(false);
    }
  }, [lastDocSnap, allBrands]);

  // Завантаження товарів по category-групі (з кешуванням та пагінацією)
  const loadProductsByGroup = useCallback(async (groupId, loadMore = false) => {
    if (!groupId) {
      setProducts([]);
      setLastDocSnap(null);
      setHasMore(false);
      setIsFetchingProducts(false);
      setIsArticleSearchActive(false);
      return;
    }
    
    // Перевіряємо кеш (тільки для першого завантаження)
    if (!loadMore) {
      const cached = categoryGroupCacheRef.current.get(groupId);
      if (cached) {
        setProducts(cached.products);
        setLastDocSnap(cached.lastDoc);
        setHasMore(cached.hasMore);
        setIsFetchingProducts(false);
        return;
      }
    }

    if (loadMore) {
      setIsLoadingMore(true);
    } else {
      setIsFetchingProducts(true);
    }

    try {
      const group = productGroups.find(g => g.id === groupId);
      if (!group) {
        setProducts([]);
        setIsFetchingProducts(false);
        return;
      }

    const baseCol = collection(db, `/artifacts/${appId}/public/data/products`);
      const clauses = [];

      // Тільки для category-груп (preset-групи не використовують цю функцію)
      if (group.groupType === 'category' && group.categories && group.categories.length > 0) {
        if (group.categories.length === 1) {
          clauses.push(where('categories', 'array-contains', group.categories[0]));
        } else {
          clauses.push(where('categories', 'array-contains-any', group.categories));
      }
      } else if (group.filterType === 'category' && group.categories && group.categories.length > 0) {
        // Стара структура (міграція)
        if (group.categories.length === 1) {
          clauses.push(where('categories', 'array-contains', group.categories[0]));
    } else {
          clauses.push(where('categories', 'array-contains-any', group.categories));
        }
      } else {
        // Якщо не category-група - не завантажуємо
        setProducts([]);
        setIsFetchingProducts(false);
        return;
      }

      clauses.push(orderBy('brand'));
      clauses.push(orderBy('name'));
      clauses.push(limit(PRODUCT_PAGE_SIZE));

      if (loadMore && lastDocSnap) {
        clauses.push(startAfter(lastDocSnap));
      }

      const q = query(baseCol, ...clauses);
      const snap = await getDocs(q);
      const items = snap.docs.map(d => ({ docId: d.id, ...d.data() }));

      const newLastDoc = snap.docs.at(-1) || null;
      const newHasMore = snap.size === PRODUCT_PAGE_SIZE;

      if (loadMore) {
        // Додаємо до існуючих
        const updatedProducts = [...products, ...items];
        setProducts(updatedProducts);
        setLastDocSnap(newLastDoc);
        setHasMore(newHasMore);
        
        // Оновлюємо кеш - додаємо нові товари до існуючих
        const cached = categoryGroupCacheRef.current.get(groupId);
        if (cached) {
          categoryGroupCacheRef.current.set(groupId, {
            products: updatedProducts,
            lastDoc: newLastDoc,
            hasMore: newHasMore
          });
        }
      } else {
        // Перше завантаження
        setProducts(items);
        setLastDocSnap(newLastDoc);
        setHasMore(newHasMore);
        
        // Зберігаємо в кеш
        categoryGroupCacheRef.current.set(groupId, { 
          products: items, 
          lastDoc: newLastDoc, 
          hasMore: newHasMore 
        });
      }
    } catch (e) {
      logger.error("Помилка завантаження товарів по групі", e);
      if (!loadMore) {
        setProducts([]);
      }
    } finally {
      setIsFetchingProducts(false);
      setIsLoadingMore(false);
    }
  }, [productGroups, lastDocSnap]);
    
  // Функція "Завантажити ще"
  const handleLoadMore = useCallback(async () => {
    if (isLoadingMore || !hasMore) return;
    
    if (selectedBrand) {
      await loadProductsByBrand(selectedBrand, true);
    } else if (selectedGroup) {
      await loadProductsByGroup(selectedGroup, true);
    }
  }, [selectedBrand, selectedGroup, isLoadingMore, hasMore, loadProductsByBrand, loadProductsByGroup]);

  // Завантаження більше замовлень
  const handleLoadMoreOrders = useCallback(async () => {
    if (isLoadingMoreOrders || !hasMoreOrders || !lastOrderDoc || !user) return;
    
    setIsLoadingMoreOrders(true);
    try {
      const ordersQuery = query(
        collection(db, `/artifacts/${appId}/public/data/orders`),
        where('clientId', '==', user.uid),
        orderBy('createdAt', 'desc'),
        startAfter(lastOrderDoc),
        limit(15)
      );
      const ordersSnap = await getDocs(ordersQuery);
      const newOrders = ordersSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      setOrders(prev => [...prev, ...newOrders]);
      setLastOrderDoc(ordersSnap.docs[ordersSnap.docs.length - 1] || null);
      setHasMoreOrders(ordersSnap.docs.length === 15);
    } catch (e) {
      logger.error('Помилка завантаження замовлень:', e);
    } finally {
      setIsLoadingMoreOrders(false);
    }
  }, [isLoadingMoreOrders, hasMoreOrders, lastOrderDoc, user]);

  // initial reads + метадані (бренди/категорії)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      if (!currentUser) { window.location.href = '/login.html'; return; }
      setUser(currentUser);

      try {
        const clientDocRef = doc(db, `/artifacts/${appId}/public/data/clients`, currentUser.uid);
        const suppliersPromise = getDocs(collection(db, `/artifacts/${appId}/public/data/suppliers`));
        const ordersQuery = query(collection(db, `/artifacts/${appId}/public/data/orders`), where('clientId','==', currentUser.uid), orderBy('createdAt','desc'), limit(15));
        const ordersPromise = getDocs(ordersQuery);
        const balancesPromise = getDocs(collection(db, `/artifacts/${appId}/public/data/settlements/${currentUser.uid}/balances`));
        // ПРИБРАНО: автоматичне завантаження товарів при ініціалізації
        // Товари завантажуються тільки при виборі папки, натисканні "Пошук" або пошуку по артикулу
        const brandsPromise = getDocs(query(collection(db, `/artifacts/${appId}/public/meta/brandFolders`)));
        const categoriesPromise = getDocs(query(collection(db, `/artifacts/${appId}/public/meta/categories`)));
        const brandsMetaPromise = getDocs(query(collection(db, `/artifacts/${appId}/public/meta/brands`)));

        const [clientSnap, suppSnap, ordersSnap, balancesSnap, brandsSnap, categoriesSnap, brandsMetaSnap] = await Promise.all([
          getDoc(clientDocRef), suppliersPromise, ordersPromise, balancesPromise, brandsPromise, categoriesPromise, brandsMetaPromise
        ]);

        setClientData(clientSnap.exists() ? clientSnap.data() : { name: currentUser.phoneNumber || 'Клієнт', priceType: 'роздріб' });
        setSuppliers(suppSnap.docs.map(d => ({ id: d.id, ...d.data() })));
        const ordersData = ordersSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        setOrders(ordersData);
        setLastOrderDoc(ordersSnap.docs[ordersSnap.docs.length - 1] || null);
        setHasMoreOrders(ordersSnap.docs.length === 15);
        
        // Завантажуємо курс валют
        try {
          const getCurrencyRate = httpsCallable(functions, 'getCurrencyRate');
          const rateResult = await getCurrencyRate();
          if (rateResult.data?.rate) {
            setUahRate(rateResult.data.rate);
      }
        } catch (e) {
          logger.warn("Не вдалося завантажити курс валют", e);
        }

        // Завантажуємо правила ціноутворення клієнта (кешування)
        try {
          const getRules = httpsCallable(functions, "getClientPricingRules");
          const { data } = await getRules({ clientId: currentUser.uid });
          setClientPricingRules(data);
      } catch (e) {
          logger.warn("Не вдалося завантажити правила ціноутворення", e);
          setClientPricingRules({ globalAdjustment: 0, rules: [] });
        }

        const map = {};
        balancesSnap.forEach(ds => {
          const data = ds.data();
          if (data?.currency) {
            map[data.currency] = Number(data.balance || 0);
          }
        });
        setBalances({
          UAH: -Number(map.UAH || 0), // Інвертуємо баланс
          EUR: -Number(map.EUR || 0)   // Інвертуємо баланс
        });
        setHasBalances(!balancesSnap.empty);
    
        // Ініціалізуємо порожній список товарів (завантажуються тільки при виборі групи/бренду)
    setProducts([]);

        // Групи товарів (з brandFolders, тепер це групи)
        const groups = brandsSnap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .sort((a,b)=> (a.order||0)-(b.order||0) || String(a.name||'').localeCompare(String(b.name||'')) );
        setProductGroups(groups);
        
        // Категорії
        const cats = categoriesSnap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .sort((a,b)=> (a.order||0)-(b.order||0) || String(a.name||'').localeCompare(String(b.name||'')) );
        setCategories(cats);
    
        // Всі бренди для режиму "Всі бренди"
        const brandsFromMeta = brandsMetaSnap.docs
          .map(d => {
            const data = d.data() || {};
            return { id: d.id, name: data.name, variants: data.variants || [] };
          })
          .sort((a,b) => String(a.name||'').localeCompare(String(b.name||'')));
        setAllBrands(brandsFromMeta);
      } catch (e) { logger.error(e); }
    });
    return () => unsub();
  }, []);

  // Завантаження featured products
  useEffect(() => {
    if (!user) return;
    
    const loadFeatured = async () => {
      try {
        const featuredRef = doc(db, `/artifacts/${appId}/public/data/featuredProducts/main`);
        const featuredSnap = await getDoc(featuredRef);
        
        if (featuredSnap.exists()) {
          const data = featuredSnap.data();
          let items = data.items || [];
          
          // Сортуємо від свіжододаних (найновіші спочатку)
          items.sort((a, b) => {
            const aTime = a.addedAt?.seconds || a.addedAt?._seconds || 0;
            const bTime = b.addedAt?.seconds || b.addedAt?._seconds || 0;
            return bTime - aTime; // Від новіших до старіших
          });
          
          setFeaturedProducts(items);
          // НЕ встановлюємо showFeatured тут, бо товари ще не завантажені
          
          const productPromises = items.map(async (item, index) => {
            try {
              let docId = item.docId || null;
              let data = null;

              if (docId) {
                const snap = await getDoc(
                  doc(db, `/artifacts/${appId}/public/data/products/${docId}`)
                );
                if (snap.exists()) {
                  data = snap.data();
                }
              }

              if (!data) {
                const productsQuery = query(
                  collection(db, `/artifacts/${appId}/public/data/products`),
                  where("brand", "==", item.brand),
                  where("id", "==", item.id),
                  limit(1)
                );
                const productSnap = await getDocs(productsQuery);
                if (productSnap.empty) return null;
                const productDoc = productSnap.docs[0];
                docId = productDoc.id;
                data = productDoc.data();
              }

              const detailsSnap = await getDoc(
                doc(db, `/artifacts/${appId}/public/data/products/${docId}/details/main`)
              );
              const details = detailsSnap.exists() ? detailsSnap.data() || {} : {};

              return {
                docId,
                ...data,
                imageThumbUrl: String(details.imageThumbUrl || ""),
                imageUrl: String(details.imageUrl || ""),
                featuredIndex: index,
                featuredAddedAt: item.addedAt,
              };
            } catch (e) {
              logger.warn("Failed to load featured product", item.brand, item.id, e);
              return null;
            }
          });
          
          const products = filterFeaturedWithWarehouseStock(
            (await Promise.all(productPromises))
              .filter((p) => p !== null)
              .sort((a, b) => (a.featuredIndex || 0) - (b.featuredIndex || 0))
          );

          setFeaturedProductsData(products);
          const hasProducts = products.length > 0;
          setShowFeatured(hasProducts);
          logger.info(
            `Featured products loaded: ${products.length} in stock on warehouse out of ${items.length} items, showFeatured=${hasProducts}`
          );
        } else {
          setFeaturedProducts([]);
          setFeaturedProductsData([]);
          setShowFeatured(false);
        }
      } catch (e) {
        logger.error("Failed to load featured products", e);
        setFeaturedProducts([]);
        setFeaturedProductsData([]);
        setShowFeatured(false);
      }
    };
    
    loadFeatured();
  }, [user]);

  // Скидаємо флаг активного пошуку при зміні фільтрів
  useEffect(() => {
    if (selectedBrand || selectedGroup || selectedCategory) {
      setIsArticleSearchActive(false);
    }
  }, [selectedBrand, selectedGroup, selectedCategory]);

  // Скидаємо флаг активного пошуку при зміні тумблерів
  useEffect(() => {
    setIsArticleSearchActive(false);
  }, [showOnlyInStock, showOnlyPartners]);

  // Скидаємо флаг активного пошуку при очищенні поля пошуку
  useEffect(() => {
    if (!articleSearch.trim() && isArticleSearchActive) {
      setIsArticleSearchActive(false);
    }
  }, [articleSearch, isArticleSearchActive]);

  useEffect(() => {
    if (!isArticleSearchActive) {
      setPhraseHasMore(false);
      phraseOffsetRef.current = 0;
    }
  }, [isArticleSearchActive]);

  const handleAddToCart = (product, price, quantity) => {
    // Отримуємо supplier з product (якщо передано selectedSupplier)
    const supplier = product.selectedSupplier || 'Мій склад';
    
    // Конвертуємо ціну назад в EUR для зберігання (якщо зараз UAH)
    let basePriceEUR = price;
    if (selectedCurrency === 'UAH' && uahRate && uahRate > 0) {
      basePriceEUR = price / uahRate;
      basePriceEUR = Math.round(basePriceEUR * 100) / 100;
    }
    
    setCart(cur => {
      // Перевіряємо по docId + supplier (один товар може бути від різних постачальників)
      const ex = cur.find(i => i.docId === product.docId && i.supplier === supplier);
      const isNew = !ex;
      const lineStock = Number(product.selectedOffer?.stock ?? product.stock ?? 0);
      const newCart = ex 
        ? cur.map(i => (i.docId === product.docId && i.supplier === supplier) 
          ? { ...i, quantity: i.quantity + quantity, stock: lineStock } 
          : i)
                : [...cur, {
          ...product,
          supplier,
          stock: lineStock,
          price: basePriceEUR,
          quantity,
        }];
      
      // Показуємо toast повідомлення
      const productName = product.name || 'Товар';
      const message = isNew 
        ? `Товар "${productName}" додано в кошик`
        : `Кількість товару "${productName}" оновлено`;
      
      setToast({
        message,
        onViewCart: () => {
    setIsCartVisible(true);
          setToast(null);
        }
      });
      
      // Автоматично закриваємо toast через 4 секунди
      setTimeout(() => setToast(null), 4000);
      
      return newCart;
    });
    // ВИДАЛЕНО: setIsCartVisible(true); - тепер кошик відкривається тільки вручну
  };

  const handlePlaceOrder = async (cartItems, orderTotal, note) => {
    if (!user) return;
    if (cartItems.length === 0) { alert('Ваш кошик порожній!'); return; }

    const warehouseDocIds = [
      ...new Set(
        cartItems.filter((it) => isWarehouseLine(it) && it.docId).map((it) => it.docId)
      ),
    ];
    if (warehouseDocIds.length > 0) {
      try {
        const stockByDocId = {};
        await Promise.all(
          warehouseDocIds.map(async (docId) => {
            const snap = await getDoc(
              doc(db, `/artifacts/${appId}/public/data/products/${docId}`)
            );
            stockByDocId[docId] = snap.exists()
              ? warehouseStockFromProductDoc(snap.data())
              : getCartLineStock(cartItems.find((c) => c.docId === docId)) ?? 0;
          })
        );
        const warnLines = buildStockWarningLines(cartItems, stockByDocId);
        if (warnLines.length && !confirmStockOverOrder(warnLines)) return;
      } catch (e) {
        logger.error('Перевірка залишку перед замовленням:', e);
        const fallbackLines = buildStockWarningLines(cartItems, null);
        if (fallbackLines.length && !confirmStockOverOrder(fallbackLines)) return;
      }
    }

    setPlacingOrder(true);
    try {
      const call = httpsCallable(functions, 'placeOrderV2');
      const payload = {
        items: cartItems,
        total: orderTotal,
        clientRequestId: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2),
        clientName: safeClient.name ?? null,
        clientPhone: safeClient.phone ?? null,
        clientEmail: user?.email ?? null,
        // Передаємо категорію ціни клієнта, щоб бекенд коректно застосував політику
        priceCategory: safeClient.priceType || 'ціна 1',
        note: String(note || '').trim(),
      };
      await call(payload);
      setCart([]); setIsCartVisible(false);
      const ordersQuery = query(collection(db, `/artifacts/${appId}/public/data/orders`), where('clientId','==', user.uid), orderBy('createdAt','desc'), limit(15));
      const ordersSnap = await getDocs(ordersQuery);
      const ordersData = ordersSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      setOrders(ordersData);
      setLastOrderDoc(ordersSnap.docs[ordersSnap.docs.length - 1] || null);
      setHasMoreOrders(ordersSnap.docs.length === 15);
      alert('Ваше замовлення відправлено!');
    } catch (e) { logger.error('Помилка оформлення замовлення:', e); alert(`Помилка: ${e.message}`); }
    finally { setPlacingOrder(false); }
  };

  // change password
  const handleChangePassword = async (currentPassword, newPassword, confirmPassword) => {
    setChangingPwd(true);
    try {
      const call = httpsCallable(functions, 'clientChangePassword');
      // server сам візьме uid з request.auth.uid
      await call({ currentPassword, newPassword, confirmPassword });
      alert('Пароль змінено!');
    } catch (e) {
      logger.error(e);
      throw e;
    } finally {
      setChangingPwd(false);
    }
  };

  const logout = async () => { await signOut(auth); localStorage.removeItem('shoppingCart'); window.location.href = '/login.html'; };

  const handleArticleSearch = async (explicitArticle) => {
    const article = String(explicitArticle ?? articleSearch).trim();
    if (!article) return;

    setIsSearchingArticle(true);
    try {
      const { data } = await httpsCallable(functions, 'searchCatalog')({ q: article, offset: 0 });
      setView('products');
      if (data?.ok && data.products?.length) {
        setProducts(data.products);
        setHasMore(false);
        phraseOffsetRef.current = data.nextOffset || 0;
        setPhraseHasMore(Boolean(data.interpreted && data.hasMore));
        setIsArticleSearchActive(true);
      } else {
        setProducts([]);
        phraseOffsetRef.current = 0;
        setPhraseHasMore(false);
        setIsArticleSearchActive(false);
      }
    } catch (e) {
      logger.error('Помилка пошуку:', e);
      setView('products');
      setProducts([]);
      setIsArticleSearchActive(false);
    } finally {
      setIsSearchingArticle(false);
    }
  };

  const handleLoadMorePhrase = async () => {
    const article = articleSearch.trim();
    if (!article || !phraseHasMore || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const { data } = await httpsCallable(functions, 'searchCatalog')({ q: article, offset: phraseOffsetRef.current });
      const next = data?.products || [];
      setProducts((cur) => {
        const seen = new Set(cur.map((item) => item.docId));
        return [...cur, ...next.filter((item) => item?.docId && !seen.has(item.docId))];
      });
      phraseOffsetRef.current = data?.nextOffset || phraseOffsetRef.current;
      setPhraseHasMore(Boolean(data?.hasMore));
    } catch (e) {
      logger.error('Помилка довантаження пошуку:', e);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const clearArticleSearch = () => {
    setArticleSearch('');
    setIsArticleSearchActive(false);
    setPhraseHasMore(false);
    phraseOffsetRef.current = 0;
    if (selectedBrand) loadProductsByBrand(selectedBrand, false);
    else if (selectedGroup && selectedGroup !== FEATURED_GROUP_ID) loadProductsByGroup(selectedGroup, false);
    else {
      setProducts([]);
      setLastDocSnap(null);
      setHasMore(false);
    }
  };

  useEffect(() => {
    if (view !== 'products') closeMobileSmartPanel();
  }, [view, closeMobileSmartPanel]);

  useEffect(() => {
    if (!mobileSmartPanelOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') closeMobileSmartPanel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileSmartPanelOpen, closeMobileSmartPanel]);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const onResize = () => {
      setCatalogEdgeTopPx((t) => clampCatalogEdgeTop(t, window.innerHeight));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    return () => {
      const fn = catalogEdgeTouchLockRef.current;
      if (fn) {
        window.removeEventListener('touchmove', fn, { passive: false, capture: true });
        catalogEdgeTouchLockRef.current = null;
      }
    };
  }, []);

  const moneyTone = (value) => (Number(value) >= 0 ? 'text-emerald-700' : 'text-red-700');

  const sectionBtn = (id, label, compact = false) => (
    <button
      type="button"
      className={`${compact ? 'px-2 py-1 text-xs' : 'h-8 px-3 text-sm'} rounded-lg font-medium whitespace-nowrap ${
        view === id ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'
      }`}
      onClick={() => setView(id)}
    >
      <span className="inline-flex items-center gap-1.5">
        {label}
        {id === 'profile' ? <PriceNewsMark /> : null}
      </span>
    </button>
  );

  const logoutBtn = (compact = false) => (
    <button
      type="button"
      className={`${compact ? 'px-2 py-1 text-xs' : 'h-8 px-3 text-sm'} shrink-0 whitespace-nowrap rounded-lg border border-rose-200 bg-white font-medium text-rose-700 hover:bg-rose-50`}
      onClick={logout}
    >
      Вийти
    </button>
  );

  const currencySwitch = (
    <div className="flex items-center rounded-lg bg-gray-100 p-0.5 text-sm" role="group" aria-label="Валюта">
      {['EUR', 'UAH'].map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => {
            setSelectedCurrency(code);
            localStorage.setItem('selectedCurrency', code);
          }}
          className={`rounded-md px-2.5 py-1 ${
            selectedCurrency === code ? 'bg-white font-medium text-indigo-700 shadow-sm' : 'text-gray-600'
          }`}
        >
          {code}
        </button>
      ))}
    </div>
  );

  const cartBtn = (
    <button
      type="button"
      className="whitespace-nowrap rounded-lg bg-indigo-700 px-2.5 py-1 text-sm font-medium text-white hover:bg-indigo-800"
      onClick={() => setIsCartVisible(true)}
    >
      Кошик{cart.length ? ` · ${cart.length}` : ''}
    </button>
  );

  return (
    <div className="bg-gray-100 min-h-screen font-sans p-4 sm:p-8 print:bg-white">
      <header className="mb-4 overflow-hidden rounded-lg border border-gray-200 bg-white">
        <div className="flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4">
          <button
            type="button"
            onClick={() => setView('products')}
            className={`hidden h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-semibold md:flex ${
              view === 'products'
                ? 'bg-indigo-600 text-white'
                : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
            </svg>
            <span className="hidden sm:inline">Каталог продукції</span>
            <span className="sm:hidden">Каталог</span>
          </button>

          <MasterSearchBox
            tone="classic"
            value={articleSearch}
            onChange={setArticleSearch}
            onSearch={() => handleArticleSearch()}
            onPick={(item) => {
              setArticleSearch(item.id);
              handleArticleSearch(item.id);
            }}
            searching={isSearchingArticle}
            showReset={Boolean(articleSearch || isArticleSearchActive)}
            onReset={clearArticleSearch}
          />

          <div className="hidden shrink-0 items-center gap-2 md:flex">
            <nav className="flex h-10 items-center gap-0.5 rounded-xl bg-gray-100 p-1" aria-label="Розділи порталу">
              {sectionBtn('orders', 'Замовлення')}
              {sectionBtn('settlements', 'Звірка')}
              {sectionBtn('profile', 'Профіль')}
            </nav>
            {logoutBtn(false)}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 px-3 py-2 md:gap-3 md:px-4 md:py-1.5">
          <button
            type="button"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 text-sm font-medium text-gray-800 md:hidden"
            aria-expanded={mobileMenuOpen}
            aria-haspopup="dialog"
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            Меню
          </button>
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
            {hasBalances ? (
              <>
                <span className={moneyTone(balances.UAH)}>UAH <b>{Number(balances.UAH).toFixed(2)}</b></span>
                <span className={moneyTone(balances.EUR)}>EUR <b>{Number(balances.EUR).toFixed(2)}</b></span>
              </>
            ) : (
              <span className="text-xs text-gray-500">Баланс ще не синхронізовано</span>
            )}
            {uahRate ? <span className="text-gray-500">курс {Number(uahRate).toFixed(2)}</span> : null}
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <a
              href="https://olimp-auto.biz/"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden whitespace-nowrap rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-sm font-medium text-indigo-700 hover:bg-indigo-50 md:inline-flex"
            >
              Сайт запчастин
            </a>
            <a
              href="https://www.fuchs.com/ua/uk/pidbir-olivi/"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden whitespace-nowrap rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-sm font-medium text-indigo-700 hover:bg-indigo-50 md:inline-flex"
            >
              Сайт підбору оливи
            </a>
            <div className="flex items-center gap-2">
              {currencySwitch}
              {cartBtn}
            </div>
          </div>
        </div>
      </header>
        {mobileMenuOpen ? (
          <div className="fixed inset-0 z-[60] md:hidden">
            <button type="button" className="absolute inset-0 bg-stone-900/40" aria-label="Закрити меню" onClick={() => setMobileMenuOpen(false)} />
            <div role="dialog" aria-label="Меню порталу" className="absolute inset-x-3 top-3 rounded-2xl bg-white p-2 shadow-xl">
              <button
                type="button"
                className="block w-full rounded-xl px-3 py-3 text-left text-sm font-medium text-gray-900 hover:bg-gray-50"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setView('products');
                  setMobileSmartPanelOpen(true);
                }}
              >
                Каталог
              </button>
              {[
                ['orders', 'Замовлення'],
                ['settlements', 'Звірка'],
                ['profile', 'Профіль'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`block w-full rounded-xl px-3 py-3 text-left text-sm font-medium hover:bg-gray-50 ${view === id ? 'text-indigo-700' : 'text-gray-900'}`}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setView(id);
                  }}
                >
                  <span className="inline-flex items-center gap-2">
                    {label}
                    {id === 'profile' ? <PriceNewsMark /> : null}
                  </span>
                </button>
              ))}
              <a href="https://olimp-auto.biz/" target="_blank" rel="noopener noreferrer" className="block rounded-xl px-3 py-3 text-sm font-medium text-indigo-700 hover:bg-indigo-50" onClick={() => setMobileMenuOpen(false)}>
                Сайт запчастин
              </a>
              <a href="https://www.fuchs.com/ua/uk/pidbir-olivi/" target="_blank" rel="noopener noreferrer" className="block rounded-xl px-3 py-3 text-sm font-medium text-indigo-700 hover:bg-indigo-50" onClick={() => setMobileMenuOpen(false)}>
                Сайт підбору оливи
              </a>
              <button
                type="button"
                className="block w-full rounded-xl px-3 py-3 text-left text-sm font-medium text-rose-700 hover:bg-rose-50"
                onClick={() => {
                  setMobileMenuOpen(false);
                  logout();
                }}
              >
                Вийти
              </button>
            </div>
          </div>
        ) : null}

      <div className="max-w-7xl mx-auto">
        {view === 'products' && (
          <>
          <PortalNewsNotice onOpenProfile={() => setView('profile')} />
          <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-stone-200 bg-white py-2 pl-11 pr-3 md:px-3">
            <FilterToggle
              checked={showOnlyInStock}
              onChange={(value) => {
                setShowOnlyInStock(value);
                localStorage.setItem('showOnlyInStock', String(value));
              }}
              label="Наявні"
            />
            <FilterToggle
              checked={showOnlyPartners}
              onChange={(value) => {
                setShowOnlyPartners(value);
                localStorage.setItem('showOnlyPartners', String(value));
              }}
              label="Партнери"
            />
            {categories.length > 0 ? (
              <select
                className="rounded-xl border border-stone-200 px-2 py-1.5 text-sm"
                value={selectedCategory || ''}
                onChange={(e) => setSelectedCategory(e.target.value || null)}
              >
                <option value="">Усі категорії</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.name || cat.id}>{cat.name || cat.id}</option>
                ))}
              </select>
            ) : null}
            <PortalListFilter
              value={listQuery}
              onChange={setListQuery}
              className="w-full sm:w-auto sm:min-w-[12rem] sm:flex-1"
            />
            <CatalogFilters
              category={selectedCategory}
              value={catalogFilters}
              onChange={setCatalogFilters}
            />
          </div>
          </>
        )}

        {view === 'products' && (
          <>
            {!mobileSmartPanelOpen ? (
              <button
                ref={catalogEdgeFabRef}
                type="button"
                aria-label="Торкніться — відкрити каталог. Утримуйте ~0,5 с, потім перетягніть вгору або вниз — змінити положення кнопки"
                className="fixed left-0 z-[45] flex md:hidden cursor-pointer touch-none select-none flex-col items-center justify-center gap-2 rounded-r-2xl border border-white/30 bg-indigo-600 py-3 pl-[max(10px,calc(env(safe-area-inset-left,0px)+8px))] pr-3 text-white shadow-[4px_2px_20px_rgba(49,46,129,0.4)] active:bg-indigo-700 min-h-[44px] min-w-[44px] -ml-1"
                style={{
                  top: catalogEdgeTopPx,
                  transform: 'translateY(-50%)',
                  WebkitTapHighlightColor: 'transparent',
                }}
                onPointerDown={onCatalogEdgePointerDown}
                onPointerMove={onCatalogEdgePointerMove}
                onPointerUp={onCatalogEdgePointerUp}
                onPointerCancel={onCatalogEdgePointerUp}
                onLostPointerCapture={onCatalogEdgeLostPointerCapture}
                onClick={onCatalogEdgeClick}
              >
                <span className="flex flex-col gap-0.5 opacity-85" aria-hidden>
                  <span className="h-1 w-1 rounded-full bg-white" />
                  <span className="h-1 w-1 rounded-full bg-white" />
                  <span className="h-1 w-1 rounded-full bg-white" />
                </span>
                <span
                  className="max-h-[9rem] text-center text-[11px] font-semibold uppercase tracking-wide leading-tight text-white/95"
                  style={{ writingMode: 'vertical-rl', textOrientation: 'mixed' }}
                >
                  Каталог
                </span>
              </button>
            ) : null}
            {mobileSmartPanelOpen ? (
              <button
                type="button"
                aria-label="Закрити меню каталогу"
                className="fixed inset-0 z-40 bg-black/40 md:hidden"
                onClick={closeMobileSmartPanel}
              />
            ) : null}
            <div className="md:grid md:grid-cols-12 md:gap-4">
            <aside
              className={`fixed inset-y-0 left-0 z-50 flex w-[min(90vw,20rem)] flex-col bg-gray-100 py-3 pl-3 pr-2 shadow-xl transition-transform duration-200 ease-out md:relative md:inset-auto md:z-auto md:col-span-3 md:w-auto md:translate-x-0 md:bg-transparent md:p-0 md:shadow-none ${
                mobileSmartPanelOpen ? 'translate-x-0' : '-translate-x-full'
              }`}
            >
              <div className="flex min-h-0 flex-1 flex-col rounded border border-gray-200 bg-white p-2 md:min-h-0 md:flex-none">
                <div className="mb-2 flex items-center justify-between gap-2 border-b border-gray-200 pb-2 md:hidden">
                  <span className="text-sm font-semibold text-gray-900">Вибір каталогу</span>
                  <button
                    type="button"
                    className="rounded-lg px-2 py-1 text-lg leading-none text-gray-600 hover:bg-gray-100"
                    onClick={closeMobileSmartPanel}
                    aria-label="Закрити"
                  >
                    ×
                  </button>
                </div>
                {/* Тумблер режимів */}
                <div className="flex gap-1 mb-2">
                    <button
                    className={`flex-1 px-2 py-1.5 rounded text-sm font-medium ${smartPanelMode === 'groups' ? 'bg-indigo-600 text-white' : 'bg-gray-100 hover:bg-gray-200'}`}
                    onClick={() => {
                      setSmartPanelMode('groups');
                      // Зберігаємо стан: якщо був вибраний бренд, залишаємо його вибраним
                    }}
                  >
                    Групи
                  </button>
                  <button
                    className={`flex-1 px-2 py-1.5 rounded text-sm font-medium ${smartPanelMode === 'brands' ? 'bg-indigo-600 text-white' : 'bg-gray-100 hover:bg-gray-200'}`}
                    onClick={() => {
                      setSmartPanelMode('brands');
                      // Зберігаємо стан: якщо була вибрана група, залишаємо її вибраною
                    }}
                  >
                    Бренди
                  </button>
                  </div>

                {smartPanelMode === 'groups' ? (
                    <div className="max-h-[55vh] flex-1 space-y-1 overflow-auto md:max-h-none md:flex-none md:overflow-visible">
                    {sidebarProductGroups.map(group => {
                      const isExpanded = expandedGroup === group.id;
                      const isSelected = selectedGroup === group.id;
                      const groupType = group.groupType || (group.filterType === 'category' ? 'category' : 'preset');
                      
                      return (
                        <div key={group.id} className="border border-gray-200 rounded">
                          <button
                            className={`w-full text-left px-2 py-1.5 flex items-center justify-between text-sm font-medium ${isSelected ? 'bg-indigo-50 text-indigo-700' : 'hover:bg-gray-50'}`}
                            onClick={() => {
                              if (groupType === 'featured') {
                                // Показуємо featured products (нові пропозиції)
                                setSelectedGroup(FEATURED_GROUP_ID);
                                setSelectedBrand(null);
                                setSelectedCategory(null);
                                setProducts([]);
                                setLastDocSnap(null);
                                setHasMore(false);
                                closeMobileSmartPanel();
                                return;
                              }
                              
                              if (groupType === 'preset' && group.brands && group.brands.length > 0) {
                                // Для preset-груп з одним брендом - завантажуємо товари по бренду
                                if (group.brands.length === 1) {
                                  setSelectedBrand(group.brands[0]);
                                  setSelectedGroup(null);
                                  setLastDocSnap(null);
                                  setHasMore(false);
                                  loadProductsByBrand(group.brands[0], false);
                                  closeMobileSmartPanel();
                                } else {
                                  // Для preset-груп з кількома брендами - тільки розгортаємо/згортаємо список
                                  // Товари НЕ завантажуються до кліку на конкретний бренд
                                  if (isExpanded) {
                                    // Згортаємо поточну групу
                                    setExpandedGroup(null);
                                    if (selectedGroup === group.id) {
                                      setSelectedGroup(null);
                                    }
                                  } else {
                                    // Розгортаємо нову групу (автоматично закриває попередню)
                                    // Не встановлюємо selectedGroup — рекомендовані залишаються видимими до кліку на бренд
                                    setExpandedGroup(group.id);
                                  }
                                }
                              } else if (groupType === 'category') {
                                // Для category-груп - завантажуємо товари відразу
                                setSelectedGroup(group.id);
                                setSelectedBrand(null);
                                setLastDocSnap(null);
                                setHasMore(false);
                                loadProductsByGroup(group.id, false);
                                closeMobileSmartPanel();
                              } else {
                                // Стара структура (міграція) - завантажуємо товари
                                setSelectedGroup(group.id);
                                setSelectedBrand(null);
                                setLastDocSnap(null);
                                setHasMore(false);
                                loadProductsByGroup(group.id, false);
                                closeMobileSmartPanel();
                              }
                            }}
                          >
                            <span className="flex items-center gap-1.5 min-w-0 truncate">
                              <span className="truncate">{group.name || group.id}</span>
                              {group.badge && (
                                <span className={`shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded-full text-white leading-none ${
                                  group.badgeColor === 'green' ? 'bg-green-500' :
                                  group.badgeColor === 'orange' ? 'bg-orange-500' : 'bg-red-500'
                                }`}>{group.badge}</span>
                              )}
                            </span>
                            {groupType === 'preset' && group.brands && group.brands.length > 1 && (
                              <span className="text-[10px] text-gray-400 shrink-0">▼</span>
                            )}
                          </button>
                          {isExpanded && groupType === 'preset' && group.brands && group.brands.length > 1 && (
                            <div className="border-t border-gray-200">
                              {[...(group.brands || [])].sort((a, b) => String(a).localeCompare(String(b), 'uk')).map((brandName, idx) => (
                                <button
                                  key={idx}
                                  className={`w-full text-left px-3 py-1.5 text-sm ${selectedBrand === brandName ? 'bg-indigo-50 text-indigo-700 font-medium' : 'hover:bg-gray-50'}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedBrand(brandName);
                                    setSelectedGroup(null);
                                    setLastDocSnap(null);
                                    setHasMore(false);
                                    loadProductsByBrand(brandName, false);
                                    closeMobileSmartPanel();
                                  }}
                                >
                                  {brandName}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {sidebarProductGroups.length === 0 && (
                      <div className="text-sm text-gray-500 px-2 py-1">Групи не налаштовані</div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      placeholder="Пошук брендів..."
                      value={brandSearch}
                      onChange={(e) => setBrandSearch(e.target.value)}
                      className="w-full px-2 py-1.5 border border-gray-200 rounded text-sm"
                    />
                    <div className="max-h-[60vh] overflow-auto space-y-0.5">
                      {allBrands
                        .filter(b => !brandSearch.trim() || String(b.name || '').toLowerCase().includes(brandSearch.trim().toLowerCase()))
                        .map(b => {
                          const isSelected = selectedBrand === b.name;
                      return (
                            <button
                              key={b.id}
                              className={`w-full text-left px-2 py-1.5 rounded text-sm ${isSelected ? 'bg-indigo-50 text-indigo-700 font-medium' : 'hover:bg-gray-50'}`}
                              onClick={() => {
                                setSelectedBrand(b.name);
                                setSelectedGroup(null);
                                setLastDocSnap(null);
                                setHasMore(false);
                                loadProductsByBrand(b.name, false);
                                closeMobileSmartPanel();
                              }}
                            >
                              {b.name}
                            </button>
                      );
                    })}
                      {allBrands.length === 0 && (
                        <div className="text-sm text-gray-500 px-2 py-1">Бренди не налаштовані</div>
                      )}
                  </div>
                </div>
                )}
              </div>
            </aside>

            <section
              className="col-span-12 md:col-span-9"
              onTouchStart={onProductCanvasTouchStart}
              onTouchEnd={onProductCanvasTouchEnd}
              onTouchCancel={onProductCanvasTouchCancel}
            >
              {isFetchingProducts && (
                <div className="text-center py-8 text-gray-500">Завантаження товарів...</div>
              )}
              {showFeatured && (selectedGroup === FEATURED_GROUP_ID || (!selectedBrand && !selectedGroup && !selectedCategory && !isArticleSearchActive)) && (
                <FeaturedProductCards
                  appId={appId}
                  items={visibleFeatured}
                  client={safeClient}
                  clientPricingRules={clientPricingRules}
                  selectedCurrency={selectedCurrency}
                  uahRate={uahRate}
                  showOnlyInStock={showOnlyInStock}
                  showOnlyPartners={showOnlyPartners}
                  onAddToCart={handleAddToCart}
                />
              )}
          <ProductCatalog
            appId={appId}
            clientPricingRules={clientPricingRules}
            products={visibleProducts}
            client={safeClient}
            suppliers={suppliers}
            onAddToCart={handleAddToCart}
                showOnlyInStock={showOnlyInStock}
                showOnlyPartners={showOnlyPartners}
                selectedCategory={selectedCategory}
                selectedCurrency={selectedCurrency}
                uahRate={uahRate}
                isArticleSearchActive={isArticleSearchActive}
                excludeDocIds={
                  showFeatured && (selectedGroup === FEATURED_GROUP_ID || (!selectedBrand && !selectedGroup && !selectedCategory && !isArticleSearchActive))
                    ? visibleFeatured.map((p) => p.docId).filter(Boolean)
                    : []
                }
          />
              {(phraseHasMore || hasMore) && !isFetchingProducts && (
                <div className="text-center mt-4">
                  <button
                    onClick={phraseHasMore ? handleLoadMorePhrase : handleLoadMore}
                    disabled={isLoadingMore}
                    className="px-6 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isLoadingMore ? 'Завантаження...' : 'Завантажити ще'}
                  </button>
                </div>
              )}
            </section>
          </div>
          </>
        )}


        {view === 'orders' && (
          <OrderHistory
            orders={orders}
            onFetchMore={handleLoadMoreOrders}
            hasMore={hasMoreOrders}
            isFetchingMore={isLoadingMoreOrders}
            selectedCurrency={selectedCurrency}
            uahRate={uahRate}
          />
        )}

        {view === 'settlements' && (
          <SettlementsPage balances={balances} client={safeClient} user={user} />
        )}

        {view === 'profile' && (
          <ProfileTab client={clientData} user={user} onChangePassword={handleChangePassword} changing={changingPwd} />
        )}
      </div>

      {/* Toast notification */}
      {toast && (
        <Toast
          message={toast.message}
          onClose={() => setToast(null)}
          onViewCart={toast.onViewCart}
        />
      )}

      <CartDrawer
        open={isCartVisible}
        onClose={() => setIsCartVisible(false)}
        items={cart}
        onChangeQty={(docId, qty) => setCart(cur => cur.map(i => i.docId === docId ? { ...i, quantity: qty } : i))}
        onRemove={(docId) => setCart(cur => cur.filter(i => i.docId !== docId))}
        onPlaceOrder={handlePlaceOrder}
        placing={placingOrder}
        selectedCurrency={selectedCurrency}
        uahRate={uahRate}
      />

    </div>
  );
}

/** Новий портал для всіх екранів. ?classic=1 відкриває попередній мобільний портал (запасний варіант). */
function PortalEntry() {
  const classic = new URLSearchParams(window.location.search).get('classic') === '1';
  return classic ? <PortalApp /> : <PortalNextApp />;
}

(function mount() {
  let el = document.getElementById('root');
  if (!el) { el = document.createElement('div'); el.id = 'root'; document.body.appendChild(el); }
  const root = createRoot(el);
  root.render(<PortalEntry />);
})();
