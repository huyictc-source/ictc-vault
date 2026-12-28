import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Copy,
  HeartPulse,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { CATEGORY_META } from "../lib/entryHelpers";
import { formatVaultError } from "../lib/tauriApi";
import { useVaultStore } from "../store/useVaultStore";
import type {
  EntryCategory,
  HealthIssue,
  HealthIssueKind,
} from "../types/vault";

type IssueFilter = "all" | HealthIssueKind;

const ISSUE_META: Record<
  HealthIssueKind,
  {
    label: string;
    badgeClass: string;
    iconColor: string;
  }
> = {
  weak_password: {
    label: "Mật khẩu yếu",
    badgeClass: "border-rose-500/35 bg-rose-500/15 text-rose-300",
    iconColor: "text-rose-400",
  },
  reused_password: {
    label: "Mật khẩu trùng lặp",
    badgeClass: "border-amber-500/35 bg-amber-500/15 text-amber-300",
    iconColor: "text-amber-400",
  },
  expiring_soon: {
    label: "Sắp hết hạn",
    badgeClass: "border-amber-500/35 bg-amber-500/15 text-amber-300",
    iconColor: "text-amber-400",
  },
  expired: {
    label: "Đã quá hạn",
    badgeClass: "border-rose-500/35 bg-rose-500/15 text-rose-300",
    iconColor: "text-rose-400",
  },
};

function IssueIcon({
  kind,
  className,
}: {
  kind: HealthIssueKind;
  className?: string;
}) {
  switch (kind) {
    case "weak_password":
      return <KeyRound className={className} />;
    case "reused_password":
      return <Copy className={className} />;
    case "expiring_soon":
      return <Clock className={className} />;
    case "expired":
      return <ShieldAlert className={className} />;
  }
}

function getScoreStyle(score: number) {
  if (score >= 80) {
    return {
      label: "An toàn tốt",
      description:
        "Két sắt đang ở trạng thái bảo mật cao. Tiếp tục duy trì mật khẩu mạnh và duy nhất.",
      strokeColor: "#10b981",
      textClass: "text-emerald-400",
      badgeClass: "border-emerald-500/30 bg-emerald-500/12 text-emerald-300",
      barClass: "bg-emerald-500",
    };
  }
  if (score >= 50) {
    return {
      label: "Cần cải thiện",
      description:
        "Phát hiện một số mật khẩu yếu, trùng lặp hoặc sắp hết hạn cần rà soát sớm.",
      strokeColor: "#f59e0b",
      textClass: "text-amber-400",
      badgeClass: "border-amber-500/30 bg-amber-500/12 text-amber-300",
      barClass: "bg-amber-500",
    };
  }
  return {
    label: "Rủi ro cao",
    description:
      "Nhiều bản ghi đang có rủi ro bảo mật nghiêm trọng. Nên thay đổi mật khẩu ngay.",
    strokeColor: "#ef4444",
    textClass: "text-rose-400",
    badgeClass: "border-rose-500/30 bg-rose-500/12 text-rose-300",
    barClass: "bg-rose-500",
  };
}

function getCategoryLabel(category: string): string {
  if (category in CATEGORY_META) {
    return CATEGORY_META[category as EntryCategory].shortLabel;
  }
  return category;
}

export function HealthDashboard() {
  const { healthReport, refreshHealthReport, setFilter, selectEntry } =
    useVaultStore();

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [issueFilter, setIssueFilter] = useState<IssueFilter>("all");

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await refreshHealthReport();
    } catch (err) {
      setErrorMsg(formatVaultError(err));
    } finally {
      setLoading(false);
    }
  }, [refreshHealthReport]);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const filteredIssues = useMemo<HealthIssue[]>(() => {
    if (!healthReport) return [];
    if (issueFilter === "all") return healthReport.issues;
    return healthReport.issues.filter((item) => item.kind === issueFilter);
  }, [healthReport, issueFilter]);

  const handleOpenIssueEntry = (entryId: string) => {
    setFilter("all");
    selectEntry(entryId);
  };

  const score = healthReport?.score ?? 0;
  const clampedScore = Math.max(0, Math.min(100, score));
  const scoreStyle = getScoreStyle(clampedScore);

  const ringRadius = 44;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    ringCircumference - (clampedScore / 100) * ringCircumference;

  const statCards: Array<{
    kind: HealthIssueKind;
    title: string;
    count: number;
    hint: string;
    tone: "rose" | "amber";
  }> = [
    {
      kind: "weak_password",
      title: "Mật khẩu yếu",
      count: healthReport?.weakCount ?? 0,
      hint: "Entropy thấp hoặc quá ngắn",
      tone: "rose",
    },
    {
      kind: "reused_password",
      title: "Mật khẩu trùng lặp",
      count: healthReport?.reusedCount ?? 0,
      hint: "Dùng chung trên nhiều hệ thống",
      tone: "amber",
    },
    {
      kind: "expiring_soon",
      title: "Sắp hết hạn (≤ 30 ngày)",
      count: healthReport?.expiringSoonCount ?? 0,
      hint: "Cần lên lịch gia hạn / đổi mới",
      tone: "amber",
    },
    {
      kind: "expired",
      title: "Đã quá hạn",
      count: healthReport?.expiredCount ?? 0,
      hint: "Đã vượt ngày hết hạn",
      tone: "rose",
    },
  ];

  return (
    <main className="flex flex-1 flex-col overflow-hidden bg-vault-bg">
      {/* Header */}
      <header className="flex items-center justify-between gap-4 border-b border-vault-border bg-vault-surface/60 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
            <HeartPulse className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-50">
              Sức khỏe bảo mật két sắt
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Đánh giá độ mạnh mật khẩu, phát hiện tái sử dụng và cảnh báo thời
              hạn chứng thư / khóa (phân tích 100% cục bộ).
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadHealth()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-vault-border bg-vault-elevated px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Đang quét..." : "Làm mới"}
        </button>
      </header>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-5xl space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!healthReport && loading ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-vault-border bg-vault-surface/60 py-16 text-center">
              <RefreshCw className="mb-3 h-6 w-6 animate-spin text-emerald-400" />
              <p className="text-sm font-medium text-slate-200">
                Đang phân tích sức khỏe bảo mật...
              </p>
            </div>
          ) : healthReport ? (
            <>
              {/* Score Overview Card */}
              <section className="rounded-2xl border border-vault-border bg-vault-surface/80 p-5">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  {/* Radial Score Ring */}
                  <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
                    <svg
                      className="h-28 w-28 -rotate-90"
                      viewBox="0 0 104 104"
                      aria-hidden="true"
                    >
                      <circle
                        cx="52"
                        cy="52"
                        r={ringRadius}
                        fill="none"
                        stroke="#1e293b"
                        strokeWidth="8"
                      />
                      <circle
                        cx="52"
                        cy="52"
                        r={ringRadius}
                        fill="none"
                        stroke={scoreStyle.strokeColor}
                        strokeWidth="8"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringOffset}
                        className="transition-all duration-500 ease-out"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span
                        className={`text-2xl font-bold tabular-nums ${scoreStyle.textClass}`}
                      >
                        {clampedScore}
                      </span>
                      <span className="text-[10px] font-medium text-slate-400">
                        / 100 điểm
                      </span>
                    </div>
                  </div>

                  {/* Score Details */}
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-sm font-semibold text-slate-100">
                        Điểm sức khỏe bảo mật
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${scoreStyle.badgeClass}`}
                      >
                        {clampedScore >= 80 ? (
                          <ShieldCheck className="h-3 w-3" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" />
                        )}
                        {scoreStyle.label}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-400">
                      {scoreStyle.description}
                    </p>

                    <div className="space-y-1.5 pt-1">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${scoreStyle.barClass}`}
                          style={{ width: `${clampedScore}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          Đã kiểm tra{" "}
                          <strong className="text-slate-200 tabular-nums">
                            {healthReport.totalEntries}
                          </strong>{" "}
                          bản ghi hoạt động
                        </span>
                        <span>
                          Tổng cảnh báo:{" "}
                          <strong className="text-slate-200 tabular-nums">
                            {healthReport.issues.length}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* 4 Stat Cards */}
              <section
                aria-label="Thống kê cảnh báo bảo mật"
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
              >
                {statCards.map((card) => {
                  const isActive = issueFilter === card.kind;
                  const hasIssues = card.count > 0;
                  const countClass = !hasIssues
                    ? "text-emerald-400"
                    : card.tone === "rose"
                      ? "text-rose-400"
                      : "text-amber-400";

                  return (
                    <button
                      key={card.kind}
                      type="button"
                      onClick={() =>
                        setIssueFilter((prev) =>
                          prev === card.kind ? "all" : card.kind
                        )
                      }
                      className={`flex flex-col rounded-xl border p-4 text-left transition ${
                        isActive
                          ? "border-emerald-500/50 bg-emerald-500/10 ring-1 ring-emerald-500/30"
                          : "border-vault-border bg-vault-surface/80 hover:border-slate-600 hover:bg-vault-elevated/70"
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-300">
                          {card.title}
                        </span>
                        <IssueIcon
                          kind={card.kind}
                          className={`h-4 w-4 shrink-0 ${
                            hasIssues
                              ? ISSUE_META[card.kind].iconColor
                              : "text-slate-500"
                          }`}
                        />
                      </div>
                      <span
                        className={`mt-2 text-2xl font-bold tabular-nums ${countClass}`}
                      >
                        {card.count}
                      </span>
                      <span className="mt-1 text-[11px] text-slate-500">
                        {card.hint}
                      </span>
                    </button>
                  );
                })}
              </section>

              {/* Issues List */}
              <section className="rounded-2xl border border-vault-border bg-vault-surface/80">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-vault-border px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Danh sách cảnh báo chi tiết
                    </h3>
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300 tabular-nums">
                      {filteredIssues.length}
                    </span>
                  </div>

                  {issueFilter !== "all" && (
                    <button
                      type="button"
                      onClick={() => setIssueFilter("all")}
                      className="rounded-md border border-vault-border bg-vault-bg px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-600 hover:text-slate-100"
                    >
                      Hiển thị tất cả cảnh báo
                    </button>
                  )}
                </div>

                {filteredIssues.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                    <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
                      <CheckCircle2 className="h-5 w-5" />
                    </div>
                    <p className="text-sm font-medium text-slate-100">
                      {issueFilter === "all"
                        ? "Không phát hiện cảnh báo bảo mật nào"
                        : "Không có cảnh báo thuộc nhóm đang lọc"}
                    </p>
                    <p className="mt-1 max-w-md text-xs text-slate-400">
                      {issueFilter === "all"
                        ? "Tất cả mật khẩu và chứng thư số trong két sắt đều đang đáp ứng tiêu chuẩn an toàn."
                        : "Chọn nhóm khác hoặc nhấn Hiển thị tất cả cảnh báo để xem toàn bộ."}
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-vault-border/80">
                    {filteredIssues.map((issue, idx) => {
                      const meta = ISSUE_META[issue.kind];
                      return (
                        <li
                          key={`${issue.entryId}-${issue.kind}-${idx}`}
                          className="flex flex-col gap-3 px-5 py-3.5 transition hover:bg-vault-elevated/40 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                              >
                                <IssueIcon
                                  kind={issue.kind}
                                  className="h-3 w-3"
                                />
                                {meta.label}
                              </span>
                              <span className="truncate text-xs font-semibold text-slate-100">
                                {issue.entryTitle}
                              </span>
                              <span className="rounded border border-vault-border bg-vault-bg px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                                {getCategoryLabel(issue.category)}
                              </span>
                            </div>
                            <p className="text-xs leading-relaxed text-slate-400">
                              {issue.detail}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleOpenIssueEntry(issue.entryId)}
                            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20"
                          >
                            Mở bản ghi
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </main>
  );
}
