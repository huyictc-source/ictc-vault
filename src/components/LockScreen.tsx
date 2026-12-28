import { useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileKey2,
  FolderOpen,
  KeyRound,
  Lock,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  formatVaultError,
  pickKeyfile,
  pickVaultFile,
  saveKeyfile,
  saveVaultFile,
  tauriApi,
} from "../lib/tauriApi";
import { useVaultStore } from "../store/useVaultStore";

type LockTab = "unlock" | "create";

const LAST_VAULT_PATH_KEY = "ictc_vault_last_path";

function loadLastVaultPath(): string {
  try {
    return window.localStorage.getItem(LAST_VAULT_PATH_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveLastVaultPath(path: string): void {
  try {
    const trimmed = path.trim();
    if (trimmed.length > 0) {
      window.localStorage.setItem(LAST_VAULT_PATH_KEY, trimmed);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

interface PasswordStrength {
  bits: number;
  label: string;
  barWidth: string;
  barColor: string;
  textColor: string;
}

function estimatePasswordStrength(password: string): PasswordStrength {
  if (password.length === 0) {
    return {
      bits: 0,
      label: "Chưa nhập mật khẩu",
      barWidth: "0%",
      barColor: "bg-slate-700",
      textColor: "text-slate-400",
    };
  }

  let hasLower = false;
  let hasUpper = false;
  let hasDigit = false;
  let hasSymbol = false;
  let hasUnicode = false;

  for (const ch of password) {
    const code = ch.charCodeAt(0);
    if (code >= 97 && code <= 122) {
      hasLower = true;
    } else if (code >= 65 && code <= 90) {
      hasUpper = true;
    } else if (code >= 48 && code <= 57) {
      hasDigit = true;
    } else if (code <= 127) {
      hasSymbol = true;
    } else {
      hasUnicode = true;
    }
  }

  let pool = 0;
  if (hasLower) pool += 26;
  if (hasUpper) pool += 26;
  if (hasDigit) pool += 10;
  if (hasSymbol) pool += 32;
  if (hasUnicode) pool += 64;

  const bits = pool > 0 ? password.length * Math.log2(pool) : 0;

  if (bits < 50) {
    return {
      bits,
      label: `Yếu (${Math.round(bits)} bits — nên >= 12 ký tự hỗn hợp)`,
      barWidth: "25%",
      barColor: "bg-rose-500",
      textColor: "text-rose-400",
    };
  }
  if (bits < 75) {
    return {
      bits,
      label: `Trung bình (${Math.round(bits)} bits)`,
      barWidth: "55%",
      barColor: "bg-amber-500",
      textColor: "text-amber-400",
    };
  }
  if (bits < 100) {
    return {
      bits,
      label: `Mạnh (${Math.round(bits)} bits)`,
      barWidth: "80%",
      barColor: "bg-emerald-500",
      textColor: "text-emerald-400",
    };
  }
  return {
    bits,
    label: `Rất mạnh (${Math.round(bits)} bits)`,
    barWidth: "100%",
    barColor: "bg-teal-400",
    textColor: "text-teal-300",
  };
}

export function LockScreen() {
  const { createVault, unlockVault, status } = useVaultStore();

  const [tab, setTab] = useState<LockTab>("unlock");
  const [vaultPath, setVaultPath] = useState<string>(() => loadLastVaultPath());
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [keyfilePath, setKeyfilePath] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [generatingKeyfile, setGeneratingKeyfile] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const strength = estimatePasswordStrength(password);
  const guardActive = status?.screenCaptureGuard ?? true;

  const switchTab = (next: LockTab) => {
    setTab(next);
    setPassword("");
    setConfirmPassword("");
    setErrorMsg(null);
    setNoticeMsg(null);
  };

  const handleBrowseVault = async () => {
    setErrorMsg(null);
    try {
      const picked =
        tab === "unlock" ? await pickVaultFile() : await saveVaultFile();
      if (picked) {
        setVaultPath(picked);
      }
    } catch (err) {
      setErrorMsg(formatVaultError(err));
    }
  };

  const handleBrowseKeyfile = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const picked = await pickKeyfile();
      if (picked) {
        setKeyfilePath(picked);
      }
    } catch (err) {
      setErrorMsg(formatVaultError(err));
    }
  };

  const handleGenerateKeyfile = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setGeneratingKeyfile(true);
    try {
      const dest = await saveKeyfile();
      if (!dest) {
        return;
      }
      const createdPath = await tauriApi.generateKeyfile(dest);
      setKeyfilePath(createdPath);
      setNoticeMsg(
        "Đã tạo tệp khóa Keyfile 256-bit mới. Hãy sao lưu tệp này vào USB riêng biệt."
      );
    } catch (err) {
      setErrorMsg(formatVaultError(err));
    } finally {
      setGeneratingKeyfile(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);

    const trimmedPath = vaultPath.trim();
    if (!trimmedPath) {
      setErrorMsg("Vui lòng chọn đường dẫn tệp két sắt (.ictcvault).");
      return;
    }

    if (password.length === 0) {
      setErrorMsg("Vui lòng nhập Mật khẩu chính.");
      return;
    }

    if (tab === "create") {
      if (password.length < 8) {
        setErrorMsg("Mật khẩu chính cần tối thiểu 8 ký tự để đảm bảo an toàn.");
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg("Mật khẩu xác nhận không khớp.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const trimmedKeyfile = keyfilePath.trim() || null;
      if (tab === "unlock") {
        await unlockVault(trimmedPath, password, trimmedKeyfile);
      } else {
        await createVault(trimmedPath, password, trimmedKeyfile);
      }
      saveLastVaultPath(trimmedPath);
      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      setErrorMsg(formatVaultError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-vault-bg px-4 py-8 text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.09),_transparent_55%)]"
      />

      <div className="relative z-10 w-full max-w-[460px]">
        <header className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 shadow-lg shadow-emerald-950/40">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-50">
            ICTC Vault
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Két sắt Bảo mật Offline cho Cơ quan &amp; Kỹ thuật
          </p>
        </header>

        <section className="rounded-2xl border border-vault-border bg-vault-surface/95 p-6 shadow-2xl shadow-black/50 backdrop-blur">
          <div
            role="tablist"
            aria-label="Chế độ két sắt"
            className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-vault-border bg-vault-bg p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "unlock"}
              onClick={() => switchTab("unlock")}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
                tab === "unlock"
                  ? "bg-vault-elevated text-slate-50 shadow-sm ring-1 ring-slate-700/80"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Lock className="h-4 w-4" />
              Mở két sắt có sẵn
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "create"}
              onClick={() => switchTab("create")}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
                tab === "create"
                  ? "bg-vault-elevated text-slate-50 shadow-sm ring-1 ring-slate-700/80"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <PlusCircle className="h-4 w-4" />
              Tạo két sắt mới
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="vault-path"
                className="mb-1.5 block text-xs font-medium tracking-wide text-slate-300 uppercase"
              >
                Tệp két sắt (.ictcvault)
              </label>
              <div className="flex gap-2">
                <input
                  id="vault-path"
                  type="text"
                  value={vaultPath}
                  onChange={(e) => setVaultPath(e.target.value)}
                  placeholder={
                    tab === "unlock"
                      ? "Chọn tệp .ictcvault hiện có..."
                      : "Chọn vị trí lưu tệp .ictcvault mới..."
                  }
                  className="min-w-0 flex-1 rounded-lg border border-vault-border bg-vault-bg px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40"
                />
                <button
                  type="button"
                  onClick={handleBrowseVault}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-vault-border bg-vault-elevated px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
                  Chọn tệp
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="master-password"
                className="mb-1.5 block text-xs font-medium tracking-wide text-slate-300 uppercase"
              >
                Mật khẩu chính (Master Password)
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="master-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    tab === "unlock" ? "current-password" : "new-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu chính..."
                  className="w-full rounded-lg border border-vault-border bg-vault-bg py-2.5 pr-10 pl-9 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>

              {tab === "create" && (
                <div className="mt-2 space-y-1">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${strength.barColor}`}
                      style={{ width: strength.barWidth }}
                    />
                  </div>
                  <p className={`text-xs ${strength.textColor}`}>
                    {strength.label}
                  </p>
                </div>
              )}
            </div>

            {tab === "create" && (
              <div>
                <label
                  htmlFor="confirm-password"
                  className="mb-1.5 block text-xs font-medium tracking-wide text-slate-300 uppercase"
                >
                  Xác nhận mật khẩu chính
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu chính..."
                  className="w-full rounded-lg border border-vault-border bg-vault-bg px-3 py-2.5 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40"
                />
              </div>
            )}

            <div className="rounded-xl border border-vault-border/80 bg-vault-bg/60 p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                  <FileKey2 className="h-3.5 w-3.5 text-sky-400" />
                  Keyfile 2FA (Tùy chọn)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleBrowseKeyfile}
                    className="rounded-md border border-vault-border bg-vault-elevated px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                  >
                    Chọn Keyfile
                  </button>
                  {tab === "create" && (
                    <button
                      type="button"
                      disabled={generatingKeyfile}
                      onClick={handleGenerateKeyfile}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      {generatingKeyfile ? "Đang tạo..." : "Sinh 256-bit"}
                    </button>
                  )}
                </div>
              </div>

              {keyfilePath ? (
                <div className="flex items-center gap-2 rounded-lg border border-vault-border bg-vault-surface px-2.5 py-1.5">
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-300">
                    {keyfilePath}
                  </span>
                  <button
                    type="button"
                    onClick={() => setKeyfilePath("")}
                    aria-label="Gỡ Keyfile"
                    className="rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  {tab === "unlock"
                    ? "Chỉ chọn nếu két sắt được bảo vệ kèm tệp khóa Keyfile."
                    : "Kết hợp Mật khẩu chính + Keyfile vật lý để tăng cường bảo mật 2 yếu tố."}
                </p>
              )}
            </div>

            {noticeMsg && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{noticeMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-vault-accent px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-950/40 transition hover:bg-vault-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {tab === "unlock" ? (
                <>
                  <Lock className="h-4 w-4" />
                  {submitting ? "Đang giải mã két sắt..." : "Mở khóa két sắt"}
                </>
              ) : (
                <>
                  <PlusCircle className="h-4 w-4" />
                  {submitting
                    ? "Đang khởi tạo két sắt..."
                    : "Khởi tạo & Mở két sắt"}
                </>
              )}
            </button>
          </form>
        </section>

        <footer className="mt-5 flex justify-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-vault-border bg-vault-surface/80 px-3.5 py-1.5 text-[11px] font-medium text-slate-400">
            <span
              className={`h-2 w-2 rounded-full ${
                guardActive ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            <span>
              Offline-first &bull; AES-256-GCM &bull; Argon2id &bull; Chống chụp
              màn hình
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
