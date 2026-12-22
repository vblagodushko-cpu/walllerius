import React, { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase-config";

function formatWhen(ms) {
  if (!ms) return "ще не було";
  return new Date(ms).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" });
}

export default function PriceMailPanel({ setStatus }) {
  const [enabled, setEnabled] = useState(false);
  const [everyDays, setEveryDays] = useState("7");
  const [hour, setHour] = useState("8");
  const [lastRunAt, setLastRunAt] = useState(null);
  const [lastResult, setLastResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const call = httpsCallable(functions, "getPriceMailSettings");
    const { data } = await call({});
    setEnabled(data?.enabled === true);
    setEveryDays(String(data?.everyDays || 7));
    setHour(String(data?.hour ?? 8));
    setLastRunAt(data?.lastRunAt || null);
    setLastResult(data?.lastResult || null);
  };

  useEffect(() => {
    load().catch((error) => {
      setStatus?.({ type: "error", message: error?.message || "Не вдалося прочитати розсилку" });
    });
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      const call = httpsCallable(functions, "savePriceMailSettings");
      await call({
        enabled,
        everyDays: Number(everyDays),
        hour: Number(hour),
      });
      setStatus?.({ type: "success", message: "Розсилку збережено." });
      await load();
    } catch (error) {
      setStatus?.({ type: "error", message: error?.message || "Не вдалося зберегти розсилку" });
    } finally {
      setBusy(false);
    }
  };

  const sendNow = async () => {
    setBusy(true);
    try {
      const call = httpsCallable(functions, "sendPriceMailNow", { timeout: 540000 });
      const { data } = await call({});
      setStatus?.({
        type: data?.failed ? "warning" : "success",
        message: `Надіслано: ${data?.sent || 0}. Без email: ${data?.skipped || 0}. Помилок: ${data?.failed || 0}.`,
      });
      await load();
    } catch (error) {
      setStatus?.({ type: "error", message: error?.message || "Не вдалося надіслати прайси" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-4 rounded-2xl bg-white p-3 shadow sm:p-4">
      <h3 className="mb-2 text-base font-semibold">Розсилка прайсів</h3>
      <p className="mb-3 text-sm text-slate-600">
        Лист іде лише клієнтам, у яких у картці увімкнено «Надсилати прайс» і вказано email. Кожен отримує свій Excel.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Увімкнено
        </label>
        <label className="text-sm">
          Період, днів
          <input
            className="mt-1 block w-24 rounded border p-2"
            inputMode="numeric"
            value={everyDays}
            onChange={(e) => setEveryDays(e.target.value)}
          />
        </label>
        <label className="text-sm">
          Година
          <input
            className="mt-1 block w-20 rounded border p-2"
            inputMode="numeric"
            value={hour}
            onChange={(e) => setHour(e.target.value)}
          />
        </label>
        <button type="button" className="rounded bg-indigo-600 px-3 py-2 text-sm text-white disabled:opacity-50" onClick={save} disabled={busy}>
          Зберегти
        </button>
        <button type="button" className="rounded bg-slate-100 px-3 py-2 text-sm disabled:opacity-50" onClick={sendNow} disabled={busy}>
          {busy ? "Зачекайте…" : "Надіслати зараз"}
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Остання відправка: {formatWhen(lastRunAt)}
        {lastResult ? ` · надіслано ${lastResult.sent || 0}, без email ${lastResult.skipped || 0}, помилок ${lastResult.failed || 0}` : ""}
      </p>
    </div>
  );
}
