// Form 4 / 4/A XML -> normalized rows.
import { XMLParser } from "npm:fast-xml-parser@4.5.0";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  parseTagValue: false,
  trimValues: true,
  isArray: (name) =>
    ["reportingOwner", "nonDerivativeTransaction", "derivativeTransaction", "footnote"].includes(name),
});

export type Owner = {
  cik: number | null;
  name: string;
  title: string | null;
  isDirector: boolean;
  isOfficer: boolean;
  isTenPct: boolean;
  other: string | null;
};

export type Trade = {
  seq: number;
  security: string | null;
  derivative: boolean;
  trade_date: string | null;
  code: string | null;
  acq_disp: string | null;
  shares: number | null;
  price: number | null;
  shares_after: number | null;
  ownership: string | null;
};

export type ParsedForm4 = {
  formType: string;
  issuerCik: number | null;
  issuerName: string | null;
  ticker: string | null;
  owners: Owner[];
  planned: boolean;
  trades: Trade[];
};

// Values are either plain text or wrapped as <x><value>..</value><footnoteId/></x>
const val = (node: unknown): string | null => {
  if (node == null) return null;
  if (typeof node === "string") return node || null;
  if (typeof node === "object") {
    const v = (node as Record<string, unknown>).value ?? (node as Record<string, unknown>)["#text"];
    return typeof v === "string" ? (v || null) : v == null ? null : String(v);
  }
  return String(node);
};
const num = (node: unknown): number | null => {
  const s = val(node);
  if (s == null) return null;
  const n = Number(s.replace(/[,$\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const bool = (node: unknown): boolean => {
  const s = (val(node) ?? "").toLowerCase();
  return s === "1" || s === "true";
};
const date = (node: unknown): string | null => {
  const s = val(node);
  const m = s?.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
};

/** Pulls the ownershipDocument XML out of a full EDGAR submission .txt */
export function extractXml(submission: string): string | null {
  const m = submission.match(/<XML>\s*([\s\S]*?<ownershipDocument[\s\S]*?<\/ownershipDocument>)\s*<\/XML>/i);
  if (m) return m[1];
  const d = submission.match(/<ownershipDocument[\s\S]*?<\/ownershipDocument>/);
  return d ? d[0] : null;
}

export function parseForm4(xml: string): ParsedForm4 {
  const doc = parser.parse(xml).ownershipDocument;
  if (!doc) throw new Error("no ownershipDocument");

  const owners: Owner[] = (doc.reportingOwner ?? []).map((o: any) => {
    const rel = o.reportingOwnerRelationship ?? {};
    return {
      cik: num(o.reportingOwnerId?.rptOwnerCik),
      name: tidyName(val(o.reportingOwnerId?.rptOwnerName) ?? "Unknown"),
      title: val(rel.officerTitle),
      isDirector: bool(rel.isDirector),
      isOfficer: bool(rel.isOfficer),
      isTenPct: bool(rel.isTenPercentOwner),
      other: val(rel.otherText),
    };
  });

  const footnotes: string[] = (doc.footnotes?.footnote ?? []).map((f: any) =>
    typeof f === "string" ? f : String(f["#text"] ?? "")
  );
  // Planned (10b5-1) trades are pre-scheduled, so they carry little signal.
  const planned = bool(doc.aff10b5One) ||
    footnotes.some((f) => /10b5-?1/i.test(f) && !/\bnot\s+(made\s+|effected\s+|executed\s+)?pursuant/i.test(f));

  const trades: Trade[] = [];
  let seq = 0;
  const push = (t: any, derivative: boolean) => {
    const amt = t.transactionAmounts ?? {};
    trades.push({
      seq: seq++,
      security: val(t.securityTitle),
      derivative,
      trade_date: date(t.transactionDate),
      code: val(t.transactionCoding?.transactionCode),
      acq_disp: val(amt.transactionAcquiredDisposedCode),
      shares: num(amt.transactionShares),
      price: derivative ? num(amt.transactionPricePerShare) ?? num(t.conversionOrExercisePrice) : num(amt.transactionPricePerShare),
      shares_after: num(t.postTransactionAmounts?.sharesOwnedFollowingTransaction),
      ownership: val(t.ownershipNature?.directOrIndirectOwnership),
    });
  };
  for (const t of doc.nonDerivativeTable?.nonDerivativeTransaction ?? []) push(t, false);
  for (const t of doc.derivativeTable?.derivativeTransaction ?? []) push(t, true);

  const rawTicker = val(doc.issuer?.issuerTradingSymbol);
  const ticker = rawTicker && !/^(none|n\/a|na)$/i.test(rawTicker)
    ? rawTicker.toUpperCase().replace(/\s+/g, "")
    : null;

  return {
    formType: val(doc.documentType) ?? "4",
    issuerCik: num(doc.issuer?.issuerCik),
    issuerName: val(doc.issuer?.issuerName),
    ticker,
    owners,
    planned,
    trades,
  };
}

/** "SMITH JOHN A" -> "John A Smith" (EDGAR stores Last First Middle) */
export function tidyName(raw: string): string {
  const s = raw.replace(/\s+/g, " ").trim();
  const isEntity = /\b(LLC|L\.?P\.?|INC|CORP|CORPORATION|FUND|TRUST|HOLDINGS?|PARTNERS|CAPITAL|MANAGEMENT|GROUP|LTD|CO\.?|COMPANY|ADVISORS?|FOUNDATION|BANK|PLC|N\.?V\.?|S\.?A\.?|AG|GMBH|VENTURES?|INVESTMENTS?|ASSOCIATES|LLP)\b/i.test(s);
  const cap = (w: string) => w.length <= 3 && /^[IVX]+$/i.test(w) ? w.toUpperCase()
    : w.toLowerCase().replace(/(^|[-'’])([a-z])/g, (_, p, c) => p + c.toUpperCase());
  if (isEntity) return s.split(" ").map((w) => (w === w.toUpperCase() && w.length > 3 ? cap(w) : w)).join(" ");
  if (s.includes(",")) {
    const [last, rest] = s.split(",", 2);
    return `${rest.trim().split(" ").map(cap).join(" ")} ${last.trim().split(" ").map(cap).join(" ")}`.trim();
  }
  const parts = s.split(" ");
  if (parts.length < 2) return cap(s);
  const suffix = /^(JR\.?|SR\.?|II|III|IV)$/i.test(parts[parts.length - 1]) ? parts.pop()! : null;
  const [last, ...rest] = parts;
  return [...rest.map(cap), cap(last), suffix ? (suffix.length <= 3 && /^[IV]+$/i.test(suffix) ? suffix.toUpperCase() : cap(suffix)) : null]
    .filter(Boolean).join(" ");
}

/** Short role label shown in the feed */
export function roleLabel(o: Owner): string {
  if (o.title) {
    const t = o.title;
    if (/chief executive|\bceo\b/i.test(t)) return "CEO";
    if (/chief financial|\bcfo\b/i.test(t)) return "CFO";
    if (/chief operating|\bcoo\b/i.test(t)) return "COO";
    if (/president/i.test(t) && !/vice/i.test(t)) return "President";
    if (/chair/i.test(t)) return "Chair";
    return t.length > 28 ? t.slice(0, 27) + "…" : t;
  }
  if (o.isDirector) return "Director";
  if (o.isTenPct) return "10% Owner";
  if (o.isOfficer) return "Officer";
  return o.other ?? "Insider";
}
