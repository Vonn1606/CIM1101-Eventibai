"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/lib/use-auth";

const LAST_ACTIVITY_KEY = "eventify_last_activity";
const LAST_ACTIVITY_USER_KEY = "eventify_last_activity_user";
const LOGOUT_EVENT_KEY = "eventify_idle_logout";
const PUBLIC_AUTH_PATHS = ["/signin", "/signup", "/forgot-password", "/reset-password"];

function getIdleTimeoutMs(): number {
  const raw = Number(process.env.NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES ?? "30");
  const minutes = Number.isFinite(raw) && raw > 0 ? raw : 30;
  return minutes * 60 * 1000;
}

function getWarningWindowMs(timeoutMs: number): number {
  const twoMin = 2 * 60 * 1000;
  return timeoutMs > twoMin ? twoMin : Math.floor(timeoutMs / 2);
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export default function IdleLogout() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const isPublicAuthPage = PUBLIC_AUTH_PATHS.some((p) => pathname?.startsWith(p));
  const isActive = !loading && Boolean(user) && !isPublicAuthPage;

  const timeoutMs = getIdleTimeoutMs();
  const warningMs = getWarningWindowMs(timeoutMs);

  const [warningRemainingMs, setWarningRemainingMs] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(0);
  const lastThrottleRef = useRef<number>(0);
  const signingOutRef = useRef<boolean>(false);

  const performLogout = useCallback(
    async (broadcast = true) => {
      if (signingOutRef.current) return;
      signingOutRef.current = true;
      setWarningRemainingMs(null);

      try {
        if (typeof window !== "undefined") {
          window.localStorage.removeItem(LAST_ACTIVITY_KEY);
          window.localStorage.removeItem(LAST_ACTIVITY_USER_KEY);
          if (broadcast) {
            window.localStorage.setItem(LOGOUT_EVENT_KEY, String(Date.now()));
          }
        }
        const supabase = createClient();
        await supabase.auth.signOut();
      } catch {
        // Proceed with redirect even if signOut call fails
      } finally {
        router.replace("/signin?reason=idle");
        router.refresh();
      }
    },
    [router]
  );

  const userId = user?.id;

  const recordActivity = useCallback(
    (force = false) => {
      const now = Date.now();
      if (!force && now - lastThrottleRef.current < 1000) return;
      lastThrottleRef.current = now;
      lastActivityRef.current = now;
      setWarningRemainingMs(null);
      try {
        window.localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
        if (userId) {
          window.localStorage.setItem(LAST_ACTIVITY_USER_KEY, userId);
        }
      } catch {
        // Ignore storage quota errors
      }
    },
    [userId]
  );

  useEffect(() => {
    if (!loading && !user) {
      try {
        window.localStorage.removeItem(LAST_ACTIVITY_KEY);
        window.localStorage.removeItem(LAST_ACTIVITY_USER_KEY);
      } catch {
        // Ignore storage errors
      }
    }

    if (!isActive || !user) {
      signingOutRef.current = false;
      return;
    }

    const now = Date.now();
    lastActivityRef.current = now;
    try {
      const stored = Number(window.localStorage.getItem(LAST_ACTIVITY_KEY) ?? "0");
      const storedUserId = window.localStorage.getItem(LAST_ACTIVITY_USER_KEY);
      const lastSignInMs = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : 0;
      const isSameUser = !storedUserId || storedUserId === user.id;
      const predatesCurrentSignIn = Number.isFinite(lastSignInMs) && lastSignInMs > stored;

      if (Number.isFinite(stored) && stored > 0 && isSameUser && !predatesCurrentSignIn) {
        if (now - stored >= timeoutMs) {
          void performLogout(true);
          return;
        }
        lastActivityRef.current = stored;
      } else {
        window.localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
        window.localStorage.setItem(LAST_ACTIVITY_USER_KEY, user.id);
      }
    } catch {
      // Ignore storage errors
    }

    const handleActivity = () => recordActivity(false);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        const elapsed = Date.now() - lastActivityRef.current;
        if (elapsed >= timeoutMs) {
          void performLogout(true);
        } else {
          recordActivity(true);
        }
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === LAST_ACTIVITY_KEY && e.newValue) {
        const ts = Number(e.newValue);
        if (Number.isFinite(ts) && ts > lastActivityRef.current) {
          lastActivityRef.current = ts;
          setWarningRemainingMs(null);
        }
      } else if (e.key === LOGOUT_EVENT_KEY) {
        void performLogout(false);
      }
    };

    const events: Array<keyof WindowEventMap> = [
      "mousemove",
      "keydown",
      "click",
      "scroll",
      "touchstart",
    ];
    events.forEach((ev) => window.addEventListener(ev, handleActivity, { passive: true }));
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("storage", handleStorage);

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = timeoutMs - elapsed;

      if (remaining <= 0) {
        void performLogout(true);
      } else if (remaining <= warningMs) {
        setWarningRemainingMs(remaining);
      } else {
        setWarningRemainingMs((prev) => (prev !== null ? null : prev));
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, handleActivity));
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("storage", handleStorage);
      window.clearInterval(interval);
    };
  }, [isActive, loading, user, timeoutMs, warningMs, performLogout, recordActivity]);

  if (!isActive || warningRemainingMs === null) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="idle-logout-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl border border-neutral-200 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#8B263E]">
            Session Timeout Warning
          </span>
          <h2 id="idle-logout-title" className="text-lg font-bold text-neutral-900">
            You&apos;ll be signed out in {formatCountdown(warningRemainingMs)}
          </h2>
          <p className="text-xs text-neutral-600 leading-relaxed">
            You&apos;ve been inactive for a while. Would you like to stay signed in?
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => void performLogout(true)}
            className="px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 transition"
          >
            Sign out
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => recordActivity(true)}
            className="px-4 py-2 rounded-xl bg-[#8B263E] text-xs font-semibold text-white hover:opacity-95 transition"
          >
            Stay signed in
          </button>
        </div>
      </div>
    </div>
  );
}
