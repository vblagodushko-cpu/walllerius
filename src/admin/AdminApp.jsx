// src/admin/AdminApp.jsx
import React, { useEffect, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { auth, db, functions } from "../firebase-config";
import AdminLayout from "./components/AdminLayout.jsx";
import TopNav from "./components/TopNav.jsx";
import OrdersPage from "./pages/OrdersPage.jsx";
import ProductsPage from "./pages/ProductsPage.jsx";
import SuppliersPage from "./pages/SuppliersPage.jsx";
import ClientsPage from "./pages/ClientsPage.jsx";
import DataPage from "./pages/DataPage.jsx";
import ExportPage from "./pages/ExportPage.jsx";
import PurchasesPage from "./pages/PurchasesPage.jsx";
import OrdersExportPage from "./pages/OrdersExportPage.jsx";
import SecurityPage from "./pages/SecurityPage.jsx";
import AdminLogin from "./components/AdminLogin.jsx";
import { logger } from "../utils/logger.js";
import { recountOrderBadges } from "./utils/orderCounts.js";

function Placeholder({ title }) {
  return (
    <div className="bg-white rounded-2xl shadow p-6 text-gray-600">
      {title} — сторінка в розробці.
    </div>
  );
}

// ⚠️ Без setStatus тут!
const NAV = [
  { key: "orders",    label: "Замовлення",     page: <OrdersPage /> },
  { key: "products",  label: "Товари",         page: <ProductsPage /> },
  { key: "clients",   label: "Клієнти",        page: null }, // Обробляється окремо
  { key: "purchases", label: "ЗАКУПКИ",        page: null }, // Обробляється окремо
  { key: "suppliers", label: "Постачальники",  page: <Placeholder title="Постачальники" /> },
  { key: "export",    label: "Експорт",        page: <Placeholder title="Експорт" /> },
  { key: "data",      label: "Дані",           page: <DataPage /> },
  { key: "ordersExport", label: "Вигрузка замовлень", page: null }, // Обробляється окремо
  { key: "security",  label: "Безпека",        page: null }, // Обробляється окремо
];

export default function AdminApp() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [active, setActive] = useState("orders");
  const [clientsEntry, setClientsEntry] = useState({ tab: "receivables", nonce: 0 });
  const [orderCounts, setOrderCounts] = useState({ new: 0, partial: 0 });
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [notificationDismissed, setNotificationDismissed] = useState(false);

  // статус-банер
  const [status, setStatus] = useState(null);
  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(null), 3000);
    return () => clearTimeout(t);
  }, [status]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (!u) {
        setUser(null);
        setAuthChecked(true);
        return;
      }
      try {
        const syncResult = await httpsCallable(functions, "syncAdminClaim")();
        if (syncResult?.data?.admin === false) {
          await signOut(auth);
          setUser(null);
          return;
        }
        await u.getIdToken(true);
        setUser(u);
      } catch (error) {
        logger.warn("Admin claim check failed", error);
        await signOut(auth);
        setUser(null);
      } finally {
        setAuthChecked(true);
      }
    });
    return () => unsub();
  }, []);

  // Load and update order counts in real-time
  useEffect(() => {
    if (!user) return;
    
    const appId = import.meta.env.VITE_PROJECT_ID;
    if (!appId) {
      logger.error("VITE_PROJECT_ID environment variable is required");
      return;
    }
    const orderCountsRef = doc(db, `/artifacts/${appId}/public/meta/counters/orderCounts`);
    
    // Use onSnapshot for real-time updates
    const unsubscribe = onSnapshot(
      orderCountsRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setOrderCounts({
            new: Number(data.new) || 0,
            partial: Number(data.partial) || 0,
          });
        } else {
          // Якщо документ не існує, встановити 0
          setOrderCounts({ new: 0, partial: 0 });
        }
      },
      (error) => {
        logger.warn("Failed to load order counts", error);
        // При помилці також встановити 0
        setOrderCounts({ new: 0, partial: 0 });
      }
    );

    // Перерахунок з реальних замовлень: лічильник інколи роз’їжджається після «Замовлено у постачальника»
    recountOrderBadges()
      .then((next) => setOrderCounts(next))
      .catch((error) => logger.warn("Failed to recount order badges", error));
    
    return () => unsubscribe();
  }, [user]);
    
  // Load and update registration requests count in real-time
  useEffect(() => {
    if (!user) return;
    
    const appId = import.meta.env.VITE_PROJECT_ID;
    if (!appId) {
      logger.error("VITE_PROJECT_ID environment variable is required");
      return;
    }
    const requestsCountRef = doc(db, `/artifacts/${appId}/public/meta/counters/registrationRequestsCount`);
    
    const unsubscribe = onSnapshot(
      requestsCountRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const total = Number(data.total) || 0;
          setPendingRequestsCount(total);
          // Показуємо нотифікацію, якщо є нові заявки
          if (total > 0) {
            setNotificationDismissed(false);
          }
        } else {
          setPendingRequestsCount(0);
        }
      },
      (error) => {
        logger.warn("Failed to load registration requests count", error);
        setPendingRequestsCount(0);
      }
    );
    
    return () => unsubscribe();
  }, [user]);

  const rightArea = user ? (
    <div className="flex items-center gap-3">
      <span className="hidden sm:block text-sm text-gray-600">{user.email || "admin"}</span>
      <button
        className="px-3 py-2 rounded-xl text-sm bg-gray-100 hover:bg-gray-200"
        onClick={() => signOut(auth)}
      >
        Вийти
      </button>
    </div>
  ) : null;

  if (!authChecked) {
    return (
      <AdminLayout title="Project ROZA — Адмін" right={null}>
        <div className="min-h-[60vh] grid place-items-center text-gray-500">Перевірка доступу…</div>
      </AdminLayout>
    );
  }

  if (!user) {
    return (
      <AdminLayout title="Project ROZA — Адмін" right={null}>
        <AdminLogin />
      </AdminLayout>
    );
  }

  const current = NAV.find(n => n.key === active || n.label === active) || NAV[0];

  return (
    <AdminLayout title="Project ROZA — Адмін" right={rightArea}>
      <div className="mb-5">
        <TopNav
          items={NAV}
          value={active}
          onChange={(key) => {
            if (key === "clients") setClientsEntry((prev) => ({ tab: "receivables", nonce: prev.nonce + 1 }));
            setActive(key);
          }}
          orderCounts={orderCounts}
          pendingRequestsCount={pendingRequestsCount}
        />
      </div>

      {/* Нотифікація про нові заявки */}
      {pendingRequestsCount > 0 && !notificationDismissed && (
        <div className="fixed top-4 right-4 bg-yellow-100 border border-yellow-300 rounded-lg p-4 shadow-lg z-50 max-w-md">
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <p className="font-semibold text-yellow-800">Нові заявки!</p>
              <p className="text-sm text-yellow-700">
                {pendingRequestsCount === 1 
                  ? "Є 1 нова заявка на реєстрацію або відновлення пароля"
                  : `Є ${pendingRequestsCount} нових заявок на реєстрацію або відновлення пароля`}
              </p>
            </div>
            <button
              onClick={() => setNotificationDismissed(true)}
              className="text-yellow-600 hover:text-yellow-800 text-xl"
              aria-label="Закрити"
            >
              ×
            </button>
            <button
              onClick={() => {
                setClientsEntry((prev) => ({ tab: "requests", nonce: prev.nonce + 1 }));
                setActive("clients");
                setNotificationDismissed(true);
              }}
              className="px-3 py-1 rounded bg-yellow-600 hover:bg-yellow-700 text-white text-sm"
            >
              Перейти
            </button>
          </div>
        </div>
      )}

      {status && (
        <div
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] px-4 py-2 rounded-lg shadow-lg ${
            status.type === "error"
              ? "bg-red-100 text-red-800"
              : status.type === "success"
              ? "bg-green-100 text-green-800"
              : "bg-slate-100 text-slate-800"
          }`}
        >
          {status.message}
        </div>
      )}

      {/* Тут підміняємо сторінки, яким треба setStatus */}
      {current.key === "orders"
        ? (
          <OrdersPage
            setStatus={setStatus}
            onOrderCountsChange={(next) => {
              if (next) setOrderCounts(next);
              else {
                recountOrderBadges()
                  .then((counts) => setOrderCounts(counts))
                  .catch((error) => logger.warn("Failed to recount order badges", error));
              }
            }}
          />
        )
        : current.key === "purchases"
        ? <PurchasesPage setStatus={setStatus} />
        : current.key === "ordersExport"
        ? <OrdersExportPage setStatus={setStatus} />
        : current.key === "suppliers"
        ? <SuppliersPage setStatus={setStatus} />
        : current.key === "security"
        ? <SecurityPage setStatus={setStatus} />
        : current.key === "export"
        ? <ExportPage setStatus={setStatus} />
        : current.key === "clients"
        ? <ClientsPage key={clientsEntry.nonce} initialTab={clientsEntry.tab} setStatus={setStatus} />
        : current.page}
    </AdminLayout>
  );
}
