import { useEffect } from "react";
import { Lock, ShieldCheck, X } from "lucide-react";
import { LockScreen } from "./components/LockScreen";
import { useVaultStore } from "./store/useVaultStore";

export default function App() {
  const {
    isUnlocked,
    status,
    entries,
    trashEntries,
    toast,
    initStatus,
    lockVault,
    dismissToast,
  } = useVaultStore();

  useEffect(() => {
    void initStatus().catch(() => {
      // Running outside Tauri runtime (e.g. plain Vite browser preview) stays locked cleanly
    });
  }, [initStatus]);

  if (!isUnlocked) {
    return <LockScreen />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-vault-bg text-slate-100">
      <header className="flex items-center justify-between border-b border-vault-border bg-vault-surface px-5 py-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-emerald-400" />
          <div>
            <h1 className="text-sm font-semibold text-slate-50">ICTC Vault</h1>
            <p className="max-w-md truncate font-mono text-[11px] text-slate-400">
              {status?.vaultPath ?? "Phiên đã mở khóa"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void lockVault()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-vault-border bg-vault-elevated px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200"
        >
          <Lock className="h-3.5 w-3.5" />
          Khóa két sắt
        </button>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <div className="max-w-md rounded-2xl border border-vault-border bg-vault-surface p-6">
          <p className="text-sm font-medium text-emerald-400">
            Két sắt đã được mở khóa an toàn
          </p>
          <p className="mt-2 text-xs text-slate-400">
            Đang tải {entries.length} bản ghi hoạt động và {trashEntries.length}{" "}
            bản ghi trong thùng rác. Giao diện quản lý 3 cột sẽ được tích hợp ở
            Task 8.
          </p>
        </div>
      </main>

      {toast && (
        <div
          role="status"
          className="fixed right-5 bottom-5 flex items-center gap-3 rounded-xl border border-vault-border bg-vault-elevated px-4 py-2.5 text-xs text-slate-100 shadow-xl"
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Đóng thông báo"
            className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
