import { useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  FileKey2,
  FileSpreadsheet,
  KeyRound,
  Lock,
  RefreshCw,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { formatFileSize } from "../lib/entryHelpers";
import {
  formatVaultError,
  pickCsvFile,
  pickKeyfile,
  saveKeyfile,
  saveVaultFile,
  tauriApi,
} from "../lib/tauriApi";
import { useVaultStore } from "../store/useVaultStore";
import type { BackupResult, ImportSummary } from "../types/vault";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type SettingsTab = "security" | "credentials" | "backup" | "update";
type KeyfileMode = "none" | "attach";

const AUTO_LOCK_OPTIONS = [1, 3, 5, 10, 15, 30];
const CLIPBOARD_OPTIONS = [10, 20, 30, 60];

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  const {
    status,
    autoLockMinutes,
    clipboardClearSecs,
    setScreenCaptureGuard,
    setAutoLockMinutes,
    setClipboardClearSecs,
    refreshEntries,
    initStatus,
    lockVault,
    showToast,
  } = useVaultStore();

  const [tab, setTab] = useState<SettingsTab>("security");

  // Tab 1: Security
  const [togglingGuard, setTogglingGuard] = useState(false);
  const [securityError, setSecurityError] = useState<string | null>(null);

  // Tab 2: Master Password & Keyfile
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [keyfileMode, setKeyfileMode] = useState<KeyfileMode>(() =>
    status?.meta?.keyfileRequired ? "attach" : "none"
  );
  const [newKeyfilePath, setNewKeyfilePath] = useState("");
  const [confirmDangerousChange, setConfirmDangerousChange] = useState(false);
  const [generatingKeyfile, setGeneratingKeyfile] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [credError, setCredError] = useState<string | null>(null);
  const [credSuccess, setCredSuccess] = useState<string | null>(null);

  // Tab 3: Backup & CSV Import
  const [backingUp, setBackingUp] = useState(false);
  const [backupResult, setBackupResult] = useState<BackupResult | null>(null);
  const [copiedSha, setCopiedSha] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(
    null
  );
  const [backupError, setBackupError] = useState<string | null>(null);

  // Tab 4: Signed Software Update (manual opt-in)
  const [appVersion, setAppVersion] = useState<string>("0.1.0");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<Update | null>(null);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);

  const isBusy =
    togglingGuard ||
    generatingKeyfile ||
    changingPassword ||
    backingUp ||
    importingCsv ||
    checkingUpdate ||
    installingUpdate;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void getVersion()
      .then((ver) => {
        if (!cancelled) setAppVersion(ver);
      })
      .catch(() => {
        // Fallback to static version in non-Tauri environments
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setNewPassword("");
      setConfirmPassword("");
      setShowPassword(false);
      setConfirmDangerousChange(false);
      return;
    }

    setSecurityError(null);
    setCredError(null);
    setCredSuccess(null);
    setBackupError(null);
    setNewPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setNewKeyfilePath("");
    setConfirmDangerousChange(false);
    setCopiedSha(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isBusy) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isBusy, onClose]);

  if (!isOpen) return null;

  const guardActive = status?.screenCaptureGuard ?? true;

  const handleToggleScreenGuard = async () => {
    setTogglingGuard(true);
    setSecurityError(null);
    try {
      const next = !guardActive;
      const applied = await setScreenCaptureGuard(next);
      showToast(
        applied
          ? "Đã bật chống chụp màn hình Windows (WDA_EXCLUDEFROMCAPTURE)."
          : "Đã tắt chống chụp màn hình Windows.",
        "success"
      );
    } catch (err) {
      setSecurityError(formatVaultError(err));
    } finally {
      setTogglingGuard(false);
    }
  };

  const handlePickKeyfile = async () => {
    setCredError(null);
    setCredSuccess(null);
    try {
      const picked = await pickKeyfile();
      if (picked) {
        setKeyfileMode("attach");
        setNewKeyfilePath(picked);
      }
    } catch (err) {
      setCredError(formatVaultError(err));
    }
  };

  const handleGenerateNewKeyfile = async () => {
    setCredError(null);
    setCredSuccess(null);
    setGeneratingKeyfile(true);
    try {
      const dest = await saveKeyfile();
      if (!dest) return;
      const created = await tauriApi.generateKeyfile(dest);
      setKeyfileMode("attach");
      setNewKeyfilePath(created);
      setCredSuccess(
        "Đã sinh tệp khóa Keyfile 256-bit mới. Hãy sao lưu tệp này vào USB bảo quản riêng biệt."
      );
    } catch (err) {
      setCredError(formatVaultError(err));
    } finally {
      setGeneratingKeyfile(false);
    }
  };

  const handleChangeMasterPassword = async (e: FormEvent) => {
    e.preventDefault();
    setCredError(null);
    setCredSuccess(null);

    if (newPassword.length < 8) {
      setCredError("Mật khẩu chính mới phải có tối thiểu 8 ký tự.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setCredError("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (keyfileMode === "attach" && newKeyfilePath.trim().length === 0) {
      setCredError(
        "Vui lòng chọn hoặc sinh tệp khóa Keyfile mới, hoặc chọn chế độ không dùng Keyfile."
      );
      return;
    }
    if (!confirmDangerousChange) {
      setCredError(
        "Vui lòng tích chọn xác nhận đã ghi nhớ mật khẩu chính mới trước khi thực hiện."
      );
      return;
    }

    setChangingPassword(true);
    try {
      const effectiveKeyfile =
        keyfileMode === "attach" ? newKeyfilePath.trim() : null;
      await tauriApi.changeMasterPassword(newPassword, effectiveKeyfile);
      await initStatus();
      setNewPassword("");
      setConfirmPassword("");
      setConfirmDangerousChange(false);
      setCredSuccess(
        effectiveKeyfile
          ? "Đã đổi Mật khẩu chính và gắn Keyfile mới thành công (DEK đã được bọc lại bằng Argon2id)."
          : "Đã đổi Mật khẩu chính thành công (không sử dụng Keyfile)."
      );
      showToast("Đã cập nhật Mật khẩu chính két sắt thành công.", "success");
    } catch (err) {
      setCredError(formatVaultError(err));
    } finally {
      setChangingPassword(false);
    }
  };

  const handleCreateBackup = async () => {
    setBackupError(null);
    setCopiedSha(false);
    try {
      const dest = await saveVaultFile();
      if (!dest) return;

      setBackingUp(true);
      const res = await tauriApi.createBackup(dest);
      setBackupResult(res);
      showToast("Đã sao lưu két sắt và tính mã kiểm tra SHA-256.", "success");
    } catch (err) {
      setBackupError(formatVaultError(err));
    } finally {
      setBackingUp(false);
    }
  };

  const handleCopySha256 = async () => {
    if (!backupResult) return;
    try {
      await navigator.clipboard.writeText(backupResult.sha256);
      setCopiedSha(true);
      showToast("Đã sao chép mã băm SHA-256 của bản sao lưu.", "success");
      window.setTimeout(() => setCopiedSha(false), 2500);
    } catch {
      showToast("Không thể sao chép SHA-256 vào clipboard.", "error");
    }
  };

  const handleImportCsv = async () => {
    setBackupError(null);
    try {
      const csvPath = await pickCsvFile();
      if (!csvPath) return;

      setImportingCsv(true);
      const summary = await tauriApi.importCsvFromPath(csvPath);
      setImportSummary(summary);
      await refreshEntries();
      showToast(
        `Đã nhập ${summary.imported} bản ghi từ CSV (bỏ qua ${summary.skipped} dòng).`,
        "success"
      );
    } catch (err) {
      setBackupError(formatVaultError(err));
    } finally {
      setImportingCsv(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateError(null);
    setUpdateStatusMsg(null);
    setAvailableUpdate(null);
    setDownloadProgress(null);
    try {
      const update = await check();
      if (update) {
        setAvailableUpdate(update);
        setUpdateStatusMsg(
          `Đã có phiên bản mới v${update.version} (đã xác thực nguồn GitHub Releases).`
        );
      } else {
        setUpdateStatusMsg(
          `Bạn đang sử dụng phiên bản mới nhất (v${appVersion}).`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateError(
        `Không thể kiểm tra cập nhật (kiểm tra kết nối mạng hoặc bản phát hành GitHub): ${msg}`
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!availableUpdate) return;
    setInstallingUpdate(true);
    setUpdateError(null);
    setDownloadProgress(0);
    try {
      let downloaded = 0;
      let total = 0;
      await availableUpdate.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
          downloaded = 0;
          setDownloadProgress(0);
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          if (total > 0) {
            setDownloadProgress(
              Math.min(100, Math.round((downloaded / total) * 100))
            );
          }
        } else if (event.event === "Finished") {
          setDownloadProgress(100);
        }
      });
      // Lock vault cleanly before relaunching into the new version
      await lockVault();
      await relaunch();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateError(`Cài đặt cập nhật thất bại: ${msg}`);
      setInstallingUpdate(false);
    }
  };

  const inputClass =
    "w-full rounded-lg border border-vault-border bg-vault-bg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-vault-border bg-vault-surface shadow-2xl shadow-black/60">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-vault-border px-5 py-3.5">
          <div>
            <h2
              id="settings-modal-title"
              className="text-sm font-semibold text-slate-50"
            >
              Cài đặt két sắt &amp; Bảo mật
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Cấu hình bảo vệ phiên làm việc, đổi mật khẩu chính, sao lưu và
              nhập dữ liệu.
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Đóng cài đặt"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Danh mục cài đặt"
          className="grid grid-cols-4 gap-1 border-b border-vault-border bg-vault-bg/60 px-5 py-2.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "security"}
            onClick={() => setTab("security")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
              tab === "security"
                ? "bg-vault-elevated text-emerald-300 ring-1 ring-emerald-500/35"
                : "text-slate-400 hover:bg-vault-surface hover:text-slate-200"
            }`}
          >
            <Shield className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Bảo mật</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === "credentials"}
            onClick={() => setTab("credentials")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
              tab === "credentials"
                ? "bg-vault-elevated text-emerald-300 ring-1 ring-emerald-500/35"
                : "text-slate-400 hover:bg-vault-surface hover:text-slate-200"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Mật khẩu &amp; Keyfile</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === "backup"}
            onClick={() => setTab("backup")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
              tab === "backup"
                ? "bg-vault-elevated text-emerald-300 ring-1 ring-emerald-500/35"
                : "text-slate-400 hover:bg-vault-surface hover:text-slate-200"
            }`}
          >
            <DatabaseBackup className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Sao lưu &amp; Di cư</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === "update"}
            onClick={() => setTab("update")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
              tab === "update"
                ? "bg-vault-elevated text-emerald-300 ring-1 ring-emerald-500/35"
                : "text-slate-400 hover:bg-vault-surface hover:text-slate-200"
            }`}
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Cập nhật</span>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* TAB 1: SECURITY */}
          {tab === "security" && (
            <div className="space-y-4">
              {securityError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{securityError}</span>
                </div>
              )}

              {/* Screen Capture Guard */}
              <div className="flex items-start justify-between gap-4 rounded-xl border border-vault-border bg-vault-bg/60 p-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-100">
                      Chống chụp màn hình Windows
                    </span>
                    <span className="rounded border border-vault-border bg-vault-surface px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                      WDA_EXCLUDEFROMCAPTURE
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-400">
                    Ngăn phần mềm chụp ảnh màn hình, quay video hoặc chia sẻ màn
                    hình (Zoom/Teams/Ultraview) nhìn thấy nội dung cửa sổ ICTC
                    Vault.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={guardActive}
                  aria-label="Bật hoặc tắt chống chụp màn hình Windows"
                  disabled={togglingGuard}
                  onClick={() => void handleToggleScreenGuard()}
                  className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                    guardActive
                      ? "border-emerald-400/50 bg-emerald-500"
                      : "border-slate-600 bg-slate-700"
                  } disabled:opacity-60`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      guardActive ? "translate-x-5.5" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              {/* Auto-lock */}
              <div className="rounded-xl border border-vault-border bg-vault-bg/60 p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-100">
                      Tự động khóa khi không thao tác
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Xóa khóa giải mã khỏi RAM và khóa két sắt sau khoảng thời
                      gian nhàn rỗi.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 tabular-nums">
                    {autoLockMinutes} phút
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {AUTO_LOCK_OPTIONS.map((min) => {
                    const active = autoLockMinutes === min;
                    return (
                      <button
                        key={min}
                        type="button"
                        onClick={() => {
                          setAutoLockMinutes(min);
                          showToast(
                            `Đã đặt tự động khóa két sau ${min} phút không thao tác.`,
                            "info"
                          );
                        }}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium tabular-nums transition ${
                          active
                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                            : "border-vault-border bg-vault-surface text-slate-300 hover:border-slate-600 hover:text-slate-100"
                        }`}
                      >
                        {min} phút
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Clipboard auto-clear */}
              <div className="rounded-xl border border-vault-border bg-vault-bg/60 p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-100">
                      Tự động xóa Clipboard sau khi sao chép bí mật
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Tự động dọn sạch mật khẩu / mã PIN / API Secret khỏi bộ
                      nhớ tạm hệ thống và tắt Windows Clipboard History.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300 tabular-nums">
                    {clipboardClearSecs} giây
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {CLIPBOARD_OPTIONS.map((secs) => {
                    const active = clipboardClearSecs === secs;
                    return (
                      <button
                        key={secs}
                        type="button"
                        onClick={() => {
                          setClipboardClearSecs(secs);
                          showToast(
                            `Đã đặt tự động xóa clipboard sau ${secs} giây.`,
                            "info"
                          );
                        }}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium tabular-nums transition ${
                          active
                            ? "border-sky-500/50 bg-sky-500/15 text-sky-300"
                            : "border-vault-border bg-vault-surface text-slate-300 hover:border-slate-600 hover:text-slate-100"
                        }`}
                      >
                        {secs} giây
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Current vault info */}
              <div className="rounded-xl border border-vault-border/80 bg-vault-bg/40 px-4 py-3 text-[11px] text-slate-400">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Tệp két sắt:{" "}
                    <span className="font-mono text-slate-200">
                      {status?.vaultPath ?? "—"}
                    </span>
                  </span>
                  <span>
                    Định dạng:{" "}
                    <strong className="text-slate-200">
                      {status?.meta?.formatVersion ?? "v1"}
                    </strong>{" "}
                    &bull; Keyfile:{" "}
                    <strong className="text-slate-200">
                      {status?.meta?.keyfileRequired ? "Bắt buộc" : "Không dùng"}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: MASTER PASSWORD & KEYFILE */}
          {tab === "credentials" && (
            <form onSubmit={handleChangeMasterPassword} className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div className="space-y-1">
                  <p className="font-semibold text-amber-200">
                    Lưu ý quan trọng khi đổi Mật khẩu chính
                  </p>
                  <p className="leading-relaxed text-amber-200/90">
                    ICTC Vault hoạt động hoàn toàn offline và không có chức năng
                    khôi phục mật khẩu. Nếu quên mật khẩu chính mới hoặc làm mất
                    Keyfile, dữ liệu trong két sắt sẽ không thể giải mã.
                  </p>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-vault-border bg-vault-bg/50 p-4">
                <div>
                  <label
                    htmlFor="settings-new-password"
                    className="mb-1 block text-[11px] font-medium text-slate-300"
                  >
                    Mật khẩu chính mới <span className="text-rose-400">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="settings-new-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Nhập mật khẩu chính mới (tối thiểu 8 ký tự)..."
                      className={`${inputClass} pr-9`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                    >
                      {showPassword ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="settings-confirm-password"
                    className="mb-1 block text-[11px] font-medium text-slate-300"
                  >
                    Xác nhận mật khẩu chính mới{" "}
                    <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="settings-confirm-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu chính mới..."
                    className={inputClass}
                  />
                </div>

                {/* Keyfile 2FA option */}
                <div className="rounded-xl border border-vault-border/80 bg-vault-surface/70 p-3.5">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                      <FileKey2 className="h-3.5 w-3.5 text-sky-400" />
                      Cấu hình Keyfile 2FA
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Hiện tại:{" "}
                      <strong className="text-slate-200">
                        {status?.meta?.keyfileRequired
                          ? "Đang dùng Keyfile"
                          : "Không dùng"}
                      </strong>
                    </span>
                  </div>

                  <div className="mb-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setKeyfileMode("none");
                        setNewKeyfilePath("");
                      }}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                        keyfileMode === "none"
                          ? "border-emerald-500/50 bg-emerald-500/12 text-emerald-300"
                          : "border-vault-border bg-vault-bg text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      Không dùng Keyfile
                    </button>
                    <button
                      type="button"
                      onClick={() => setKeyfileMode("attach")}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                        keyfileMode === "attach"
                          ? "border-sky-500/50 bg-sky-500/12 text-sky-300"
                          : "border-vault-border bg-vault-bg text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      Gắn / Sinh Keyfile mới
                    </button>
                  </div>

                  {keyfileMode === "attach" ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handlePickKeyfile()}
                          className="rounded-lg border border-vault-border bg-vault-elevated px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                        >
                          Chọn tệp Keyfile có sẵn
                        </button>
                        <button
                          type="button"
                          disabled={generatingKeyfile}
                          onClick={() => void handleGenerateNewKeyfile()}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
                        >
                          <Sparkles className="h-3 w-3" />
                          {generatingKeyfile
                            ? "Đang sinh..."
                            : "Sinh Keyfile 256-bit mới"}
                        </button>
                      </div>

                      {newKeyfilePath ? (
                        <div className="flex items-center gap-2 rounded-lg border border-vault-border bg-vault-bg px-2.5 py-1.5">
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-200">
                            {newKeyfilePath}
                          </span>
                          <button
                            type="button"
                            onClick={() => setNewKeyfilePath("")}
                            aria-label="Xóa đường dẫn Keyfile"
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          Chưa chọn tệp khóa Keyfile.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      Két sắt sẽ chỉ yêu cầu Mật khẩu chính mới khi mở khóa (gỡ
                      bỏ ràng buộc Keyfile nếu trước đó đã gắn).
                    </p>
                  )}
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-vault-border/70 bg-vault-surface/50 px-3 py-2.5 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={confirmDangerousChange}
                    onChange={(e) => setConfirmDangerousChange(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-600 bg-vault-bg accent-emerald-500"
                  />
                  <span>
                    Tôi xác nhận đã ghi nhớ mật khẩu chính mới và sao lưu tệp
                    Keyfile (nếu có) ở nơi an toàn.
                  </span>
                </label>
              </div>

              {credSuccess && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{credSuccess}</span>
                </div>
              )}

              {credError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{credError}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={changingPassword}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-vault-accent px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-vault-accent-hover disabled:opacity-60"
                >
                  <Lock className="h-3.5 w-3.5" />
                  {changingPassword
                    ? "Đang bọc lại khóa DEK..."
                    : "Cập nhật Mật khẩu chính"}
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: BACKUP & CSV MIGRATION */}
          {tab === "backup" && (
            <div className="space-y-4">
              {backupError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{backupError}</span>
                </div>
              )}

              {/* 1-Click Backup */}
              <section className="space-y-3 rounded-xl border border-vault-border bg-vault-bg/60 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <h3 className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                      <DatabaseBackup className="h-4 w-4 text-emerald-400" />
                      Sao lưu két sắt ngay (1 chạm)
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-400">
                      Tạo bản sao lưu toàn vẹn bằng SQLite Online Backup API và
                      tự động tính mã băm SHA-256 để kiểm chứng.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={backingUp}
                    onClick={() => void handleCreateBackup()}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-vault-accent px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-vault-accent-hover disabled:opacity-60"
                  >
                    <DatabaseBackup className="h-3.5 w-3.5" />
                    {backingUp ? "Đang sao lưu..." : "Sao lưu két sắt ngay"}
                  </button>
                </div>

                {backupResult && (
                  <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3.5 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>Sao lưu thành công và đã kiểm chứng SHA-256</span>
                    </div>

                    <div className="space-y-1.5 text-[11px]">
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                        <span className="w-24 shrink-0 text-slate-400">
                          Đường dẫn:
                        </span>
                        <span className="min-w-0 flex-1 break-all font-mono text-slate-200">
                          {backupResult.path}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                        <span className="w-24 shrink-0 text-slate-400">
                          Dung lượng:
                        </span>
                        <span className="font-mono text-slate-200">
                          {formatFileSize(backupResult.sizeBytes)} (
                          {backupResult.sizeBytes.toLocaleString("vi-VN")} bytes)
                        </span>
                      </div>
                      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                        <span className="w-24 shrink-0 text-slate-400">
                          SHA-256:
                        </span>
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <code className="min-w-0 flex-1 break-all rounded bg-vault-bg px-2 py-1 font-mono text-[11px] text-emerald-300">
                            {backupResult.sha256}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopySha256()}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-vault-border bg-vault-elevated px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                          >
                            {copiedSha ? (
                              <>
                                <ClipboardCheck className="h-3 w-3 text-emerald-400" />
                                Đã chép
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy SHA-256
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* CSV Import */}
              <section className="space-y-3 rounded-xl border border-vault-border bg-vault-bg/60 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <h3 className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                      <FileSpreadsheet className="h-4 w-4 text-sky-400" />
                      Nhập từ Chrome / Edge / KeePass (CSV)
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-400">
                      Di cư nhanh danh sách mật khẩu từ tệp CSV xuất ra từ trình
                      duyệt Chrome, Microsoft Edge hoặc KeePass vào két sắt mã
                      hóa.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={importingCsv}
                    onClick={() => void handleImportCsv()}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-60"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {importingCsv ? "Đang nhập CSV..." : "Chọn tệp CSV để nhập"}
                  </button>
                </div>

                {importSummary && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3.5 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-emerald-300">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>
                          Đã nhập {importSummary.imported} bản ghi, bỏ qua{" "}
                          {importSummary.skipped} dòng
                        </span>
                      </div>
                      {importSummary.errors.length > 0 && (
                        <ul className="mt-2 max-h-28 list-disc space-y-0.5 overflow-y-auto pl-5 text-[11px] text-slate-300">
                          {importSummary.errors.map((errLine, i) => (
                            <li key={i}>{errLine}</li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* Mandatory plaintext CSV deletion warning */}
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/15 px-3.5 py-3 text-xs text-amber-100"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                      <div className="space-y-1">
                        <p className="font-semibold text-amber-200">
                          Cảnh báo bảo mật: Hãy xóa vĩnh viễn tệp CSV bản rõ ngay!
                        </p>
                        <p className="leading-relaxed text-amber-100/90">
                          Tệp CSV xuất từ trình duyệt chứa toàn bộ mật khẩu ở
                          dạng văn bản thuần (không mã hóa). Sau khi kiểm tra dữ
                          liệu trong ICTC Vault, hãy xóa vĩnh viễn tệp CSV đó
                          khỏi máy tính (nhấn{" "}
                          <kbd className="rounded border border-amber-400/40 bg-amber-950/60 px-1 py-0.5 font-mono text-[10px]">
                            Shift+Delete
                          </kbd>{" "}
                          và dọn Thùng rác Windows).
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 4: SIGNED SOFTWARE UPDATE */}
          {tab === "update" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-vault-border bg-vault-bg/60 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-semibold text-slate-100">
                        Cập nhật ICTC Vault (Thủ công, xác thực chữ ký số)
                      </h3>
                      <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                        v{appVersion}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-400">
                      Ứng dụng giữ nguyên chế độ Offline-first và{" "}
                      <strong className="text-slate-200">
                        không tự động kết nối mạng ngầm
                      </strong>
                      . Chỉ khi bạn bấm nút bên cạnh, lõi Rust mới kiểm tra bản
                      phát hành mới trên GitHub và xác thực chữ ký số Ed25519
                      trước khi cài đặt.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={checkingUpdate || installingUpdate}
                    onClick={() => void handleCheckUpdate()}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-vault-border bg-vault-elevated px-3.5 py-2 text-xs font-semibold text-slate-100 transition hover:border-emerald-500/40 hover:bg-slate-800 disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${checkingUpdate ? "animate-spin" : ""}`}
                    />
                    {checkingUpdate
                      ? "Đang kiểm tra..."
                      : "Kiểm tra cập nhật"}
                  </button>
                </div>
              </div>

              {updateStatusMsg && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{updateStatusMsg}</span>
                </div>
              )}

              {updateError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{updateError}</span>
                </div>
              )}

              {availableUpdate && (
                <div className="space-y-3 rounded-xl border border-sky-500/35 bg-sky-500/10 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sky-200">
                        Phiên bản mới: v{availableUpdate.version}
                      </p>
                      {availableUpdate.date && (
                        <p className="text-[11px] text-slate-400">
                          Ngày phát hành: {availableUpdate.date}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={installingUpdate}
                      onClick={() => void handleInstallUpdate()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-vault-accent px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-vault-accent-hover disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {installingUpdate
                        ? "Đang tải & cài đặt..."
                        : "Tải & Cài đặt ngay"}
                    </button>
                  </div>

                  {availableUpdate.body && (
                    <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg border border-vault-border bg-vault-bg/80 p-3 font-sans text-[11px] leading-relaxed text-slate-300">
                      {availableUpdate.body}
                    </pre>
                  )}

                  {downloadProgress !== null && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-sky-200 tabular-nums">
                        <span>Tiến độ tải gói cài đặt đã ký số</span>
                        <span>{downloadProgress}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-vault-bg">
                        <div
                          className="h-full rounded-full bg-emerald-400 transition-all"
                          style={{ width: `${downloadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-end border-t border-vault-border px-5 py-3">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="rounded-lg border border-vault-border bg-vault-elevated px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
          >
            Đóng
          </button>
        </footer>
      </div>
    </div>
  );
}
