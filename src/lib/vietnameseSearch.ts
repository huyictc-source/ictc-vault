import type { VaultEntry } from "../types/vault";

export function normalizeVietnamese(text: string): string {
  return text
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

function collectSearchableFields(entry: VaultEntry): string[] {
  const fields: string[] = [
    entry.payload.title,
    entry.payload.notes,
    ...entry.payload.tags,
  ];

  const { data } = entry.payload;
  switch (data.type) {
    case "gov_account":
      fields.push(data.systemType, data.url, data.username, data.unitRole);
      break;
    case "pin_token":
      fields.push(data.deviceName, data.provider, data.serialNumber);
      break;
    case "api_key":
      fields.push(data.serviceName, data.endpointUrl, data.environment, data.scopes);
      break;
    case "secure_note":
      break;
  }

  return fields;
}

export function matchesEntryQuery(entry: VaultEntry, query: string): boolean {
  const normalizedQuery = normalizeVietnamese(query);
  if (normalizedQuery.length === 0) {
    return true;
  }

  const haystack = normalizeVietnamese(collectSearchableFields(entry).join(" "));
  const tokens = normalizedQuery.split(" ");
  return tokens.every((token) => haystack.includes(token));
}
