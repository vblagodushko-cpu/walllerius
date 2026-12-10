import React, { useState } from "react";
import { downloadClientPriceList } from "../utils/downloadClientPrice.js";
import { dismissPriceNews, PriceNewsMark, usePriceNewsPending } from "./PortalNewsNotice.jsx";

export default function ClientPriceDownload({ fancy = false }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const priceNews = usePriceNewsPending();

  const onClick = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const data = await downloadClientPriceList();
      const rate = Number(data.rate);
      const rateText = Number.isFinite(rate) ? rate.toFixed(2) : "—";
      setMsg({
        type: "success",
        text: `Файл збережено: ${data.count || 0} позицій, курс ${rateText} грн/€.`,
      });
      dismissPriceNews();
    } catch (error) {
      setMsg({ type: "error", text: error?.message || "Не вдалося завантажити прайс." });
    } finally {
      setBusy(false);
    }
  };

  const message = msg ? (
    <div className={`mt-3 rounded-xl px-3 py-2 text-sm ${msg.type === "success" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>
      {msg.text}
    </div>
  ) : null;

  if (fancy) {
    return (
      <section className={`rounded-2xl border bg-white p-5 shadow-sm md:p-6 ${priceNews ? "border-amber-300 ring-2 ring-amber-200" : "border-stone-200"}`}>
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700" aria-hidden>
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
              <path d="M14 3v5h5M9 13l4 4M13 13l-4 4" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-semibold text-stone-900">Прайс</h3>
              <PriceNewsMark />
            </div>
            <p className="mt-1 text-sm text-stone-500">
              Excel із вашою ціною: бренд, код, назва, залишок складу. Колонку «Заказ» заповнюєте самі — сума порахується у файлі.
            </p>
          </div>
          <button
            type="button"
            onClick={onClick}
            disabled={busy}
            className="shrink-0 rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-50"
          >
            {busy ? "Готуємо файл…" : "Завантажити прайс"}
          </button>
        </div>
        {message}
      </section>
    );
  }

  return (
    <section className={`rounded-2xl border bg-white p-5 shadow-sm ${priceNews ? "border-amber-300 ring-2 ring-amber-200" : "border-stone-200"}`}>
      <div className="flex items-center gap-2">
        <h3 className="text-lg font-semibold text-stone-900">Прайс</h3>
        <PriceNewsMark />
      </div>
      <p className="mt-1 text-sm text-stone-500">
        Excel із вашою ціною: бренд, код, назва, залишок складу. Колонку «Заказ» заповнюєте самі — сума порахується у файлі.
      </p>
      {msg ? (
        <div className={`mt-3 rounded-xl px-3 py-2 text-sm ${msg.type === "success" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>
          {msg.text}
        </div>
      ) : null}
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        className="mt-4 rounded-xl bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-50"
      >
        {busy ? "Готуємо файл…" : "Завантажити прайс"}
      </button>
    </section>
  );
}
