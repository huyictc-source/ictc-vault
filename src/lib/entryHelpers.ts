import type { EntryCategory, VaultEntry } from "../types/vault";

export interface CategoryMeta {
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  iconBgClass: string;
}

export const CATEGORY_META: Record<EntryCategory, CategoryMeta> = {
  gov_account: {
    label: "Tài khoản công vụ",
    shortLabel: "Công vụ",
    description: "Cổng DVC, phần mềm nghiệp vụ, email cơ quan, 2FA TOTP",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    iconBgClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/25",
  },
  pin_token: {
    label: "Mã PIN & Chứng thư số",
    shortLabel: "PIN & Token",
    description: "USB Token, HSM, chữ ký số Ban Cơ yếu / CA, mã PIN & PUK",
    badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-300",
    iconBgClass: "bg-sky-500/15 text-sky-400 border-sky-500/25",
  },
  api_key: {
    label: "Khóa API & Secret",
    shortLabel: "API & Secret",
    description: "Khóa tích hợp hệ thống, Secret Key, Endpoint, Scopes",
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    iconBgClass: "bg-amber-500/15 text-amber-400 border-amber-500/25",
  },
  secure_note: {
    label: "Ghi chú mật",
    shortLabel: "Ghi chú mật",
    description: "Mã khôi phục, cấu hình máy chủ, tài liệu mật mã hóa",
    badgeClass: "border-violet-500/30 bg-violet-500/10 text-violet-300",
    iconBgClass: "bg-violet-500/15 text-violet-400 border-violet-500/25",
  },
};

export type ExpiryStatus = "none" | "ok" | "soon" | "expired";

export interface ExpiryInfo {
  status: ExpiryStatus;
  daysLeft: number | null;
  label: string;
}

function parseDateOnly(dateStr: string): Date | null {
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const d = new Date(year, month - 1, day);
    if (!Number.isNaN(d.getTime())) {
      return d;
    }
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

export function getExpiryInfo(
  expiresAt: string | null,
  now: Date = new Date()
): ExpiryInfo {
  if (!expiresAt) {
    return { status: "none", daysLeft: null, label: "" };
  }

  const target = parseDateOnly(expiresAt);
  if (!target) {
    return { status: "none", daysLeft: null, label: "" };
  }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysLeft = Math.round(
    (target.getTime() - today.getTime()) / 86_400_000
  );

  if (daysLeft < 0) {
    return {
      status: "expired",
      daysLeft,
      label: `Quá hạn ${Math.abs(daysLeft)} ngày`,
    };
  }

  if (daysLeft === 0) {
    return {
      status: "soon",
      daysLeft: 0,
      label: "Hết hạn hôm nay",
    };
  }

  if (daysLeft <= 30) {
    return {
      status: "soon",
      daysLeft,
      label: `Còn ${daysLeft} ngày`,
    };
  }

  return {
    status: "ok",
    daysLeft,
    label: `Còn ${daysLeft} ngày`,
  };
}

export function isExpiringOrExpired(
  expiresAt: string | null,
  now: Date = new Date()
): boolean {
  const info = getExpiryInfo(expiresAt, now);
  return info.status === "expired" || info.status === "soon";
}

export function getEntrySubtitle(entry: VaultEntry): string {
  const { data } = entry.payload;
  switch (data.type) {
    case "gov_account":
      return (
        data.username ||
        data.systemType ||
        data.url ||
        "Chưa có tên đăng nhập"
      );
    case "pin_token":
      return (
        [data.provider, data.deviceName].filter(Boolean).join(" • ") ||
        data.serialNumber ||
        "Chứng thư số"
      );
    case "api_key":
      return (
        [data.serviceName, data.environment].filter(Boolean).join(" • ") ||
        data.endpointUrl ||
        "Khóa API"
      );
    case "secure_note":
      if (entry.payload.tags.length > 0) {
        return entry.payload.tags.map((t) => `#${t}`).join(" ");
      }
      return "Ghi chú mã hóa";
  }
}

export function formatDateTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return "—";
  const ms = ts < 1e12 ? ts * 1000 : ts;
  return new Date(ms).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateVi(dateStr: string | null): string {
  if (!dateStr) return "—";
  const target = parseDateOnly(dateStr);
  if (!target) return dateStr;
  return target.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getEnvBadgeClass(environment: string): string {
  const normalized = environment.trim().toLowerCase();
  if (normalized.includes("prod")) {
    return "border-rose-500/35 bg-rose-500/15 text-rose-300";
  }
  if (normalized.includes("stag") || normalized.includes("uat")) {
    return "border-amber-500/35 bg-amber-500/15 text-amber-300";
  }
  if (normalized.includes("dev") || normalized.includes("local")) {
    return "border-sky-500/35 bg-sky-500/15 text-sky-300";
  }
  return "border-slate-600/60 bg-slate-800/80 text-slate-300";
}

export function extractVaultFilename(vaultPath: string | null): string {
  if (!vaultPath) return "Phiên đang mở";
  const parts = vaultPath.split(/[\\/]/);
  return parts[parts.length - 1] || vaultPath;
}
