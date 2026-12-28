import { useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Building2,
  Code2,
  Cpu,
  Eye,
  EyeOff,
  FileLock2,
  Save,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { CATEGORY_META } from "../lib/entryHelpers";
import { formatVaultError, tauriApi } from "../lib/tauriApi";
import { useVaultStore } from "../store/useVaultStore";
import type { EntryCategory, EntryData, VaultEntry } from "../types/vault";

interface EntryFormModalProps {
  isOpen: boolean;
  initialEntry: VaultEntry | null;
  defaultCategory: EntryCategory;
  onClose: () => void;
}

const CATEGORIES: EntryCategory[] = [
  "gov_account",
  "pin_token",
  "api_key",
  "secure_note",
];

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

export function EntryFormModal({
  isOpen,
  initialEntry,
  defaultCategory,
  onClose,
}: EntryFormModalProps) {
  const { upsertEntry, showToast } = useVaultStore();
  const isEditing = initialEntry !== null;

  const [category, setCategory] = useState<EntryCategory>(defaultCategory);
  const [title, setTitle] = useState("");
  const [favorite, setFavorite] = useState(false);
  const [tagsInput, setTagsInput] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [notes, setNotes] = useState("");

  // gov_account fields
  const [systemType, setSystemType] = useState("");
  const [url, setUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [totpSecret, setTotpSecret] = useState("");
  const [unitRole, setUnitRole] = useState("");

  // pin_token fields
  const [deviceName, setDeviceName] = useState("");
  const [provider, setProvider] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [pin, setPin] = useState("");
  const [puk, setPuk] = useState("");
  const [issuedAt, setIssuedAt] = useState("");

  // api_key fields
  const [serviceName, setServiceName] = useState("");
  const [environment, setEnvironment] = useState("Production");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [scopes, setScopes] = useState("");

  // secure_note fields
  const [contentMarkdown, setContentMarkdown] = useState("");

  // UI states
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [generatingField, setGeneratingField] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    setShowSecrets({});
    setErrorMsg(null);
    setSubmitting(false);
    setGeneratingField(null);

    if (initialEntry) {
      setCategory(initialEntry.category);
      setTitle(initialEntry.payload.title);
      setFavorite(initialEntry.payload.favorite);
      setTagsInput(initialEntry.payload.tags.join(", "));
      setExpiresAt(initialEntry.payload.expiresAt ?? "");
      setNotes(initialEntry.payload.notes);

      const { data } = initialEntry.payload;
      setSystemType(data.type === "gov_account" ? data.systemType : "");
      setUrl(data.type === "gov_account" ? data.url : "");
      setUsername(data.type === "gov_account" ? data.username : "");
      setPassword(data.type === "gov_account" ? data.password : "");
      setTotpSecret(
        data.type === "gov_account" ? (data.totpSecret ?? "") : ""
      );
      setUnitRole(data.type === "gov_account" ? data.unitRole : "");

      setDeviceName(data.type === "pin_token" ? data.deviceName : "");
      setProvider(data.type === "pin_token" ? data.provider : "");
      setSerialNumber(data.type === "pin_token" ? data.serialNumber : "");
      setPin(data.type === "pin_token" ? data.pin : "");
      setPuk(data.type === "pin_token" ? data.puk : "");
      setIssuedAt(data.type === "pin_token" ? (data.issuedAt ?? "") : "");

      setServiceName(data.type === "api_key" ? data.serviceName : "");
      setEnvironment(
        data.type === "api_key" ? data.environment || "Production" : "Production"
      );
      setEndpointUrl(data.type === "api_key" ? data.endpointUrl : "");
      setApiKey(data.type === "api_key" ? data.apiKey : "");
      setSecretKey(data.type === "api_key" ? data.secretKey : "");
      setScopes(data.type === "api_key" ? data.scopes : "");

      setContentMarkdown(
        data.type === "secure_note" ? data.contentMarkdown : ""
      );
    } else {
      setCategory(defaultCategory);
      setTitle("");
      setFavorite(false);
      setTagsInput("");
      setExpiresAt("");
      setNotes("");

      setSystemType("");
      setUrl("");
      setUsername("");
      setPassword("");
      setTotpSecret("");
      setUnitRole("");

      setDeviceName("");
      setProvider("");
      setSerialNumber("");
      setPin("");
      setPuk("");
      setIssuedAt("");

      setServiceName("");
      setEnvironment("Production");
      setEndpointUrl("");
      setApiKey("");
      setSecretKey("");
      setScopes("");

      setContentMarkdown("");
    }
  }, [isOpen, initialEntry, defaultCategory]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const toggleShowSecret = (key: string) => {
    setShowSecrets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleGeneratePassword = async () => {
    setGeneratingField("password");
    setErrorMsg(null);
    try {
      const generated = await tauriApi.generatePassword({
        length: 18,
        uppercase: true,
        lowercase: true,
        digits: true,
        symbols: true,
      });
      setPassword(generated);
      setShowSecrets((prev) => ({ ...prev, password: true }));
    } catch (err) {
      setErrorMsg(formatVaultError(err));
    } finally {
      setGeneratingField(null);
    }
  };

  const handleGeneratePin = async (target: "pin" | "puk", length: number) => {
    setGeneratingField(target);
    setErrorMsg(null);
    try {
      const generated = await tauriApi.generatePin(length);
      if (target === "pin") {
        setPin(generated);
      } else {
        setPuk(generated);
      }
      setShowSecrets((prev) => ({ ...prev, [target]: true }));
    } catch (err) {
      setErrorMsg(formatVaultError(err));
    } finally {
      setGeneratingField(null);
    }
  };

  const handleGenerateSecretKey = async () => {
    setGeneratingField("secretKey");
    setErrorMsg(null);
    try {
      const generated = await tauriApi.generateApiToken(32);
      setSecretKey(generated);
      setShowSecrets((prev) => ({ ...prev, secretKey: true }));
    } catch (err) {
      setErrorMsg(formatVaultError(err));
    } finally {
      setGeneratingField(null);
    }
  };

  const buildEntryData = (): EntryData => {
    switch (category) {
      case "gov_account":
        return {
          type: "gov_account",
          systemType: systemType.trim(),
          url: url.trim(),
          username: username.trim(),
          password,
          totpSecret: totpSecret.trim() || null,
          unitRole: unitRole.trim(),
        };
      case "pin_token":
        return {
          type: "pin_token",
          deviceName: deviceName.trim(),
          pin,
          puk,
          serialNumber: serialNumber.trim(),
          provider: provider.trim(),
          issuedAt: issuedAt.trim() || null,
        };
      case "api_key":
        return {
          type: "api_key",
          serviceName: serviceName.trim(),
          environment: environment.trim() || "Production",
          endpointUrl: endpointUrl.trim(),
          apiKey: apiKey.trim(),
          secretKey,
          scopes: scopes.trim(),
        };
      case "secure_note":
        return {
          type: "secure_note",
          contentMarkdown,
        };
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMsg("Vui lòng nhập tiêu đề bản ghi.");
      return;
    }

    const tags = tagsInput
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    const nowSec = Math.floor(Date.now() / 1000);
    const nextEntry: VaultEntry = {
      id: initialEntry?.id ?? crypto.randomUUID(),
      category,
      payload: {
        title: trimmedTitle,
        favorite,
        tags,
        expiresAt: expiresAt.trim() || null,
        notes: notes.trim(),
        data: buildEntryData(),
      },
      createdAt: initialEntry?.createdAt ?? nowSec,
      updatedAt: nowSec,
      deletedAt: initialEntry?.deletedAt ?? null,
    };

    setSubmitting(true);
    try {
      await upsertEntry(nextEntry);
      showToast(
        isEditing
          ? "Đã cập nhật bản ghi thành công."
          : "Đã tạo và mã hóa bản ghi mới.",
        "success"
      );
      onClose();
    } catch (err) {
      setErrorMsg(formatVaultError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    "w-full rounded-lg border border-vault-border bg-vault-bg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40";
  const labelClass =
    "mb-1 block text-[11px] font-medium text-slate-300";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="entry-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-vault-border bg-vault-surface shadow-2xl shadow-black/60">
        {/* Modal Header */}
        <header className="flex items-center justify-between border-b border-vault-border px-5 py-3.5">
          <div>
            <h2
              id="entry-modal-title"
              className="text-sm font-semibold text-slate-50"
            >
              {isEditing ? "Chỉnh sửa bản ghi" : "Thêm bản ghi bảo mật mới"}
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {CATEGORY_META[category].description}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Đóng biểu mẫu"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Modal Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col overflow-hidden"
        >
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {/* Category Picker */}
            <div>
              <span className={labelClass}>Loại bản ghi</span>
              {isEditing ? (
                <div className="inline-flex items-center gap-2 rounded-lg border border-vault-border bg-vault-bg/70 px-3 py-1.5 text-xs font-medium text-slate-200">
                  <CategoryIcon
                    category={category}
                    className="h-3.5 w-3.5 text-emerald-400"
                  />
                  <span>{CATEGORY_META[category].label}</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-medium transition ${
                          active
                            ? "border-emerald-500/50 bg-emerald-500/12 text-emerald-300"
                            : "border-vault-border bg-vault-bg/60 text-slate-400 hover:border-slate-600 hover:text-slate-200"
                        }`}
                      >
                        <CategoryIcon
                          category={cat}
                          className="h-3.5 w-3.5 shrink-0"
                        />
                        <span className="truncate">
                          {CATEGORY_META[cat].shortLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Title + Favorite */}
            <div className="flex items-end gap-2.5">
              <div className="min-w-0 flex-1">
                <label htmlFor="entry-title" className={labelClass}>
                  Tiêu đề bản ghi <span className="text-rose-400">*</span>
                </label>
                <input
                  id="entry-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Cổng DVC Quốc gia — Cán bộ xử lý"
                  className={inputClass}
                />
              </div>
              <button
                type="button"
                onClick={() => setFavorite((prev) => !prev)}
                aria-pressed={favorite}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  favorite
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                    : "border-vault-border bg-vault-bg text-slate-400 hover:text-slate-200"
                }`}
              >
                <Star
                  className={`h-3.5 w-3.5 ${
                    favorite ? "fill-amber-400 text-amber-400" : ""
                  }`}
                />
                Yêu thích
              </button>
            </div>

            {/* Template 1: Gov Account */}
            {category === "gov_account" && (
              <div className="space-y-3 rounded-xl border border-vault-border/80 bg-vault-bg/40 p-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="gov-system" className={labelClass}>
                      Hệ thống / Phần mềm
                    </label>
                    <input
                      id="gov-system"
                      type="text"
                      value={systemType}
                      onChange={(e) => setSystemType(e.target.value)}
                      placeholder="VD: Cổng DVC, Quản lý văn bản, Email..."
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="gov-unit" className={labelClass}>
                      Đơn vị / Vai trò
                    </label>
                    <input
                      id="gov-unit"
                      type="text"
                      value={unitRole}
                      onChange={(e) => setUnitRole(e.target.value)}
                      placeholder="VD: Phòng CNTT — Quản trị hệ thống"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="gov-url" className={labelClass}>
                      Đường dẫn (URL)
                    </label>
                    <input
                      id="gov-url"
                      type="text"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://dichvucong.gov.vn"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label htmlFor="gov-username" className={labelClass}>
                      Tên đăng nhập
                    </label>
                    <input
                      id="gov-username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="canbo.ictc@gov.vn"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor="gov-password"
                      className="text-[11px] font-medium text-slate-300"
                    >
                      Mật khẩu
                    </label>
                    <button
                      type="button"
                      disabled={generatingField !== null}
                      onClick={() => void handleGeneratePassword()}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      {generatingField === "password"
                        ? "Đang sinh..."
                        : "Sinh mật khẩu CSPRNG"}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="gov-password"
                      type={showSecrets.password ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Nhập hoặc sinh mật khẩu mạnh..."
                      className={`${inputClass} pr-9 font-mono`}
                    />
                    <button
                      type="button"
                      onClick={() => toggleShowSecret("password")}
                      aria-label={
                        showSecrets.password ? "Ẩn mật khẩu" : "Hiện mật khẩu"
                      }
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                    >
                      {showSecrets.password ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="gov-totp" className={labelClass}>
                    Khóa bí mật TOTP 2FA (Base32 — tùy chọn)
                  </label>
                  <div className="relative">
                    <input
                      id="gov-totp"
                      type={showSecrets.totpSecret ? "text" : "password"}
                      value={totpSecret}
                      onChange={(e) => setTotpSecret(e.target.value)}
                      placeholder="VD: JBSWY3DPEHPK3PXP"
                      className={`${inputClass} pr-9 font-mono uppercase`}
                    />
                    <button
                      type="button"
                      onClick={() => toggleShowSecret("totpSecret")}
                      aria-label={
                        showSecrets.totpSecret
                          ? "Ẩn khóa TOTP"
                          : "Hiện khóa TOTP"
                      }
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                    >
                      {showSecrets.totpSecret ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Template 2: PIN & Token */}
            {category === "pin_token" && (
              <div className="space-y-3 rounded-xl border border-vault-border/80 bg-vault-bg/40 p-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="pin-device" className={labelClass}>
                      Tên thiết bị / USB Token
                    </label>
                    <input
                      id="pin-device"
                      type="text"
                      value={deviceName}
                      onChange={(e) => setDeviceName(e.target.value)}
                      placeholder="VD: USB Token VGCA Lãnh đạo"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="pin-provider" className={labelClass}>
                      Nhà cung cấp (CA)
                    </label>
                    <input
                      id="pin-provider"
                      type="text"
                      value={provider}
                      onChange={(e) => setProvider(e.target.value)}
                      placeholder="VD: Ban Cơ yếu Chính phủ, VNPT-CA"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="pin-serial" className={labelClass}>
                      Số Serial chứng thư số
                    </label>
                    <input
                      id="pin-serial"
                      type="text"
                      value={serialNumber}
                      onChange={(e) => setSerialNumber(e.target.value)}
                      placeholder="VD: 5401-01A9-88F2-..."
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label htmlFor="pin-issued" className={labelClass}>
                      Ngày cấp
                    </label>
                    <input
                      id="pin-issued"
                      type="date"
                      value={issuedAt}
                      onChange={(e) => setIssuedAt(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label
                        htmlFor="pin-code"
                        className="text-[11px] font-medium text-slate-300"
                      >
                        Mã PIN
                      </label>
                      <button
                        type="button"
                        disabled={generatingField !== null}
                        onClick={() => void handleGeneratePin("pin", 6)}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-50"
                      >
                        <Sparkles className="h-3 w-3" />
                        Sinh PIN 6 số
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="pin-code"
                        type={showSecrets.pin ? "text" : "password"}
                        value={pin}
                        onChange={(e) => setPin(e.target.value)}
                        placeholder="Nhập mã PIN..."
                        className={`${inputClass} pr-9 font-mono`}
                      />
                      <button
                        type="button"
                        onClick={() => toggleShowSecret("pin")}
                        aria-label={
                          showSecrets.pin ? "Ẩn mã PIN" : "Hiện mã PIN"
                        }
                        className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                      >
                        {showSecrets.pin ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label
                        htmlFor="puk-code"
                        className="text-[11px] font-medium text-slate-300"
                      >
                        Mã PUK
                      </label>
                      <button
                        type="button"
                        disabled={generatingField !== null}
                        onClick={() => void handleGeneratePin("puk", 8)}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-50"
                      >
                        <Sparkles className="h-3 w-3" />
                        Sinh PUK 8 số
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="puk-code"
                        type={showSecrets.puk ? "text" : "password"}
                        value={puk}
                        onChange={(e) => setPuk(e.target.value)}
                        placeholder="Nhập mã PUK..."
                        className={`${inputClass} pr-9 font-mono`}
                      />
                      <button
                        type="button"
                        onClick={() => toggleShowSecret("puk")}
                        aria-label={
                          showSecrets.puk ? "Ẩn mã PUK" : "Hiện mã PUK"
                        }
                        className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                      >
                        {showSecrets.puk ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Template 3: API Key & Secret */}
            {category === "api_key" && (
              <div className="space-y-3 rounded-xl border border-vault-border/80 bg-vault-bg/40 p-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="api-service" className={labelClass}>
                      Dịch vụ / Dự án
                    </label>
                    <input
                      id="api-service"
                      type="text"
                      value={serviceName}
                      onChange={(e) => setServiceName(e.target.value)}
                      placeholder="VD: Trục LGSP, SMS Brandname..."
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="api-env" className={labelClass}>
                      Môi trường
                    </label>
                    <select
                      id="api-env"
                      value={environment}
                      onChange={(e) => setEnvironment(e.target.value)}
                      className={inputClass}
                    >
                      <option value="Production">Production</option>
                      <option value="Staging">Staging</option>
                      <option value="Dev">Dev</option>
                      <option value="Internal">Internal</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="api-endpoint" className={labelClass}>
                    Endpoint URL
                  </label>
                  <input
                    id="api-endpoint"
                    type="text"
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder="https://api.lgsp.gov.vn/v2"
                    className={`${inputClass} font-mono`}
                  />
                </div>

                <div>
                  <label htmlFor="api-key" className={labelClass}>
                    API Key / Client ID
                  </label>
                  <input
                    id="api-key"
                    type="text"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="Nhập API Key..."
                    className={`${inputClass} font-mono`}
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor="api-secret"
                      className="text-[11px] font-medium text-slate-300"
                    >
                      Secret Key
                    </label>
                    <button
                      type="button"
                      disabled={generatingField !== null}
                      onClick={() => void handleGenerateSecretKey()}
                      className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      {generatingField === "secretKey"
                        ? "Đang sinh..."
                        : "Sinh Secret 32-byte"}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="api-secret"
                      type={showSecrets.secretKey ? "text" : "password"}
                      value={secretKey}
                      onChange={(e) => setSecretKey(e.target.value)}
                      placeholder="Nhập hoặc sinh Secret Key..."
                      className={`${inputClass} pr-9 font-mono`}
                    />
                    <button
                      type="button"
                      onClick={() => toggleShowSecret("secretKey")}
                      aria-label={
                        showSecrets.secretKey
                          ? "Ẩn Secret Key"
                          : "Hiện Secret Key"
                      }
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                    >
                      {showSecrets.secretKey ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="api-scopes" className={labelClass}>
                    Phạm vi quyền (Scopes)
                  </label>
                  <input
                    id="api-scopes"
                    type="text"
                    value={scopes}
                    onChange={(e) => setScopes(e.target.value)}
                    placeholder="VD: read:citizen, write:records"
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>
            )}

            {/* Template 4: Secure Note */}
            {category === "secure_note" && (
              <div className="rounded-xl border border-vault-border/80 bg-vault-bg/40 p-3.5">
                <label htmlFor="note-content" className={labelClass}>
                  Nội dung ghi chú mật
                </label>
                <textarea
                  id="note-content"
                  rows={8}
                  value={contentMarkdown}
                  onChange={(e) => setContentMarkdown(e.target.value)}
                  placeholder="Nhập mã khôi phục, thông tin cấu hình máy chủ hoặc nội dung nhạy cảm..."
                  className={`${inputClass} resize-y font-mono leading-relaxed`}
                />
              </div>
            )}

            {/* Common metadata: Tags, Expiry, Notes */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="entry-tags" className={labelClass}>
                  Thẻ phân loại (cách nhau bằng dấu phẩy)
                </label>
                <input
                  id="entry-tags"
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="VD: dvc, quantri, phong-cntt"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="entry-expiry" className={labelClass}>
                  {category === "api_key"
                    ? "Ngày xoay vòng / Hết hạn"
                    : "Ngày hết hạn (tùy chọn)"}
                </label>
                <input
                  id="entry-expiry"
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label htmlFor="entry-notes" className={labelClass}>
                Ghi chú bổ sung
              </label>
              <textarea
                id="entry-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Thông tin liên hệ hỗ trợ, quy trình cấp lại hoặc lưu ý bảo mật..."
                className={`${inputClass} resize-y`}
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Modal Footer */}
          <footer className="flex items-center justify-end gap-2 border-t border-vault-border bg-vault-surface/90 px-5 py-3">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-vault-border bg-vault-elevated px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-slate-100"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-vault-accent px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-vault-accent-hover disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {submitting
                ? "Đang mã hóa & lưu..."
                : isEditing
                  ? "Lưu thay đổi"
                  : "Lưu bản ghi"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
