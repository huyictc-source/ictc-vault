import { describe, expect, it } from "vitest";
import {
  extractVaultFilename,
  formatFileSize,
  getEntrySubtitle,
  getExpiryInfo,
  isExpiringOrExpired,
} from "./entryHelpers";
import type { VaultEntry } from "../types/vault";

describe("entryHelpers", () => {
  const fixedNow = new Date(2026, 4, 15); // 2026-05-15

  it("classifies expired, expiring today, soon (<=30d), and ok (>30d) dates", () => {
    expect(getExpiryInfo(null, fixedNow)).toEqual({
      status: "none",
      daysLeft: null,
      label: "",
    });

    const expired = getExpiryInfo("2026-05-10", fixedNow);
    expect(expired.status).toBe("expired");
    expect(expired.daysLeft).toBe(-5);
    expect(isExpiringOrExpired("2026-05-10", fixedNow)).toBe(true);

    const today = getExpiryInfo("2026-05-15", fixedNow);
    expect(today.status).toBe("soon");
    expect(today.daysLeft).toBe(0);
    expect(isExpiringOrExpired("2026-05-15", fixedNow)).toBe(true);

    const soon = getExpiryInfo("2026-06-14", fixedNow);
    expect(soon.status).toBe("soon");
    expect(soon.daysLeft).toBe(30);
    expect(isExpiringOrExpired("2026-06-14", fixedNow)).toBe(true);

    const ok = getExpiryInfo("2026-06-15", fixedNow);
    expect(ok.status).toBe("ok");
    expect(ok.daysLeft).toBe(31);
    expect(isExpiringOrExpired("2026-06-15", fixedNow)).toBe(false);
  });

  it("formats subtitles for each of the 4 ICTC entry categories", () => {
    const base = {
      id: "1",
      createdAt: 1_700_000_000,
      updatedAt: 1_700_000_000,
      deletedAt: null,
    };

    const gov: VaultEntry = {
      ...base,
      category: "gov_account",
      payload: {
        title: "DVC",
        favorite: false,
        tags: [],
        expiresAt: null,
        notes: "",
        data: {
          type: "gov_account",
          systemType: "Cổng DVC",
          url: "https://dichvucong.gov.vn",
          username: "admin_dvc",
          password: "secret",
          totpSecret: null,
          unitRole: "Quản trị",
        },
      },
    };
    expect(getEntrySubtitle(gov)).toBe("admin_dvc");

    const pin: VaultEntry = {
      ...base,
      category: "pin_token",
      payload: {
        title: "USB Token",
        favorite: false,
        tags: [],
        expiresAt: null,
        notes: "",
        data: {
          type: "pin_token",
          deviceName: "Token Lãnh đạo",
          pin: "123456",
          puk: "87654321",
          serialNumber: "SN-01",
          provider: "VGCA",
          issuedAt: null,
        },
      },
    };
    expect(getEntrySubtitle(pin)).toBe("VGCA • Token Lãnh đạo");

    const api: VaultEntry = {
      ...base,
      category: "api_key",
      payload: {
        title: "LGSP",
        favorite: false,
        tags: [],
        expiresAt: null,
        notes: "",
        data: {
          type: "api_key",
          serviceName: "Trục LGSP",
          environment: "Production",
          endpointUrl: "https://api.lgsp.gov.vn",
          apiKey: "key",
          secretKey: "sec",
          scopes: "read",
        },
      },
    };
    expect(getEntrySubtitle(api)).toBe("Trục LGSP • Production");

    const note: VaultEntry = {
      ...base,
      category: "secure_note",
      payload: {
        title: "Backup codes",
        favorite: false,
        tags: ["recovery", "server"],
        expiresAt: null,
        notes: "",
        data: {
          type: "secure_note",
          contentMarkdown: "code-1",
        },
      },
    };
    expect(getEntrySubtitle(note)).toBe("#recovery #server");
  });

  it("formats file sizes and vault filenames cleanly", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(2 * 1024 * 1024)).toBe("2.00 MB");
    expect(extractVaultFilename("D:\\Vaults\\coquan.ictcvault")).toBe(
      "coquan.ictcvault"
    );
    expect(extractVaultFilename("/home/user/ictc.ictcvault")).toBe(
      "ictc.ictcvault"
    );
  });
});
