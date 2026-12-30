import React, { useCallback, useEffect, useMemo, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase-config";
import ClientPricingModal from "../components/ClientPricingModal.jsx";
import RegistrationRequestsTab from "../components/RegistrationRequestsTab.jsx";
import Tabs from "../components/Tabs.jsx";
import { useClientSearch } from "../hooks/useClientSearch.js";
import SettlementsPage from "../../SettlementsPage.jsx";
import useOverlayBack from "../../hooks/useOverlayBack.js";
import {
  NO_DIRECTION,
  directionOptions,
  hasAmounts,
  listReceivableRows,
  receivableSortValue,
  rowMatchesDirection,
  sumCredit,
  sumOwed,
} from "../utils/receivablesDirection.js";

const appId = import.meta.env.VITE_PROJECT_ID || "embryo-project";
const PAGE = 50;
const CLIENTS_PATH = `/artifacts/${appId}/public/data/clients`;

/** Модалка редагування клієнта */
function EditClientModal({ client, onClose, onSaved }) {
  useOverlayBack(true, onClose);
  const [name, setName] = useState(client?.name || "");
  const [phone, setPhone] = useState(client?.phone || "");
  const [email, setEmail] = useState(client?.email || "");
  const [address, setAddress] = useState(client?.address || "");
  const [priceType, setPriceType] = useState(client?.priceType || "роздріб");
  const [priceMail, setPriceMail] = useState(client?.priceMail === true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const priceTypes = ["роздріб", "ціна 1", "ціна 2", "ціна 3", "ціна опт"];

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const updateClient = httpsCallable(functions, "updateClient");
      await updateClient({
        clientId: client.id,
        name: name.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        address: address.trim() || undefined,
        priceType: priceType || undefined,
        priceMail,
      });
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e?.message || "Помилка збереження");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 grid place-items-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b p-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">Редагувати клієнта: {client.id}</h3>
          <button onClick={onClose} className="text-2xl text-slate-500" aria-label="close">×</button>
        </div>
        <div className="p-6">
          <div className="space-y-4">
            {error && (
              <div className="p-3 bg-red-100 text-red-700 rounded-lg text-sm">{error}</div>
            )}
            
            <div>
              <label className="block text-sm font-medium mb-1">Назва клієнта</label>
              <input
                type="text"
                className="w-full p-2 border rounded-lg"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Назва клієнта"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Телефон</label>
              <input
                type="text"
                name="edit-client-phone"
                autoComplete="one-time-code"
                inputMode="numeric"
                className="w-full p-2 border rounded-lg"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0XXXXXXXXX"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Email</label>
              <input
                type="text"
                name="client-mail-field"
                autoComplete="one-time-code"
                inputMode="email"
                className="w-full p-2 border rounded-lg"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Адреса</label>
              <textarea
                name="edit-client-address"
                autoComplete="one-time-code"
                className="w-full p-2 border rounded-lg"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Адреса доставки"
                rows={3}
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Категорія цін</label>
              <select
                className="w-full p-2 border rounded-lg"
                value={priceType}
                onChange={(e) => setPriceType(e.target.value)}
              >
                {priceTypes.map((pt) => (
                  <option key={pt} value={pt}>{pt}</option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={priceMail} onChange={(e) => setPriceMail(e.target.checked)} />
              Надсилати прайс на email
            </label>

            <div className="flex gap-2 justify-end pt-4">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-gray-100 hover:bg-gray-200"
              >
                Скасувати
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
              >
                {saving ? "Збереження..." : "Зберегти"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Модалка встановлення пароля з генерацією тексту для копіювання */
function SetPasswordModal({ client, onClose }) {
  useOverlayBack(true, onClose);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  // Текст для копіювання
  const messageText = `🔑 Ваш доступ до порталу Olimp Auto (масла та технічні рідини)

🌐 Сайт: oil.olimp-auto.biz
👤 Логін: ${client?.phone || ""}
🔐 Пароль: ${password}

Пароль за бажанням змінюється в меню Профіль.
З питань звертайтесь за телефоном: +380503727044 Валерій`;

  const handleSave = async () => {
    setError(null);
    
    if (!password || password.length < 4) {
      setError("Пароль має бути не менше 4 символів");
      return;
    }
    
    setSaving(true);
    try {
      const call = httpsCallable(functions, "setClientPassword");
      await call({ clientId: client.id, password });
      setSaved(true);
    } catch (e) {
      console.error(e);
      setError(e?.message || "Не вдалося оновити пароль");
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error("Failed to copy", e);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 grid place-items-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b p-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">
            Пароль: {client?.name || client?.id}
          </h3>
          <button onClick={onClose} className="text-2xl text-slate-500 hover:text-slate-700" aria-label="close">×</button>
        </div>
        
        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-100 text-red-700 rounded-lg text-sm">{error}</div>
          )}
          
          {!saved ? (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Новий пароль</label>
                <input
                  type="text"
                  className="w-full p-2 border rounded-lg font-mono"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Введіть пароль"
                  autoFocus
                />
              </div>
              
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !password}
                className="w-full px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
              >
                {saving ? "Збереження..." : "Зберегти пароль"}
              </button>
            </div>
          ) : (
            <div className="p-3 bg-green-100 text-green-700 rounded-lg text-sm">
              ✓ Пароль успішно встановлено
            </div>
          )}
          
          {/* Блок з текстом для копіювання - показуємо якщо є пароль */}
          {password && (
            <div className="border-t pt-4 mt-4">
              <div className="text-sm font-medium mb-2 text-slate-600">
                📋 Текст для клієнта:
              </div>
              <div className="bg-slate-50 border rounded-lg p-3 text-sm whitespace-pre-wrap font-mono">
                {messageText}
              </div>
              <button
                onClick={handleCopy}
                className={`mt-3 w-full px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors ${
                  copied 
                    ? "bg-green-100 text-green-700 border border-green-300" 
                    : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                }`}
              >
                {copied ? (
                  <>✓ Скопійовано!</>
                ) : (
                  <>📋 Копіювати текст</>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Модалка створення нового клієнта */
function CreateClientModal({ onClose, onSaved, setStatus }) {
  useOverlayBack(true, onClose);
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [priceType, setPriceType] = useState("роздріб");
  const [priceMail, setPriceMail] = useState(false);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const priceTypes = ["роздріб", "ціна 1", "ціна 2", "ціна 3", "ціна опт"];

  const validate = () => {
    if (!id.trim()) return "ID обов'язковий";
    if (!/^[a-zA-Z0-9]+$/.test(id.trim())) return "ID може містити лише латиницю та цифри";
    if (!name.trim()) return "Назва обов'язкова";
    if (!phone.trim()) return "Телефон обов'язковий";
    if (!/^0\d{9}$/.test(phone.trim())) return "Телефон має бути у форматі 0XXXXXXXXX (10 цифр)";
    if (!address.trim()) return "Адреса обов'язкова";
    if (password && password.length < 6) return "Пароль має бути не менше 6 символів";
    return null;
  };

  const save = async () => {
    const validationError = validate();
    if (validationError) { setError(validationError); return; }

    setSaving(true);
    setError(null);
    try {
      const createClient = httpsCallable(functions, "createClient");
      await createClient({
        id: id.trim(),
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        address: address.trim(),
        priceType,
        priceMail,
        password: password.trim() || undefined,
      });
      setStatus?.({ type: "success", message: `Клієнт ${name.trim()} (${id.trim()}) створений.` });
      onSaved?.();
    } catch (e) {
      setError(e?.message || "Помилка створення клієнта");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 grid place-items-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b p-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">Новий клієнт</h3>
          <button onClick={onClose} className="text-2xl text-slate-500 hover:text-slate-700" aria-label="close">×</button>
        </div>
        <div className="p-6">
          <div className="space-y-4">
            {error && (
              <div className="p-3 bg-red-100 text-red-700 rounded-lg text-sm">{error}</div>
            )}

            <div>
              <label className="block text-sm font-medium mb-1">
                ID <span className="text-red-500">*</span>
                <span className="text-gray-400 font-normal ml-1">(код в UkrSklad, лише латиниця та цифри)</span>
              </label>
              <input
                type="text"
                name="ukrsklad-client-code"
                autoComplete="one-time-code"
                className="w-full p-2 border rounded-lg"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="напр. 12345"
                autoFocus
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">
                Назва клієнта <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                name="client-org-title"
                autoComplete="one-time-code"
                className="w-full p-2 border rounded-lg"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Назва організації або ФОП"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">
                Телефон <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                name="new-client-phone"
                autoComplete="one-time-code"
                inputMode="numeric"
                className="w-full p-2 border rounded-lg"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0XXXXXXXXX"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">
                Адреса <span className="text-red-500">*</span>
              </label>
              <textarea
                name="new-client-address"
                autoComplete="one-time-code"
                className="w-full p-2 border rounded-lg"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Адреса доставки"
                rows={3}
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">
                Категорія цін <span className="text-red-500">*</span>
              </label>
              <select
                className="w-full p-2 border rounded-lg"
                value={priceType}
                onChange={(e) => setPriceType(e.target.value)}
              >
                {priceTypes.map((pt) => (
                  <option key={pt} value={pt}>{pt}</option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={priceMail} onChange={(e) => setPriceMail(e.target.checked)} />
              Надсилати прайс на email
            </label>

            <div>
              <label className="block text-sm font-medium mb-1">Email</label>
              <input
                type="text"
                name="client-mail-field"
                autoComplete="one-time-code"
                inputMode="email"
                className="w-full p-2 border rounded-lg"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">
                Пароль для входу
                <span className="text-gray-400 font-normal ml-1">(опційно, мін. 6 символів)</span>
              </label>
              <input
                type="text"
                name="client-portal-secret"
                autoComplete="one-time-code"
                className="w-full p-2 border rounded-lg font-mono"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Залиште порожнім, щоб не встановлювати"
              />
            </div>

            <div className="flex gap-2 justify-end pt-4 border-t">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-gray-100 hover:bg-gray-200"
              >
                Скасувати
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
              >
                {saving ? "Збереження..." : "Створити клієнта"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function money(value) {
  return Number(value || 0).toLocaleString("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function BalanceCell({ owed, credit, showCredit }) {
  if (owed) return money(owed);
  if (showCredit && credit) {
    return (
      <span className="text-emerald-700">
        {money(credit)}
        <span className="ml-1 text-xs">переплата</span>
      </span>
    );
  }
  return "—";
}

const RECEIVABLES_CACHE_KEY = "adminReceivablesCache:v2";

function kyivDay(ms) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function kyivTime(ms) {
  return new Date(ms).toLocaleTimeString("uk-UA", {
    timeZone: "Europe/Kyiv",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function readReceivablesCache() {
  try {
    const data = JSON.parse(localStorage.getItem(RECEIVABLES_CACHE_KEY) || "null");
    if (!data || !Array.isArray(data.rows) || typeof data.fetchedAt !== "number") return null;
    return data;
  } catch {
    return null;
  }
}

function todayReceivablesCache() {
  const cached = readReceivablesCache();
  if (!cached || kyivDay(cached.fetchedAt) !== kyivDay(Date.now())) return null;
  return cached;
}

function writeReceivablesCache(payload) {
  try {
    localStorage.setItem(RECEIVABLES_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // браузер може відхилити запис; таблиця все одно покаже свіжі дані
  }
}

function ReceivablesTab() {
  const [cache, setCache] = useState(todayReceivablesCache);
  const [loading, setLoading] = useState(!cache);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState("");
  const [includeCredit, setIncludeCredit] = useState(false);
  const [opened, setOpened] = useState(null);
  useOverlayBack(Boolean(opened), () => setOpened(null));
  const [sortKey, setSortKey] = useState("UAH");
  const [sortDir, setSortDir] = useState("desc");
  const clientSearch = useClientSearch({ debounceMs: 300, maxResults: null, autoLoad: true });
  const cachedRows = cache?.rows || [];
  const totals = cache?.totals || {};
  const knownClientIds = useMemo(() => {
    if (!clientSearch.allClientsCache) return null;
    return new Set(clientSearch.allClientsCache.map((client) => String(client.id)));
  }, [clientSearch.allClientsCache]);
  const rows = knownClientIds
    ? cachedRows.filter((row) => knownClientIds.has(String(row.clientId)))
    : cachedRows;
  const addressById = useMemo(() => {
    const map = new Map();
    (clientSearch.allClientsCache || []).forEach((client) => {
      map.set(String(client.id), String(client.address || "").trim());
    });
    return map;
  }, [clientSearch.allClientsCache]);
  const withDirection = (row) => ({
    ...row,
    address: addressById.get(String(row.clientId)) || "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const call = httpsCallable(functions, "listClientReceivables");
      const { data } = await call({});
      const next = {
        fetchedAt: Date.now(),
        rows: Array.isArray(data?.rows) ? data.rows : [],
        totals: data?.totals || {},
      };
      writeReceivablesCache(next);
      setCache(next);
    } catch (e) {
      setError(e?.message || "Не вдалося прочитати борги");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!cache) load();
  }, [cache, load]);

  const balanceById = new Map(rows.map((row) => [row.clientId, row]));
  const q = query.trim().toLowerCase();
  const digits = query.replace(/\D/g, "");
  const listed = listReceivableRows(rows, includeCredit).map(withDirection);
  const foundClients = q
    ? (clientSearch.allClientsCache || []).filter((client) => (
      String(client.id || "").toLowerCase().includes(q)
      || String(client.name || "").toLowerCase().includes(q)
      || (digits.length > 0 && String(client.phone || "").includes(digits))
    )).map((client) => {
      const balance = balanceById.get(client.id);
      return {
        clientId: client.id,
        name: client.name || "",
        phone: client.phone || "",
        address: String(client.address || "").trim(),
        owed: balance?.owed || {},
        credit: balance?.credit || {},
        updatedAt: balance?.updatedAt || null,
      };
    })
    : [];
  const directions = clientSearch.allClientsCache
    ? directionOptions(listed)
    : { directions: [], hasEmpty: false };
  const visible = (q ? foundClients : listed).filter((row) => rowMatchesDirection(row, direction));
  const shownTotals = direction || knownClientIds
    ? sumOwed((direction ? visible : rows).filter((row) => hasAmounts(row.owed)))
    : totals;
  const shownCredit = direction || includeCredit
    ? sumCredit(direction ? visible : rows)
    : {};
  const sorted = [...visible].sort((a, b) => {
    const diff = receivableSortValue(b, sortKey, includeCredit) - receivableSortValue(a, sortKey, includeCredit);
    const signed = sortDir === "desc" ? diff : -diff;
    if (signed) return signed;
    return String(a.name || a.clientId).localeCompare(String(b.name || b.clientId), "uk");
  });
  const sortMark = (key) => (sortKey === key ? (sortDir === "desc" ? " ↓" : " ↑") : "");
  const toggleSort = (key) => {
    if (sortKey === key) setSortDir((dir) => (dir === "desc" ? "asc" : "desc"));
    else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow p-3 sm:p-4">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-semibold">Дебіторка</h2>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <select
            className="w-full rounded border p-2 sm:min-w-[180px]"
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
            aria-label="Напрям доставки"
            disabled={!clientSearch.allClientsCache}
          >
            <option value="">Усі напрями</option>
            {directions.directions.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
            {directions.hasEmpty ? <option value={NO_DIRECTION}>Без напряму</option> : null}
          </select>
          <input
            className="w-full rounded border p-2 sm:min-w-[280px]"
            placeholder="Знайти клієнта: назва, телефон або код"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      <label className="mb-3 flex w-fit items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={includeCredit}
          onChange={(e) => setIncludeCredit(e.target.checked)}
        />
        Показувати переплати
      </label>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="rounded-xl bg-red-50 px-4 py-2 text-sm text-red-900">
          Борг UAH <b>{money(shownTotals.UAH)}</b>
        </div>
        <div className="rounded-xl bg-red-50 px-4 py-2 text-sm text-red-900">
          Борг EUR <b>{money(shownTotals.EUR)}</b>
        </div>
        {includeCredit ? (
          <>
            <div className="rounded-xl bg-emerald-50 px-4 py-2 text-sm text-emerald-900">
              Переплата UAH <b>{money(shownCredit.UAH)}</b>
            </div>
            <div className="rounded-xl bg-emerald-50 px-4 py-2 text-sm text-emerald-900">
              Переплата EUR <b>{money(shownCredit.EUR)}</b>
            </div>
          </>
        ) : null}
        <button type="button" className="rounded-xl bg-slate-100 px-3 py-2 text-sm" onClick={load} disabled={loading}>
          {loading ? "Читаю…" : "Оновити"}
        </button>
        {cache?.fetchedAt ? (
          <span className="self-center text-xs text-slate-500">знімок о {kyivTime(cache.fetchedAt)}</span>
        ) : null}
      </div>
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr>
              <th className="p-2">Клієнт</th>
              <th className="p-2 text-right">
                <button type="button" className="font-medium" onClick={() => toggleSort("UAH")}>{includeCredit ? "Борг / переплата UAH" : "Борг UAH"}{sortMark("UAH")}</button>
              </th>
              <th className="p-2 text-right">
                <button type="button" className="font-medium" onClick={() => toggleSort("EUR")}>{includeCredit ? "Борг / переплата EUR" : "Борг EUR"}{sortMark("EUR")}</button>
              </th>
              <th className="p-2">Оновлено</th>
              <th className="p-2">Телефон</th>
              <th className="p-2">Напрям</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr
                key={row.clientId}
                className="cursor-pointer border-t hover:bg-slate-50"
                onClick={() => setOpened(row)}
              >
                <td className="p-2">
                  <div className="font-medium">{row.name || row.clientId}</div>
                  <div className="text-xs text-slate-500">{row.clientId}</div>
                </td>
                <td className="p-2 text-right">
                  <BalanceCell owed={row.owed?.UAH} credit={row.credit?.UAH} showCredit={includeCredit} />
                </td>
                <td className="p-2 text-right">
                  <BalanceCell owed={row.owed?.EUR} credit={row.credit?.EUR} showCredit={includeCredit} />
                </td>
                <td className="p-2 whitespace-nowrap text-xs text-slate-500">
                  {row.updatedAt ? new Date(row.updatedAt).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" }) : "—"}
                </td>
                <td className="p-2 whitespace-nowrap">{row.phone || "—"}</td>
                <td className="p-2 whitespace-nowrap">{row.address || "—"}</td>
              </tr>
            ))}
            {!loading && visible.length === 0 ? (
              <tr><td className="p-3 text-center text-gray-500" colSpan={6}>{q ? (clientSearch.loading ? "Шукаю клієнтів…" : "Клієнта не знайдено") : (direction ? (includeCredit ? "У цьому напрямі боргів і переплат немає" : "У цьому напрямі боржників немає") : (includeCredit ? "Боргів і переплат немає" : "Боржників немає"))}</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {opened ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <div className="max-h-[92vh] w-full max-w-5xl overflow-auto rounded-2xl bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-lg font-semibold">{opened.name || opened.clientId}</h3>
              <button type="button" className="rounded-lg bg-slate-100 px-3 py-1 text-sm" onClick={() => setOpened(null)}>Закрити</button>
            </div>
            <SettlementsPage
              balances={{
                UAH: opened.owed?.UAH ? -opened.owed.UAH : opened.credit?.UAH || 0,
                EUR: opened.owed?.EUR ? -opened.owed.EUR : opened.credit?.EUR || 0,
              }}
              client={{ name: opened.name || opened.clientId }}
              user={{ uid: opened.clientId }}
              initialCurrency={opened.owed?.UAH || opened.credit?.UAH ? "UAH" : "EUR"}
              showPresets
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Admin › ClientsPage
 * - колонки: Код (id), Назва (name), Телефон (phone), Категорія цін, Дії (Пароль)
 * - «розумний пошук»: за кодом, телефоном або назвою. Натиснути Enter.
 * - пагінація: локальна (після фільтрації)
 */
export default function ClientsPage({ initialTab = "receivables", setStatus }) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [creatingClient, setCreatingClient] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [pricingClient, setPricingClient] = useState(null);
  const [passwordClient, setPasswordClient] = useState(null);
  const [displayCount, setDisplayCount] = useState(PAGE);

  // Використовуємо спільний хук для пошуку клієнтів
  const {
    searchQuery: search,
    setSearchQuery: setSearch,
    appliedQuery: applied,
    filteredClients: filteredItems,
    loading,
    invalidateCache,
    applySearch,
  } = useClientSearch({
    debounceMs: 0, // Без debounce, застосування по Enter
    maxResults: null, // Без обмеження
    autoLoad: true,
  });

  const onKeyDown = (e) => {
    if (e.key === "Enter") {
      applySearch();
    }
  };

  const tabsItems = [
    { key: "receivables", label: "Дебіторка" },
    { key: "clients", label: "Клієнти" },
    { key: "requests", label: "Заявки" }
  ];

  if (activeTab === "receivables") {
    return (
      <div>
        <div className="mb-4">
          <Tabs items={tabsItems} value={activeTab} onChange={setActiveTab} />
        </div>
        <ReceivablesTab />
      </div>
    );
  }

  if (activeTab === "requests") {
    return (
      <div>
        <div className="mb-4">
          <Tabs items={tabsItems} value={activeTab} onChange={setActiveTab} />
        </div>
        <RegistrationRequestsTab setStatus={setStatus} />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4">
        <Tabs items={tabsItems} value={activeTab} onChange={setActiveTab} />
      </div>
      <div className="bg-white rounded-2xl shadow p-3 sm:p-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-3 gap-2">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold">Клієнти</h2>
            <button
              className="px-3 py-1 rounded bg-indigo-600 text-white hover:bg-indigo-700 text-sm"
              onClick={() => setCreatingClient(true)}
            >
              + Новий клієнт
            </button>
          </div>
          <input
            className="p-2 border rounded w-full sm:min-w-[320px]"
            placeholder="Пошук: код, телефон або назва — Enter"
            value={search}
            onChange={(e)=>setSearch(e.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>

      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="text-left text-gray-500 bg-gray-50">
            <tr>
              <th className="p-2">Код клієнта</th>
              <th className="p-2">Назва клієнта</th>
              <th className="p-2">Телефон</th>
              <th className="p-2">Категорія цін</th>
              <th className="p-2">Прайс</th>
              <th className="p-2">Дії</th>
            </tr>
          </thead>
          <tbody>
            {filteredItems.slice(0, displayCount).map((c) => (
              <tr key={c.id} className="border-t">
                <td className="p-2 whitespace-nowrap">{c.id}</td>
                <td className="p-2">{c.name || "—"}</td>
                <td className="p-2 whitespace-nowrap">{c.phone || "—"}</td>
                <td className="p-2 whitespace-nowrap">
                  {c.priceType || c.priceCategory || c.tier || "—"}
                </td>
                <td className="p-2 whitespace-nowrap">{c.priceMail === true ? "так" : "—"}</td>
                <td className="p-2">
                  <div className="flex gap-2">
                    <button
                      className="px-3 py-1 rounded bg-indigo-100 hover:bg-indigo-200 text-indigo-700"
                      onClick={() => setEditingClient(c)}
                    >
                      Редагувати
                    </button>
                    <button
                      className="px-3 py-1 rounded bg-green-100 hover:bg-green-200 text-green-700"
                      onClick={() => setPricingClient(c)}
                    >
                      Цінова політика
                    </button>
                    <button
                      className="px-3 py-1 rounded bg-slate-100 hover:bg-slate-200"
                      onClick={() => setPasswordClient(c)}
                    >
                      Пароль
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filteredItems.length === 0 && (
              <tr>
                <td className="p-2 text-center text-gray-500" colSpan={6}>
                  {loading ? "Завантаження…" : "Немає даних"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Пагінація та статистика */}
      <div className="flex items-center justify-between mt-3">
        <div className="text-sm text-gray-500">
          {applied ? `Знайдено: ${filteredItems.length}` : `Всього: ${filteredItems.length}`} клієнтів
          {displayCount < filteredItems.length && ` (показано ${displayCount})`}
        </div>
        {displayCount < filteredItems.length && (
          <button
            onClick={() => setDisplayCount(prev => prev + PAGE)}
            className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-sm"
          >
            Показати ще {PAGE}
          </button>
        )}
      </div>

      {creatingClient && (
        <CreateClientModal
          onClose={() => setCreatingClient(false)}
          onSaved={() => { setCreatingClient(false); invalidateCache(); }}
          setStatus={setStatus}
        />
      )}

      {editingClient && (
        <EditClientModal
          client={editingClient}
          onClose={() => setEditingClient(null)}
          onSaved={() => {
            setEditingClient(null);
            invalidateCache(); // Скинути кеш клієнтів та перезавантажити
          }}
        />
      )}

      {pricingClient && (
        <ClientPricingModal
          client={pricingClient}
          onClose={() => setPricingClient(null)}
        />
      )}

      {passwordClient && (
        <SetPasswordModal
          client={passwordClient}
          onClose={() => setPasswordClient(null)}
        />
      )}
      </div>
    </div>
  );
}
