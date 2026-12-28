import type { ComponentType } from "react";
import {
  AlertTriangle,
  Building2,
  Code2,
  Cpu,
  FileLock2,
  HeartPulse,
  Layers,
  Lock,
  ScrollText,
  Settings,
  ShieldCheck,
  Star,
  Trash2,
} from "lucide-react";
import {
  extractVaultFilename,
  isExpiringOrExpired,
} from "../lib/entryHelpers";
import { useVaultStore } from "../store/useVaultStore";
import type { NavFilter } from "../types/vault";

interface SidebarProps {
  onOpenSettings: () => void;
}

interface NavItemConfig {
  id: NavFilter;
  label: string;
  icon: ComponentType<{ className?: string }>;
  count?: number;
  countTone?: "default" | "warn";
}

export function Sidebar({ onOpenSettings }: SidebarProps) {
  const {
    status,
    entries,
    trashEntries,
    activeFilter,
    setFilter,
    lockVault,
  } = useVaultStore();

  const guardActive = status?.screenCaptureGuard ?? true;
  const vaultName = extractVaultFilename(status?.vaultPath ?? null);

  let favoriteCount = 0;
  let expiringCount = 0;
  let govCount = 0;
  let pinCount = 0;
  let apiCount = 0;
  let noteCount = 0;

  for (const entry of entries) {
    if (entry.payload.favorite) favoriteCount++;
    if (isExpiringOrExpired(entry.payload.expiresAt)) expiringCount++;
    switch (entry.category) {
      case "gov_account":
        govCount++;
        break;
      case "pin_token":
        pinCount++;
        break;
      case "api_key":
        apiCount++;
        break;
      case "secure_note":
        noteCount++;
        break;
    }
  }

  const quickFilters: NavItemConfig[] = [
    { id: "all", label: "Tất cả", icon: Layers, count: entries.length },
    { id: "favorite", label: "Yêu thích", icon: Star, count: favoriteCount },
    {
      id: "expiring",
      label: "Sắp hết hạn",
      icon: AlertTriangle,
      count: expiringCount,
      countTone: expiringCount > 0 ? "warn" : "default",
    },
  ];

  const categoryFilters: NavItemConfig[] = [
    {
      id: "gov_account",
      label: "Tài khoản công vụ",
      icon: Building2,
      count: govCount,
    },
    {
      id: "pin_token",
      label: "Mã PIN & Chứng thư số",
      icon: Cpu,
      count: pinCount,
    },
    {
      id: "api_key",
      label: "Khóa API & Secret",
      icon: Code2,
      count: apiCount,
    },
    {
      id: "secure_note",
      label: "Ghi chú mật",
      icon: FileLock2,
      count: noteCount,
    },
  ];

  const adminFilters: NavItemConfig[] = [
    { id: "health", label: "Sức khỏe mật khẩu", icon: HeartPulse },
    { id: "audit", label: "Nhật ký bảo mật", icon: ScrollText },
    {
      id: "trash",
      label: "Thùng rác",
      icon: Trash2,
      count: trashEntries.length,
    },
  ];

  const renderNavItem = (item: NavItemConfig) => {
    const Icon = item.icon;
    const isActive = activeFilter === item.id;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setFilter(item.id)}
        aria-current={isActive ? "page" : undefined}
        className={`group flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
          isActive
            ? "bg-emerald-500/12 text-emerald-300 ring-1 ring-emerald-500/30"
            : "text-slate-300 hover:bg-vault-elevated/80 hover:text-slate-100"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon
            className={`h-4 w-4 shrink-0 ${
              isActive
                ? "text-emerald-400"
                : "text-slate-400 group-hover:text-slate-200"
            }`}
          />
          <span className="truncate">{item.label}</span>
        </span>
        {typeof item.count === "number" && (
          <span
            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
              item.countTone === "warn"
                ? "bg-amber-500/20 text-amber-300"
                : isActive
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "bg-slate-800 text-slate-400"
            }`}
          >
            {item.count}
          </span>
        )}
      </button>
    );
  };

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-vault-border bg-vault-surface select-none">
      <div className="border-b border-vault-border px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold tracking-tight text-slate-50">
              ICTC Vault
            </h1>
            <p
              title={status?.vaultPath ?? undefined}
              className="truncate font-mono text-[11px] text-slate-400"
            >
              {vaultName}
            </p>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2 rounded-lg border border-vault-border/80 bg-vault-bg/70 px-2.5 py-1.5 text-[11px]">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              guardActive ? "bg-emerald-400" : "bg-amber-400"
            }`}
          />
          <span className="truncate text-slate-300">
            Chống chụp màn hình:{" "}
            <strong
              className={guardActive ? "text-emerald-300" : "text-amber-300"}
            >
              {guardActive ? "Đang bật" : "Đang tắt"}
            </strong>
          </span>
        </div>
      </div>

      <nav
        aria-label="Điều hướng két sắt"
        className="flex-1 space-y-5 overflow-y-auto px-3 py-3.5"
      >
        <div className="space-y-0.5">{quickFilters.map(renderNavItem)}</div>

        <div>
          <p className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
            Danh mục ICTC
          </p>
          <div className="space-y-0.5">
            {categoryFilters.map(renderNavItem)}
          </div>
        </div>

        <div>
          <p className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
            Công cụ &amp; Quản trị
          </p>
          <div className="space-y-0.5">{adminFilters.map(renderNavItem)}</div>
        </div>
      </nav>

      <div className="space-y-1.5 border-t border-vault-border p-3">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-xs font-medium text-slate-300 transition hover:border-vault-border hover:bg-vault-elevated hover:text-slate-100"
        >
          <Settings className="h-4 w-4 text-slate-400" />
          <span>Cài đặt</span>
        </button>

        <button
          type="button"
          onClick={() => void lockVault()}
          className="flex w-full items-center justify-between gap-2 rounded-lg border border-vault-border bg-vault-elevated/80 px-2.5 py-2 text-xs font-medium text-slate-200 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200"
        >
          <span className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-rose-400" />
            <span>Khóa két</span>
          </span>
          <kbd className="rounded border border-slate-700 bg-vault-bg px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
            Ctrl+L
          </kbd>
        </button>
      </div>
    </aside>
  );
}
