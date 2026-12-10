import React, { useCallback, useEffect, useRef, useState } from 'react';

const EDGE_LS_KEY = 'portalCatalogEdgeTopPx';
const HOLD_MS = 480;
const DRAG_COMMIT_PX = 10;

function clampTop(px, vh) {
  const half = 56;
  const hi = Math.max(half + 1, vh - half);
  return Math.min(Math.max(px, half), hi);
}

function initialTop() {
  if (typeof window === 'undefined') return 260;
  const vh = window.innerHeight;
  try {
    const raw = localStorage.getItem(EDGE_LS_KEY);
    if (raw != null) {
      const n = Number(raw);
      if (Number.isFinite(n)) return clampTop(n, vh);
    }
  } catch { /* недоступне сховище */ }
  return clampTop(vh * 0.58, vh);
}

/** Ручка на лівому краї: тап відкриває каталог, утримання ~0,5 с + перетягування змінює положення. */
export default function CatalogEdgeHandle({ onOpen, label = 'Каталог' }) {
  const [top, setTop] = useState(initialTop);
  const btnRef = useRef(null);
  const holdRef = useRef(null);
  const suppressClickRef = useRef(false);
  const touchLockRef = useRef(null);

  const unlockScroll = useCallback(() => {
    const fn = touchLockRef.current;
    if (!fn) return;
    window.removeEventListener('touchmove', fn, { passive: false, capture: true });
    touchLockRef.current = null;
  }, []);

  const lockScroll = useCallback(() => {
    if (touchLockRef.current) return;
    const fn = (ev) => ev.preventDefault();
    touchLockRef.current = fn;
    window.addEventListener('touchmove', fn, { passive: false, capture: true });
  }, []);

  useEffect(() => {
    const onResize = () => setTop((t) => clampTop(t, window.innerHeight));
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (holdRef.current?.timer != null) window.clearTimeout(holdRef.current.timer);
      holdRef.current = null;
      unlockScroll();
    };
  }, [unlockScroll]);

  const endGesture = useCallback((e) => {
    try {
      const st = holdRef.current;
      if (!st || e.pointerId !== st.pointerId) return;
      const finalTop = clampTop(st.startTop + (e.clientY - st.startY), window.innerHeight);
      if (st.timer != null) window.clearTimeout(st.timer);
      if (st.captured && btnRef.current) {
        try { btnRef.current.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      holdRef.current = null;
      if (st.dragActivated && st.didDrag) {
        suppressClickRef.current = true;
        setTop(finalTop);
        try { localStorage.setItem(EDGE_LS_KEY, String(finalTop)); } catch { /* ignore */ }
      } else if (st.dragActivated) {
        setTop(st.startTop);
      }
    } finally {
      unlockScroll();
    }
  }, [unlockScroll]);

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    suppressClickRef.current = false;
    const st = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startTop: top,
      dragActivated: false,
      didDrag: false,
      captured: false,
      timer: null,
    };
    st.timer = window.setTimeout(() => {
      const cur = holdRef.current;
      if (!cur || cur.pointerId !== st.pointerId) return;
      cur.dragActivated = true;
      lockScroll();
      try { navigator.vibrate?.(12); } catch { /* ignore */ }
      if (btnRef.current) {
        try {
          btnRef.current.setPointerCapture(cur.pointerId);
          cur.captured = true;
        } catch { /* ignore */ }
      }
    }, HOLD_MS);
    holdRef.current = st;
  };

  const onPointerMove = (e) => {
    const st = holdRef.current;
    if (!st || e.pointerId !== st.pointerId || !st.dragActivated) return;
    const dy = e.clientY - st.startY;
    if (Math.abs(dy) > DRAG_COMMIT_PX) st.didDrag = true;
    setTop(clampTop(st.startTop + dy, window.innerHeight));
  };

  const onLostCapture = (e) => {
    const st = holdRef.current;
    if (!st || e.pointerId !== st.pointerId) return;
    if (st.timer != null) {
      window.clearTimeout(st.timer);
      st.timer = null;
    }
  };

  const onClick = (e) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      e.preventDefault();
      return;
    }
    onOpen();
  };

  return (
    <button
      ref={btnRef}
      type="button"
      aria-label="Торкніться, щоб відкрити каталог. Утримуйте пів секунди і перетягніть, щоб змінити положення кнопки"
      className="fixed left-0 z-[35] flex min-h-[44px] min-w-[44px] -ml-1 cursor-pointer touch-none select-none flex-col items-center justify-center gap-2 rounded-r-2xl border border-white/30 bg-indigo-600 py-3 pl-[max(10px,calc(env(safe-area-inset-left,0px)+8px))] pr-3 text-white shadow-[4px_2px_20px_rgba(49,46,129,0.4)] active:bg-indigo-700 md:hidden"
      style={{ top, transform: 'translateY(-50%)', WebkitTapHighlightColor: 'transparent' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
      onLostPointerCapture={onLostCapture}
      onClick={onClick}
    >
      <span className="flex flex-col gap-0.5 opacity-85" aria-hidden>
        <span className="h-1 w-1 rounded-full bg-white" />
        <span className="h-1 w-1 rounded-full bg-white" />
        <span className="h-1 w-1 rounded-full bg-white" />
      </span>
      <span
        className="max-h-[9rem] text-center text-[11px] font-semibold uppercase leading-tight tracking-wide text-white/95"
        style={{ writingMode: 'vertical-rl', textOrientation: 'mixed' }}
      >
        {label}
      </span>
    </button>
  );
}
