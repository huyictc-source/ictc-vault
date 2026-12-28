import { useMemo, useState, type RefObject } from "react";
import {
  ArrowUpDown,
  Building2,
  Code2,
  Cpu,
  FileLock2,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  CATEGORY_META,
  getEntrySubtitle,
  getExpiryInfo,
  isExpiringOrExpired,
} from "../lib/entryHelpers";
import { matchesEntryQuery } from "../lib/vietnameseSearch";
import { useVaultStore } from "../store/useVaultStore";
import type { EntryCategory, NavFilter, VaultEntry } from "../types/vault";

type SortMode = "updated" | "title" | "expiry";

interface EntryListProps {
  searchInputRef: RefObject<HTMLInputElement | null>;
  onCreateNew: () => void;
}

const FILTER_TITLES: Record<NavFilter, string> = {
  all: "Tất cả bản ghi",
  favorite: "Yêu thích",
  expiring: "Sắp hết hạn",
  gov_account: "Tài khoản công vụ",
  pin_token: "Mã PIN & Chứng thư số",
  api_key: "Khóa API & Secret",
  secure_note: "Ghi chú mật",
  health: "Sức khỏe mật khẩu",
  audit: "Nhật ký bảo mật",
  trash: "Thùng rác",
};

function CategoryIcon({
  category,
  className,
}: {
  category: EntryCategory;
  className?: string;
}) {
  switch (category) {
    case "gov_account":
      return <Building2 className={className} />;
    case "pin_token":
      return <Cpu className={className} />;
    case "api_key":
      return <Code2 className={className} />;
    case "secure_note":
      return <FileLock2 className={className} />;
  }
}

function compareEntries(a: VaultEntry, b: VaultEntry, mode: SortMode): number {
  if (mode === "title") {
    return a.payload.title.localeCompare(b.payload.title, "vi");
  }

  if (mode === "expiry") {
    const aExp = getExpiryInfo(a.payload.expiresAt).daysLeft;
    const bExp = getExpiryInfo(b.payload.expiresAt).daysLeft;
    if (aExp !== null && bExp !== null) {
      if (aExp !== bExp) return aExp - bExp;
    } else if (aExp !== null) {
      return -1;
    } else if (bExp !== null) {
      return 1;
    }
  }

  return b.updatedAt - a.updatedAt;
}

export function EntryList({ searchInputRef, onCreateNew }: EntryListProps) {
  const {
    entries,
    trashEntries,
    selectedEntryId,
    activeFilter,
    searchQuery,
    selectEntry,
    setSearchQuery,
  } = useVaultStore();

  const [sortMode, setSortMode] = useState<SortMode>("updated");

  const filteredEntries = useMemo(() => {
    const source = activeFilter === "trash" ? trashEntries : entries;

    const byFilter = source.filter((entry) => {
      switch (activeFilter) {
        case "all":
        case "trash":
        case "health":
        case "audit":
          return true;
        case "favorite":
          return entry.payload.favorite;
        case "expiring":
          return isExpiringOrExpired(entry.payload.expiresAt);
        case "gov_account":
        case "pin_token":
        case "api_key":
        case "secure_note":
          return entry.category === activeFilter;
      }
    });

    const byQuery = searchQuery.trim()
      ? byFilter.filter((entry) => matchesEntryQuery(entry, searchQuery))
      : byFilter;

    return [...byQuery].sort((a, b) => compareEntries(a, b, sortMode));
  }, [entries, trashEntries, activeFilter, searchQuery, sortMode]);

  const isTrash = activeFilter === "trash";

  return (
    <section
      aria-label="Danh sách bản ghi"
      className="flex h-full w-80 shrink-0 flex-col border-r border-vault-border bg-vault-bg/60 lg:w-[340px]"
    >
      <div className="space-y-3 border-b border-vault-border bg-vault-surface/60 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-slate-100">
              {FILTER_TITLES[activeFilter]}
            </h2>
            <span className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-400 tabular-nums">
              {filteredEntries.length}
            </span>
          </div>

          {!isTrash && (
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-vault-accent px-2.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-vault-accent-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm mới
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm không dấu... (Ctrl+K)"
            aria-label="Tìm kiếm bản ghi"
            className="w-full rounded-lg border border-vault-border bg-vault-bg py-1.5 pr-8 pl-8 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <ArrowUpDown className="h-3 w-3 text-slate-500" />
            Sắp xếp
          </span>
          <select
            aria-label="Sắp xếp danh sách"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="rounded-md border border-vault-border bg-vault-bg px-2 py-1 text-[11px] font-medium text-slate-200 outline-none transition focus:border-emerald-500"
          >
            <option value="updated">Mới cập nhật</option>
            <option value="title">Tên A-Z</option>
            <option value="expiry">Sắp hết hạn</option>
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {filteredEntries.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            {searchQuery.trim() ? (
              <>
                <Search className="mb-2.5 h-8 w-8 text-slate-600" />
                <p className="text-xs font-medium text-slate-300">
                  Không tìm thấy kết quả phù hợp
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Không có bản ghi nào khớp với &ldquo;{searchQuery.trim()}
                  &rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="mt-3 rounded-lg border border-vault-border bg-vault-elevated px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
                >
                  Xóa bộ lọc tìm kiếm
                </button>
              </>
            ) : isTrash ? (
              <>
                <Trash2 className="mb-2.5 h-8 w-8 text-slate-600" />
                <p className="text-xs font-medium text-slate-300">
                  Thùng rác đang trống
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Các bản ghi đã xóa tạm thời sẽ hiển thị tại đây.
                </p>
              </>
            ) : (
              <>
                <FileLock2 className="mb-2.5 h-8 w-8 text-slate-600" />
                <p className="text-xs font-medium text-slate-300">
                  Chưa có bản ghi nào
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Thêm tài khoản công vụ, mã PIN, khóa API hoặc ghi chú mật đầu
                  tiên.
                </p>
                <button
                  type="button"
                  onClick={onCreateNew}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-vault-accent px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-vault-accent-hover"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm bản ghi mới
                </button>
              </>
            )}
          </div>
        ) : (
          <ul className="space-y-1">
            {filteredEntries.map((entry) => {
              const selected = entry.id === selectedEntryId;
              const catMeta = CATEGORY_META[entry.category];
              const expiry = getExpiryInfo(entry.payload.expiresAt);
              const subtitle = getEntrySubtitle(entry);

              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => selectEntry(entry.id)}
                    aria-current={selected ? "true" : undefined}
                    className={`group flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2.5 text-left transition ${
                      selected
                        ? "border-emerald-500/40 bg-vault-elevated shadow-sm"
                        : "border-transparent bg-transparent hover:border-vault-border/80 hover:bg-vault-surface/70"
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${catMeta.iconBgClass}`}
                    >
                      <CategoryIcon
                        category={entry.category}
                        className="h-4 w-4"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-slate-100">
                          {entry.payload.title}
                        </span>
                        {entry.payload.favorite && (
                          <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                        )}
                      </div>

                      <p className="mt-0.5 truncate text-[11px] text-slate-400">
                        {subtitle}
                      </p>

                      {(expiry.status === "expired" ||
                        expiry.status === "soon") && (
                        <div className="mt-1.5">
                          <span
                            className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                              expiry.status === "expired"
                                ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
                                : "border-amber-500/35 bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            {expiry.label}
                          </span>
                        </div>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
