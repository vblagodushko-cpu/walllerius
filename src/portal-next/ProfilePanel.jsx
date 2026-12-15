import React, { useState } from 'react';
import ClientPriceDownload from '../components/ClientPriceDownload.jsx';

function Row({ label, value }) {
  return (
    <div className="py-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-stone-400">{label}</div>
      <div className="mt-0.5 break-words font-medium text-stone-900">{value || '—'}</div>
    </div>
  );
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => Array.from(part)[0]).join('');
  return (letters || '?').toUpperCase();
}

export default function ProfilePanel({ client, user, onChangePassword, changing, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (newPassword.length < 6) {
      setMsg({ type: 'error', text: 'Новий пароль має містити щонайменше 6 символів.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setMsg({ type: 'error', text: 'Паролі не співпадають.' });
      return;
    }
    try {
      await onChangePassword(currentPassword, newPassword, confirmPassword);
      setMsg({ type: 'success', text: 'Пароль змінено.' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setMsg({ type: 'error', text: err?.message || 'Не вдалося змінити пароль.' });
    }
  };

  const inputClass = 'mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-stone-900 outline-none focus:border-indigo-400';

  return (
    <div className="mx-auto max-w-5xl md:grid md:grid-cols-[18rem_minmax(0,1fr)] md:items-start md:gap-5">
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm md:sticky md:top-32 md:p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-lg font-semibold text-indigo-700" aria-hidden>
            {initials(client?.name)}
          </div>
          <div className="min-w-0">
            <h2 className="break-words text-lg font-semibold leading-snug text-stone-900">{client?.name || 'Профіль'}</h2>
            <p className="text-sm text-stone-500">Клієнт OLIMP</p>
          </div>
        </div>
        <div className="mt-4 divide-y divide-stone-100 border-t border-stone-100">
          <Row label="Телефон" value={client?.phone || user?.phoneNumber} />
          <Row label="Email" value={client?.email || user?.email} />
          <Row label="Адреса" value={client?.address} />
        </div>
        <p className="mt-1 border-t border-stone-100 pt-3 text-xs text-stone-400">
          Вхід у портал — номер телефону у форматі 050XXXXXXX і пароль.
        </p>
        <button type="button" className="mt-4 w-full rounded-xl border border-stone-200 px-4 py-2 text-sm text-stone-700 hover:bg-stone-50" onClick={onLogout}>Вийти</button>
      </section>

      <div className="mt-4 space-y-4 md:mt-0 md:space-y-5">
        <ClientPriceDownload fancy />

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm md:hidden">
          <h3 className="text-lg font-semibold text-stone-900">Посилання</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href="https://olimp-auto.biz/" target="_blank" rel="noopener noreferrer" className="rounded-xl border border-indigo-200 px-3 py-2 text-sm font-medium text-indigo-700">Сайт запчастин</a>
            <a href="https://www.fuchs.com/ua/uk/pidbir-olivi/" target="_blank" rel="noopener noreferrer" className="rounded-xl border border-indigo-200 px-3 py-2 text-sm font-medium text-indigo-700">Сайт підбору оливи</a>
            <a href="/portal.html?classic=1" className="rounded-xl border border-stone-200 px-3 py-2 text-sm text-stone-700">Класичний портал</a>
          </div>
        </section>

        <form onSubmit={submit} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm md:p-6">
          <h3 className="text-lg font-semibold text-stone-900">Змінити пароль</h3>
          <p className="mt-1 text-sm text-stone-500">Щонайменше 6 символів.</p>
          {msg ? (
            <div className={`mt-3 rounded-xl px-3 py-2 text-sm ${msg.type === 'success' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</div>
          ) : null}
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <label className="block text-sm text-stone-600">
              Поточний пароль
              <input type={show ? 'text' : 'password'} required autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={inputClass} />
            </label>
            <label className="block text-sm text-stone-600">
              Новий пароль
              <input type={show ? 'text' : 'password'} required minLength={6} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={inputClass} />
            </label>
            <label className="block text-sm text-stone-600">
              Підтвердити
              <input type={show ? 'text' : 'password'} required minLength={6} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={inputClass} />
            </label>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-sm text-stone-600">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
              Показати паролі
            </label>
            <button type="submit" disabled={changing} className="rounded-xl bg-indigo-700 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-50">
              {changing ? 'Зберігаємо…' : 'Змінити пароль'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
