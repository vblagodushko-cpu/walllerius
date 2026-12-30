import React, { useCallback, useEffect, useMemo, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../../firebase-config";
import useOverlayBack from "../../hooks/useOverlayBack.js";

const appId = import.meta.env.VITE_PROJECT_ID;
const LAST_MERGE_KEY = "adminLastBrandMergeLogId";

const btn = "px-3 py-2 rounded-xl text-sm";
const btnPrimary = `${btn} bg-indigo-600 hover:bg-indigo-700 text-white shadow disabled:opacity-50`;
const btnSecondary = `${btn} bg-slate-100 hover:bg-slate-200 disabled:opacity-50`;
const btnWarn = `${btn} bg-orange-600 hover:bg-orange-700 text-white disabled:opacity-50`;

const normKey = (v) => String(v ?? "").replace(/[\s\u00A0]+/g, " ").trim().toLowerCase();
const fuzzyKey = (v) => String(v ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const call = (name, data) => httpsCallable(functions, name)(data).then((r) => r.data);

function readLastMerge() {
  try { return localStorage.getItem(LAST_MERGE_KEY) || ""; } catch { return ""; }
}
function writeLastMerge(id) {
  try {
    if (id) localStorage.setItem(LAST_MERGE_KEY, id);
    else localStorage.removeItem(LAST_MERGE_KEY);
  } catch { /* приватний режим */ }
}

function Badge({ tone = "slate", children, title }) {
  const tones = {
    slate: "bg-slate-100 text-slate-700",
    amber: "bg-amber-100 text-amber-800",
    blue: "bg-blue-100 text-blue-800",
    green: "bg-emerald-100 text-emerald-800",
  };
  return <span title={title} className={`inline-block rounded-full px-2 py-0.5 text-xs ${tones[tone]}`}>{children}</span>;
}

function PreviewTable({ preview }) {
  return (
    <div className="space-y-3 text-sm">
      <table className="w-full text-left">
        <thead className="text-xs text-slate-500">
          <tr><th className="py-1">Бренд</th><th>Товарів</th><th>Переїде</th><th>Конфлікти</th></tr>
        </thead>
        <tbody>
          {preview.perBrand.map((row) => (
            <tr key={row.brand} className="border-t">
              <td className="py-1.5">{row.brand}</td>
              <td>{row.products}</td>
              <td className="text-emerald-700">{row.moved}</td>
              <td className={row.conflicts ? "text-red-700 font-medium" : ""}>{row.conflicts}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="text-slate-700 space-y-0.5">
        <li>Майстер-картки: переїде {preview.masterToMove}{preview.masterConflicts ? `, конфліктів ${preview.masterConflicts}` : ""}</li>
        <li>Правила цін клієнтів: змінено в {preview.pricingDocs} клієнтів (перенесено {preview.pricingMoved}, прибрано дублів {preview.pricingDropped})</li>
        <li>Бренд-папки: оновиться {preview.foldersTouched}</li>
        <li>Синоніми, що вказували на старі назви: {preview.synonymsRepointed}</li>
      </ul>
      {preview.productConflicts > 0 ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">
          <p className="font-medium">
            {preview.productConflicts} товарів мають такий самий артикул у канонічному бренді. Вони залишаться під старим брендом, їх треба перевірити вручну.
          </p>
          <p className="mt-1 text-xs">
            {preview.productConflictSample.map((c) => `${c.brand} · ${c.id}`).join("; ")}
            {preview.productConflicts > preview.productConflictSample.length ? " …" : ""}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function MergeModal({ selected, onClose, onDone, setStatus }) {
  useOverlayBack(true, () => onClose(false));
  const sorted = useMemo(
    () => [...selected].sort((a, b) => (b.productCount ?? 0) - (a.productCount ?? 0) || a.name.localeCompare(b.name)),
    [selected]
  );
  const [choice, setChoice] = useState(sorted[0]?.name || "");
  const [custom, setCustom] = useState("");
  const [useCustom, setUseCustom] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewFor, setPreviewFor] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const canonical = (useCustom ? custom : choice).replace(/\s{2,}/g, " ").trim();
  const olds = useMemo(() => {
    const all = new Set();
    selected.forEach((row) => {
      all.add(row.name);
      (row.variants || []).forEach((v) => all.add(v));
    });
    all.delete(canonical);
    return [...all];
  }, [selected, canonical]);

  const previewReady = preview && previewFor === `${canonical}|${olds.join("|")}`;

  const runPreview = async () => {
    setBusy(true);
    try {
      const data = await call("mergeBrands", { canonical, olds, dryRun: true });
      setPreview(data);
      setPreviewFor(`${canonical}|${olds.join("|")}`);
    } catch (e) {
      setStatus?.({ type: "error", message: e?.message || "Не вдалося порахувати зміни" });
    } finally {
      setBusy(false);
    }
  };

  const runMerge = async () => {
    setBusy(true);
    try {
      const data = await call("mergeBrands", { canonical, olds });
      writeLastMerge(data.logId);
      setResult(data);
    } catch (e) {
      setStatus?.({ type: "error", message: e?.message || "Помилка об'єднання" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b p-4">
          <h3 className="text-lg font-semibold">Об'єднати бренди</h3>
          <button className="rounded-lg px-2 text-xl text-slate-500 hover:bg-slate-100" onClick={() => onClose(Boolean(result))} aria-label="Закрити">×</button>
        </div>

        <div className="space-y-4 overflow-auto p-4">
          {result ? (
            <div className="space-y-3 text-sm">
              <div className="rounded-xl bg-emerald-50 p-3 text-emerald-900">
                Готово. Бренд «{result.canonical}»: переміщено {result.productsToMove} товарів
                {result.failedWrites ? `, помилок запису: ${result.failedWrites}` : ""}.
              </div>
              <PreviewTable preview={result} />
              <p className="text-slate-600">Оновіть індекс пошуку (розділ «Дані → Бренди», внизу), щоб підбір по параметрах побачив нові назви.</p>
            </div>
          ) : (
            <>
              <div>
                <p className="mb-2 text-sm text-slate-600">Яку назву залишити:</p>
                <div className="space-y-1">
                  {sorted.map((row) => (
                    <label key={row.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50">
                      <input
                        type="radio"
                        name="canonical"
                        checked={!useCustom && choice === row.name}
                        onChange={() => { setUseCustom(false); setChoice(row.name); }}
                      />
                      <span className="font-medium">{row.name}</span>
                      <span className="text-xs text-slate-500">{row.productCount ?? "—"} тов.</span>
                    </label>
                  ))}
                  <label className="flex items-center gap-2 rounded-lg px-2 py-1.5">
                    <input type="radio" name="canonical" checked={useCustom} onChange={() => setUseCustom(true)} />
                    <input
                      className="flex-1 rounded-lg border px-2 py-1 text-sm"
                      placeholder="Своя назва"
                      value={custom}
                      onFocus={() => setUseCustom(true)}
                      onChange={(e) => { setUseCustom(true); setCustom(e.target.value); }}
                    />
                  </label>
                </div>
              </div>

              <p className="text-sm text-slate-600">
                Старі назви, які стануть синонімами: {olds.length ? olds.join(", ") : "—"}
              </p>

              {previewReady ? <PreviewTable preview={preview} /> : (
                <p className="text-sm text-slate-500">Натисніть «Перевірити», щоб побачити, що саме зміниться. Перевірка нічого не пише.</p>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t p-4">
          {result ? (
            <button className={btnPrimary} onClick={() => onClose(true)}>Закрити</button>
          ) : (
            <>
              <button className={btnSecondary} onClick={() => onClose(false)} disabled={busy}>Скасувати</button>
              <button className={btnSecondary} onClick={runPreview} disabled={busy || !canonical || !olds.length}>
                {busy && !previewReady ? "Рахуємо…" : "Перевірити"}
              </button>
              <button className={btnWarn} onClick={runMerge} disabled={busy || !previewReady}>
                {busy && previewReady ? "Об'єднуємо…" : "Об'єднати"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function BrandManager({ setStatus }) {
  const [brands, setBrands] = useState([]);
  const [synonyms, setSynonyms] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [sortBy, setSortBy] = useState("name");
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [mergeOpen, setMergeOpen] = useState(false);
  const [showSynonyms, setShowSynonyms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastMergeId, setLastMergeId] = useState(readLastMerge);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [brandsSnap, synSnap] = await Promise.all([
        getDocs(collection(db, `/artifacts/${appId}/public/meta/brands`)),
        getDocs(collection(db, `/artifacts/${appId}/public/data/brandSynonyms`)),
      ]);
      setBrands(brandsSnap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          name: String(data.name || d.id),
          variants: Array.isArray(data.variants) ? data.variants : [],
          productCount: typeof data.productCount === "number" ? data.productCount : null,
        };
      }));
      setSynonyms(synSnap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((s) => s.old && s.canonical));
      setSelectedIds(new Set());
    } catch (e) {
      setStatus?.({ type: "error", message: e?.message || "Не вдалося завантажити бренди" });
    } finally {
      setLoading(false);
    }
  }, [setStatus]);

  useEffect(() => { load(); }, [load]);

  const synonymMap = useMemo(() => {
    const map = new Map();
    synonyms.forEach((s) => map.set(normKey(s.old), s.canonical));
    return map;
  }, [synonyms]);

  const duplicateGroups = useMemo(() => {
    const groups = new Map();
    brands.forEach((b) => {
      const key = fuzzyKey(b.name);
      if (!key) return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(b.id);
    });
    return groups;
  }, [brands]);

  const rows = useMemo(() => {
    const q = normKey(search);
    const list = brands
      .map((b) => {
        const group = duplicateGroups.get(fuzzyKey(b.name)) || [];
        const synonymOf = synonymMap.get(normKey(b.name));
        return {
          ...b,
          groupKey: fuzzyKey(b.name),
          groupSize: group.length,
          synonymOf: synonymOf && normKey(synonymOf) !== normKey(b.name) ? synonymOf : "",
        };
      })
      .filter((b) => {
        if (onlyDuplicates && b.groupSize < 2 && !b.synonymOf && b.variants.length < 2) return false;
        if (!q) return true;
        return normKey(b.name).includes(q) || b.variants.some((v) => normKey(v).includes(q));
      });
    list.sort((a, b) => {
      if (onlyDuplicates && a.groupKey !== b.groupKey) return a.groupKey.localeCompare(b.groupKey);
      if (sortBy === "count") return (b.productCount ?? -1) - (a.productCount ?? -1) || a.name.localeCompare(b.name, "uk");
      return a.name.localeCompare(b.name, "uk");
    });
    return list;
  }, [brands, duplicateGroups, synonymMap, search, onlyDuplicates, sortBy]);

  const suspiciousCount = useMemo(
    () => brands.filter((b) => (duplicateGroups.get(fuzzyKey(b.name)) || []).length > 1).length,
    [brands, duplicateGroups]
  );

  const selectedRows = useMemo(() => brands.filter((b) => selectedIds.has(b.id)), [brands, selectedIds]);

  const toggle = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectGroup = (row) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      (duplicateGroups.get(row.groupKey) || []).forEach((id) => next.add(id));
      return next;
    });
  };

  const pruneCache = async () => {
    if (!window.confirm("Прибрати з кешу брендів записи, які вже є синонімами інших брендів? Товари не змінюються.")) return;
    setBusy(true);
    try {
      const data = await call("pruneBrandSynonymsFromCache", {});
      setStatus?.({ type: "success", message: data.deleted ? `Прибрано з кешу: ${data.deleted}` : "У кеші немає зайвих синонімів" });
      await load();
    } catch (e) {
      setStatus?.({ type: "error", message: e?.message || "Помилка очищення кешу" });
    } finally {
      setBusy(false);
    }
  };

  const removeSynonym = async (syn) => {
    if (!window.confirm(`Видалити синонім «${syn.old}» → «${syn.canonical}»? Товари не змінюються.`)) return;
    setBusy(true);
    try {
      await call("removeBrandSynonyms", { olds: [syn.old] });
      setStatus?.({ type: "success", message: "Синонім видалено" });
      await load();
    } catch (e) {
      setStatus?.({ type: "error", message: e?.message || "Помилка видалення синоніма" });
    } finally {
      setBusy(false);
    }
  };

  const undoLast = async () => {
    if (!lastMergeId) return;
    if (!window.confirm("Скасувати останнє об'єднання брендів? Товари, майстер-картки, правила цін і синоніми повернуться як були.")) return;
    setBusy(true);
    try {
      const data = await call("undoBrandMerge", { logId: lastMergeId });
      writeLastMerge("");
      setLastMergeId("");
      setStatus?.({ type: "success", message: `Скасовано. Повернуто товарів і карток: ${data.restored}` });
      await load();
    } catch (e) {
      if (e?.code === "functions/failed-precondition" || e?.code === "functions/not-found") {
        writeLastMerge("");
        setLastMergeId("");
      }
      setStatus?.({ type: "error", message: e?.message || "Не вдалося скасувати" });
    } finally {
      setBusy(false);
    }
  };

  const groupedSynonyms = useMemo(() => {
    const map = new Map();
    synonyms.forEach((s) => {
      if (!map.has(s.canonical)) map.set(s.canonical, []);
      map.get(s.canonical).push(s);
    });
    return [...map.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]), "uk"));
  }, [synonyms]);

  return (
    <div className="mb-6 rounded-2xl bg-white p-5 shadow">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold">Об'єднання брендів</h3>
          <p className="text-xs text-slate-500">
            Список береться з кешу брендів. Підозрілі дублі: {suspiciousCount}. Кількість товарів оновлюється після «Перебудувати кеш брендів».
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {lastMergeId ? <button className={btnSecondary} onClick={undoLast} disabled={busy}>Скасувати останнє об'єднання</button> : null}
          <button className={btnSecondary} onClick={pruneCache} disabled={busy} title="Видаляє з кешу записи, що вже є синонімами. Читань товарів немає.">
            Прибрати синоніми з кешу
          </button>
          <button className={btnSecondary} onClick={load} disabled={loading || busy}>{loading ? "Завантаження…" : "Оновити"}</button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          className="w-full rounded-xl border px-3 py-2 text-sm sm:w-64"
          placeholder="Пошук бренду або варіанта"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyDuplicates} onChange={(e) => setOnlyDuplicates(e.target.checked)} />
          Лише можливі дублі й синоніми
        </label>
        <label className="inline-flex items-center gap-2 text-sm">
          Сортування
          <select className="rounded-lg border px-2 py-1" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="name">за назвою</option>
            <option value="count">за кількістю товарів</option>
          </select>
        </label>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-sm text-slate-600">Вибрано: {selectedRows.length}</span>
          {selectedRows.length ? <button className={btnSecondary} onClick={() => setSelectedIds(new Set())}>Зняти вибір</button> : null}
          <button className={btnPrimary} disabled={selectedRows.length < 1 || busy} onClick={() => setMergeOpen(true)}>
            Об'єднати вибрані
          </button>
        </div>
      </div>

      <div className="max-h-[28rem] overflow-auto rounded-xl border">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="w-10 px-3 py-2" />
              <th className="px-3 py-2">Бренд</th>
              <th className="px-3 py-2">Товарів</th>
              <th className="px-3 py-2">Позначки</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={`cursor-pointer border-t hover:bg-slate-50 ${selectedIds.has(row.id) ? "bg-indigo-50" : ""}`} onClick={() => toggle(row.id)}>
                <td className="px-3 py-2"><input type="checkbox" checked={selectedIds.has(row.id)} onChange={() => toggle(row.id)} onClick={(e) => e.stopPropagation()} /></td>
                <td className="px-3 py-2">
                  <span className="font-medium">{row.name}</span>
                  {row.variants.length > 1 ? <span className="ml-2 text-xs text-slate-500">варіанти: {row.variants.join(", ")}</span> : null}
                </td>
                <td className="px-3 py-2">{row.productCount ?? "—"}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {row.synonymOf ? <Badge tone="amber" title="У правилах цей бренд є синонімом">синонім → {row.synonymOf}</Badge> : null}
                    {row.groupSize > 1 ? (
                      <>
                        <Badge tone="blue" title="Схожа назва з іншими брендами">можливий дубль · {row.groupSize}</Badge>
                        <button className="text-xs text-indigo-700 hover:underline" onClick={(e) => { e.stopPropagation(); selectGroup(row); }}>вибрати схожі</button>
                      </>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {!rows.length ? (
              <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-500">{loading ? "Завантаження…" : "Брендів не знайдено. Якщо кеш порожній, перебудуйте його нижче."}</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="mt-4">
        <button className="text-sm text-indigo-700 hover:underline" onClick={() => setShowSynonyms((v) => !v)}>
          {showSynonyms ? "Сховати синоніми" : `Показати синоніми (${synonyms.length})`}
        </button>
        {showSynonyms ? (
          <div className="mt-2 max-h-72 overflow-auto rounded-xl border p-3 text-sm">
            {groupedSynonyms.length === 0 ? <p className="text-slate-500">Синонімів немає.</p> : groupedSynonyms.map(([canonical, list]) => (
              <div key={canonical} className="mb-2">
                <div className="font-medium">{canonical}</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {list.map((s) => (
                    <span key={s.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1">
                      {s.old}
                      <button className="text-slate-500 hover:text-red-600" disabled={busy} onClick={() => removeSynonym(s)} aria-label={`Видалити синонім ${s.old}`}>×</button>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {mergeOpen ? (
        <MergeModal
          selected={selectedRows}
          setStatus={setStatus}
          onClose={(changed) => {
            setMergeOpen(false);
            if (changed) {
              setLastMergeId(readLastMerge());
              load();
            }
          }}
        />
      ) : null}
    </div>
  );
}
