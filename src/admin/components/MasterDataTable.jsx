import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  collection, deleteDoc, doc, documentId, getDocs, limit, orderBy, query, startAfter, where,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../../firebase-config";
import useDebouncedValue from "../hooks/useDebouncedValue";
import { normalizeArticle } from "../../utils/productMasterLookup";
import ProductMasterModal from "./ProductMasterModal.jsx";

const PAGE = 50;

function brandKey(value) {
  return String(value ?? "").replace(/[\s\u00A0]+/g, " ").trim().toLowerCase();
}

function splitList(value) {
  return String(value || "")
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function toRow(docSnap) {
  const data = docSnap.data() || {};
  return {
    masterDocId: docSnap.id,
    brand: String(data.brand || ""),
    id: String(data.id || ""),
    correctName: String(data.correctName || ""),
    categories: Array.isArray(data.categories) ? data.categories.filter(Boolean) : [],
    pack: data.pack == null ? "" : String(data.pack),
    tolerances: String(data.tolerances || ""),
    toleranceTags: Array.isArray(data.toleranceTags) ? data.toleranceTags.join(", ") : "",
    viscosities: String(data.viscosities || ""),
    viscosityTags: Array.isArray(data.viscosityTags) ? data.viscosityTags.join(", ") : "",
    synonyms: Array.isArray(data.synonyms) ? data.synonyms : [],
  };
}

async function findCatalogProduct(appId, brand, id) {
  const article = normalizeArticle(id);
  if (!article) return null;
  const snap = await getDocs(query(
    collection(db, `/artifacts/${appId}/public/data/products`),
    where("id", "==", article),
    limit(15)
  ));
  const key = brandKey(brand);
  const hit = snap.docs.find((item) => brandKey(item.data()?.brand) === key);
  if (!hit) return null;
  const data = hit.data() || {};
  return {
    docId: hit.id,
    brand: data.brand || brand,
    id: data.id || article,
    name: data.name || "",
  };
}

export default function MasterDataTable({ setStatus }) {
  const appId = import.meta.env.VITE_PROJECT_ID;
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 400);
  const [rows, setRows] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [cursor, setCursor] = useState(null);
  const [cursorStack, setCursorStack] = useState([null]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [detailProduct, setDetailProduct] = useState(null);
  const [categoriesList, setCategoriesList] = useState([]);

  useEffect(() => {
    if (!appId) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDocs(collection(db, `/artifacts/${appId}/public/meta/categories`));
        if (cancelled) return;
        setCategoriesList(
          snap.docs
            .map((item) => ({ id: item.id, ...item.data(), name: item.data().name || item.id }))
            .sort(
              (a, b) =>
                (a.order || 0) - (b.order || 0) ||
                String(a.name || "").localeCompare(String(b.name || ""), "uk")
            )
        );
      } catch (error) {
        console.error("Категорії для таблиці master", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [appId]);

  const dictionaryCategoryNames = useMemo(
    () => categoriesList.map((cat) => cat.name || cat.id).filter(Boolean),
    [categoriesList]
  );

  const orphanCategories = (selected) =>
    (Array.isArray(selected) ? selected : []).filter((name) => name && !dictionaryCategoryNames.includes(name));

  const dictionaryCategories = (selected) =>
    (Array.isArray(selected) ? selected : []).filter((name) => dictionaryCategoryNames.includes(name));

  const categoriesKey = (value) =>
    [...(Array.isArray(value) ? value : splitList(value))].sort().join("\0");

  const load = useCallback(async (text, pageCursor) => {
    if (!appId) return;
    setLoading(true);
    try {
      const col = collection(db, `/artifacts/${appId}/public/data/productMasterData`);
      const needle = String(text || "").trim();
      let docs = [];
      let more = false;
      let nextCursor = null;

      if (!needle) {
        const constraints = [orderBy(documentId())];
        if (pageCursor) constraints.push(startAfter(pageCursor));
        constraints.push(limit(PAGE + 1));
        const snap = await getDocs(query(col, ...constraints));
        more = snap.docs.length > PAGE;
        const pageDocs = snap.docs.slice(0, PAGE);
        docs = pageDocs;
        nextCursor = pageDocs.length ? pageDocs[pageDocs.length - 1] : null;
      } else {
        const article = normalizeArticle(needle);
        const brandPrefix = needle.replace(/\s+/g, " ").trim();
        const prefixes = [...new Set([brandPrefix, brandPrefix.toUpperCase()])];
        const snaps = await Promise.all([
          article
            ? getDocs(query(col, where("id", "==", article), limit(PAGE)))
            : Promise.resolve({ docs: [] }),
          ...prefixes.map((prefix) => getDocs(query(
            col,
            where("brand", ">=", prefix),
            where("brand", "<=", `${prefix}\uf8ff`),
            orderBy("brand"),
            limit(PAGE)
          ))),
        ]);
        const seen = new Set();
        snaps.forEach((snap) => {
          snap.docs.forEach((item) => {
            if (seen.has(item.id)) return;
            seen.add(item.id);
            docs.push(item);
          });
        });
        docs = docs.slice(0, PAGE);
        more = false;
        nextCursor = null;
      }

      const nextRows = docs.map(toRow);
      setRows(nextRows);
      setDrafts(Object.fromEntries(nextRows.map((row) => [row.masterDocId, row])));
      setHasMore(more);
      setCursor(nextCursor);
    } catch (error) {
      setStatus?.({ type: "error", message: error?.message || "Не вдалося прочитати майстер-дані" });
    } finally {
      setLoading(false);
    }
  }, [appId, setStatus]);

  useEffect(() => {
    setPage(0);
    setCursorStack([null]);
    load(debouncedSearch, null);
  }, [debouncedSearch, load]);

  const patchDraft = (masterDocId, field, value) => {
    setDrafts((prev) => ({
      ...prev,
      [masterDocId]: { ...prev[masterDocId], [field]: value },
    }));
  };

  const dirty = (row) => {
    const draft = drafts[row.masterDocId];
    if (!draft) return false;
    if (draft.correctName !== row.correctName) return true;
    if (categoriesKey(draft.categories) !== categoriesKey(row.categories)) return true;
    return ["pack", "toleranceTags", "viscosityTags"].some((field) => draft[field] !== row[field]);
  };

  const saveRow = async (row) => {
    const draft = drafts[row.masterDocId];
    if (!draft) return;
    setBusyId(row.masterDocId);
    try {
      const product = await findCatalogProduct(appId, row.brand, row.id);
      if (!product) {
        setStatus?.({ type: "error", message: `${row.brand} ${row.id}: товару в каталозі немає, зберегти нікуди` });
        return;
      }
      const call = httpsCallable(functions, "updateProductMasterData");
      await call({
        productDocId: product.docId,
        brand: row.brand,
        id: row.id,
        correctName: draft.correctName,
        categories: Array.isArray(draft.categories) ? draft.categories : splitList(draft.categories),
        pack: draft.pack,
        tolerances: row.tolerances,
        toleranceTags: splitList(draft.toleranceTags),
        viscosities: row.viscosities,
        viscosityTags: splitList(draft.viscosityTags),
        synonyms: row.synonyms,
      });
      setStatus?.({ type: "success", message: `Збережено ${row.brand} ${row.id}` });
      await load(debouncedSearch, page === 0 ? null : cursorStack[page]);
    } catch (error) {
      setStatus?.({ type: "error", message: error?.message || "Не вдалося зберегти картку" });
    } finally {
      setBusyId("");
    }
  };

  const removeRow = async (row) => {
    const confirmed = window.confirm(
      `Прибрати картку ${row.brand} ${row.id} з майстер-даних? Товар у каталозі і його ціна не зміняться.`
    );
    if (!confirmed) return;
    setBusyId(row.masterDocId);
    try {
      const product = await findCatalogProduct(appId, row.brand, row.id);
      if (product) {
        const call = httpsCallable(functions, "deleteProductMasterData");
        await call({ productDocId: product.docId, brand: row.brand, id: row.id });
      } else {
        await deleteDoc(doc(db, `/artifacts/${appId}/public/data/productMasterData/${row.masterDocId}`));
        const clear = httpsCallable(functions, "clearMasterDataCache");
        await clear({}).catch(() => {});
      }
      setStatus?.({ type: "success", message: `Картку ${row.brand} ${row.id} прибрано` });
      await load(debouncedSearch, page === 0 ? null : cursorStack[page]);
    } catch (error) {
      setStatus?.({ type: "error", message: error?.message || "Не вдалося видалити картку" });
    } finally {
      setBusyId("");
    }
  };

  const openDetail = async (row) => {
    setBusyId(row.masterDocId);
    try {
      const product = await findCatalogProduct(appId, row.brand, row.id);
      if (!product) {
        setStatus?.({ type: "error", message: "Опис зберігається на товарі каталогу, а цього товару вже немає" });
        return;
      }
      setDetailProduct({ ...product, name: drafts[row.masterDocId]?.correctName || row.correctName });
    } finally {
      setBusyId("");
    }
  };

  const goNext = () => {
    if (!hasMore || !cursor) return;
    const nextStack = cursorStack.slice(0, page + 1).concat(cursor);
    setCursorStack(nextStack);
    setPage(page + 1);
    load(debouncedSearch, cursor);
  };

  const goPrev = () => {
    if (page === 0) return;
    const prev = page - 1;
    setPage(prev);
    load(debouncedSearch, cursorStack[prev]);
  };

  const cell = "w-full min-w-[8rem] rounded border border-slate-200 px-2 py-1 text-xs";
  const nameCell = "w-full min-w-[12rem] max-w-[22rem] rounded border border-slate-200 px-2 py-1 text-xs resize-y whitespace-pre-wrap leading-snug";

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          className="w-full max-w-sm rounded-xl border border-slate-200 px-3 py-2 text-sm"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Бренд або артикул"
        />
        <span className="text-xs text-slate-500">
          {loading ? "Читаю…" : `${rows.length} на сторінці`}
          {debouncedSearch.trim() ? " · пошук до 50 карток" : ""}
        </span>
      </div>
      <p className="mb-3 text-xs text-slate-500">
        Лише картка: назва, категорії, фасування, допуски, в’язкість. Кількості й ціни тут немає. Бренд і артикул не змінюються.
      </p>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-2 py-2 font-semibold whitespace-nowrap">Бренд</th>
              <th className="px-2 py-2 font-semibold whitespace-nowrap">Артикул</th>
              <th className="px-2 py-2 font-semibold min-w-[12rem]">Назва</th>
              <th className="px-2 py-2 font-semibold min-w-[9rem]">Категорії</th>
              <th className="px-2 py-2 font-semibold w-14 text-center">Фас.</th>
              <th className="px-2 py-2 font-semibold min-w-[10rem]">Допуски</th>
              <th className="px-2 py-2 font-semibold min-w-[8rem]">В&apos;язкість</th>
              <th className="px-2 py-2 font-semibold" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => {
              const draft = drafts[row.masterDocId] || row;
              const locked = busyId === row.masterDocId;
              return (
                <tr key={row.masterDocId} className="align-top">
                  <td className="px-2 py-2 whitespace-nowrap text-slate-700">{row.brand}</td>
                  <td className="px-2 py-2 whitespace-nowrap font-mono text-slate-700">{row.id}</td>
                  <td className="px-2 py-2 min-w-[12rem] max-w-[22rem]">
                    <textarea
                      rows={2}
                      className={nameCell}
                      value={draft.correctName}
                      disabled={locked}
                      onChange={(event) => patchDraft(row.masterDocId, "correctName", event.target.value)}
                    />
                  </td>
                  <td className="px-2 py-2 min-w-[9rem] max-w-[11rem]">
                    {orphanCategories(draft.categories).length > 0 ? (
                      <div className="mb-1 flex flex-wrap gap-1">
                        {orphanCategories(draft.categories).map((name) => (
                          <button
                            key={name}
                            type="button"
                            title="Прибрати поза довідником"
                            disabled={locked}
                            className="rounded bg-orange-100 px-1 py-0.5 text-[10px] text-orange-900 disabled:opacity-40"
                            onClick={() => patchDraft(
                              row.masterDocId,
                              "categories",
                              dictionaryCategories(draft.categories)
                            )}
                          >
                            {name} ×
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <select
                      multiple
                      size={4}
                      className="w-full max-w-[11rem] rounded border border-slate-200 px-1 py-1 text-[11px] leading-tight"
                      value={dictionaryCategories(draft.categories)}
                      disabled={locked || dictionaryCategoryNames.length === 0}
                      title="Ctrl або Cmd + клік — кілька категорій"
                      onChange={(event) => {
                        const picked = Array.from(event.target.selectedOptions, (option) => option.value);
                        patchDraft(row.masterDocId, "categories", [...orphanCategories(draft.categories), ...picked]);
                      }}
                    >
                      {dictionaryCategoryNames.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2 w-14">
                    <input
                      className="w-12 max-w-[3rem] rounded border border-slate-200 px-1 py-1 text-xs text-center"
                      value={draft.pack}
                      disabled={locked}
                      onChange={(event) => patchDraft(row.masterDocId, "pack", event.target.value)}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input className={`${cell} min-w-[12rem]`} value={draft.toleranceTags} disabled={locked} onChange={(event) => patchDraft(row.masterDocId, "toleranceTags", event.target.value)} />
                  </td>
                  <td className="px-2 py-2">
                    <input className={cell} value={draft.viscosityTags} disabled={locked} onChange={(event) => patchDraft(row.masterDocId, "viscosityTags", event.target.value)} />
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        className="rounded-lg bg-indigo-600 px-2 py-1 text-white disabled:opacity-40"
                        disabled={locked || !dirty(row)}
                        onClick={() => saveRow(row)}
                      >
                        Зберегти
                      </button>
                      <button type="button" className="rounded-lg bg-slate-100 px-2 py-1 disabled:opacity-40" disabled={locked} onClick={() => openDetail(row)}>
                        Опис
                      </button>
                      <button type="button" className="rounded-lg bg-red-600 px-2 py-1 text-white disabled:opacity-40" disabled={locked} onClick={() => removeRow(row)}>
                        Видалити
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {!loading && rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-slate-500">Карток немає</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {debouncedSearch.trim() ? null : (
        <div className="mt-3 flex items-center gap-2">
          <button type="button" className="rounded-xl bg-slate-100 px-3 py-2 text-sm disabled:opacity-40" disabled={page === 0 || loading} onClick={goPrev}>
            Назад
          </button>
          <span className="text-xs text-slate-500">Сторінка {page + 1}</span>
          <button type="button" className="rounded-xl bg-slate-100 px-3 py-2 text-sm disabled:opacity-40" disabled={!hasMore || loading} onClick={goNext}>
            Далі
          </button>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Після зміни категорії, допуску, в’язкості чи фасування натисніть «Оновити індекс пошуку» на вкладці Бренди, інакше Підбір лишиться зі старими кнопками.
      </p>
      {detailProduct ? (
        <ProductMasterModal
          product={detailProduct}
          onClose={() => setDetailProduct(null)}
          onSaved={() => load(debouncedSearch, page === 0 ? null : cursorStack[page])}
          onStatus={setStatus}
        />
      ) : null}
    </div>
  );
}
