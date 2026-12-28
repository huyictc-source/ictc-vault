import { describe, expect, it } from "vitest";
import { matchesEntryQuery, normalizeVietnamese } from "./vietnameseSearch";
import type { VaultEntry } from "../types/vault";

function makeGovEntry(overrides?: Partial<VaultEntry>): VaultEntry {
  return {
    id: "gov-1",
    category: "gov_account",
    payload: {
      title: "Cổng Dịch vụ công Quốc gia",
      favorite: true,
      tags: ["hành chính", "quốc gia"],
      expiresAt: null,
      notes: "Tài khoản cán bộ tiếp nhận hồ sơ",
      data: {
        type: "gov_account",
        systemType: "Cổng DVC",
        url: "https://dichvucong.gov.vn",
        username: "canbo_ictc",
        password: "SuperSecretPassword#999",
        totpSecret: "JBSWY3DPEHPK3PXP",
        unitRole: "Chuyên viên một cửa",
      },
    },
    createdAt: 1_700_000_000,
    updatedAt: 1_700_000_000,
    deletedAt: null,
    ...overrides,
  };
}

function makePinEntry(): VaultEntry {
  return {
    id: "pin-1",
    category: "pin_token",
    payload: {
      title: "Chữ ký số VNPT-CA",
      favorite: false,
      tags: ["usb-token", "ký số"],
      expiresAt: "2027-01-01",
      notes: "Token lãnh đạo đơn vị",
      data: {
        type: "pin_token",
        deviceName: "eToken PRO 72K",
        pin: "884422",
        puk: "991100",
        serialNumber: "SN-VNPT-2026",
        provider: "VNPT-CA",
        issuedAt: "2025-01-01",
      },
    },
    createdAt: 1_700_000_000,
    updatedAt: 1_700_000_000,
    deletedAt: null,
  };
}

function makeApiEntry(): VaultEntry {
  return {
    id: "api-1",
    category: "api_key",
    payload: {
      title: "Tích hợp trục LGSP",
      favorite: false,
      tags: ["lgsp", "kết nối"],
      expiresAt: null,
      notes: "Khóa môi trường sản xuất",
      data: {
        type: "api_key",
        serviceName: "Trục liên thông LGSP",
        environment: "production",
        endpointUrl: "https://lgsp.ictc.gov.vn/api",
        apiKey: "ak_live_do_not_match",
        secretKey: "sk_live_do_not_match",
        scopes: "read:all",
      },
    },
    createdAt: 1_700_000_000,
    updatedAt: 1_700_000_000,
    deletedAt: null,
  };
}

describe("normalizeVietnamese", () => {
  it("strips Vietnamese tone marks and lowercases text", () => {
    expect(normalizeVietnamese("Cổng Dịch vụ công Quốc gia")).toBe(
      "cong dich vu cong quoc gia"
    );
  });

  it("converts đ and Đ to d", () => {
    expect(normalizeVietnamese("Định danh điện tử")).toBe("dinh danh dien tu");
  });

  it("trims and collapses extra whitespace", () => {
    expect(normalizeVietnamese("  ĐĂNG NHẬP   HỆ THỐNG  ")).toBe(
      "dang nhap he thong"
    );
  });
});

describe("matchesEntryQuery", () => {
  it("matches accent-free Vietnamese queries against titles", () => {
    const govEntry = makeGovEntry();
    const pinEntry = makePinEntry();

    expect(matchesEntryQuery(govEntry, "cong dich vu cong")).toBe(true);
    expect(matchesEntryQuery(pinEntry, "chu ky so")).toBe(true);
    expect(matchesEntryQuery(govEntry, "dinh danh dien tu")).toBe(false);
    expect(matchesEntryQuery(pinEntry, "khong lien quan")).toBe(false);
  });

  it("matches non-secret metadata fields across categories", () => {
    const govEntry = makeGovEntry();
    const pinEntry = makePinEntry();
    const apiEntry = makeApiEntry();

    expect(matchesEntryQuery(govEntry, "canbo_ictc")).toBe(true);
    expect(matchesEntryQuery(govEntry, "hanh chinh")).toBe(true);
    expect(matchesEntryQuery(govEntry, "tiep nhan ho so")).toBe(true);
    expect(matchesEntryQuery(pinEntry, "sn-vnpt-2026")).toBe(true);
    expect(matchesEntryQuery(pinEntry, "etoken pro")).toBe(true);
    expect(matchesEntryQuery(apiEntry, "truc lien thong")).toBe(true);
    expect(matchesEntryQuery(apiEntry, "production")).toBe(true);
  });

  it("does not match secret values like passwords, PINs, or API keys", () => {
    const govEntry = makeGovEntry();
    const pinEntry = makePinEntry();
    const apiEntry = makeApiEntry();

    expect(matchesEntryQuery(govEntry, "SuperSecretPassword#999")).toBe(false);
    expect(matchesEntryQuery(pinEntry, "884422")).toBe(false);
    expect(matchesEntryQuery(pinEntry, "991100")).toBe(false);
    expect(matchesEntryQuery(apiEntry, "ak_live_do_not_match")).toBe(false);
    expect(matchesEntryQuery(apiEntry, "sk_live_do_not_match")).toBe(false);
  });

  it("matches everything when query is empty or whitespace", () => {
    expect(matchesEntryQuery(makeGovEntry(), "")).toBe(true);
    expect(matchesEntryQuery(makeGovEntry(), "   ")).toBe(true);
  });
});
