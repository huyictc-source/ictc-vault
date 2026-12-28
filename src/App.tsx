import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  HeartPulse,
  Info,
  ScrollText,
  X,
  AlertCircle,
} from "lucide-react";
import { EntryDetail } from "./components/EntryDetail";
import { EntryFormModal } from "./components/EntryFormModal";
import { EntryList } from "./components/EntryList";
import { LockScreen } from "./components/LockScreen";
import { Sidebar } from "./components/Sidebar";
import { useVaultStore, type VaultToast } from "./store/useVaultStore";
import type { EntryCategory, NavFilter, VaultEntry } from "./types/vault";

function resolveDefaultCategory(filter: NavFilter): EntryCategory {
  if (
    filter === "gov_account" ||
    filter === "pin_token" ||
    filter === "api_key" ||
    filter === "secure_note"
  ) {
    return filter;
  }
  return "gov_account";
}

function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: VaultToast;
  onDismiss: () => void;
}) {
  const [remaining, setRemaining] = useState<number | null>(
    toast.countdownSecs ?? null
  );

  useEffect(() => {
    if (typeof toast.countdownSecs === "number" && toast.countdownSecs > 0) {
      let secondsLeft = toast.countdownSecs;
      setRemaining(secondsLeft);
      const interval = window.setInterval(() => {
        secondsLeft -= 1;
        if (secondsLeft <= 0) {
          window.clearInterval(interval);
          setRemaining(0);
          onDismiss();
        } else {
          setRemaining(secondsLeft);
        }
      }, 1000);
      return () => window.clearInterval(interval);
    }

    setRemaining(null);
    const timeout = window.setTimeout(onDismiss, 4000);
    return () => window.clearTimeout(timeout);
  }, [toast.id, toast.countdownSecs, onDismiss]);

  const displayMessage =
    typeof toast.countdownSecs === "number" && remaining !== null
      ? toast.message.replace(/\d+s\b/, `${remaining}s`)
      : toast.message;

  const progressPercent =
    typeof toast.countdownSecs === "number" &&
    toast.countdownSecs > 0 &&
    remaining !== null
      ? Math.max(0, Math.min(100, (remaining / toast.countdownSecs) * 100))
      : null;

  const toneBorder =
    toast.tone === "error"
      ? "border-rose-500/40"
      : toast.tone === "success"
        ? "border-emerald-500/40"
        : "border-sky-500/40";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed right-5 bottom-5 z-50 w-80 overflow-hidden rounded-xl border bg-vault-elevated/95 shadow-2xl shadow-black/50 backdrop-blur ${toneBorder}`}
    >
      <div className="flex items-start gap-2.5 px-3.5 py-3 text-xs text-slate-100">
        {typeof toast.countdownSecs === "number" ? (
          <ClipboardCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
        ) : toast.tone === "error" ? (
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
        ) : toast.tone === "success" ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
        ) : (
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
        )}
        <span className="min-w-0 flex-1 leading-relaxed">{displayMessage}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Đóng thông báo"
          className="rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {progressPercent !== null && (
        <div className="h-1 w-full bg-slate-800">
          <div
            className="h-full bg-emerald-400 transition-all duration-1000 ease-linear"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      )}
    </div>
  );
}

export default function App() {
  const {
    isUnlocked,
    entries,
    trashEntries,
    selectedEntryId,
    activeFilter,
    autoLockMinutes,
    toast,
    initStatus,
    lockVault,
    setFilter,
    showToast,
    dismissToast,
  } = useVaultStore();

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<VaultEntry | null>(null);

  useEffect(() => {
    void initStatus().catch(() => {
      // Running outside Tauri runtime (e.g. plain Vite browser preview) stays locked cleanly
    });
  }, [initStatus]);

  // Close modal immediately if vault gets locked
  useEffect(() => {
    if (!isUnlocked) {
      setModalOpen(false);
      setEditingEntry(null);
    }
  }, [isUnlocked]);

  // Global keyboard shortcuts: Ctrl+K (search), Ctrl+L (lock vault)
  useEffect(() => {
    if (!isUnlocked) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();

      if (key === "k") {
        e.preventDefault();
        if (activeFilter === "health" || activeFilter === "audit") {
          setFilter("all");
          window.requestAnimationFrame(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
          });
        } else {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }
      } else if (key === "l") {
        e.preventDefault();
        setModalOpen(false);
        setEditingEntry(null);
        void lockVault();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isUnlocked, activeFilter, setFilter, lockVault]);

  // Auto-Lock idle timer based on user activity
  useEffect(() => {
    if (!isUnlocked || autoLockMinutes <= 0) return;

    const timeoutMs = autoLockMinutes * 60_000;
    let timerId = window.setTimeout(() => {
      void lockVault();
    }, timeoutMs);

    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        void lockVault();
      }, timeoutMs);
    };

    const events: Array<keyof WindowEventMap> = [
      "mousemove",
      "keydown",
      "mousedown",
      "scroll",
      "touchstart",
    ];

    for (const evt of events) {
      window.addEventListener(evt, resetTimer, { passive: true });
    }

    return () => {
      window.clearTimeout(timerId);
      for (const evt of events) {
        window.removeEventListener(evt, resetTimer);
      }
    };
  }, [isUnlocked, autoLockMinutes, lockVault]);

  const selectedEntry = useMemo(() => {
    if (!selectedEntryId) return null;
    const pool = activeFilter === "trash" ? trashEntries : entries;
    return (
      pool.find((e) => e.id === selectedEntryId) ??
      entries.find((e) => e.id === selectedEntryId) ??
      trashEntries.find((e) => e.id === selectedEntryId) ??
      null
    );
  }, [selectedEntryId, activeFilter, entries, trashEntries]);

  const openCreateModal = () => {
    setEditingEntry(null);
    setModalOpen(true);
  };

  const openEditModal = (entry: VaultEntry) => {
    setEditingEntry(entry);
    setModalOpen(true);
  };

  const handleOpenSettings = () => {
    showToast(
      "Màn hình Cài đặt, Sao lưu & Nhập CSV sẽ được hoàn thiện ở Task 9.",
      "info"
    );
  };

  if (!isUnlocked) {
    return <LockScreen />;
  }

  const isToolView = activeFilter === "health" || activeFilter === "audit";

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-vault-bg text-slate-100">
      <Sidebar onOpenSettings={handleOpenSettings} />

      {isToolView ? (
        <main className="flex flex-1 flex-col items-center justify-center bg-vault-bg px-6 text-center">
          <div className="max-w-md rounded-2xl border border-vault-border bg-vault-surface/80 p-7">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
              {activeFilter === "health" ? (
                <HeartPulse className="h-5 w-5" />
              ) : (
                <ScrollText className="h-5 w-5" />
              )}
            </div>
            <h2 className="text-base font-semibold text-slate-100">
              {activeFilter === "health"
                ? "Sức khỏe mật khẩu"
                : "Nhật ký bảo mật"}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Phân hệ{" "}
              {activeFilter === "health"
                ? "đánh giá độ mạnh, phát hiện tái sử dụng mật khẩu và cảnh báo hết hạn"
                : "tra cứu nhật ký truy cập và thao tác bảo mật két sắt"}{" "}
              sẽ được hoàn thiện ở Task 9.
            </p>
          </div>
        </main>
      ) : (
        <>
          <EntryList
            searchInputRef={searchInputRef}
            onCreateNew={openCreateModal}
          />
          <EntryDetail
            key={selectedEntry?.id ?? "empty"}
            entry={selectedEntry}
            onEdit={openEditModal}
            onCreateNew={openCreateModal}
          />
        </>
      )}

      <EntryFormModal
        isOpen={modalOpen}
        initialEntry={editingEntry}
        defaultCategory={resolveDefaultCategory(activeFilter)}
        onClose={() => {
          setModalOpen(false);
          setEditingEntry(null);
        }}
      />

      {toast && <ToastBanner toast={toast} onDismiss={dismissToast} />}
    </div>
  );
}
