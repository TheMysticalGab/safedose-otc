// Looks up a scanned barcode and downloads its official label from DailyMed.
//
// 1. openFDA lists each label's barcode (UPC) and its DailyMed set ID, so an
//    exact barcode match is tried first. Many brands' barcodes don't contain
//    the NDC, so this catches products step 2 would miss.
// 2. If that fails, the NDC encoded in the barcode is looked up in DailyMed.
// 3. The label itself always comes from DailyMed.

import { normalizeBarcode } from './barcode';
import { findDoseLimits, DoseLimits } from './doseLimits';
import { parseSpl, ParsedLabel } from './splParser';

const DAILYMED = 'https://dailymed.nlm.nih.gov/dailymed/services/v2';
const OPENFDA_LABELS = 'https://api.fda.gov/drug/label.json';
const TIMEOUT_MS = 15000;

export type LabelResult = {
  setId: string;
  matchedBy: 'barcode' | 'ndc' | 'search';
  ndc: string | null;
  label: ParsedLabel;
  limits: DoseLimits;
  dailyMedUrl: string;
};

export class LookupError extends Error {
  constructor(
    message: string,
    readonly kind: 'not-found' | 'network' | 'unsupported',
  ) {
    super(message);
  }
}

async function get(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { signal: controller.signal });
  } catch {
    throw new LookupError('Could not reach the medication database. Check your internet connection.', 'network');
  } finally {
    clearTimeout(timer);
  }
}

/** openFDA: exact barcode -> DailyMed set ID. */
async function setIdFromBarcode(ean13: string): Promise<string | null> {
  const url = `${OPENFDA_LABELS}?search=openfda.upc:%22${ean13}%22&limit=1`;
  const res = await get(url);
  if (res.status === 404) return null; // openFDA's "no matches"
  if (!res.ok) throw new LookupError(`openFDA error ${res.status}`, 'network');
  const json = await res.json();
  const id = json?.results?.[0]?.openfda?.spl_set_id?.[0];
  return typeof id === 'string' ? id : null;
}

/** DailyMed: hyphenated NDC -> set ID. */
async function setIdFromNdc(ndc: string): Promise<string | null> {
  const res = await get(`${DAILYMED}/spls.json?ndc=${encodeURIComponent(ndc)}`);
  if (!res.ok) throw new LookupError(`DailyMed error ${res.status}`, 'network');
  const json = await res.json();
  const id = json?.data?.[0]?.setid;
  return typeof id === 'string' ? id : null;
}

// Labels already downloaded this session, so going back and forth is instant.
const labelCache = new Map<string, ParsedLabel>();

async function fetchLabel(setId: string): Promise<ParsedLabel> {
  const cached = labelCache.get(setId);
  if (cached) return cached;
  const res = await get(`${DAILYMED}/spls/${encodeURIComponent(setId)}.xml`);
  if (!res.ok) throw new LookupError(`DailyMed error ${res.status}`, 'network');
  const label = parseSpl(await res.text());
  labelCache.set(setId, label);
  return label;
}

export async function lookupBarcode(data: string): Promise<LabelResult> {
  const code = normalizeBarcode(data);
  if (!code.ean13 && code.ndcCandidates.length === 0) {
    throw new LookupError('This doesn’t look like a product barcode. Try the barcode on the box.', 'unsupported');
  }

  let setId: string | null = null;
  let matchedBy: LabelResult['matchedBy'] = 'barcode';
  let ndc: string | null = null;

  if (code.ean13) {
    try {
      setId = await setIdFromBarcode(code.ean13);
    } catch (e) {
      // openFDA being down shouldn't stop the DailyMed fallback.
      if (code.ndcCandidates.length === 0) throw e;
    }
  }

  if (!setId && code.ndcCandidates.length) {
    const hits = await Promise.all(code.ndcCandidates.map(setIdFromNdc));
    const i = hits.findIndex(Boolean);
    if (i >= 0) {
      setId = hits[i];
      matchedBy = 'ndc';
      ndc = code.ndcCandidates[i];
    }
  }

  if (!setId) {
    throw new LookupError('No DailyMed label was found for this barcode.', 'not-found');
  }

  return loadLabel(setId, matchedBy, ndc);
}

/** Download and read one label by its DailyMed set ID. */
export async function loadLabel(
  setId: string,
  matchedBy: LabelResult['matchedBy'] = 'search',
  ndc: string | null = null,
): Promise<LabelResult> {
  const label = await fetchLabel(setId);
  return {
    setId,
    matchedBy,
    ndc,
    label,
    limits: findDoseLimits(label),
    dailyMedUrl: `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${setId}`,
  };
}

export type SearchResult = {
  setId: string;
  name: string;
  /** Active ingredients, e.g. "Ibuprofen". */
  ingredients: string | null;
  /** Dosage form, e.g. "Tablet, coated". */
  form: string | null;
  company: string | null;
};

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** "ADVIL (IBUPROFEN) TABLET, COATED [HALEON US HOLDINGS LLC]" -> its parts. */
function parseTitle(title: string): Omit<SearchResult, 'setId'> {
  const m = title.match(/^(.*?)\s*\((.*)\)\s*(.*?)\s*\[([^\]]*)\]\s*$/);
  if (!m) return { name: title, ingredients: null, form: null, company: null };
  const [, name, ingredients, form, company] = m;
  return {
    name: name.trim() || title,
    ingredients: ingredients ? sentenceCase(ingredients) : null,
    form: form ? sentenceCase(form) : null,
    company: company || null,
  };
}

/** Search DailyMed by brand or ingredient name. */
export async function searchByName(query: string): Promise<SearchResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const res = await get(`${DAILYMED}/spls.json?drug_name=${encodeURIComponent(q)}&pagesize=30`);
  if (!res.ok) throw new LookupError(`DailyMed error ${res.status}`, 'network');
  const json = await res.json();
  const rows: { setid?: string; title?: string }[] = json?.data ?? [];
  return rows
    .filter((r) => r.setid && r.title)
    .map((r) => ({ setId: r.setid!, ...parseTitle(r.title!) }));
}
