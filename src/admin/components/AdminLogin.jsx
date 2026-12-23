import React, { useEffect, useState } from "react";
import {
  GoogleAuthProvider,
  getRedirectResult,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { auth, functions } from "../../firebase-config";

async function ensureAdminAccess(user) {
  const syncResult = await httpsCallable(functions, "syncAdminClaim")();
  if (syncResult?.data?.admin === false) {
    await signOut(auth);
    const error = new Error("Ваш email не в списку адмінів");
    error.code = "admin/not-allowed";
    throw error;
  }
  await user.getIdToken(true);
}

function googleErrorMessage(error) {
  if (error?.code === "admin/not-allowed") return error.message;
  if (error?.code === "auth/popup-closed-by-user" || error?.code === "auth/cancelled-popup-request") {
    return "Вхід через Google скасовано";
  }
  if (error?.code === "auth/account-exists-with-different-credential") {
    return "Цей email уже має парольний вхід. Увійдіть паролем або зверніться до адміністратора.";
  }
  return "Не вдалося увійти через Google";
}

// requireAdmin=false: для сторінки бухгалтера (/buh) — права перевіряє сама сторінка за claim.
export default function AdminLogin({ title = "Вхід до адмін-панелі", requireAdmin = true }) {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!requireAdmin) return undefined;
    let cancelled = false;
    getRedirectResult(auth)
      .then(async (result) => {
        if (!result?.user || cancelled) return;
        setBusy(true);
        try {
          await ensureAdminAccess(result.user);
        } catch (error) {
          if (!cancelled) setErr(googleErrorMessage(error));
          if (error?.code !== "admin/not-allowed") await signOut(auth);
        } finally {
          if (!cancelled) setBusy(false);
        }
      })
      .catch((error) => {
        if (!cancelled) setErr(googleErrorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [requireAdmin]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const userCredential = await signInWithEmailAndPassword(auth, email, pass);
      const user = userCredential.user;

      if (!requireAdmin) {
        await user.getIdToken(true);
        return;
      }

      try {
        await ensureAdminAccess(user);
      } catch (syncErr) {
        if (syncErr?.code === "admin/not-allowed") {
          setErr(syncErr.message);
          return;
        }
        console.error("syncAdminClaim error:", syncErr);
        setErr("Помилка перевірки прав адміністратора");
        await signOut(auth);
      }
    } catch (e2) {
      setErr(e2?.message || "Помилка входу");
    } finally {
      setBusy(false);
    }
  };

  const signInGoogle = async () => {
    setBusy(true);
    setErr("");
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try {
      const credential = await signInWithPopup(auth, provider);
      await ensureAdminAccess(credential.user);
    } catch (error) {
      if (error?.code === "auth/popup-blocked" || error?.code === "auth/operation-not-supported-in-this-environment") {
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectError) {
          setErr(googleErrorMessage(redirectError));
        }
      } else {
        setErr(googleErrorMessage(error));
        if (error?.code !== "admin/not-allowed" && auth.currentUser) await signOut(auth);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[60vh] grid place-items-center">
      <form onSubmit={submit} className="bg-white p-6 rounded-2xl shadow w-full max-w-md space-y-4">
        <div className="text-xl font-semibold text-center">{title}</div>
        {requireAdmin && (
          <>
            <button
              type="button"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60"
              onClick={signInGoogle}
              disabled={busy}
            >
              Увійти через Google
            </button>
            <div className="text-center text-xs text-slate-500">або email і пароль</div>
          </>
        )}
        <div>
          <label className="block text-sm text-slate-600">Email</label>
          <input
            type="email"
            className="mt-1 w-full p-2 border rounded"
            value={email}
            onChange={e=>setEmail(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="block text-sm text-slate-600">Пароль</label>
          <input
            type="password"
            className="mt-1 w-full p-2 border rounded"
            value={pass}
            onChange={e=>setPass(e.target.value)}
            required
          />
        </div>
        {err && <div className="text-sm text-red-600">{err}</div>}
        <button className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white w-full" disabled={busy}>
          {busy ? "Вхід…" : "Увійти"}
        </button>
      </form>
    </div>
  );
}
