import React, { useCallback, useEffect, useMemo, useState, useRef } from "react";
import {
  collection,
  getDocs,
  query,
  orderBy,
  where,
  limit,
  doc,
  getDoc,
  setDoc,
  addDoc,
  serverTimestamp,
  deleteField,
} from "firebase/firestore";
import {
  deleteProductImagesAtPaths,
  replaceProductImages,
} from "../../utils/productImageStorage";
import {
  validateProductImageFile,
  coerceProductImageFile,
  getImageFileFromClipboard,
  tilePhotoFromDetails,
} from "../../utils/productImage";
import { httpsCallable } from "firebase/functions";
import { fetchProductsByBrandNames } from "../../utils/brandQuery.js";
import { productMatchesListQuery } from "../../utils/articleMatch.js";
import MasterSearchBox from "../../portal-next/MasterSearchBox.jsx";
import { db, functions } from "../../firebase-config";
import Tabs from "../components/Tabs.jsx";
import CatalogTilePhoto from "../../components/CatalogTilePhoto.jsx";
import ProductMasterModal from "../components/ProductMasterModal.jsx";
import { useClientSearch } from "../hooks/useClientSearch.js";
import {
  TOLERANCE_FILTER_PROFILES,
  TOLERANCE_SYSTEMS,
  buildToleranceTag,
  formatToleranceTags,
  normalizeToleranceTagsInput,
  profileCategory,
} from "../../utils/tolerances.js";
import {
  VISCOSITY_SYSTEMS,
  buildViscosityTag,
  formatViscosityTags,
  normalizeViscosityTagsInput,
  VISCOSITY_FILTER_PROFILES,
} from "../../utils/viscosities.js";

const appId = import.meta.env.VITE_PROJECT_ID;
if (!appId) {
  console.error("VITE_PROJECT_ID environment variable is required");
}
/** Тип ціни «вхідна» — оцінка як у PurchasesPage: роздріб × коефіцієнт */
const PRICE_TYPE_INCOMING = "вхідна";
const CLIENT_PRICE_TYPES = ["роздріб", "ціна 1", "ціна 2", "ціна 3", "ціна опт"];
const PRICE_TYPE_LABELS = {
  [PRICE_TYPE_INCOMING]: "Вхідна (оцінка)",
  "роздріб": "Роздріб",
  "ціна 1": "Ціна 1",
  "ціна 2": "Ціна 2",
  "ціна 3": "Ціна 3",
  "ціна опт": "Ціна опт",
};

function priceTypeFromClient(client) {
  const value = String(client?.priceType || "").trim();
  return CLIENT_PRICE_TYPES.includes(value) ? value : "роздріб";
}
const INCOMING_FROM_RETAIL_COEF = 0.66667;
const MASTER_MONITOR_PAGE_SIZE = 100;
/** Макс. довжина поля body у products/.../details/main (байти Firestore ~1MB на документ). */
const MAX_PRODUCT_DETAIL_BODY = 80000;
const MASTER_FIELD_OPTIONS = [
  { key: "masterExists", label: "Master-картка існує" },
  { key: "correctName", label: "Правильна назва" },
  { key: "categories", label: "Категорії" },
  { key: "pack", label: "Фасування" },
  { key: "tolerances", label: "Допуски" },
  { key: "viscosities", label: "В'язкість" },
  { key: "synonyms", label: "Синоніми" },
  { key: "detailBody", label: "Опис" },
];
const MASTER_FIELD_LABELS = Object.fromEntries(
  MASTER_FIELD_OPTIONS.map((field) => [field.key, field.label])
);
const AI_SUGGEST_FIELD_LABELS = {
  ...MASTER_FIELD_LABELS,
  detailBody: "Детальний опис",
};

function buildAiFieldSelection(targetFields = []) {
  return Object.fromEntries(targetFields.map((field) => [field, true]));
}

function splitTextList(value) {
  return String(value || "")
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function joinTextList(value) {
  return Array.isArray(value) ? value.join("\n") : "";
}

function estimateIncomingFromRetail(publicPrices) {
  if (!publicPrices || typeof publicPrices !== "object") return null;
  const retail = Number(publicPrices["роздріб"]) || 0;
  if (retail <= 0) return null;
  return Math.round(retail * INCOMING_FROM_RETAIL_COEF * 100) / 100;
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("uk-UA", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getMissingMasterFields(data, selectedFields) {
  return selectedFields.filter((field) => {
    if (field === "masterExists") return data.masterExists === false;
    if (field === "correctName") return !String(data.correctName || data.name || "").trim();
    if (field === "categories") return !Array.isArray(data.categories) || data.categories.length === 0;
    if (field === "pack") return !String(data.pack || "").trim();
    if (field === "tolerances") return !String(data.tolerances || "").trim();
    if (field === "viscosities") return !String(data.viscosities || "").trim();
    if (field === "synonyms") return !Array.isArray(data.synonyms) || data.synonyms.length === 0;
    return false;
  });
}

/**
 * Admin › ProductsPage
 * - Завантаження по вибору бренду/category-папки або кнопці "Пошук"
 * - Фільтри: бренд (серверний, через кеш брендів), артикул (серверний), постачальник (клієнтська дорізка)
 * - Адмінка завантажує весь вибраний бренд/category-зріз, повторні відкриття беруться з кешу
 * - Відображення: один рядок на offer з об'єднаними комірками для бренду, артикулу та назви (rowspan)
 * - Сортування offers: спочатку "Мій склад", потім партнери по зростанню ціни
 * - Перемикач цінової політики (вхідна за замовчуванням, роздріб, ціна 1–3, ціна опт)
 */
export default function ProductsPage() {
  // Фільтри
  const [selectedBrand, setSelectedBrand] = useState(""); // ID бренду з кешу
  const [brandSearch, setBrandSearch] = useState(""); // Пошук по назві бренду
  const [listQuery, setListQuery] = useState("");
  const [smartQuery, setSmartQuery] = useState("");
  const [showOnlyInStock, setShowOnlyInStock] = useState(false);
  const [showOnlyPartners, setShowOnlyPartnersState] = useState(() => localStorage.getItem("adminShowOnlyPartners") === "true");
  const setShowOnlyPartners = (value) => {
    setShowOnlyPartnersState(value);
    localStorage.setItem("adminShowOnlyPartners", String(value));
  };
  const [pickedSuppliers, setPickedSuppliers] = useState(() => new Set());
  const [supplierPickerOpen, setSupplierPickerOpen] = useState(false);
  const [priceType, setPriceType] = useState(PRICE_TYPE_INCOMING); // Цінова політика (за замовчуванням — оцінка вхідної)
  const [selectedCurrency, setSelectedCurrency] = useState(() => localStorage.getItem('adminSelectedCurrency') || 'EUR'); // Валюта відображення
  const [uahRate, setUahRate] = useState(null); // Курс UAH до EUR
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  
  // Клієнт та пошук
  const [selectedClient, setSelectedClient] = useState(null); // Вибраний клієнт
  const [clientPricingRules, setClientPricingRules] = useState(null); // Правила ціноутворення
  
  // Використовуємо спільний хук для пошуку клієнтів
  const {
    searchQuery: clientSearch,
    setSearchQuery: setClientSearch,
    filteredClients: clientSearchResults,
    loading: searchingClients,
  } = useClientSearch({
    debounceMs: 400, // Debounce для autocomplete
    maxResults: 10, // Обмеження для autocomplete
    autoLoad: true,
  });
  
  // Списки для фільтрів
  const [brandsList, setBrandsList] = useState([]); // [{id, name}] з brandsCache
  const [suppliersList, setSuppliersList] = useState([]);
  
  // Смарт-панель (як на порталі)
  const [smartPanelMode, setSmartPanelMode] = useState('groups'); // 'groups' | 'brands'
  const [selectedGroup, setSelectedGroup] = useState(null); // groupId
  const [expandedGroup, setExpandedGroup] = useState(null); // groupId або null
  const [productGroups, setProductGroups] = useState([]); // Групи з brandFolders
  
  // Результати пошуку
  const [products, setProducts] = useState([]); // Товари з Firestore
  const [displayRows, setDisplayRows] = useState([]); // Рядки для відображення (з offers[])
  const [loading, setLoading] = useState(false);
  
  // Featured products
  const [activeTab, setActiveTab] = useState("catalog"); // "catalog" | "featured"
  const [featuredProducts, setFeaturedProducts] = useState([]); // [{brand, id, addedAt}]
  const [featuredProductsData, setFeaturedProductsData] = useState([]); // Повні дані товарів
  const [loadingFeatured, setLoadingFeatured] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null); // {type: 'success'|'error', text: string}
  const [catalogLayout, setCatalogLayout] = useState(() => {
    try {
      return localStorage.getItem("adminProductsLayout") === "tiles" ? "tiles" : "table";
    } catch {
      return "table";
    }
  });

  // Модалка замовлення
  const [orderModalProduct, setOrderModalProduct] = useState(null);
  const [orderModalOffer, setOrderModalOffer] = useState(null); // Конкретна пропозиція
  const [orderForm, setOrderForm] = useState({
    supplierId: "",
    quantity: "",
    price: "",
    currency: "EUR",
  });
  const [managerCart, setManagerCart] = useState([]);
  const [managerCartOpen, setManagerCartOpen] = useState(false);
  const [managerNote, setManagerNote] = useState("");
  const [placingManagerOrder, setPlacingManagerOrder] = useState(false);
  const [suppliers, setSuppliers] = useState([]);
  const [categoriesList, setCategoriesList] = useState([]);

  // Модалка швидкого редагування master-даних
  const [masterModalProduct, setMasterModalProduct] = useState(null);
  const [masterForm, setMasterForm] = useState({
    correctName: "",
    categories: [],
    pack: "",
    tolerances: "",
    toleranceTagsText: "",
    viscosities: "",
    viscosityTagsText: "",
    synonymsText: "",
  });
  const [loadingMasterData, setLoadingMasterData] = useState(false);
  const [savingMasterData, setSavingMasterData] = useState(false);
  const [deletingMasterData, setDeletingMasterData] = useState(false);
  /** AI-пропозиції для master-даних (Етап 1, без автозбереження). */
  const [aiSuggesting, setAiSuggesting] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState(null);
  const [aiSelectedFields, setAiSelectedFields] = useState({});
  /** Детальний опис для порталу (products/{docId}/details/main). */
  const [detailBody, setDetailBody] = useState("");
  const [detailImageUrl, setDetailImageUrl] = useState("");
  const [detailImageThumbUrl, setDetailImageThumbUrl] = useState("");
  const [detailImageStoragePath, setDetailImageStoragePath] = useState("");
  const [detailImageThumbStoragePath, setDetailImageThumbStoragePath] = useState("");
  const [pendingImagePreview, setPendingImagePreview] = useState("");
  const [pendingImageFile, setPendingImageFile] = useState(null);
  const [removeDetailImage, setRemoveDetailImage] = useState(false);
  const [toleranceSearch, setToleranceSearch] = useState("");
  const [viscositySearch, setViscositySearch] = useState("");
  /** "main" — картка; "specs" — допуски та в'язкість */
  const [masterModalTab, setMasterModalTab] = useState("main");

  // Моніторинг заповненості master-даних
  const [masterMonitorSupplier, setMasterMonitorSupplier] = useState("Мій склад");
  const [masterMonitorFields, setMasterMonitorFields] = useState(["categories"]);
  const [masterMonitorRows, setMasterMonitorRows] = useState([]);
  const [masterMonitorCursor, setMasterMonitorCursor] = useState(null);
  const [masterMonitorHasMore, setMasterMonitorHasMore] = useState(false);
  const [masterMonitorScanned, setMasterMonitorScanned] = useState(0);
  const [masterMonitorLoading, setMasterMonitorLoading] = useState(false);

  // Кеш товарів по брендах/category-групах, щоб повторні кліки не робили зайві reads
  const brandCacheRef = useRef(new Map());
  const categoryGroupCacheRef = useRef(new Map());
  const loadProductsByGroupRef = useRef(null);
  const tileImageCacheRef = useRef(new Map());
  const [tileImages, setTileImages] = useState({});
  const adminSwipeRef = useRef(null);
  
  // Завантаження featured products
  const loadFeaturedProducts = useCallback(async () => {
    setLoadingFeatured(true);
    try {
      const featuredRef = doc(db, `/artifacts/${appId}/public/data/featuredProducts/main`);
      const featuredSnap = await getDoc(featuredRef);
      
      if (featuredSnap.exists()) {
        const data = featuredSnap.data();
        const items = data.items || [];
        setFeaturedProducts(items);
        
        if (items.length === 0) {
          setFeaturedProductsData([]);
          setLoadingFeatured(false);
          return;
        }
        
        const productPromises = items.map(async (item) => {
          try {
            let docId = item.docId || null;
            let data = null;

            if (docId) {
              const snap = await getDoc(
                doc(db, `/artifacts/${appId}/public/data/products/${docId}`)
              );
              if (snap.exists()) data = snap.data();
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
              docId = productSnap.docs[0].id;
              data = productSnap.docs[0].data();
            }

            const detailsSnap = await getDoc(
              doc(db, `/artifacts/${appId}/public/data/products/${docId}/details/main`)
            );
            const details = detailsSnap.exists() ? detailsSnap.data() || {} : {};

            return {
              docId,
              ...data,
              imageThumbUrl: details.imageThumbUrl || "",
              imageUrl: details.imageUrl || "",
            };
          } catch (e) {
            console.warn("Failed to load featured product", item.brand, item.id, e);
            return null;
          }
        });
        
        const products = (await Promise.all(productPromises)).filter(p => p !== null);
        setFeaturedProductsData(products);
      } else {
        setFeaturedProducts([]);
        setFeaturedProductsData([]);
      }
    } catch (e) {
      console.error('[Admin ProductsPage] Failed to load featured products', e);
      setFeaturedProducts([]);
      setFeaturedProductsData([]);
    } finally {
      setLoadingFeatured(false);
    }
  }, [appId]);
  
  // Завантаження featured products при монтуванні
  useEffect(() => {
    loadFeaturedProducts();
  }, [loadFeaturedProducts]);
  
  // Функції для додавання/видалення featured products
  const handleAddFeatured = useCallback(async (brand, id) => {
    try {
      const call = httpsCallable(functions, "addFeaturedProduct");
      await call({ brand, id });
      await loadFeaturedProducts(); // Оновлюємо список
      setStatusMessage({ type: 'success', text: `Товар ${brand} ${id} додано до рекомендованих` });
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (e) {
      console.error("Failed to add featured product", e);
      setStatusMessage({ type: 'error', text: e?.message || "Не вдалося додати товар до рекомендованих" });
      setTimeout(() => setStatusMessage(null), 3000);
    }
  }, [loadFeaturedProducts]);
  
  const handleRemoveFeatured = useCallback(async (brand, id) => {
    try {
      const call = httpsCallable(functions, "removeFeaturedProduct");
      await call({ brand, id });
      await loadFeaturedProducts(); // Оновлюємо список
      setStatusMessage({ type: 'success', text: `Товар ${brand} ${id} видалено з рекомендованих` });
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (e) {
      console.error("Failed to remove featured product", e);
      setStatusMessage({ type: 'error', text: e?.message || "Не вдалося видалити товар з рекомендованих" });
      setTimeout(() => setStatusMessage(null), 3000);
    }
  }, [loadFeaturedProducts]);
  
  // Перевірка, чи товар є в featured
  const isFeatured = useCallback((brand, id) => {
    return featuredProducts.some(item => item.brand === brand && item.id === id);
  }, [featuredProducts]);

  // Завантаження списку брендів з кешу (як на порталі)
  useEffect(() => {
    const loadBrands = async () => {
      try {
        const snap = await getDocs(
          collection(db, `/artifacts/${appId}/public/meta/brands`)
        );
        const brands = snap.docs
          .map(d => {
            const data = d.data() || {};
            return { id: d.id, name: data.name, variants: data.variants || [] };
          })
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        setBrandsList(brands);
      } catch (e) {
        console.error("Помилка завантаження брендів", e);
      }
    };
    
    loadBrands();
  }, []);

  // Завантаження груп (brandFolders)
  useEffect(() => {
    const loadGroups = async () => {
      try {
        const snap = await getDocs(
          query(collection(db, `/artifacts/${appId}/public/meta/brandFolders`))
        );
        const groups = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        groups.sort((a, b) => {
          return (a.order || 0) - (b.order || 0)
            || String(a.name || a.id).localeCompare(String(b.name || b.id), "uk");
        });
        setProductGroups(groups);
      } catch (e) {
        console.error("Помилка завантаження груп", e);
      }
    };
    
    loadGroups();
  }, []);

  // Завантаження списку постачальників (з offers[] товарів)
  useEffect(() => {
    const loadSuppliers = async () => {
      try {
        // Читаємо кілька товарів, щоб зібрати унікальних постачальників
        const snap = await getDocs(
          query(
            collection(db, `/artifacts/${appId}/public/data/products`),
            limit(100)
          )
        );
        
        const suppliersSet = new Set();
        snap.docs.forEach(doc => {
          const data = doc.data();
          if (data.offers && Array.isArray(data.offers)) {
            data.offers.forEach(offer => {
              if (offer.supplier) {
                suppliersSet.add(offer.supplier);
              }
            });
          }
        });
        
        const suppliers = Array.from(suppliersSet).sort((a, b) => 
          String(a).localeCompare(String(b), "uk")
        );
        setSuppliersList(suppliers);
      } catch (e) {
        console.error("Помилка завантаження постачальників", e);
      }
    };
    
    loadSuppliers();
  }, []);

  // Завантаження повного списку постачальників для модалки замовлення
  useEffect(() => {
    const loadSuppliersForOrder = async () => {
      try {
        const snap = await getDocs(
          collection(db, `/artifacts/${appId}/public/data/suppliers`)
        );
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setSuppliers(list);
      } catch (e) {
        console.error("Помилка завантаження постачальників для замовлення:", e);
      }
    };
    loadSuppliersForOrder();
  }, []);

  // Категорії для швидкого редагування master-даних
  useEffect(() => {
    const loadCategories = async () => {
      try {
        const snap = await getDocs(
          collection(db, `/artifacts/${appId}/public/meta/categories`)
        );
        const categories = snap.docs
          .map((d) => ({ id: d.id, ...d.data(), name: d.data().name || d.id }))
          .sort((a, b) =>
            (a.order || 0) - (b.order || 0)
            || String(a.name || "").localeCompare(String(b.name || ""), "uk")
          );
        setCategoriesList(categories);
      } catch (e) {
        console.error("Помилка завантаження категорій", e);
      }
    };
    loadCategories();
  }, []);

  // Збереження вибраної валюти в localStorage
  useEffect(() => {
    localStorage.setItem('adminSelectedCurrency', selectedCurrency);
  }, [selectedCurrency]);

  // Завантаження курсу валют
  useEffect(() => {
    const loadCurrencyRate = async () => {
      try {
        const getCurrencyRate = httpsCallable(functions, 'getCurrencyRate');
        const rateResult = await getCurrencyRate();
        if (rateResult.data?.rate) {
          setUahRate(rateResult.data.rate);
        }
      } catch (e) {
        console.warn("Не вдалося завантажити курс валют", e);
      }
    };
    loadCurrencyRate();
  }, []);

  // Функція нормалізації артикулу (як в shared.js)
  const normalizeArticle = (v) => {
    const s = String(v ?? "").trim().toUpperCase();
    return s.replace(/\s+/g, "").replace(/[^\w.-]/g, "");
  };

  const applyProductPatch = useCallback((productDocId, patch) => {
    const apply = (product) =>
      product.docId === productDocId
        ? {
            ...product,
            ...patch,
            name: patch.name || product.name,
          }
        : product;

    setProducts((prev) => prev.map(apply));
    setFeaturedProductsData((prev) => prev.map(apply));
    brandCacheRef.current.forEach((cached, key) => {
      brandCacheRef.current.set(key, {
        ...cached,
        products: (cached.products || []).map(apply),
      });
    });
    categoryGroupCacheRef.current.forEach((cached, key) => {
      categoryGroupCacheRef.current.set(key, {
        ...cached,
        products: (cached.products || []).map(apply),
      });
    });
  }, []);

  const clearDetailImageDraft = useCallback(() => {
    setPendingImageFile(null);
    setRemoveDetailImage(false);
    setPendingImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return "";
    });
  }, []);

  const openMasterModal = useCallback((product) => {
    setMasterModalProduct(product);
  }, []);

  const handleMasterSaved = useCallback((productDocId, productPatch, savedImage) => {
    applyProductPatch(productDocId, productPatch);
    const group = productGroups.find((item) => item.id === selectedGroup);
    const groupType = group
      ? group.groupType || (group.filterType === "category" ? "category" : "preset")
      : "";
    if (group && groupType === "category") {
      const wanted = new Set(
        (group.categories || []).map((item) => String(item || "").trim()).filter(Boolean)
      );
      const leavesGroup = (product) => {
        if (product.docId !== productDocId) return false;
        const cats = Array.isArray(productPatch?.categories) ? productPatch.categories : [];
        return !cats.some((item) => wanted.has(String(item || "").trim()));
      };
      setProducts((prev) => prev.filter((product) => !leavesGroup(product)));
    }
    if (savedImage?.removed) {
      tileImageCacheRef.current.set(productDocId, { src: "", fallback: "" });
    } else if (savedImage?.imageUrl || savedImage?.imageThumbUrl) {
      tileImageCacheRef.current.set(productDocId, tilePhotoFromDetails(savedImage));
    } else {
      tileImageCacheRef.current.delete(productDocId);
    }
    setTileImages(Object.fromEntries(tileImageCacheRef.current));
    categoryGroupCacheRef.current.clear();
    if (selectedGroup && loadProductsByGroupRef.current) {
      loadProductsByGroupRef.current(selectedGroup);
    }
    setMasterMonitorRows((prev) =>
      prev.flatMap((row) => {
        if (row.productDocId !== productDocId) return [row];
        const nextRow = {
          ...row,
          ...productPatch,
          name: productPatch.name || row.name,
          correctName: productPatch.name || productPatch.correctName || row.correctName,
          masterExists: true,
          masterUpdatedAt: Date.now(),
          masterDataUpdatedAt: Date.now(),
        };
        const missingFields = getMissingMasterFields(nextRow, masterMonitorFields);
        return missingFields.length ? [{ ...nextRow, missingFields }] : [];
      })
    );
  }, [applyProductPatch, masterMonitorFields, productGroups, selectedGroup]);

  const closeMasterModal = useCallback(() => {
    setMasterModalProduct(null);
    setLoadingMasterData(false);
    setSavingMasterData(false);
    setDeletingMasterData(false);
    setAiSuggesting(false);
    setAiSuggestion(null);
    setAiSelectedFields({});
    setDetailBody("");
    setDetailImageUrl("");
    setDetailImageThumbUrl("");
    setDetailImageStoragePath("");
    setDetailImageThumbStoragePath("");
    setToleranceSearch("");
    setViscositySearch("");
    setMasterModalTab("main");
    clearDetailImageDraft();
  }, [clearDetailImageDraft]);

  const handleSuggestAi = useCallback(async () => {
    if (!masterModalProduct) return;

    setAiSuggesting(true);
    setAiSuggestion(null);
    setAiSelectedFields({});
    try {
      const monitorRow = {
        ...masterModalProduct,
        correctName: masterForm.correctName,
        categories: masterForm.categories,
        pack: masterForm.pack,
        tolerances: masterForm.tolerances,
        viscosities: masterForm.viscosities,
        synonyms: splitTextList(masterForm.synonymsText),
      };
      const missingFields = getMissingMasterFields(
        monitorRow,
        MASTER_FIELD_OPTIONS.map((field) => field.key).filter((key) => key !== "masterExists")
      );

      const call = httpsCallable(functions, "suggestProductEnrichment");
      const { data } = await call({
        productDocId: masterModalProduct.docId,
        brand: masterModalProduct.brand,
        id: masterModalProduct.id,
        missingFields,
        includeDetailBody: !detailBody.trim(),
      });

      const targetFields = Array.isArray(data?.targetFields) ? data.targetFields : [];
      setAiSuggestion(data || null);
      setAiSelectedFields(buildAiFieldSelection(targetFields));

      if (!targetFields.length) {
        setStatusMessage({
          type: "success",
          text: data?.notes || "Усі обрані поля вже заповнені.",
        });
      }
    } catch (e) {
      console.error("Помилка AI-пропозиції", e);
      setStatusMessage({
        type: "error",
        text: e?.message || "Не вдалося отримати AI-пропозицію",
      });
    } finally {
      setAiSuggesting(false);
    }
  }, [masterModalProduct, masterForm, detailBody]);

  const toggleAiSelectedField = useCallback((field) => {
    setAiSelectedFields((prev) => ({
      ...prev,
      [field]: !prev[field],
    }));
  }, []);

  const applyAiSuggestion = useCallback(
    (fieldsToApply) => {
      if (!aiSuggestion?.suggestion) return;
      const suggestion = aiSuggestion.suggestion;

      if (fieldsToApply.correctName && suggestion.correctName) {
        setMasterForm((prev) => ({
          ...prev,
          correctName: prev.correctName.trim() ? prev.correctName : suggestion.correctName,
        }));
      }
      if (fieldsToApply.categories && Array.isArray(suggestion.categories) && suggestion.categories.length) {
        setMasterForm((prev) => ({
          ...prev,
          categories: prev.categories.length ? prev.categories : suggestion.categories,
        }));
      }
      if (fieldsToApply.pack && suggestion.pack) {
        setMasterForm((prev) => ({
          ...prev,
          pack: prev.pack.trim() ? prev.pack : suggestion.pack,
        }));
      }
      if (fieldsToApply.tolerances && suggestion.tolerances) {
        setMasterForm((prev) => ({
          ...prev,
          tolerances: prev.tolerances.trim() ? prev.tolerances : suggestion.tolerances,
          toleranceTagsText: prev.toleranceTagsText.trim()
            ? prev.toleranceTagsText
            : formatToleranceTags(suggestion.toleranceTags),
        }));
      }
      if (fieldsToApply.viscosities && suggestion.viscosities) {
        setMasterForm((prev) => ({
          ...prev,
          viscosities: prev.viscosities.trim() ? prev.viscosities : suggestion.viscosities,
          viscosityTagsText: prev.viscosityTagsText.trim()
            ? prev.viscosityTagsText
            : formatViscosityTags(suggestion.viscosityTags),
        }));
      }
      if (fieldsToApply.synonyms && Array.isArray(suggestion.synonyms) && suggestion.synonyms.length) {
        setMasterForm((prev) => ({
          ...prev,
          synonymsText: splitTextList(prev.synonymsText).length
            ? prev.synonymsText
            : joinTextList(suggestion.synonyms),
        }));
      }
      if (fieldsToApply.detailBody && suggestion.detailBody && !detailBody.trim()) {
        setDetailBody(suggestion.detailBody);
      }

      if (
        (fieldsToApply.tolerances && suggestion.tolerances) ||
        (fieldsToApply.viscosities && suggestion.viscosities)
      ) {
        setMasterModalTab("specs");
      }

      setStatusMessage({ type: "success", text: "AI-пропозицію застосовано до форми. Перевірте та натисніть «Зберегти»." });
      setAiSuggestion(null);
      setAiSelectedFields({});
    },
    [aiSuggestion, detailBody]
  );

  const handleApplyAllAiSuggestion = useCallback(() => {
    applyAiSuggestion(aiSelectedFields);
  }, [applyAiSuggestion, aiSelectedFields]);

  const handleApplySelectedAiSuggestion = useCallback(() => {
    const selected = Object.fromEntries(
      Object.entries(aiSelectedFields).filter(([, checked]) => checked)
    );
    if (!Object.keys(selected).length) {
      setStatusMessage({ type: "error", text: "Оберіть хоча б одне поле для застосування." });
      return;
    }
    applyAiSuggestion(selected);
  }, [applyAiSuggestion, aiSelectedFields]);

  const applyDetailImageFile = useCallback((file) => {
    if (!file) return;
    const coerced = coerceProductImageFile(file);
    const err = validateProductImageFile(coerced);
    if (err) {
      setStatusMessage({ type: "error", text: err });
      return;
    }
    setPendingImageFile(coerced);
    setRemoveDetailImage(false);
    setPendingImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(coerced);
    });
  }, []);

  const handleDetailImagePick = useCallback(
    (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      applyDetailImageFile(file);
    },
    [applyDetailImageFile]
  );

  const handleDetailImagePaste = useCallback(
    (e) => {
      const file = getImageFileFromClipboard(e.clipboardData);
      if (!file) return;
      e.preventDefault();
      e.stopPropagation();
      applyDetailImageFile(file);
    },
    [applyDetailImageFile]
  );

  const selectedToleranceTags = useMemo(
    () => normalizeToleranceTagsInput(masterForm.toleranceTagsText),
    [masterForm.toleranceTagsText]
  );

  const selectedToleranceTagSet = useMemo(
    () => new Set(selectedToleranceTags),
    [selectedToleranceTags]
  );

  const toleranceSystemOrder = useMemo(() => {
    const preferred = [];
    masterForm.categories.forEach((category) => {
      const profile = TOLERANCE_FILTER_PROFILES[profileCategory(category)];
      if (Array.isArray(profile)) preferred.push(...profile);
    });
    const allSystems = Object.keys(TOLERANCE_SYSTEMS);
    const ordered = [...new Set([...preferred, ...allSystems])];
    return ordered.filter((system) => TOLERANCE_SYSTEMS[system]);
  }, [masterForm.categories]);

  const visibleToleranceSystems = useMemo(() => {
    const q = toleranceSearch.trim().toUpperCase();
    return toleranceSystemOrder
      .map((system) => {
        const cfg = TOLERANCE_SYSTEMS[system];
        const options = cfg.options
          .map((code) => ({ code, tag: buildToleranceTag(system, code) }))
          .filter(({ code, tag }) =>
            !q ||
            system.includes(q) ||
            String(cfg.label || "").toUpperCase().includes(q) ||
            code.toUpperCase().includes(q) ||
            tag.includes(q)
          );
        return { system, ...cfg, options };
      })
      .filter((cfg) => cfg.options.length > 0);
  }, [toleranceSearch, toleranceSystemOrder]);

  const selectedViscosityTags = useMemo(
    () => normalizeViscosityTagsInput(masterForm.viscosityTagsText),
    [masterForm.viscosityTagsText]
  );

  const selectedViscosityTagSet = useMemo(
    () => new Set(selectedViscosityTags),
    [selectedViscosityTags]
  );

  const specsTagsCount = useMemo(
    () => selectedToleranceTags.length + selectedViscosityTags.length,
    [selectedToleranceTags.length, selectedViscosityTags.length]
  );

  const viscositySystemOrder = useMemo(() => {
    const preferred = [];
    masterForm.categories.forEach((category) => {
      const profile = VISCOSITY_FILTER_PROFILES[profileCategory(category)];
      if (Array.isArray(profile)) preferred.push(...profile);
    });
    const allSystems = Object.keys(VISCOSITY_SYSTEMS);
    const ordered = [...new Set([...preferred, ...allSystems])];
    return ordered.filter((system) => VISCOSITY_SYSTEMS[system]);
  }, [masterForm.categories]);

  const visibleViscositySystems = useMemo(() => {
    const q = viscositySearch.trim().toUpperCase();
    return viscositySystemOrder
      .map((system) => {
        const cfg = VISCOSITY_SYSTEMS[system];
        const options = cfg.options
          .map((code) => ({ code, tag: buildViscosityTag(system, code) }))
          .filter(({ code, tag }) =>
            !q ||
            system.includes(q) ||
            String(cfg.label || "").toUpperCase().includes(q) ||
            code.toUpperCase().includes(q) ||
            tag.includes(q)
          );
        return { system, ...cfg, options };
      })
      .filter((cfg) => cfg.options.length > 0);
  }, [viscositySearch, viscositySystemOrder]);

  const handleRemoveDetailImage = useCallback(() => {
    clearDetailImageDraft();
    setRemoveDetailImage(true);
    setDetailImageUrl("");
    setDetailImageThumbUrl("");
  }, [clearDetailImageDraft]);

  const setToleranceTags = useCallback((tags) => {
    setMasterForm((prev) => ({
      ...prev,
      toleranceTagsText: formatToleranceTags(normalizeToleranceTagsInput(tags)),
    }));
  }, []);

  const toggleToleranceTag = useCallback((tag) => {
    setMasterForm((prev) => {
      const tags = normalizeToleranceTagsInput(prev.toleranceTagsText);
      const next = new Set(tags);
      if (next.has(tag)) {
        next.delete(tag);
      } else {
        next.add(tag);
      }
      return {
        ...prev,
        toleranceTagsText: formatToleranceTags(Array.from(next)),
      };
    });
  }, []);

  const handleCopyToleranceTags = useCallback(async () => {
    const text = formatToleranceTags(selectedToleranceTags);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setStatusMessage({ type: "success", text: "Масив допусків скопійовано." });
    } catch (e) {
      console.warn("Clipboard copy failed", e);
      setStatusMessage({ type: "error", text: "Не вдалося скопіювати допуски." });
    }
  }, [selectedToleranceTags]);

  const setViscosityTags = useCallback((tags) => {
    setMasterForm((prev) => ({
      ...prev,
      viscosityTagsText: formatViscosityTags(normalizeViscosityTagsInput(tags)),
    }));
  }, []);

  const toggleViscosityTag = useCallback((tag) => {
    setMasterForm((prev) => {
      const tags = normalizeViscosityTagsInput(prev.viscosityTagsText);
      const next = new Set(tags);
      if (next.has(tag)) {
        next.delete(tag);
      } else {
        next.add(tag);
      }
      return {
        ...prev,
        viscosityTagsText: formatViscosityTags(Array.from(next)),
      };
    });
  }, []);

  const handleCopyViscosityTags = useCallback(async () => {
    const text = formatViscosityTags(selectedViscosityTags);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setStatusMessage({ type: "success", text: "Масив в'язкостей скопійовано." });
    } catch (e) {
      console.warn("Clipboard copy failed", e);
      setStatusMessage({ type: "error", text: "Не вдалося скопіювати в'язкості." });
    }
  }, [selectedViscosityTags]);

  const handleSaveMasterData = useCallback(async () => {
    if (!masterModalProduct) return;

    setSavingMasterData(true);
    try {
      const call = httpsCallable(functions, "updateProductMasterData");
      const { data } = await call({
        productDocId: masterModalProduct.docId,
        brand: masterModalProduct.brand,
        id: masterModalProduct.id,
        correctName: masterForm.correctName,
        categories: masterForm.categories,
        pack: masterForm.pack,
        tolerances: masterForm.tolerances,
        toleranceTags: normalizeToleranceTagsInput(masterForm.toleranceTagsText),
        viscosities: masterForm.viscosities,
        viscosityTags: normalizeViscosityTagsInput(masterForm.viscosityTagsText),
        synonyms: splitTextList(masterForm.synonymsText),
      });

      const productPatch = data?.productPatch || {
        name: masterForm.correctName,
        categories: masterForm.categories,
        pack: masterForm.pack,
        tolerances: masterForm.tolerances,
        toleranceTags: normalizeToleranceTagsInput(masterForm.toleranceTagsText),
        viscosities: masterForm.viscosities,
        viscosityTags: normalizeViscosityTagsInput(masterForm.viscosityTagsText),
        synonyms: splitTextList(masterForm.synonymsText),
      };
      applyProductPatch(masterModalProduct.docId, productPatch);
      setMasterMonitorRows((prev) =>
        prev.flatMap((row) => {
          if (row.productDocId !== masterModalProduct.docId) return [row];
          const nextRow = {
            ...row,
            ...productPatch,
            name: productPatch.name || row.name,
            correctName: productPatch.name || masterForm.correctName,
            masterExists: true,
            masterUpdatedAt: Date.now(),
            masterDataUpdatedAt: Date.now(),
          };
          const missingFields = getMissingMasterFields(nextRow, masterMonitorFields);
          return missingFields.length ? [{ ...nextRow, missingFields }] : [];
        })
      );

      const detailRef = doc(
        db,
        `/artifacts/${appId}/public/data/products/${masterModalProduct.docId}/details/main`
      );
      const bodyTrim =
        detailBody.length > MAX_PRODUCT_DETAIL_BODY
          ? detailBody.slice(0, MAX_PRODUCT_DETAIL_BODY)
          : detailBody;

      let imagePayload = {};
      try {
        if (removeDetailImage && (detailImageStoragePath || detailImageThumbStoragePath)) {
          await deleteProductImagesAtPaths(
            detailImageStoragePath,
            detailImageThumbStoragePath
          );
          imagePayload = {
            imageUrl: deleteField(),
            imageThumbUrl: deleteField(),
            imageStoragePath: deleteField(),
            imageThumbStoragePath: deleteField(),
          };
        } else if (pendingImageFile) {
          imagePayload = await replaceProductImages(
            appId,
            masterModalProduct.docId,
            pendingImageFile,
            detailImageStoragePath,
            detailImageThumbStoragePath
          );
        }
      } catch (imageErr) {
        console.error("Помилка завантаження фото", imageErr);
        setStatusMessage({
          type: "error",
          text:
            imageErr?.message ||
            "Master-дані збережено, але фото не вдалося завантажити (Storage / права).",
        });
        closeMasterModal();
        return;
      }

      try {
        await setDoc(
          detailRef,
          { body: bodyTrim, ...imagePayload, updatedAt: serverTimestamp() },
          { merge: true }
        );
      } catch (detailErr) {
        console.error("Помилка збереження опису", detailErr);
        setStatusMessage({
          type: "error",
          text:
            detailErr?.message ||
            "Master-дані збережено, але опис не вдалося записати (перевірте права Firestore).",
        });
        closeMasterModal();
        return;
      }

      setStatusMessage({ type: "success", text: "Master-дані та опис товару збережено" });
      closeMasterModal();
    } catch (e) {
      console.error("Помилка збереження master-даних", e);
      setStatusMessage({
        type: "error",
        text: e?.message || "Не вдалося зберегти master-дані",
      });
    } finally {
      setSavingMasterData(false);
    }
  }, [
    masterModalProduct,
    masterForm,
    masterMonitorFields,
    applyProductPatch,
    closeMasterModal,
    detailBody,
    appId,
    pendingImageFile,
    removeDetailImage,
    detailImageStoragePath,
    detailImageThumbStoragePath,
  ]);

  const handleDeleteMasterData = useCallback(async () => {
    if (!masterModalProduct) return;
    if (!window.confirm(
      `Видалити master-дані для ${masterModalProduct.brand} ${masterModalProduct.id}?\nСам товар у каталозі не буде змінено.`
    )) {
      return;
    }

    setDeletingMasterData(true);
    try {
      const call = httpsCallable(functions, "deleteProductMasterData");
      await call({
        productDocId: masterModalProduct.docId,
        brand: masterModalProduct.brand,
        id: masterModalProduct.id,
      });

      setStatusMessage({
        type: "success",
        text: "Master-дані товару видалено. Сам товар не змінювався.",
      });
      closeMasterModal();
    } catch (e) {
      console.error("Помилка видалення master-даних", e);
      setStatusMessage({
        type: "error",
        text: e?.message || "Не вдалося видалити master-дані",
      });
    } finally {
      setDeletingMasterData(false);
    }
  }, [masterModalProduct, closeMasterModal]);

  const toggleMasterMonitorField = useCallback((field) => {
    setMasterMonitorFields((prev) => {
      if (prev.includes(field)) {
        const next = prev.filter((item) => item !== field);
        return next.length ? next : prev;
      }
      return [...prev, field];
    });
  }, []);

  const runMasterMonitor = useCallback(async ({ append = false } = {}) => {
    if (!masterMonitorFields.length) {
      setStatusMessage({ type: "error", text: "Оберіть хоча б одне поле для перевірки." });
      return;
    }

    setMasterMonitorLoading(true);
    try {
      const call = httpsCallable(functions, "monitorProductMasterData");
      let cursor = append ? masterMonitorCursor : null;
      let rows = [];
      let scanned = 0;
      let hasMore = false;
      const maxEmptyPasses = 80;
      for (let pass = 0; pass < maxEmptyPasses; pass++) {
        const { data } = await call({
          supplier: masterMonitorSupplier,
          fields: masterMonitorFields,
          pageSize: MASTER_MONITOR_PAGE_SIZE,
          cursor,
        });
        rows = Array.isArray(data?.rows) ? data.rows : [];
        scanned += Number(data?.scannedCount || 0);
        hasMore = Boolean(data?.hasMore);
        cursor = data?.nextCursor || null;
        setMasterMonitorScanned((append ? masterMonitorScanned : 0) + scanned);
        if (rows.length || !hasMore || !cursor) break;
      }
      setMasterMonitorRows((prev) => {
        if (!append) return rows;
        const map = new Map(prev.map((row) => [row.productDocId, row]));
        rows.forEach((row) => map.set(row.productDocId, row));
        return Array.from(map.values());
      });
      setMasterMonitorCursor(cursor);
      setMasterMonitorHasMore(hasMore);
      setStatusMessage({
        type: "success",
        text: `Моніторинг завершено: знайдено ${rows.length}, проскановано ${scanned}.`,
      });
    } catch (e) {
      console.error("Помилка моніторингу master-даних", e);
      setStatusMessage({
        type: "error",
        text: e?.message || "Не вдалося промоніторити master-дані",
      });
    } finally {
      setMasterMonitorLoading(false);
    }
  }, [masterMonitorSupplier, masterMonitorFields, masterMonitorCursor]);

  const openMasterModalFromMonitor = useCallback((row) => {
    openMasterModal({
      docId: row.productDocId,
      brand: row.brand,
      id: row.id,
      name: row.name,
      categories: Array.isArray(row.categories) ? row.categories : [],
      pack: row.pack || "",
      tolerances: row.tolerances || "",
      toleranceTags: Array.isArray(row.toleranceTags) ? row.toleranceTags : [],
      viscosities: row.viscosities || "",
      viscosityTags: Array.isArray(row.viscosityTags) ? row.viscosityTags : [],
      synonyms: Array.isArray(row.synonyms) ? row.synonyms : [],
    });
  }, [openMasterModal]);

  // Фільтрований список брендів для бічної панелі
  const filteredBrands = useMemo(() => {
    if (!brandSearch.trim()) return brandsList;
    const searchLower = brandSearch.trim().toLowerCase();
    return brandsList.filter(b => 
      String(b.name || "").toLowerCase().includes(searchLower)
    );
  }, [brandsList, brandSearch]);

  // Завантаження правил ціноутворення для вибраного клієнта
  useEffect(() => {
    const loadPricingRules = async () => {
      if (!selectedClient || !selectedClient.id) {
        setClientPricingRules(null);
        return;
      }
      
      try {
        const getRules = httpsCallable(functions, "getClientPricingRules");
        const { data } = await getRules({ clientId: selectedClient.id });
        setClientPricingRules(data);
      } catch (e) {
        console.error("Помилка завантаження правил ціноутворення", e);
        setClientPricingRules(null);
      }
    };
    
    loadPricingRules();
  }, [selectedClient]);

  // Функція для знаходження правила (як у ProductCatalog)
  const findRule = useCallback((rules, type, brand, id, supplier) => {
    if (!rules || !rules.rules || !Array.isArray(rules.rules)) return null;
    
    for (const rule of rules.rules) {
      if (rule.type === "product" && type === "product" && rule.brand === brand && rule.id === id) {
        return rule;
      }
      if (rule.type === "brand" && type === "brand" && rule.brand === brand) {
        return rule;
      }
      if (rule.type === "supplier" && type === "supplier" && rule.supplier === supplier) {
        return rule;
      }
    }
    return null;
  }, []);

  // Обчислення ціни з урахуванням правил (як у ProductCatalog)
  const calculatePriceWithRules = useCallback((product, offer) => {
    if (!offer || !offer.publicPrices) return 0;
    
    // 1. Визначаємо градацію та adjustment (пріоритет)
    let priceGroup = selectedClient?.priceType || priceType || "роздріб";
    let adjustment = 0;
    
    if (clientPricingRules && clientPricingRules.rules) {
      // Перевірка персональних правил (пріоритет)
      const productRule = findRule(clientPricingRules, "product", product.brand, product.id, null);
      if (productRule) {
        priceGroup = productRule.priceGroup;
        if (productRule.adjustment !== undefined) {
          adjustment = Number(productRule.adjustment || 0);
        } else {
          const discount = Number(productRule.discount || 0);
          const markup = Number(productRule.markup || 0);
          adjustment = markup - discount;
        }
      } else {
        const brandRule = findRule(clientPricingRules, "brand", product.brand, null, null);
        if (brandRule) {
          priceGroup = brandRule.priceGroup;
          if (brandRule.adjustment !== undefined) {
            adjustment = Number(brandRule.adjustment || 0);
          } else {
            const discount = Number(brandRule.discount || 0);
            const markup = Number(brandRule.markup || 0);
            adjustment = markup - discount;
          }
        } else {
          const supplierRule = findRule(clientPricingRules, "supplier", null, null, offer.supplier);
          if (supplierRule) {
            priceGroup = supplierRule.priceGroup;
            if (supplierRule.adjustment !== undefined) {
              adjustment = Number(supplierRule.adjustment || 0);
            } else {
              const discount = Number(supplierRule.discount || 0);
              const markup = Number(supplierRule.markup || 0);
              adjustment = markup - discount;
            }
          }
        }
      }
    }
    
    // 2. Базова ціна: оцінка вхідної (як у Закупках) або градація з publicPrices
    let basePrice;
    if (priceType === PRICE_TYPE_INCOMING) {
      basePrice = estimateIncomingFromRetail(offer.publicPrices);
      if (!basePrice || basePrice <= 0) return 0;
    } else {
      basePrice = offer.publicPrices[priceGroup];
      if (!basePrice || basePrice <= 0) {
        basePrice = offer.publicPrices.роздріб;
        if (!basePrice || basePrice <= 0) return 0;
      }
    }
    
    // 3. Застосовуємо персональний adjustment
    let price = basePrice;
    price = price * (1 + adjustment/100);
    
    // 4. Застосовуємо загальний adjustment (останнім)
    if (clientPricingRules) {
      let globalAdjustment = 0;
      if (clientPricingRules.globalAdjustment !== undefined) {
        globalAdjustment = Number(clientPricingRules.globalAdjustment || 0);
      } else {
        const globalDiscount = Number(clientPricingRules.globalDiscount || 0);
        const globalMarkup = Number(clientPricingRules.globalMarkup || 0);
        globalAdjustment = globalMarkup - globalDiscount;
      }
      price = price * (1 + globalAdjustment/100);
    }
    
    // 5. Округлення в більшу сторону до сотих
    let finalPrice = Math.ceil(price * 100) / 100;
    
    // 6. Конвертація валюти
    if (selectedCurrency === 'UAH' && uahRate && uahRate > 0) {
      finalPrice = Math.round(finalPrice * uahRate * 100) / 100;
    }
    
    return finalPrice;
  }, [selectedClient, priceType, clientPricingRules, findRule, selectedCurrency, uahRate]);

  // Функція для отримання ціни з publicPrices за обраною політикою
  const getPrice = useCallback((publicPrices, supplier) => {
    if (!publicPrices || typeof publicPrices !== "object") return null;
    let price;
    if (priceType === PRICE_TYPE_INCOMING) {
      price = estimateIncomingFromRetail(publicPrices);
    } else {
      price = publicPrices[priceType] ?? null;
    }
    
    // Конвертація валюти
    if (price && selectedCurrency === 'UAH' && uahRate && uahRate > 0) {
      price = Math.round(price * uahRate * 100) / 100;
    }
    
    return price;
  }, [priceType, selectedCurrency, uahRate]);

  // Функції для модалки замовлення
  const openOrderModal = useCallback((product, offer) => {
    setOrderModalProduct(product);
    setOrderModalOffer(offer);
    
    const incomingEst = estimateIncomingFromRetail(offer?.publicPrices);
    const price =
      offer?.price != null && offer.price > 0
        ? Number(offer.price).toFixed(2)
        : incomingEst != null && incomingEst > 0
          ? incomingEst.toFixed(2)
          : "";
      
    setOrderForm({
      supplierId: offer?.supplier || "",
      quantity: "1",
      price,
      currency: "EUR",
    });
  }, []);

  const closeOrderModal = useCallback(() => {
    setOrderModalProduct(null);
    setOrderModalOffer(null);
  }, []);

  const addManagerLine = useCallback((product, row) => {
    if (!selectedClient?.id) {
      setStatusMessage({ type: "error", text: "Спочатку оберіть клієнта." });
      return;
    }
    const key = `${product.docId}|${row.supplier}`;
    setManagerCart((prev) => {
      const hit = prev.find((line) => line.key === key);
      if (hit) return prev.map((line) => line.key === key ? { ...line, qty: line.qty + 1 } : line);
      return [...prev, {
        key,
        docId: product.docId,
        brand: product.brand,
        id: product.id,
        name: product.name,
        supplier: row.supplier,
        qty: 1,
      }];
    });
    setManagerCartOpen(true);
  }, [selectedClient]);

  const placeManagerOrder = useCallback(async () => {
    if (!selectedClient?.id || !managerCart.length || placingManagerOrder) return;
    setPlacingManagerOrder(true);
    try {
      const call = httpsCallable(functions, "placeOrderV2");
      const { data } = await call({
        forClientId: selectedClient.id,
        items: managerCart.map((line) => ({
          docId: line.docId,
          brand: line.brand,
          id: line.id,
          supplier: line.supplier,
          qty: line.qty,
        })),
        note: managerNote,
      });
      setStatusMessage({
        type: "success",
        text: data?.orderNumber
          ? `Замовлення №${data.orderNumber} для ${selectedClient.name || selectedClient.id} створено. Позначка: менеджер.`
          : "Замовлення створено.",
      });
      setManagerCart([]);
      setManagerNote("");
      setManagerCartOpen(false);
    } catch (e) {
      setStatusMessage({ type: "error", text: e?.message || "Не вдалося створити замовлення" });
    } finally {
      setPlacingManagerOrder(false);
    }
  }, [selectedClient, managerCart, managerNote, placingManagerOrder]);

  const handleCreateOrder = useCallback(async () => {
    if (!orderModalProduct || !orderModalOffer) return;
    
    const supplier = suppliers.find(s => 
      s.id === orderForm.supplierId || s.name === orderForm.supplierId
    );
    const quantity = Number(orderForm.quantity);
    const price = Number(orderForm.price);
    const isQuickOrder = !orderForm.supplierId;
    const resolvedSupplierId = supplier?.id || orderForm.supplierId || "quick";
    const resolvedSupplierName = supplier?.name || orderForm.supplierId || "quick";
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setStatusMessage({ type: "error", text: "Кількість має бути > 0" });
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setStatusMessage({ type: "error", text: "Некоректна ціна" });
      return;
    }

    try {
      await addDoc(
        collection(db, `/artifacts/${appId}/public/data/purchaseOrders`),
        {
          productDocId: orderModalProduct.docId,
          productBrand: orderModalProduct.brand,
          productId: orderModalProduct.id,
          productName: orderModalProduct.name,
          supplierId: resolvedSupplierId,
          supplierName: resolvedSupplierName,
          isQuickOrder,
          quantity,
          price,
          currency: orderForm.currency,
          status: "open",
          createdAt: serverTimestamp(),
        }
      );

      setStatusMessage({
        type: "success",
        text: `Замовлення створено: ${resolvedSupplierName}, ${quantity} шт.`,
      });
      closeOrderModal();
    } catch (e) {
      console.error("Помилка створення замовлення:", e);
      setStatusMessage({
        type: "error",
        text: e?.message || "Помилка створення замовлення",
      });
    }
  }, [orderModalProduct, orderModalOffer, orderForm, suppliers, closeOrderModal]);

  const loadProductsByGroup = useCallback(async (groupId) => {
    if (!groupId) {
      setProducts([]);
      return;
    }

    const cached = categoryGroupCacheRef.current.get(groupId);
    if (cached) {
      setProducts(cached.products);
      return;
    }

    const group = productGroups.find(g => g.id === groupId);
    if (!group) {
      setProducts([]);
      return;
    }

    const groupType = group.groupType || (group.filterType === "category" ? "category" : "preset");
    const categories = Array.isArray(group.categories)
      ? group.categories.map((cat) => String(cat || "").trim()).filter(Boolean)
      : [];

    if (groupType !== "category" || categories.length === 0) {
      setProducts([]);
      return;
    }

    if (categories.length > 30) {
      setProducts([]);
      setStatusMessage({
        type: "error",
        text: "У category-папці більше 30 категорій. Firestore не дозволяє один array-contains-any запит на такий список.",
      });
      return;
    }

    setLoading(true);
    try {
      const baseRef = collection(db, `/artifacts/${appId}/public/data/products`);
      const clauses = [
        categories.length === 1
          ? where("categories", "array-contains", categories[0])
          : where("categories", "array-contains-any", categories),
        orderBy("brand"),
        orderBy("name"),
      ];

      const q = query(baseRef, ...clauses);
      const snap = await getDocs(q);
      const docs = snap.docs.map((d) => ({ docId: d.id, ...d.data() }));

      categoryGroupCacheRef.current.set(groupId, { products: docs });
      setProducts(docs);
    } catch (e) {
      console.error("Помилка завантаження товарів category-групи", e);
      setProducts([]);
      setStatusMessage({
        type: "error",
        text: e?.message || "Не вдалося завантажити товари category-папки",
      });
    } finally {
      setLoading(false);
    }
  }, [productGroups]);

  loadProductsByGroupRef.current = loadProductsByGroup;

  // Функція пошуку товарів
  const handleSearch = useCallback(async () => {
    setLoading(true);
    try {
      // Якщо є артикул - використовуємо Cloud Function (як на порталі, з підтримкою синонімів)
      if (selectedGroup) {
        await loadProductsByGroup(selectedGroup);
        return;
      }

      // Якщо немає артикулу - шукаємо по бренду
      if (!selectedBrand) {
        setProducts([]);
        setLoading(false);
        return;
      }
      
      // Перевіряємо кеш перед запитом
      const cached = brandCacheRef.current.get(selectedBrand);
      if (cached) {
        setProducts(cached.products);
      setLoading(false);
        return;
      }
      
      const brandObj = brandsList.find(b => b.id === selectedBrand);
      if (!brandObj?.name) {
        setProducts([]);
        setLoading(false);
        return;
      }

      const { items: docs } = await fetchProductsByBrandNames(
        db,
        appId,
        [brandObj.name, ...(brandObj.variants || [])],
        { pageSize: 500 }
      );
      
      // Зберігаємо в кеш
      brandCacheRef.current.set(selectedBrand, { products: docs });
      
      setProducts(docs);
    } catch (e) {
      console.error("Помилка пошуку товарів", e);
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, [selectedBrand, selectedGroup, brandsList, loadProductsByGroup]);

  const runSmartSearch = useCallback(async (article) => {
    const queryText = String(article ?? smartQuery).trim();
    if (!queryText) return;
    setActiveTab("catalog");
    setSelectedBrand("");
    setSelectedGroup(null);
    setExpandedGroup(null);
    setSmartQuery(queryText);
    setLoading(true);
    try {
      const call = httpsCallable(functions, "searchProductsByArticle");
      const { data } = await call({ article: queryText });
      setProducts(data?.ok ? (data.products || []) : []);
      if (!data?.ok) console.error("Помилка пошуку по артикулу:", data?.error);
    } catch (e) {
      console.error("Помилка пошуку товарів", e);
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, [smartQuery]);

  useEffect(() => {
    if (selectedBrand) handleSearch();
  }, [selectedBrand, handleSearch]);

  // Обробка offers[] та клієнтська фільтрація по постачальнику
  useEffect(() => {
    if (!products.length) {
      setDisplayRows([]);
      return;
    }
    
    const rows = [];
    for (const product of products) {
      if (!product.offers || !Array.isArray(product.offers)) {
        continue;
      }

      if (!productMatchesListQuery(product, listQuery)) continue;

      let filteredOffers = product.offers.filter((offer) => {
        if (showOnlyInStock && !(Number(offer.stock) > 0)) return false;
        if (!showOnlyPartners && offer.supplier !== "Мій склад") return false;
        if (pickedSuppliers.size && !pickedSuppliers.has(offer.supplier)) return false;
        return true;
      });
      
      // Сортування offers: спочатку "Мій склад", потім інші по зростанню ціни
      filteredOffers.sort((a, b) => {
        // Спочатку "Мій склад"
        if (a.supplier === "Мій склад" && b.supplier !== "Мій склад") return -1;
        if (a.supplier !== "Мій склад" && b.supplier === "Мій склад") return 1;
        
        // Якщо обидва "Мій склад" або обидва не "Мій склад" - сортуємо по ціні
        let priceA, priceB;
        if (selectedClient && clientPricingRules) {
          priceA = calculatePriceWithRules(product, a) ?? Infinity;
          priceB = calculatePriceWithRules(product, b) ?? Infinity;
        } else {
          priceA = getPrice(a.publicPrices, a.supplier) ?? Infinity;
          priceB = getPrice(b.publicPrices, b.supplier) ?? Infinity;
        }
        return priceA - priceB;
      });
      
      // Створюємо один рядок на кожен offer
      for (const offer of filteredOffers) {
        rows.push({
          docId: product.docId,
          brand: product.brand || "",
          id: product.id || "",
          name: product.name || "",
          categories: Array.isArray(product.categories) ? product.categories : [],
          pack: product.pack || "",
          viscosities: product.viscosities || "",
          tolerances: product.tolerances || "",
          synonyms: Array.isArray(product.synonyms) ? product.synonyms : [],
          supplier: offer.supplier || "",
          stock: offer.stock ?? 0,
          price: offer.price ?? null, // Вхідна (закупівельна) ціна
          publicPrices: offer.publicPrices || {},
          // Додаткові поля з offer (якщо є)
          ukrSkladId: offer.ukrSkladId,
          ukrSkladGroupId: offer.ukrSkladGroupId,
          minStock: product.minStock, // Читаємо з кореня продукту
        });
      }
    }
    
    setDisplayRows(rows);
  }, [products, pickedSuppliers, listQuery, showOnlyInStock, showOnlyPartners, getPrice, selectedClient, clientPricingRules, calculatePriceWithRules]);

  // Очищення фільтрів
  const handleClear = () => {
    setSelectedBrand("");
    setSelectedGroup(null);
    setExpandedGroup(null);
    setBrandSearch("");
    setListQuery("");
    setSmartQuery("");
    setPickedSuppliers(new Set());
    setProducts([]);
    setDisplayRows([]);
    setSelectedClient(null);
    setClientPricingRules(null);
    setClientSearch("");
    setPriceType(PRICE_TYPE_INCOMING);
  };

  // Групування рядків по товарах для rowspan
  const groupedRows = useMemo(() => {
    const groups = [];
    let currentGroup = null;
    
    for (const row of displayRows) {
      const key = `${row.docId}`;
      
      if (!currentGroup || currentGroup.key !== key) {
        // Новий товар
        if (currentGroup) {
          groups.push(currentGroup);
        }
        currentGroup = {
          key,
          product: {
            docId: row.docId,
            brand: row.brand,
            id: row.id,
            name: row.name,
            categories: row.categories,
            pack: row.pack,
            tolerances: row.tolerances,
            toleranceTags: row.toleranceTags,
            viscosities: row.viscosities,
            viscosityTags: row.viscosityTags,
            synonyms: row.synonyms,
          },
          offers: [row],
        };
      } else {
        // Той самий товар - додаємо offer
        currentGroup.offers.push(row);
      }
    }
    
    if (currentGroup) {
      groups.push(currentGroup);
    }
    
    return groups;
  }, [displayRows]);

  const chooseCatalogLayout = (mode) => {
    setCatalogLayout(mode);
    try {
      localStorage.setItem("adminProductsLayout", mode);
    } catch {
      /* режим лишається на цей сеанс */
    }
  };

  useEffect(() => {
    if (catalogLayout !== "tiles") return undefined;
    const missing = groupedRows
      .map((group) => group.product.docId)
      .filter((docId) => docId && !tileImageCacheRef.current.has(docId));
    if (!missing.length) return undefined;

    let cancelled = false;
    (async () => {
      const chunkSize = 24;
      for (let i = 0; i < missing.length; i += chunkSize) {
        if (cancelled) return;
        const chunk = missing.slice(i, i + chunkSize);
        const entries = await Promise.all(chunk.map(async (docId) => {
          try {
            const snap = await getDoc(doc(db, `/artifacts/${appId}/public/data/products/${docId}/details/main`));
            const data = snap.exists() ? snap.data() || {} : {};
            return [docId, tilePhotoFromDetails(data)];
          } catch (e) {
            console.warn("Не вдалося прочитати фото товару", docId, e);
            return [docId, { src: "", fallback: "" }];
          }
        }));
        if (cancelled) return;
        entries.forEach(([docId, photo]) => tileImageCacheRef.current.set(docId, photo));
        setTileImages(Object.fromEntries(tileImageCacheRef.current));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [catalogLayout, groupedRows]);

  const offerPriceText = (row) => {
    let price;
    if (selectedClient && clientPricingRules) {
      price = calculatePriceWithRules(
        { brand: row.brand, id: row.id, name: row.name },
        { supplier: row.supplier, publicPrices: row.publicPrices }
      );
    } else {
      price = getPrice(row.publicPrices, row.supplier);
    }
    const currencySymbol = selectedCurrency === "EUR" ? "€" : "₴";
    if (price == null || price === "") return "—";
    return typeof price === "number" ? `${price.toFixed(2)} ${currencySymbol}` : String(price);
  };

  const tabsItems = [
    { key: "catalog", label: "Каталог" },
    { key: "featured", label: "Рекомендовані" },
    { key: "masterData", label: "Мастер-дані" },
  ];

  const masterCategoryOptions = useMemo(() => {
    const map = new Map();
    categoriesList.forEach((cat) => {
      const name = cat.name || cat.id;
      if (name) map.set(name, { id: cat.id || name, name });
    });
    masterForm.categories.forEach((name) => {
      if (name && !map.has(name)) map.set(name, { id: name, name });
    });
    return Array.from(map.values()).sort((a, b) =>
      String(a.name || "").localeCompare(String(b.name || ""), "uk")
    );
  }, [categoriesList, masterForm.categories]);

  const masterMonitorSupplierOptions = useMemo(() => {
    const map = new Map([["Мій склад", "Мій склад"]]);
    suppliers.forEach((supplier) => {
      const name = supplier.name || supplier.id;
      if (name) map.set(name, name);
    });
    suppliersList.forEach((name) => {
      if (name) map.set(name, name);
    });
    return Array.from(map.values()).sort((a, b) => {
      if (a === "Мій склад") return -1;
      if (b === "Мій склад") return 1;
      return String(a).localeCompare(String(b), "uk");
    });
  }, [suppliers, suppliersList]);
  
  return (
    <div className="bg-white rounded-2xl shadow p-3 sm:p-4">
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center">
        <h2 className="shrink-0 text-xl font-semibold">Товари</h2>
        <div className="min-w-0 flex-1">
          <MasterSearchBox
            value={smartQuery}
            onChange={setSmartQuery}
            onSearch={() => runSmartSearch()}
            onPick={(item) => runSmartSearch(item.id)}
            searching={loading}
            showReset={Boolean(smartQuery)}
            onReset={() => setSmartQuery("")}
          />
        </div>
        <div className="shrink-0">
          <Tabs items={tabsItems} value={activeTab} onChange={setActiveTab} />
        </div>
      </div>
      
      {/* Статус повідомлення */}
      {statusMessage && (
        <div className={`mb-4 p-3 rounded-lg ${
          statusMessage.type === 'success' 
            ? 'bg-green-100 text-green-800 border border-green-200' 
            : 'bg-red-100 text-red-800 border border-red-200'
        }`}>
          {statusMessage.text}
        </div>
      )}
      
      {activeTab === "featured" ? (
        <div>
          <div className="mb-4">
            <p className="text-sm text-gray-600">
              Тут відображаються рекомендовані товари, які на порталі показуються як картки з фото.
              Фото береться з детального опису товару (вкладка каталогу → «i» / опис).
            </p>
          </div>
          
          {loadingFeatured ? (
            <div className="text-center py-8 text-gray-500">Завантаження...</div>
          ) : featuredProductsData.length === 0 ? (
            <div className="text-center py-8 text-gray-500">
              Немає рекомендованих товарів. Додайте товари з каталогу, використовуючи кнопку 📌.
            </div>
          ) : (
            <div className="overflow-auto border rounded-xl">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-3 py-2 text-left w-16">Фото</th>
                    <th className="px-3 py-2 text-left">Бренд</th>
                    <th className="px-3 py-2 text-left">Артикул</th>
                    <th className="px-3 py-2 text-left">Назва</th>
                    <th className="px-3 py-2 text-left">Додано</th>
                    <th className="px-3 py-2 text-left">Дії</th>
                  </tr>
                </thead>
                <tbody>
                  {featuredProductsData.map((product) => (
                    <tr key={`${product.brand}-${product.id}`} className="border-t">
                      <td className="px-3 py-2">
                        {product.imageThumbUrl || product.imageUrl ? (
                          <img
                            src={product.imageThumbUrl || product.imageUrl}
                            alt=""
                            className="w-12 h-12 object-contain rounded border bg-gray-50"
                            loading="lazy"
                          />
                        ) : (
                          <span className="text-xs text-gray-400">немає</span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{product.brand}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{product.id}</td>
                      <td className="px-3 py-2">{product.name}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-gray-500 text-xs">
                        {featuredProducts.find(item => item.brand === product.brand && item.id === product.id)?.addedAt?.toDate?.()?.toLocaleDateString('uk-UA') || '—'}
                      </td>
                      <td className="px-3 py-2">
                        <button
                          onClick={() => handleRemoveFeatured(product.brand, product.id)}
                          className="px-3 py-1 bg-red-100 text-red-700 rounded hover:bg-red-200 text-sm"
                        >
                          Видалити
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === "masterData" ? (
        <div className="space-y-4">
          <div className="rounded-xl border bg-slate-50 p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
              <div className="min-w-[220px]">
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Постачальник
                </label>
                <select
                  className="w-full rounded border px-3 py-2"
                  value={masterMonitorSupplier}
                  onChange={(e) => {
                    setMasterMonitorSupplier(e.target.value);
                    setMasterMonitorRows([]);
                    setMasterMonitorCursor(null);
                    setMasterMonitorHasMore(false);
                    setMasterMonitorScanned(0);
                  }}
                >
                  {masterMonitorSupplierOptions.map((supplierName) => (
                    <option key={supplierName} value={supplierName}>
                      {supplierName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex-1">
                <div className="mb-1 text-xs font-medium text-slate-600">
                  Перевірити поля
                </div>
                <div className="flex flex-wrap gap-2">
                  {MASTER_FIELD_OPTIONS.map((field) => (
                    <label
                      key={field.key}
                      className="inline-flex items-center gap-2 rounded-full border bg-white px-3 py-1.5 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={masterMonitorFields.includes(field.key)}
                        onChange={() => {
                          toggleMasterMonitorField(field.key);
                          setMasterMonitorRows([]);
                          setMasterMonitorCursor(null);
                          setMasterMonitorHasMore(false);
                          setMasterMonitorScanned(0);
                        }}
                      />
                      <span>{field.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <button
                className="rounded-xl bg-indigo-600 px-4 py-2 text-white hover:bg-indigo-700 disabled:opacity-60"
                onClick={() => runMasterMonitor({ append: false })}
                disabled={masterMonitorLoading || masterMonitorFields.length === 0}
              >
                {masterMonitorLoading ? "Моніторинг..." : "Промоніторити"}
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Сторінка результату: {MASTER_MONITOR_PAGE_SIZE}. Якщо в перших 500 товарах нічого не бракує,
              перевірка йде далі, поки не знайде такий товар або не закінчиться список постачальника.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
            <span>
              Знайдено: <b>{masterMonitorRows.length}</b>
            </span>
            <span>
              Проскановано: <b>{masterMonitorScanned}</b>
            </span>
            <span>
              Постачальник: <b>{masterMonitorSupplier}</b>
            </span>
          </div>

          <div className="overflow-auto rounded-xl border">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-3 py-2 text-left">Бренд</th>
                  <th className="px-3 py-2 text-left">Артикул</th>
                  <th className="px-3 py-2 text-left">Назва</th>
                  <th className="px-3 py-2 text-left">Залишок</th>
                  <th className="px-3 py-2 text-left">Бракує</th>
                  <th className="px-3 py-2 text-left">Остання зміна master</th>
                  <th className="px-3 py-2 text-left">Оновлення offer</th>
                  <th className="px-3 py-2 text-left">Дії</th>
                </tr>
              </thead>
              <tbody>
                {masterMonitorRows.map((row) => (
                  <tr key={row.productDocId} className="border-t">
                    <td className="px-3 py-2 whitespace-nowrap">{row.brand || "—"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{row.id || "—"}</td>
                    <td className="px-3 py-2 min-w-[220px]">{row.name || "—"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{row.stock ?? 0}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        {(row.missingFields || []).map((field) => (
                          <span
                            key={field}
                            className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 border border-amber-200"
                          >
                            {MASTER_FIELD_LABELS[field] || field}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-xs text-slate-600">
                      {formatDateTime(row.masterUpdatedAt || row.masterDataUpdatedAt)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-xs text-slate-600">
                      {formatDateTime(row.offerUpdatedAt)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <button
                        className="rounded bg-emerald-50 px-3 py-1 text-sm text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                        onClick={() => openMasterModalFromMonitor(row)}
                      >
                        Редагувати
                      </button>
                    </td>
                  </tr>
                ))}
                {!masterMonitorRows.length && !masterMonitorLoading && (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-gray-500">
                      Натисніть “Промоніторити”, щоб знайти товари з незаповненими master-даними.
                    </td>
                  </tr>
                )}
                {masterMonitorLoading && (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-gray-500">
                      Моніторинг master-даних...
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between">
            <div className="text-xs text-slate-500">
              Якщо master-документ створений через старий XLSX-імпорт, дата останньої зміни може бути порожньою.
            </div>
            {masterMonitorHasMore && (
              <button
                className="rounded-xl bg-slate-100 px-4 py-2 text-sm hover:bg-slate-200 disabled:opacity-60"
                onClick={() => runMasterMonitor({ append: true })}
                disabled={masterMonitorLoading}
              >
                {masterMonitorLoading ? "Завантаження..." : "Завантажити ще"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-12 gap-4">

        {/* FAB «Каталог» — тільки на мобільних */}
        <button
          type="button"
          aria-label="Відкрити каталог"
          className="fixed left-0 top-1/2 -translate-y-1/2 z-40 flex md:hidden flex-col items-center justify-center gap-1.5 rounded-r-2xl border border-white/30 bg-indigo-600 py-3 pl-2.5 pr-2.5 text-white shadow-lg active:bg-indigo-700 min-h-[44px]"
          onClick={() => setMobileSidebarOpen(true)}
        >
          <span className="flex flex-col gap-0.5" aria-hidden>
            <span className="h-1 w-1 rounded-full bg-white" />
            <span className="h-1 w-1 rounded-full bg-white" />
            <span className="h-1 w-1 rounded-full bg-white" />
          </span>
          <span
            className="text-[11px] font-semibold uppercase tracking-wide text-white/95"
            style={{ writingMode: 'vertical-rl', textOrientation: 'mixed' }}
          >
            Каталог
          </span>
        </button>

        {/* Overlay для мобільного drawer */}
        {mobileSidebarOpen && (
          <button
            type="button"
            aria-label="Закрити меню"
            className="fixed inset-0 z-40 bg-black/40 md:hidden"
            onClick={() => setMobileSidebarOpen(false)}
          />
        )}

        {/* Бічна панель з пошуком по бренду */}
        <aside className={`
          fixed inset-y-0 left-0 z-50 flex flex-col w-[min(90vw,20rem)] bg-white shadow-xl transition-transform duration-200 ease-out py-3 px-3
          md:relative md:inset-auto md:z-auto md:col-span-3 md:w-auto md:translate-x-0 md:bg-transparent md:p-0 md:shadow-none
          ${mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
        `}>
          {/* Заголовок drawer (тільки mobile) */}
          <div className="flex items-center justify-between mb-2 pb-2 border-b md:hidden">
            <span className="text-sm font-semibold text-gray-900">Вибір каталогу</span>
            <button
              type="button"
              className="rounded-lg px-2 py-1 text-lg leading-none text-gray-600 hover:bg-gray-100"
              onClick={() => setMobileSidebarOpen(false)}
              aria-label="Закрити"
            >
              ×
            </button>
          </div>
          <div className="bg-white border rounded-lg shadow-sm p-4 flex-1 overflow-y-auto md:overflow-visible">
            {/* Тумблер режимів */}
            <div className="flex gap-1 mb-2">
              <button
                className={`flex-1 px-2 py-1.5 rounded text-sm font-medium ${
                  smartPanelMode === 'groups' 
                    ? 'bg-indigo-600 text-white' 
                    : 'bg-gray-100 hover:bg-gray-200'
                }`}
                onClick={() => setSmartPanelMode('groups')}
              >
                Групи
              </button>
              <button
                className={`flex-1 px-2 py-1.5 rounded text-sm font-medium ${
                  smartPanelMode === 'brands' 
                    ? 'bg-indigo-600 text-white' 
                    : 'bg-gray-100 hover:bg-gray-200'
                }`}
                onClick={() => setSmartPanelMode('brands')}
              >
                Бренди
              </button>
            </div>

            {/* Кнопка очищення */}
            {(selectedBrand || selectedGroup) && (
              <div className="mb-2">
                <button
                  className="w-full text-xs text-indigo-600 hover:underline text-center"
                  onClick={() => {
                    setSelectedBrand("");
                    setSelectedGroup(null);
                    setExpandedGroup(null);
                    setBrandSearch("");
                    setListQuery("");
                    setProducts([]);
                    setDisplayRows([]);
                  }}
                >
                  Очистити вибір
                </button>
              </div>
            )}

            {smartPanelMode === 'groups' ? (
              <div className="space-y-1">
                {productGroups.map(group => {
                  const isExpanded = expandedGroup === group.id;
                  const isSelected = selectedGroup === group.id;
                  const groupType = group.groupType || (group.filterType === 'category' ? 'category' : 'preset');
                  
                  return (
                    <div key={group.id} className="border border-gray-200 rounded">
                      <button
                        className={`w-full text-left px-2 py-1.5 flex items-center justify-between text-sm font-medium ${
                          isSelected 
                            ? 'bg-indigo-50 text-indigo-700' 
                            : 'hover:bg-gray-50'
                        }`}
                        onClick={() => {
                          if (groupType === 'preset' && group.brands && group.brands.length > 0) {
                            // Для preset-груп з одним брендом - вибираємо бренд
                            if (group.brands.length === 1) {
                              const brand = brandsList.find(b => b.name === group.brands[0]);
                              if (brand) {
                                setSelectedBrand(brand.id);
                                setSelectedGroup(null);
                                setExpandedGroup(null);
                                setListQuery("");
                              }
                            } else {
                              // Для preset-груп з кількома брендами - розгортаємо/згортаємо
                              if (isExpanded) {
                                setExpandedGroup(null);
                                if (selectedGroup === group.id) {
                                  setSelectedGroup(null);
                                }
                              } else {
                                setExpandedGroup(group.id);
                                setSelectedGroup(null);
                                setSelectedBrand("");
                                setListQuery("");
                                setProducts([]);
                                setDisplayRows([]);
                              }
                            }
                          } else if (groupType === 'category') {
                            setSelectedGroup(group.id);
                            setSelectedBrand("");
                            setExpandedGroup(null);
                            setListQuery("");
                            loadProductsByGroup(group.id);
                          }
                        }}
                      >
                        <span>{group.name || group.id}</span>
                        {groupType === 'preset' && group.brands && group.brands.length > 1 && (
                          <span className="text-[10px] text-gray-400">▼</span>
                        )}
                      </button>
                      {isExpanded && groupType === 'preset' && group.brands && group.brands.length > 1 && (
                        <div className="border-t border-gray-200">
                          {[...group.brands].sort((a, b) => String(a).localeCompare(String(b), "uk")).map((brandName, idx) => {
                            const brand = brandsList.find(b => b.name === brandName);
                            if (!brand) return null;
                            const isBrandSelected = selectedBrand === brand.id;
                            return (
                              <button
                                key={idx}
                                className={`w-full text-left px-3 py-1.5 text-sm ${
                                  isBrandSelected 
                                    ? 'bg-indigo-50 text-indigo-700 font-medium' 
                                    : 'hover:bg-gray-50'
                                }`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const nextBrandId = isBrandSelected ? "" : brand.id;
                                  setSelectedBrand(nextBrandId);
                                  setSelectedGroup(null);
                                  setExpandedGroup(null);
                                  setListQuery("");
                                  if (!nextBrandId) {
                                    setProducts([]);
                                    setDisplayRows([]);
                                  }
                                }}
                              >
                                {brandName}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
                {productGroups.length === 0 && (
                  <div className="text-sm text-gray-500 px-2 py-1">Групи не налаштовані</div>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                {/* Пошукове поле для брендів */}
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Пошук брендів..."
                    value={brandSearch}
                    onChange={(e) => setBrandSearch(e.target.value)}
                    className="w-full px-2 py-1.5 border border-gray-200 rounded text-sm"
                  />
                  {brandSearch && (
                    <button
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      onClick={() => setBrandSearch("")}
                    >
                      ×
                    </button>
                  )}
                </div>
                <div className="max-h-[50vh] overflow-auto space-y-0.5">
                  {filteredBrands.length > 0 ? (
                    filteredBrands.map(b => {
                      const isSelected = selectedBrand === b.id;
                      return (
                        <button
                          key={b.id}
                          className={`w-full text-left px-2 py-1.5 rounded text-sm ${
                            isSelected 
                              ? 'bg-indigo-50 text-indigo-700 font-medium' 
                              : 'hover:bg-gray-50'
                          }`}
                          onClick={() => {
                            const nextBrandId = isSelected ? "" : b.id;
                            setSelectedBrand(nextBrandId);
                            setSelectedGroup(null);
                            setExpandedGroup(null);
                            setListQuery("");
                            if (!nextBrandId) {
                              setProducts([]);
                              setDisplayRows([]);
                            }
                          }}
                        >
                          {b.name || b.id}
                        </button>
                      );
                    })
                  ) : (
                    <div className="text-sm text-gray-500 py-2">
                      {brandSearch ? "Бренди не знайдено" : "Немає брендів"}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Основний контент */}
        <section
          className="col-span-12 md:col-span-9"
          onTouchStart={(e) => {
            if (mobileSidebarOpen) return;
            if (window.matchMedia('(min-width: 768px)').matches) return;
            if (e.touches.length !== 1) return;
            const t = e.touches[0];
            if (t.clientX > 40) return;
            adminSwipeRef.current = { x0: t.clientX, y0: t.clientY };
          }}
          onTouchEnd={(e) => {
            const st = adminSwipeRef.current;
            adminSwipeRef.current = null;
            if (!st || mobileSidebarOpen) return;
            if (window.matchMedia('(min-width: 768px)').matches) return;
            if (e.changedTouches.length !== 1) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - st.x0;
            const dy = Math.abs(t.clientY - st.y0);
            if (dx > 40 && dy < dx * 1.2) setMobileSidebarOpen(true);
          }}
          onTouchCancel={() => { adminSwipeRef.current = null; }}
        >
          <div className="mb-3 space-y-2">
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-stone-200 bg-white px-3 py-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-stone-700">
                <input type="checkbox" className="peer sr-only" checked={showOnlyInStock} onChange={(e) => setShowOnlyInStock(e.target.checked)} />
                <span className="relative h-6 w-11 rounded-full bg-stone-300 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:bg-indigo-700 peer-checked:after:translate-x-5" />
                Наявні
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-stone-700">
                <input type="checkbox" className="peer sr-only" checked={showOnlyPartners} onChange={(e) => setShowOnlyPartners(e.target.checked)} />
                <span className="relative h-6 w-11 rounded-full bg-stone-300 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:bg-indigo-700 peer-checked:after:translate-x-5" />
                Партнери
              </label>
              <div className="relative">
                <button
                  type="button"
                  aria-label="Обрати постачальників"
                  title="Обрати постачальників"
                  className={`grid h-9 w-9 place-items-center rounded-xl border ${pickedSuppliers.size ? "border-indigo-300 bg-indigo-50 text-indigo-700" : "border-stone-200 bg-white text-stone-600"}`}
                  onClick={() => setSupplierPickerOpen((open) => !open)}
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                    <circle cx="9" cy="8" r="2.2" />
                    <circle cx="16" cy="9" r="1.8" />
                    <path d="M4.5 18c.6-2.4 2.4-3.6 4.5-3.6s3.9 1.2 4.5 3.6" />
                    <path d="M14 14.6c1.3-.4 2.6-.2 3.6.5 1 .7 1.6 1.7 1.9 2.9" />
                  </svg>
                </button>
                {supplierPickerOpen ? (
                  <div className="absolute left-0 z-20 mt-1 w-64 rounded-xl border border-stone-200 bg-white p-2 shadow-lg">
                    <div className="mb-1 flex items-center justify-between px-1">
                      <span className="text-xs font-medium text-slate-600">Постачальники</span>
                      <button type="button" className="text-xs text-indigo-700" onClick={() => setPickedSuppliers(new Set())}>Усі</button>
                    </div>
                    <div className="max-h-64 space-y-1 overflow-auto">
                      {suppliersList.map((name) => (
                        <label key={name} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-stone-50">
                          <input
                            type="checkbox"
                            checked={pickedSuppliers.has(name)}
                            onChange={() => {
                              setPickedSuppliers((prev) => {
                                const next = new Set(prev);
                                if (next.has(name)) next.delete(name);
                                else next.add(name);
                                return next;
                              });
                            }}
                          />
                          <span>{name}</span>
                        </label>
                      ))}
                    </div>
                    <p className="px-1 pt-1 text-[11px] text-slate-500">Галочки діють до оновлення сторінки. Порожній список показує всіх, кого дозволяє тумблер.</p>
                  </div>
                ) : null}
              </div>
              <label className="relative min-w-[12rem] flex-1 text-xs font-medium text-slate-600">
                Клієнт
                <input
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-1.5 text-sm font-normal text-slate-900"
                  placeholder="Телефон або код"
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                />
                {clientSearch.trim() && clientSearchResults.length > 0 && (
                  <div className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border bg-white shadow-lg">
                    {clientSearchResults.map((client) => (
                      <button
                        key={client.id}
                        type="button"
                        className="w-full border-b px-3 py-2 text-left last:border-b-0 hover:bg-gray-100"
                        onClick={() => {
                          setSelectedClient(client);
                          setClientSearch("");
                          setPriceType(priceTypeFromClient(client));
                        }}
                      >
                        <div className="text-sm font-medium text-slate-900">{client.name || client.id}</div>
                        <div className="text-xs font-normal text-gray-500">
                          {client.id} {client.phone ? `• ${client.phone}` : ""} · {PRICE_TYPE_LABELS[priceTypeFromClient(client)]}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </label>
              {selectedClient && (
                <div className="flex items-center gap-2 self-end rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5">
                  <span className="text-sm font-medium text-indigo-700">
                    {selectedClient.name || selectedClient.id}
                  </span>
                  <button
                    type="button"
                    className="text-lg font-bold leading-none text-indigo-600 hover:text-indigo-800"
                    onClick={() => {
                      setSelectedClient(null);
                      setClientPricingRules(null);
                      setPriceType(PRICE_TYPE_INCOMING);
                    }}
                    title="Прибрати клієнта"
                  >
                    ×
                  </button>
                </div>
              )}
              <label className="min-w-[9rem] text-xs font-medium text-slate-600">
                Ціна
                <select
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-1.5 text-sm font-normal text-slate-900"
                  value={priceType}
                  onChange={(e) => setPriceType(e.target.value)}
                >
                  <option value={PRICE_TYPE_INCOMING}>Вхідна (оцінка)</option>
                  <option value="роздріб">Роздріб</option>
                  <option value="ціна 1">Ціна 1</option>
                  <option value="ціна 2">Ціна 2</option>
                  <option value="ціна 3">Ціна 3</option>
                  <option value="ціна опт">Ціна опт</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                className="min-w-[14rem] flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                placeholder="Фільтр списку: назва, артикул, вʼязкість"
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
              />
              <div className="flex rounded-xl bg-stone-100 p-1 text-sm">
                {["EUR", "UAH"].map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setSelectedCurrency(code)}
                    className={`rounded-lg px-3 py-1 ${selectedCurrency === code ? "bg-white font-medium text-indigo-700 shadow-sm" : "text-stone-600"}`}
                  >
                    {code}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                <button
                  type="button"
                  className={`rounded-md px-3 py-1.5 text-sm ${
                    catalogLayout === "table" ? "bg-white text-indigo-700 shadow-sm" : "text-gray-600 hover:text-gray-900"
                  }`}
                  onClick={() => chooseCatalogLayout("table")}
                >
                  Список
                </button>
                <button
                  type="button"
                  className={`rounded-md px-3 py-1.5 text-sm ${
                    catalogLayout === "tiles" ? "bg-white text-indigo-700 shadow-sm" : "text-gray-600 hover:text-gray-900"
                  }`}
                  onClick={() => chooseCatalogLayout("tiles")}
                >
                  Плитка
                </button>
              </div>
            </div>
          </div>

          {catalogLayout === "tiles" && (
            <div>
              {loading && (
                <div className="py-8 text-center text-gray-500 text-sm">Завантаження…</div>
              )}
              {!loading && groupedRows.length === 0 && (
                <div className="py-8 text-center text-gray-500 text-sm border border-dashed border-gray-300 rounded-xl">
                  {products.length === 0
                    ? "Оберіть групу або бренд, або знайдіть товар за артикулом"
                    : "Немає даних за обраними фільтрами"}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                {groupedRows.map((group) => {
                  const photo = tileImages[group.product.docId];
                  const photoKnown = photo != null;
                  return (
                  <article key={group.key} className="flex flex-col border border-gray-200 rounded-xl bg-white shadow-sm overflow-hidden">
                    <div className="relative h-40 bg-gray-50 border-b border-gray-100">
                      {photoKnown ? (
                        <CatalogTilePhoto
                          src={photo.src}
                          fallbackSrc={photo.fallback}
                          alt={group.product.name || ""}
                        />
                      ) : (
                        <span className="absolute inset-0 flex items-center justify-center text-xs text-gray-400">
                          фото…
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col flex-1 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs text-gray-500">
                          {group.product.brand} · {group.product.id}
                        </div>
                        <h3 className="mt-1 text-sm font-semibold text-gray-900 leading-snug break-words">
                          {group.product.name || "—"}
                        </h3>
                        {(group.product.viscosities || group.product.pack) && (
                          <div className="mt-1 text-xs text-gray-500">
                            {[group.product.viscosities, group.product.pack].filter(Boolean).join(" · ")}
                          </div>
                        )}
                      </div>
                      <div className="flex gap-1 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isFeatured(group.product.brand, group.product.id)) {
                              handleRemoveFeatured(group.product.brand, group.product.id);
                            } else {
                              handleAddFeatured(group.product.brand, group.product.id);
                            }
                          }}
                          className={`p-1.5 rounded text-sm transition-colors ${
                            isFeatured(group.product.brand, group.product.id)
                              ? "bg-yellow-100 text-yellow-700"
                              : "bg-gray-100 text-gray-600"
                          }`}
                          title={isFeatured(group.product.brand, group.product.id) ? "Видалити з рекомендованих" : "Додати до рекомендованих"}
                        >
                          📌
                        </button>
                        <button
                          type="button"
                          onClick={() => openMasterModal(group.product)}
                          className="p-1.5 rounded text-sm bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                          title="Редагувати master-дані"
                        >
                          ✏️
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 space-y-2">
                      {group.offers.map((row, i) => (
                        <div key={`${row.supplier}-${i}`} className="flex items-center justify-between gap-2 border-t border-gray-100 pt-2 text-sm">
                          <div className="min-w-0">
                            <div className={`text-xs font-medium truncate ${row.supplier === "Мій склад" ? "text-green-600" : "text-gray-500"}`}>
                              {row.supplier}
                            </div>
                            <div className="text-xs text-gray-500">
                              Нал: <b className={row.stock > 0 ? "text-gray-800" : "text-orange-500"}>{row.stock > 0 ? row.stock : "немає"}</b>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <span className="font-semibold">{offerPriceText(row)}</span>
                            <button
                              type="button"
                              onClick={() => addManagerLine(group.product, row)}
                              className="rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800"
                              title="Додати в замовлення клієнта"
                            >
                              Клієнту
                            </button>
                            <button
                              type="button"
                              onClick={() => openOrderModal(group.product, row)}
                              className="p-1.5 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors"
                              title="Закупівля у постачальника"
                            >
                              🛒
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    </div>
                  </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* Мобільний card-view (тільки < sm) */}
          <div className={`${catalogLayout === "tiles" ? "hidden" : "flex"} flex-col gap-2 sm:hidden`}>
            {loading && (
              <div className="py-8 text-center text-gray-500 text-sm">Завантаження…</div>
            )}
            {!loading && groupedRows.length === 0 && (
              <div className="py-8 text-center text-gray-500 text-sm border border-dashed border-gray-300 rounded-xl">
                {products.length === 0
                  ? "Оберіть групу або бренд, або знайдіть товар за артикулом"
                  : "Немає даних за обраними фільтрами"}
              </div>
            )}
            {groupedRows.map((group) => (
              <div key={group.key} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                {/* Заголовок товару */}
                <div className="flex items-start justify-between gap-2 mb-1">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-gray-900 leading-snug break-words">
                      {group.product.name || '—'}
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      {group.product.brand} · {group.product.id}
                    </div>
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    <button
                      onClick={() => {
                        if (isFeatured(group.product.brand, group.product.id)) {
                          handleRemoveFeatured(group.product.brand, group.product.id);
                        } else {
                          handleAddFeatured(group.product.brand, group.product.id);
                        }
                      }}
                      className={`p-1.5 rounded text-sm transition-colors ${
                        isFeatured(group.product.brand, group.product.id)
                          ? 'bg-yellow-100 text-yellow-700'
                          : 'bg-gray-100 text-gray-600'
                      }`}
                      title={isFeatured(group.product.brand, group.product.id) ? 'Видалити з рекомендованих' : 'Додати до рекомендованих'}
                    >
                      📌
                    </button>
                    <button
                      onClick={() => openMasterModal(group.product)}
                      className="p-1.5 rounded text-sm bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                      title="Редагувати master-дані"
                    >
                      ✏️
                    </button>
                  </div>
                </div>
                {/* Пропозиції постачальників */}
                {group.offers.map((row, i) => {
                  let price;
                  if (selectedClient && clientPricingRules) {
                    price = calculatePriceWithRules({ brand: row.brand, id: row.id, name: row.name }, { supplier: row.supplier, publicPrices: row.publicPrices });
                  } else {
                    price = getPrice(row.publicPrices, row.supplier);
                  }
                  const currencySymbol = selectedCurrency === 'EUR' ? '€' : '₴';
                  const priceText = price != null ? (typeof price === 'number' ? `${price.toFixed(2)} ${currencySymbol}` : String(price)) : '—';
                  return (
                    <div key={i} className="mt-2 flex items-center justify-between gap-2 border-t border-gray-100 pt-2 text-sm">
                      <div className="min-w-0">
                        <span className={`text-xs font-medium ${row.supplier === 'Мій склад' ? 'text-green-600' : 'text-gray-500'}`}>
                          {row.supplier}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className="text-xs text-gray-500">
                          Нал: <b className={row.stock > 0 ? 'text-gray-800' : 'text-orange-500'}>{row.stock > 0 ? row.stock : 'немає'}</b>
                        </span>
                        <span className="font-semibold text-sm">{priceText}</span>
                        <button
                          type="button"
                          onClick={() => addManagerLine(group.product, row)}
                          className="rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800"
                          title="Додати в замовлення клієнта"
                        >
                          Клієнту
                        </button>
                        <button
                          onClick={() => openOrderModal(group.product, row)}
                          className="p-1.5 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors"
                          title="Закупівля у постачальника"
                        >
                          🛒
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Десктоп таблиця (hidden на mobile) */}
          <div className={`${catalogLayout === "tiles" ? "hidden" : "hidden sm:block"} overflow-auto border rounded-xl`}>
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-3 py-2 text-left">Бренд</th>
              <th className="px-3 py-2 text-left">Артикул</th>
              <th className="px-3 py-2 text-left">Назва</th>
              <th className="px-3 py-2 text-left">Постачальник</th>
              <th className="px-3 py-2 text-left">Наявність</th>
              <th className="px-3 py-2 text-left">Ціна</th>
              <th className="px-3 py-2 text-left">Дії</th>
            </tr>
          </thead>
          <tbody>
            {groupedRows.map((group, groupIndex) => {
              const rowspan = group.offers.length;
              return group.offers.map((row, offerIndex) => (
                <tr key={`${row.docId}-${row.supplier}-${offerIndex}`} className="border-t">
                  {offerIndex === 0 && (
                    <>
                      <td rowSpan={rowspan} className="px-3 py-2 whitespace-nowrap align-top">
                        {group.product.brand}
                      </td>
                      <td rowSpan={rowspan} className="px-3 py-2 whitespace-nowrap align-top">
                        {group.product.id}
                      </td>
                      <td rowSpan={rowspan} className="px-3 py-2 align-top">
                        {group.product.name}
                      </td>
                    </>
                  )}
                  <td className="px-3 py-2 whitespace-nowrap">{row.supplier}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{row.stock}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {(() => {
                      let price;
                      if (selectedClient && clientPricingRules) {
                        const product = {
                          brand: row.brand,
                          id: row.id,
                          name: row.name
                        };
                        const offer = {
                          supplier: row.supplier,
                          publicPrices: row.publicPrices
                        };
                        price = calculatePriceWithRules(product, offer);
                      } else {
                        price = getPrice(row.publicPrices, row.supplier);
                      }
                      
                      const currencySymbol = selectedCurrency === 'EUR' ? '€' : '₴';
                      return price !== null && price !== undefined
                        ? typeof price === "number"
                          ? `${price.toFixed(2)} ${currencySymbol}`
                          : String(price)
                        : "—";
                    })()}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      {offerIndex === 0 && (
                        <button
                          onClick={() => {
                            if (isFeatured(group.product.brand, group.product.id)) {
                              handleRemoveFeatured(group.product.brand, group.product.id);
                            } else {
                              handleAddFeatured(group.product.brand, group.product.id);
                            }
                          }}
                          className={`px-2 py-1 rounded text-sm transition-colors ${
                            isFeatured(group.product.brand, group.product.id)
                              ? "bg-yellow-100 text-yellow-700 hover:bg-yellow-200"
                              : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                          }`}
                          title={isFeatured(group.product.brand, group.product.id) ? "Видалити з рекомендованих" : "Додати до рекомендованих"}
                        >
                          {isFeatured(group.product.brand, group.product.id) ? "📌" : "📌"}
                        </button>
                      )}
                      
                      {offerIndex === 0 && (
                        <button
                          onClick={() => openMasterModal(group.product)}
                          className="px-2 py-1 rounded text-sm bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition-colors"
                          title="Редагувати master-дані товару"
                        >
                          ✏️
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => addManagerLine(group.product, row)}
                        className="rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800"
                        title="Додати в замовлення клієнта"
                      >
                        Клієнту
                      </button>
                      <button
                        onClick={() => openOrderModal(group.product, row)}
                        className="px-2 py-1 rounded text-sm bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors"
                        title="Закупівля у постачальника"
                      >
                        🛒
                      </button>
                    </div>
                  </td>
                </tr>
              ));
            })}
            {!displayRows.length && !loading && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-gray-500">
                  {products.length === 0
                    ? "Оберіть групу або бренд, або знайдіть товар за артикулом"
                    : "Немає даних за обраними фільтрами"}
                </td>
              </tr>
            )}
            {loading && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-gray-500">
                  Завантаження…
                </td>
              </tr>
            )}
          </tbody>
        </table>
          </div>{/* /desktop table wrapper */}
        </section>
      </div>
      )}

      {masterModalProduct && (
        <ProductMasterModal
          product={masterModalProduct}
          onClose={closeMasterModal}
          onSaved={handleMasterSaved}
          onStatus={(s) => setStatusMessage({ type: s.type, text: s.text || s.message })}
        />
      )}
      {managerCart.length > 0 && !managerCartOpen ? (
        <button
          type="button"
          className="fixed bottom-4 right-4 z-40 rounded-full bg-amber-500 px-4 py-3 text-sm font-semibold text-white shadow-lg"
          onClick={() => setManagerCartOpen(true)}
        >
          Замовлення · {managerCart.reduce((sum, line) => sum + line.qty, 0)}
        </button>
      ) : null}
      {managerCartOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
          <button type="button" aria-label="Закрити набір" className="absolute inset-0 bg-black/40" onClick={() => setManagerCartOpen(false)} />
          <div className="relative flex max-h-[88vh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div>
                <h3 className="text-base font-semibold">Замовлення клієнта</h3>
                <p className="text-xs text-slate-500">{selectedClient ? (selectedClient.name || selectedClient.id) : "Клієнта не обрано"}</p>
              </div>
              <button type="button" className="rounded-lg bg-slate-100 px-2 py-1 text-sm" onClick={() => setManagerCartOpen(false)}>Закрити</button>
            </div>
            <div className="min-h-0 flex-1 space-y-2 overflow-auto px-4 py-3">
              {managerCart.map((line) => (
                <div key={line.key} className="flex items-center gap-2 border-b border-slate-100 pb-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{line.brand} {line.id}</div>
                    <div className="truncate text-xs text-slate-500">{line.name} · {line.supplier}</div>
                  </div>
                  <button type="button" className="h-8 w-8 rounded-lg bg-slate-100" onClick={() => setManagerCart((prev) => prev.flatMap((item) => item.key !== line.key ? [item] : item.qty > 1 ? [{ ...item, qty: item.qty - 1 }] : []))}>−</button>
                  <span className="w-6 text-center text-sm">{line.qty}</span>
                  <button type="button" className="h-8 w-8 rounded-lg bg-slate-100" onClick={() => setManagerCart((prev) => prev.map((item) => item.key === line.key ? { ...item, qty: item.qty + 1 } : item))}>+</button>
                </div>
              ))}
              <label className="block text-xs text-slate-600">
                Примітка
                <textarea className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" rows={2} value={managerNote} onChange={(e) => setManagerNote(e.target.value)} />
              </label>
            </div>
            <div className="border-t px-4 py-3">
              <button
                type="button"
                className="w-full rounded-xl bg-amber-500 py-3 text-sm font-semibold text-white disabled:opacity-50"
                disabled={!selectedClient || placingManagerOrder || !managerCart.length}
                onClick={placeManagerOrder}
              >
                {placingManagerOrder ? "Оформлюю…" : "Оформити замовлення"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {/* Модалка створення замовлення */}
      {orderModalProduct && orderModalOffer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={closeOrderModal}
          />
          <div className="relative bg-white rounded-2xl shadow-xl w-[min(480px,96vw)] max-h-[90vh] overflow-auto">
            <div className="px-5 py-3 border-b flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                Нове замовлення на закупку
              </h3>
              <button
                className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-sm"
                onClick={closeOrderModal}
              >
                Закрити
              </button>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <div>
                <div className="font-medium">
                  {orderModalProduct.brand} • {orderModalProduct.id}
                </div>
                <div className="text-slate-500">
                  {orderModalProduct.name}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">Постачальник:</span>
                  <div className="font-medium">{orderModalOffer.supplier}</div>
                </div>
                <div>
                  <span className="text-slate-500">Наявність:</span>
                  <div className="font-medium">{orderModalOffer.stock} шт.</div>
                </div>
                <div>
                  <span className="text-slate-500">Вхідна (оцінка з роздрібу):</span>
                  <div className="font-medium text-blue-600">
                    {(() => {
                      const est = estimateIncomingFromRetail(orderModalOffer.publicPrices);
                      if (est != null && est > 0) return est.toFixed(2);
                      if (orderModalOffer.price != null && orderModalOffer.price > 0) {
                        return Number(orderModalOffer.price).toFixed(2);
                      }
                      return "—";
                    })()}
                  </div>
                </div>
              </div>

              <div className="border-t pt-4 space-y-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    Постачальник
                  </label>
                  <select
                    className="w-full px-3 py-2 border rounded-lg"
                    value={orderForm.supplierId}
                    onChange={(e) =>
                      setOrderForm((prev) => ({
                        ...prev,
                        supplierId: e.target.value,
                      }))
                    }
                  >
                    <option value="">Оберіть постачальника</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name || s.id}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">
                      Кількість
                    </label>
                    <input
                      type="number"
                      className="w-full px-3 py-2 border rounded-lg"
                      value={orderForm.quantity}
                      onChange={(e) =>
                        setOrderForm((prev) => ({
                          ...prev,
                          quantity: e.target.value,
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">
                      Валюта
                    </label>
                    <select
                      className="w-full px-3 py-2 border rounded-lg"
                      value={orderForm.currency}
                      onChange={(e) =>
                        setOrderForm((prev) => ({
                          ...prev,
                          currency: e.target.value,
                        }))
                      }
                    >
                      <option value="EUR">EUR</option>
                      <option value="USD">USD</option>
                      <option value="UAH">UAH</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    Ціна за одиницю
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    className="w-full px-3 py-2 border rounded-lg"
                    value={orderForm.price}
                    onChange={(e) =>
                      setOrderForm((prev) => ({
                        ...prev,
                        price: e.target.value,
                      }))
                    }
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-sm"
                  onClick={closeOrderModal}
                >
                  Скасувати
                </button>
                <button
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm"
                  onClick={handleCreateOrder}
                >
                  Зберегти
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
