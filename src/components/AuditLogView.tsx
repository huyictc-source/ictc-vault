import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ClipboardCopy,
  DatabaseBackup,
  FileEdit,
  KeyRound,
  RefreshCw,
  ScrollText,
  ShieldAlert,
} from "lucide-react";
import { formatVaultError } from "../lib/tauriApi";
import { useVaultStore } from "../store/useVaultStore";
import type { AuditEvent } from "../types/vault";

type AuditCategoryFilter = "all" | "unlock" | "copy" | "edit" | "backup";

interface EventPresentation {
  label: string;
  badgeClass: string;
  group: Exclude<AuditCategoryFilter, "all">;
}

const EVENT_META: Record<string, EventPresentation> = {
  unlock_ok: {
    label: "Mở khóa thành công",
    badgeClass: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
    group: "unlock",
  },
  unlock_fail: {
    label: "Mở khóa thất bại",
    badgeClass: "border-rose-500/35 bg-rose-500/15 text-rose-300",
    group: "unlock",
  },
  vault_locked: {
    label: "Khóa két sắt",
    badgeClass: "border-slate-600/60 bg-slate-800/80 text-slate-300",
    group: "unlock",
  },
  vault_created: {
    label: "Khởi tạo két sắt",
    badgeClass: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
    group: "unlock",
  },
  change_password: {
    label: "Đổi mật khẩu chính",
    badgeClass: "border-amber-500/35 bg-amber-500/15 text-amber-300",
    group: "unlock",
  },
  master_password_changed: {
    label: "Đổi mật khẩu chính",
    badgeClass: "border-amber-500/35 bg-amber-500/15 text-amber-300",
    group: "unlock",
  },
  copy_secret: {
    label: "Sao chép bí mật",
    badgeClass: "border-sky-500/35 bg-sky-500/15 text-sky-300",
    group: "copy",
  },
  create_entry: {
    label: "Tạo bản ghi",
    badgeClass: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
    group: "edit",
  },
  update_entry: {
    label: "Cập nhật bản ghi",
    badgeClass: "border-sky-500/35 bg-sky-500/15 text-sky-300",
    group: "edit",
  },
  delete_entry: {
    label: "Chuyển vào thùng rác",
    badgeClass: "border-amber-500/35 bg-amber-500/15 text-amber-300",
    group: "edit",
  },
  soft_delete_entry: {
    label: "Chuyển vào thùng rác",
    badgeClass: "border-amber-500/35 bg-amber-500/15 text-amber-300",
    group: "edit",
  },
  restore_entry: {
    label: "Khôi phục bản ghi",
    badgeClass: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
    group: "edit",
  },
  purge_entry: {
    label: "Xóa vĩnh viễn",
    badgeClass: "border-rose-500/35 bg-rose-500/15 text-rose-300",
    group: "edit",
  },
  add_attachment: {
    label: "Đính kèm tệp",
    badgeClass: "border-violet-500/35 bg-violet-500/15 text-violet-300",
    group: "edit",
  },
  export_attachment: {
    label: "Xuất tệp đính kèm",
    badgeClass: "border-violet-500/35 bg-violet-500/15 text-violet-300",
    group: "edit",
  },
  delete_attachment: {
    label: "Xóa tệp đính kèm",
    badgeClass: "border-amber-500/35 bg-amber-500/15 text-amber-300",
    group: "edit",
  },
  export_backup: {
    label: "Sao lưu két sắt",
    badgeClass: "border-teal-500/35 bg-teal-500/15 text-teal-300",
    group: "backup",
  },
  import_csv: {
    label: "Nhập CSV",
    badgeClass: "border-teal-500/35 bg-teal-500/15 text-teal-300",
    group: "backup",
  },
};

function getEventMeta(eventType: string): EventPresentation {
  return (
    EVENT_META[eventType] ?? {
      label: eventType,
      badgeClass: "border-slate-600/60 bg-slate-800/80 text-slate-300",
      group: "edit",
    }
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatAuditTimestamp(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return "—";
  const ms = ts < 1e12 ? ts * 1000 : ts;
  const d = new Date(ms);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

const FILTER_TABS: Array<{
  id: AuditCategoryFilter;
  label: string;
}> = [
  { id: "all", label: "Tất cả" },
  { id: "unlock", label: "Mở khóa" },
  { id: "copy", label: "Sao chép bí mật" },
  { id: "edit", label: "Chỉnh sửa" },
  { id: "backup", label: "Sao lưu / Nhập" },
];

function EventGroupIcon({ eventType }: { eventType: string }) {
  if (eventType === "unlock_fail") {
    return <ShieldAlert className="h-3 w-3 shrink-0" />;
  }
  const group = getEventMeta(eventType).group;
  switch (group) {
    case "unlock":
      return <KeyRound className="h-3 w-3 shrink-0" />;
    case "copy":
      return <ClipboardCopy className="h-3 w-3 shrink-0" />;
    case "backup":
      return <DatabaseBackup className="h-3 w-3 shrink-0" />;
    default:
      return <FileEdit className="h-3 w-3 shrink-0" />;
  }
}

export function AuditLogView() {
  const { auditLogs, refreshAuditLogs } = useVaultStore();

  const [filter, setFilter] = useState<AuditCategoryFilter>("all");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await refreshAuditLogs(200);
    } catch (err) {
      setErrorMsg(formatVaultError(err));
    } finally {
      setLoading(false);
    }
  }, [refreshAuditLogs]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const filteredLogs = useMemo<AuditEvent[]>(() => {
    if (filter === "all") return auditLogs;
    return auditLogs.filter((ev) => getEventMeta(ev.eventType).group === filter);
  }, [auditLogs, filter]);

  return (
    <main className="flex flex-1 flex-col overflow-hidden bg-vault-bg">
      {/* Header */}
      <header className="flex items-center justify-between gap-4 border-b border-vault-border bg-vault-surface/60 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-500/25 bg-sky-500/10 text-sky-400">
            <ScrollText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-50">
              Nhật ký bảo mật cục bộ
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Ghi nhận 200 sự kiện truy cập, sao chép bí mật, chỉnh sửa và sao
              lưu gần nhất trong két sắt.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadLogs()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-vault-border bg-vault-elevated px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Đang tải..." : "Làm mới"}
        </button>
      </header>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-vault-border/80 bg-vault-surface/30 px-6 py-2.5">
        <div
          role="tablist"
          aria-label="Lọc nhật ký theo nhóm sự kiện"
          className="flex flex-wrap items-center gap-1.5"
        >
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35"
                    : "text-slate-400 hover:bg-vault-elevated hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <span className="text-[11px] text-slate-400 tabular-nums">
          Hiển thị {filteredLogs.length} / {auditLogs.length} sự kiện
        </span>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-5xl space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {loading && auditLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-vault-border bg-vault-surface/60 py-16 text-center">
              <RefreshCw className="mb-3 h-6 w-6 animate-spin text-sky-400" />
              <p className="text-sm font-medium text-slate-200">
                Đang tải nhật ký bảo mật...
              </p>
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-vault-border bg-vault-surface/60 px-6 py-14 text-center">
              <ScrollText className="mb-3 h-7 w-7 text-slate-500" />
              <p className="text-sm font-medium text-slate-200">
                Chưa có sự kiện nào trong bộ lọc này
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Mọi thao tác mở khóa, sao chép mật khẩu, thay đổi bản ghi và sao
                lưu sẽ được ghi nhận tại đây.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-vault-border bg-vault-surface/80">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-vault-border bg-vault-bg/60 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                      <th className="w-44 px-4 py-3">Thời gian</th>
                      <th className="w-48 px-4 py-3">Sự kiện</th>
                      <th className="px-4 py-3">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-vault-border/70">
                    {filteredLogs.map((ev) => {
                      const meta = getEventMeta(ev.eventType);
                      return (
                        <tr
                          key={ev.id}
                          className="transition hover:bg-vault-elevated/40"
                        >
                          <td className="px-4 py-3 align-top font-mono text-[11px] whitespace-nowrap text-slate-300 tabular-nums">
                            {formatAuditTimestamp(ev.createdAt)}
                          </td>
                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                            >
                              <EventGroupIcon eventType={ev.eventType} />
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top text-slate-300">
                            <p className="leading-relaxed break-words">
                              {ev.detail || "—"}
                            </p>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
