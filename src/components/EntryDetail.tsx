import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Calendar,
  Code2,
  Copy,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileLock2,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Shield,
  Star,
  Tag,
  Timer,
  Trash2,
  Upload,
} from "lucide-react";
import {
  CATEGORY_META,
  formatDateTime,
  formatDateVi,
  formatFileSize,
  getEnvBadgeClass,
  getExpiryInfo,
} from "../lib/entryHelpers";
import {
  formatVaultError,
  pickAttachmentFile,
  saveAttachmentFile,
  tauriApi,
} from "../lib/tauriApi";
import { useVaultStore } from "../store/useVaultStore";
import type {
  AttachmentMeta,
  EntryCategory,
  TotpCode,
  VaultEntry,
} from "../types/vault";

interface EntryDetailProps {
  entry: VaultEntry | null;
  onEdit: (entry: VaultEntry) => void;
  onCreateNew: () => void;
}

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

interface FieldRowProps {
  label: string;
  value: string;
  mono?: boolean;
  onCopy?: () => void;
}

function FieldRow({ label, value, mono = false, onCopy }: FieldRowProps) {
  const isEmpty = !value.trim();
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-vault-border/80 bg-vault-surface/70 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium text-slate-400">{label}</p>
        <p
          className={`mt-0.5 break-all text-sm ${
            isEmpty
              ? "text-slate-500 italic"
              : mono
                ? "font-mono text-slate-100"
                : "text-slate-100"
          }`}
        >
          {isEmpty ? "Chưa thiết lập" : value}
        </p>
      </div>
      {!isEmpty && onCopy && (
        <button
          type="button"
          onClick={onCopy}
          title={`Sao chép ${label}`}
          aria-label={`Sao chép ${label}`}
          className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-lg border border-vault-border bg-vault-elevated px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-500/40 hover:bg-slate-800 hover:text-emerald-300"
        >
          <Copy className="h-3.5 w-3.5" />
          Copy
        </button>
      )}
    </div>
  );
}

interface SecretFieldRowProps {
  label: string;
  value: string;
  revealed: boolean;
  onToggleReveal: () => void;
  onCopy: () => void;
}

function SecretFieldRow({
  label,
  value,
  revealed,
  onToggleReveal,
  onCopy,
}: SecretFieldRowProps) {
  const isEmpty = !value;
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-vault-border/80 bg-vault-surface/70 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium text-slate-400">{label}</p>
        {isEmpty ? (
          <p className="mt-0.5 text-sm text-slate-500 italic">Chưa thiết lập</p>
        ) : revealed ? (
          <p className="mt-0.5 break-all font-mono text-sm text-emerald-200">
            {value}
          </p>
        ) : (
          <p
            aria-label={`${label} đang ẩn`}
            className="mt-0.5 font-mono text-sm tracking-[0.2em] text-slate-400 select-none"
          >
            ••••••••••••
          </p>
        )}
      </div>

      {!isEmpty && (
        <div className="mt-1 flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleReveal}
            title={revealed ? `Ẩn ${label}` : `Hiện ${label}`}
            aria-label={revealed ? `Ẩn ${label}` : `Hiện ${label}`}
            className="inline-flex items-center justify-center rounded-lg border border-vault-border bg-vault-elevated p-1.5 text-slate-300 transition hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100"
          >
            {revealed ? (
              <EyeOff className="h-3.5 w-3.5" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onCopy}
            title={`Sao chép ${label}`}
            aria-label={`Sao chép ${label}`}
            className="inline-flex items-center gap-1 rounded-lg border border-vault-border bg-vault-elevated px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-500/40 hover:bg-slate-800 hover:text-emerald-300"
          >
            <Copy className="h-3.5 w-3.5" />
            Copy
          </button>
        </div>
      )}
    </div>
  );
}

export function EntryDetail({
  entry,
  onEdit,
  onCreateNew,
}: EntryDetailProps) {
  const {
    upsertEntry,
    softDeleteEntry,
    restoreEntry,
    purgeEntry,
    copySecret,
    showToast,
  } = useVaultStore();

  const [revealedState, setRevealedState] = useState<{
    entryId: string | null;
    fields: Record<string, boolean>;
  }>({ entryId: entry?.id ?? null, fields: {} });
  const [totp, setTotp] = useState<TotpCode | null>(null);
  const [totpError, setTotpError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [loadingAttachments, setLoadingAttachments] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  // Synchronously scope reveal state to the current entry.id (defense-in-depth alongside key remount)
  const revealedFields =
    revealedState.entryId === (entry?.id ?? null) ? revealedState.fields : {};

  // Reset confirmation states whenever switching entries
  useEffect(() => {
    setRevealedState({ entryId: entry?.id ?? null, fields: {} });
    setConfirmPurge(false);
  }, [entry?.id]);

  // Realtime TOTP 2FA generator for gov_account entries with totpSecret
  const totpSecret =
    entry?.payload.data.type === "gov_account"
      ? entry.payload.data.totpSecret?.trim() || null
      : null;

  useEffect(() => {
    setTotp(null);
    setTotpError(null);
    if (!totpSecret) return;

    let cancelled = false;
    const refreshTotp = async () => {
      try {
        const result = await tauriApi.generateTotp(totpSecret);
        if (!cancelled) {
          setTotp(result);
          setTotpError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setTotp(null);
          setTotpError(formatVaultError(err));
        }
      }
    };

    void refreshTotp();
    const timer = window.setInterval(() => {
      void refreshTotp();
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [entry?.id, totpSecret]);

  // Load encrypted attachments for selected entry
  useEffect(() => {
    if (!entry) {
      setAttachments([]);
      return;
    }

    let cancelled = false;
    setLoadingAttachments(true);
    void tauriApi
      .listAttachments(entry.id)
      .then((list) => {
        if (!cancelled) {
          setAttachments(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAttachments([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingAttachments(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [entry?.id]);

  if (!entry) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-vault-bg px-6 text-center">
        <div className="max-w-sm rounded-2xl border border-vault-border bg-vault-surface/70 p-7">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
            <Shield className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-semibold text-slate-100">
            Chọn một bản ghi để xem chi tiết
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            Mọi trường mật khẩu, mã PIN, PUK và Secret Key đều được ẩn mặc định
            và tự xóa khỏi clipboard sau khi sao chép.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-vault-accent px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-vault-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            Thêm bản ghi mới
          </button>
        </div>
      </main>
    );
  }

  const isTrashed = entry.deletedAt !== null;
  const catMeta = CATEGORY_META[entry.category];
  const expiry = getExpiryInfo(entry.payload.expiresAt);

  const toggleReveal = (key: string) => {
    setRevealedState((prev) => {
      const currentFields = prev.entryId === entry.id ? prev.fields : {};
      return {
        entryId: entry.id,
        fields: { ...currentFields, [key]: !currentFields[key] },
      };
    });
  };

  const handleCopy = async (value: string, label: string) => {
    if (!value) return;
    try {
      await copySecret(value, entry.id, label);
    } catch (err) {
      showToast(formatVaultError(err), "error");
    }
  };

  const handleToggleFavorite = async () => {
    if (busyAction || isTrashed) return;
    setBusyAction(true);
    try {
      await upsertEntry({
        ...entry,
        payload: {
          ...entry.payload,
          favorite: !entry.payload.favorite,
        },
        updatedAt: Math.floor(Date.now() / 1000),
      });
    } catch (err) {
      showToast(formatVaultError(err), "error");
    } finally {
      setBusyAction(false);
    }
  };

  const handleSoftDelete = async () => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await softDeleteEntry(entry.id);
      showToast("Đã chuyển bản ghi vào Thùng rác.", "info");
    } catch (err) {
      showToast(formatVaultError(err), "error");
    } finally {
      setBusyAction(false);
    }
  };

  const handleRestore = async () => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await restoreEntry(entry.id);
      showToast("Đã khôi phục bản ghi thành công.", "success");
    } catch (err) {
      showToast(formatVaultError(err), "error");
    } finally {
      setBusyAction(false);
    }
  };

  const handlePurge = async () => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await purgeEntry(entry.id);
      setConfirmPurge(false);
      showToast("Đã xóa vĩnh viễn bản ghi khỏi két sắt.", "info");
    } catch (err) {
      showToast(formatVaultError(err), "error");
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddAttachment = async () => {
    if (uploadingAttachment || isTrashed) return;
    try {
      const picked = await pickAttachmentFile();
      if (!picked) return;
      setUploadingAttachment(true);
      await tauriApi.addAttachmentFromPath(entry.id, picked);
      const updated = await tauriApi.listAttachments(entry.id);
      setAttachments(updated);
      showToast("Đã mã hóa và đính kèm tệp an toàn.", "success");
    } catch (err) {
      showToast(formatVaultError(err), "error");
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleExportAttachment = async (att: AttachmentMeta) => {
    try {
      const dest = await saveAttachmentFile(att.filename);
      if (!dest) return;
      await tauriApi.exportAttachmentToPath(att.id, dest);
      showToast(`Đã giải mã và xuất tệp "${att.filename}".`, "success");
    } catch (err) {
      showToast(formatVaultError(err), "error");
    }
  };

  const handleDeleteAttachment = async (att: AttachmentMeta) => {
    try {
      await tauriApi.deleteAttachment(att.id);
      setAttachments((prev) => prev.filter((item) => item.id !== att.id));
      showToast(`Đã xóa tệp đính kèm "${att.filename}".`, "info");
    } catch (err) {
      showToast(formatVaultError(err), "error");
    }
  };

  const formattedTotpCode =
    totp && totp.code.length === 6
      ? `${totp.code.slice(0, 3)} ${totp.code.slice(3)}`
      : totp?.code ?? "--- ---";
  const totpPercent =
    totp && totp.period > 0
      ? Math.max(0, Math.min(100, (totp.remainingSecs / totp.period) * 100))
      : 0;

  return (
    <main className="flex flex-1 flex-col overflow-hidden bg-vault-bg">
      {/* Top header & action bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-vault-border bg-vault-surface/70 px-6 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${catMeta.iconBgClass}`}
          >
            <CategoryIcon category={entry.category} className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold text-slate-50">
                {entry.payload.title}
              </h2>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${catMeta.badgeClass}`}
              >
                {catMeta.label}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Cập nhật: {formatDateTime(entry.updatedAt)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isTrashed ? (
            <>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleToggleFavorite()}
                title={
                  entry.payload.favorite
                    ? "Bỏ yêu thích"
                    : "Đánh dấu yêu thích"
                }
                aria-label={
                  entry.payload.favorite
                    ? "Bỏ yêu thích"
                    : "Đánh dấu yêu thích"
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  entry.payload.favorite
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                    : "border-vault-border bg-vault-elevated text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Star
                  className={`h-3.5 w-3.5 ${
                    entry.payload.favorite ? "fill-amber-400 text-amber-400" : ""
                  }`}
                />
                {entry.payload.favorite ? "Yêu thích" : "Ghim sao"}
              </button>

              <button
                type="button"
                disabled={busyAction}
                onClick={() => onEdit(entry)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-vault-border bg-vault-elevated px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-500/40 hover:bg-slate-800 hover:text-emerald-300"
              >
                <Pencil className="h-3.5 w-3.5" />
                Sửa
              </button>

              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleSoftDelete()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-vault-border bg-vault-elevated px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Xóa
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleRestore()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/25"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Khôi phục
              </button>

              {confirmPurge ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handlePurge()}
                    className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-500"
                  >
                    Xác nhận xóa vĩnh viễn
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmPurge(false)}
                    className="rounded-lg border border-vault-border bg-vault-elevated px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => setConfirmPurge(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Xóa vĩnh viễn
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-3xl space-y-5">
          {isTrashed && (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                Bản ghi này đang nằm trong <strong>Thùng rác</strong> (đã xóa
                lúc {formatDateTime(entry.deletedAt ?? 0)}). Bạn có thể khôi
                phục hoặc xóa vĩnh viễn.
              </span>
            </div>
          )}

          {(expiry.status === "expired" || expiry.status === "soon") && (
            <div
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
                expiry.status === "expired"
                  ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-200"
              }`}
            >
              <span className="flex items-center gap-2">
                <Calendar className="h-4 w-4 shrink-0" />
                <span>
                  Hạn hiệu lực:{" "}
                  <strong>{formatDateVi(entry.payload.expiresAt)}</strong> —{" "}
                  {expiry.label}
                </span>
              </span>
            </div>
          )}

          {/* Category-specific fields */}
          {entry.payload.data.type === "gov_account" && (
            <div className="space-y-2.5">
              <FieldRow
                label="Hệ thống / Cổng thông tin"
                value={entry.payload.data.systemType}
              />
              <FieldRow
                label="Đường dẫn (URL)"
                value={entry.payload.data.url}
                mono
                onCopy={() =>
                  void handleCopy(
                    entry.payload.data.type === "gov_account"
                      ? entry.payload.data.url
                      : "",
                    "URL"
                  )
                }
              />
              <FieldRow
                label="Tên đăng nhập"
                value={entry.payload.data.username}
                mono
                onCopy={() =>
                  void handleCopy(
                    entry.payload.data.type === "gov_account"
                      ? entry.payload.data.username
                      : "",
                    "Tên đăng nhập"
                  )
                }
              />
              <SecretFieldRow
                label="Mật khẩu"
                value={entry.payload.data.password}
                revealed={Boolean(revealedFields.password)}
                onToggleReveal={() => toggleReveal("password")}
                onCopy={() =>
                  void handleCopy(
                    entry.payload.data.type === "gov_account"
                      ? entry.payload.data.password
                      : "",
                    "Mật khẩu"
                  )
                }
              />
              <FieldRow
                label="Đơn vị / Vai trò"
                value={entry.payload.data.unitRole}
              />

              {totpSecret && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-emerald-300 uppercase">
                        <Timer className="h-3.5 w-3.5" />
                        Mã xác thực 2FA (TOTP)
                      </p>
                      {totpError ? (
                        <p className="mt-1.5 text-xs text-rose-300">
                          {totpError}
                        </p>
                      ) : (
                        <p className="mt-1 font-mono text-2xl font-bold tracking-[0.18em] text-slate-50 tabular-nums">
                          {formattedTotpCode}
                        </p>
                      )}
                    </div>

                    {totp && (
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`rounded-md border px-2 py-1 font-mono text-xs font-semibold tabular-nums ${
                            totp.remainingSecs <= 5
                              ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                              : "border-emerald-500/30 bg-vault-bg/70 text-emerald-300"
                          }`}
                        >
                          {totp.remainingSecs}s
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(totp.code, "Mã TOTP 2FA")
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-vault-accent px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-vault-accent-hover"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Copy TOTP
                        </button>
                      </div>
                    )}
                  </div>

                  {totp && (
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          totp.remainingSecs <= 5
                            ? "bg-rose-500"
                            : "bg-emerald-400"
                        }`}
                        style={{ width: `${totpPercent}%` }}
                      />
                    </div>
                  )}

                  <div className="mt-3">
                    <SecretFieldRow
                      label="Khóa bí mật TOTP (Base32)"
                      value={totpSecret}
                      revealed={Boolean(revealedFields.totpSecret)}
                      onToggleReveal={() => toggleReveal("totpSecret")}
                      onCopy={() =>
                        void handleCopy(totpSecret, "Khóa bí mật TOTP")
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {entry.payload.data.type === "pin_token" && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <FieldRow
                  label="Tên thiết bị / Token"
                  value={entry.payload.data.deviceName}
                />
                <FieldRow
                  label="Nhà cung cấp (CA / Đơn vị cấp)"
                  value={entry.payload.data.provider}
                />
              </div>

              <FieldRow
                label="Số Serial chứng thư số"
                value={entry.payload.data.serialNumber}
                mono
                onCopy={() =>
                  void handleCopy(
                    entry.payload.data.type === "pin_token"
                      ? entry.payload.data.serialNumber
                      : "",
                    "Số Serial"
                  )
                }
              />

              <SecretFieldRow
                label="Mã PIN"
                value={entry.payload.data.pin}
                revealed={Boolean(revealedFields.pin)}
                onToggleReveal={() => toggleReveal("pin")}
                onCopy={() =>
                  void handleCopy(
                    entry.payload.data.type === "pin_token"
                      ? entry.payload.data.pin
                      : "",
                    "Mã PIN"
                  )
                }
              />

              <SecretFieldRow
                label="Mã PUK (Mở khóa khẩn cấp)"
                value={entry.payload.data.puk}
                revealed={Boolean(revealedFields.puk)}
                onToggleReveal={() => toggleReveal("puk")}
                onCopy={() =>
                  void handleCopy(
                    entry.payload.data.type === "pin_token"
                      ? entry.payload.data.puk
                      : "",
                    "Mã PUK"
                  )
                }
              />

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <FieldRow
                  label="Ngày cấp"
                  value={formatDateVi(entry.payload.data.issuedAt)}
                />
                <FieldRow
                  label="Ngày hết hạn"
                  value={formatDateVi(entry.payload.expiresAt)}
                />
              </div>
            </div>
          )}

          {entry.payload.data.type === "api_key" && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-vault-border/80 bg-vault-surface/70 px-3.5 py-2.5">
                <div>
                  <p className="text-[11px] font-medium text-slate-400">
                    Dịch vụ / Dự án
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-slate-100">
                    {entry.payload.data.serviceName || "Chưa thiết lập"}
                  </p>
                </div>
                {entry.payload.data.environment && (
                  <span
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${getEnvBadgeClass(
                      entry.payload.data.environment
                    )}`}
                  >
                    {entry.payload.data.environment}
                  </span>
                )}
              </div>

              <FieldRow
                label="Endpoint URL"
                value={entry.payload.data.endpointUrl}
                mono
                onCopy={() =>
                  void handleCopy(
                    entry.payload.data.type === "api_key"
                      ? entry.payload.data.endpointUrl
                      : "",
                    "Endpoint URL"
                  )
                }
              />

              <FieldRow
                label="API Key"
                value={entry.payload.data.apiKey}
                mono
                onCopy={() =>
                  void handleCopy(
                    entry.payload.data.type === "api_key"
                      ? entry.payload.data.apiKey
                      : "",
                    "API Key"
                  )
                }
              />

              <SecretFieldRow
                label="Secret Key"
                value={entry.payload.data.secretKey}
                revealed={Boolean(revealedFields.secretKey)}
                onToggleReveal={() => toggleReveal("secretKey")}
                onCopy={() =>
                  void handleCopy(
                    entry.payload.data.type === "api_key"
                      ? entry.payload.data.secretKey
                      : "",
                    "Secret Key"
                  )
                }
              />

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <FieldRow
                  label="Phạm vi quyền (Scopes)"
                  value={entry.payload.data.scopes}
                  mono
                />
                <FieldRow
                  label="Ngày xoay vòng / Hết hạn"
                  value={formatDateVi(entry.payload.expiresAt)}
                />
              </div>
            </div>
          )}

          {entry.payload.data.type === "secure_note" && (
            <div className="rounded-xl border border-vault-border/80 bg-vault-surface/70 p-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                  Nội dung ghi chú mật
                </p>
                {entry.payload.data.contentMarkdown.trim() && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        entry.payload.data.type === "secure_note"
                          ? entry.payload.data.contentMarkdown
                          : "",
                        "Nội dung ghi chú"
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-vault-border bg-vault-elevated px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-emerald-500/40 hover:bg-slate-800 hover:text-emerald-300"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy nội dung
                  </button>
                )}
              </div>
              {entry.payload.data.contentMarkdown.trim() ? (
                <pre className="max-h-[420px] overflow-auto rounded-lg border border-vault-border/60 bg-vault-bg/80 p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-100">
                  {entry.payload.data.contentMarkdown}
                </pre>
              ) : (
                <p className="text-xs text-slate-500 italic">
                  Chưa có nội dung ghi chú.
                </p>
              )}
            </div>
          )}

          {/* Notes & Tags */}
          {(entry.payload.notes.trim() ||
            entry.payload.tags.length > 0 ||
            (entry.payload.expiresAt &&
              entry.payload.data.type !== "pin_token" &&
              entry.payload.data.type !== "api_key")) && (
            <div className="space-y-3 rounded-xl border border-vault-border/80 bg-vault-surface/50 p-4">
              {entry.payload.expiresAt &&
                entry.payload.data.type !== "pin_token" &&
                entry.payload.data.type !== "api_key" && (
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <Calendar className="h-3.5 w-3.5 text-slate-400" />
                    <span>
                      Ngày hết hạn:{" "}
                      <strong>{formatDateVi(entry.payload.expiresAt)}</strong>
                    </span>
                  </div>
                )}

              {entry.payload.tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Tag className="mr-1 h-3.5 w-3.5 text-slate-500" />
                  {entry.payload.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md border border-vault-border bg-vault-elevated px-2 py-0.5 text-[11px] text-slate-300"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}

              {entry.payload.notes.trim() && (
                <div>
                  <p className="mb-1 text-[11px] font-medium text-slate-400">
                    Ghi chú bổ sung
                  </p>
                  <p className="text-xs leading-relaxed whitespace-pre-wrap text-slate-200">
                    {entry.payload.notes}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Encrypted Attachments */}
          <section className="rounded-xl border border-vault-border/80 bg-vault-surface/60 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Paperclip className="h-4 w-4 text-sky-400" />
                <h3 className="text-xs font-semibold tracking-wide text-slate-200 uppercase">
                  Tệp đính kèm mã hóa
                </h3>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-400 tabular-nums">
                  {attachments.length}
                </span>
              </div>

              {!isTrashed && (
                <button
                  type="button"
                  disabled={uploadingAttachment}
                  onClick={() => void handleAddAttachment()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingAttachment
                    ? "Đang mã hóa..."
                    : "+ Đính kèm tệp (≤ 10 MB)"}
                </button>
              )}
            </div>

            {loadingAttachments ? (
              <p className="text-xs text-slate-500">
                Đang tải danh sách tệp đính kèm...
              </p>
            ) : attachments.length === 0 ? (
              <p className="text-xs text-slate-500">
                Chưa có tệp đính kèm. Bạn có thể lưu chứng thư số (.p12/.cer),
                khóa SSH hoặc tài liệu PDF mật ngay trong két sắt (mã hóa
                AES-256-GCM).
              </p>
            ) : (
              <ul className="space-y-2">
                {attachments.map((att) => (
                  <li
                    key={att.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-vault-border bg-vault-bg/70 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-100">
                        {att.filename}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                        {formatFileSize(att.sizeBytes)} &bull; {att.mime} &bull;{" "}
                        SHA-256: {att.sha256Plain.slice(0, 12)}…
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleExportAttachment(att)}
                        className="inline-flex items-center gap-1 rounded-md border border-vault-border bg-vault-elevated px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-emerald-500/40 hover:text-emerald-300"
                      >
                        <Download className="h-3 w-3" />
                        Xuất giải mã
                      </button>
                      {!isTrashed && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteAttachment(att)}
                          aria-label={`Xóa tệp ${att.filename}`}
                          className="rounded-md border border-vault-border bg-vault-elevated p-1 text-slate-400 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Footer metadata */}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-vault-border/60 pt-3 text-[11px] text-slate-500">
            <span>Ngày tạo: {formatDateTime(entry.createdAt)}</span>
            <span className="font-mono">ID: {entry.id.slice(0, 8)}</span>
          </footer>
        </div>
      </div>
    </main>
  );
}
