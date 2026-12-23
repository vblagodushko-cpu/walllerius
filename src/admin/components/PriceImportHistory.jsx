import React, { useCallback, useEffect, useState } from "react";
import { collection, getDocs, limit, orderBy, query, startAfter } from "firebase/firestore";
import { db } from "../../firebase-config";

const appId = import.meta.env.VITE_PROJECT_ID;
const PAGE = 50;

const SOURCE_LABEL = {
  file: "Файл",
  url: "Посилання",
  email: "Пошта",
};

function kyivTime(value) {
  const ms = value?.seconds ? value.seconds * 1000 : value ? Date.parse(value) : 0;
  if (!ms) return "—";
  return new Date(ms).toLocaleString("uk-UA", {
    timeZone: "Europe/Kyiv",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function PriceImportHistory() {
  const [source, setSource] = useState("");
  const [rows, setRows] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (after) => {
    setLoading(true);
    setError("");
    try {
      const parts = [
        orderBy("at", "desc"),
        limit(PAGE),
      ];
      if (after) parts.push(startAfter(after));
      const snap = await getDocs(query(
        collection(db, `/artifacts/${appId}/private/data/priceImports`),
        ...parts
      ));
      const next = snap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
      setRows((prev) => (after ? [...prev, ...next] : next));
      setCursor(snap.docs[snap.docs.length - 1] || null);
      setHasMore(snap.docs.length === PAGE);
    } catch (e) {
      setError(e?.message || "Не вдалося прочитати історію прайсів");
      if (!after) setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(null);
  }, [load]);

  const visible = source ? rows.filter((row) => row.source === source) : rows;

  return (
    <div className="bg-white rounded-2xl shadow p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h3 className="text-lg font-semibold">Історія прайсів</h3>
        <button
          type="button"
          className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm"
          onClick={() => load(null)}
          disabled={loading}
        >
          {loading ? "Читаю…" : "Оновити"}
        </button>
      </div>
      <div className="flex flex-wrap gap-2 mb-4">
        {[
          ["", "Усі"],
          ["file", "Файл"],
          ["url", "Посилання"],
          ["email", "Пошта"],
        ].map(([key, label]) => (
          <button
            key={key || "all"}
            type="button"
            onClick={() => setSource(key)}
            className={`px-3 py-2 rounded-xl text-sm ${source === key ? "bg-indigo-600 text-white" : "bg-slate-100 hover:bg-slate-200"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b text-left text-slate-500">
              <th className="p-2">Час</th>
              <th className="p-2">Постачальник</th>
              <th className="p-2">Спосіб</th>
              <th className="p-2 text-right">Завантажено</th>
              <th className="p-2 text-right">Не розпізнано</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id} className="border-b">
                <td className="p-2 whitespace-nowrap">{kyivTime(row.at)}</td>
                <td className="p-2">{row.supplierName || row.supplierId || "—"}</td>
                <td className="p-2">{SOURCE_LABEL[row.source] || row.source || "—"}</td>
                <td className="p-2 text-right">{row.status === "failed" ? "—" : Number(row.loaded || 0)}</td>
                <td className="p-2 text-right">
                  {row.status === "failed" ? (row.error || "помилка") : Number(row.unrecognized || 0)}
                </td>
              </tr>
            ))}
            {!loading && visible.length === 0 ? (
              <tr>
                <td className="p-4 text-center text-slate-500" colSpan={5}>
                  {hasMore ? "У завантажених записах цього способу немає. Покажіть ще." : "Записів ще немає"}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {hasMore ? (
        <div className="mt-4 text-center">
          <button
            type="button"
            className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm"
            onClick={() => load(cursor)}
            disabled={loading || !cursor}
          >
            Показати ще
          </button>
        </div>
      ) : null}
    </div>
  );
}
