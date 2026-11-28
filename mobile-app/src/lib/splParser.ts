// Parses a DailyMed SPL (Structured Product Labeling) XML document into
// plain sections that the app can display.

import { XMLParser } from 'fast-xml-parser';

// --- Output types ---------------------------------------------------------

export type LabelBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'table'; rows: string[][] };

export type LabelSection = {
  /** LOINC section code, e.g. 34068-7 for Directions. */
  code: string;
  title: string;
  /** 0 for top-level sections, 1+ for subsections (e.g. "Stop use" in Warnings). */
  depth: number;
  blocks: LabelBlock[];
};

export type ParsedLabel = {
  title: string;
  /** False for prescription and other non-OTC labels. */
  isOtc: boolean;
  productName: string | null;
  genericName: string | null;
  manufacturer: string | null;
  /** Label version date as YYYY-MM-DD. */
  effectiveDate: string | null;
  sections: LabelSection[];
};

// LOINC codes for sections the app cares about.
export const SECTION = {
  activeIngredient: '55106-9',
  purpose: '55105-1',
  uses: '34067-9',
  warnings: '34071-1',
  doNotUse: '50570-1',
  askDoctor: '50569-3',
  askDoctorOrPharmacist: '50568-5',
  whenUsing: '50567-7',
  stopUse: '50566-9',
  pregnancy: '53414-9',
  keepOutOfReach: '50565-1',
  directions: '34068-7',
  otherInfo: '60561-8',
  inactiveIngredients: '51727-6',
  questions: '53413-1',
  productData: '48780-1',
  packageLabel: '51945-4',
} as const;

// Sections that are not useful to a parent reading the label in the app.
const HIDDEN_SECTIONS = new Set<string>([SECTION.productData, SECTION.packageLabel]);

// Headings to use when a label leaves a section's title blank.
const DEFAULT_TITLES: Record<string, string> = {
  [SECTION.activeIngredient]: 'Active ingredient',
  [SECTION.purpose]: 'Purpose',
  [SECTION.uses]: 'Uses',
  [SECTION.warnings]: 'Warnings',
  [SECTION.doNotUse]: 'Do not use',
  [SECTION.askDoctor]: 'Ask a doctor before use',
  [SECTION.askDoctorOrPharmacist]: 'Ask a doctor or pharmacist before use',
  [SECTION.whenUsing]: 'When using this product',
  [SECTION.stopUse]: 'Stop use and ask a doctor if',
  [SECTION.pregnancy]: 'Pregnancy or breast-feeding',
  [SECTION.keepOutOfReach]: 'Keep out of reach of children',
  [SECTION.directions]: 'Directions',
  [SECTION.otherInfo]: 'Other information',
  [SECTION.inactiveIngredients]: 'Inactive ingredients',
  [SECTION.questions]: 'Questions or comments?',
};

/** The "Drug Facts" banner some labels put in its own section. */
const DRUG_FACTS = /^drug facts:?$/i;
function isBanner(title: string, blocks: LabelBlock[]): boolean {
  if (blocks.length === 0) return DRUG_FACTS.test(title);
  return (
    (!title || DRUG_FACTS.test(title)) &&
    blocks.length === 1 &&
    blocks[0].kind === 'paragraph' &&
    DRUG_FACTS.test(blocks[0].text)
  );
}

// --- Minimal XML tree -----------------------------------------------------

type XmlNode = { tag: string; attrs: Record<string, string>; children: XmlChild[] };
type XmlChild = XmlNode | string;

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  trimValues: false,
  processEntities: true,
  htmlEntities: true,
  parseTagValue: false,
  parseAttributeValue: false,
});

function toTree(raw: unknown[]): XmlChild[] {
  const out: XmlChild[] = [];
  for (const entry of raw as Record<string, unknown>[]) {
    if ('#text' in entry) {
      out.push(String(entry['#text']));
      continue;
    }
    const tag = Object.keys(entry).find((k) => k !== ':@');
    if (!tag || tag.startsWith('?')) continue;
    out.push({
      tag,
      attrs: (entry[':@'] as Record<string, string>) ?? {},
      children: toTree((entry[tag] as unknown[]) ?? []),
    });
  }
  return out;
}

const isNode = (c: XmlChild): c is XmlNode => typeof c !== 'string';
const childNodes = (n: XmlNode, tag?: string) =>
  n.children.filter(isNode).filter((c) => !tag || c.tag === tag);
const child = (n: XmlNode | undefined, tag: string) => n && childNodes(n, tag)[0];

/** Follow a path of tag names, taking the first match at each step. */
function at(n: XmlNode | undefined, ...path: string[]): XmlNode | undefined {
  return path.reduce<XmlNode | undefined>((cur, tag) => child(cur, tag), n);
}

/** Depth-first search for the first node with this tag. */
function find(n: XmlNode, tag: string): XmlNode | undefined {
  for (const c of childNodes(n)) {
    if (c.tag === tag) return c;
    const hit = find(c, tag);
    if (hit) return hit;
  }
  return undefined;
}

// --- Text helpers ---------------------------------------------------------

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** All text inside a node, with <br/> turned into spaces. */
function inlineText(n: XmlChild): string {
  if (typeof n === 'string') return n;
  if (n.tag === 'br') return ' ';
  if (n.tag === 'caption') return ''; // list bullets like "•"
  if (n.tag === 'renderMultiMedia') return '';
  return n.children.map(inlineText).join('');
}

const text = (n: XmlNode | undefined) => (n ? clean(inlineText(n)) : '');

function formatDate(value: string | undefined): string | null {
  if (!value || !/^\d{8}/.test(value)) return null;
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

// --- Section body ---------------------------------------------------------

function listItems(list: XmlNode): string[] {
  const items: string[] = [];
  for (const item of childNodes(list, 'item')) {
    const own = clean(
      item.children
        .filter((c) => typeof c === 'string' || c.tag !== 'list')
        .map(inlineText)
        .join(''),
    );
    if (own) items.push(own);
    // Flatten nested lists, marking them so they read as sub-points.
    for (const nested of childNodes(item, 'list')) {
      for (const sub of listItems(nested)) items.push(`– ${sub}`);
    }
  }
  return items;
}

function tableRows(table: XmlNode): string[][] {
  const rows: string[][] = [];
  const collect = (n: XmlNode) => {
    for (const c of childNodes(n)) {
      if (c.tag === 'tr') {
        const cells = childNodes(c)
          .filter((cell) => cell.tag === 'td' || cell.tag === 'th')
          .map((cell) => {
            const paras = childNodes(cell, 'paragraph');
            return paras.length ? paras.map(text).filter(Boolean).join(' ') : text(cell);
          });
        if (cells.some(Boolean)) rows.push(cells);
      } else if (c.tag === 'thead' || c.tag === 'tbody' || c.tag === 'tfoot') {
        collect(c);
      }
    }
  };
  collect(table);
  return rows;
}

function blocksFromText(textNode: XmlNode): LabelBlock[] {
  const blocks: LabelBlock[] = [];
  let loose = '';
  const flushLoose = () => {
    const t = clean(loose);
    if (t) blocks.push({ kind: 'paragraph', text: t });
    loose = '';
  };

  for (const c of textNode.children) {
    if (typeof c === 'string' || !['paragraph', 'list', 'table'].includes(c.tag)) {
      loose += inlineText(c);
      continue;
    }
    flushLoose();
    if (c.tag === 'paragraph') {
      const t = text(c);
      if (t) blocks.push({ kind: 'paragraph', text: t });
    } else if (c.tag === 'list') {
      const items = listItems(c);
      if (items.length) blocks.push({ kind: 'list', items });
    } else {
      const rows = tableRows(c);
      if (rows.length) blocks.push({ kind: 'table', rows });
    }
  }
  flushLoose();
  return blocks;
}

function collectSections(container: XmlNode, depth: number, out: LabelSection[]) {
  for (const component of childNodes(container, 'component')) {
    const section = child(component, 'section');
    if (!section) continue;
    const code = child(section, 'code')?.attrs.code ?? '';
    const textNode = child(section, 'text');
    const blocks = textNode ? blocksFromText(textNode) : [];
    const title = text(child(section, 'title')) || DEFAULT_TITLES[code] || '';
    const hasSubsections = childNodes(section, 'component').some((c) => child(c, 'section'));
    // A section with only a heading (e.g. "Questions? Call 800-...") still says something.
    const empty = !title && blocks.length === 0 && !hasSubsections;
    if (!HIDDEN_SECTIONS.has(code) && !empty && !isBanner(title, blocks)) {
      out.push({ code, title, depth, blocks });
    }
    collectSections(section, depth + 1, out);
  }
}

// --- Entry point ----------------------------------------------------------

export function parseSpl(xml: string): ParsedLabel {
  const tree = toTree(parser.parse(xml));
  const doc = tree.filter(isNode).find((n) => n.tag === 'document');
  if (!doc) throw new Error('Not an SPL document');

  const sections: LabelSection[] = [];
  const body = at(doc, 'component', 'structuredBody');
  if (body) collectSections(body, 0, sections);

  // Read the product from the label body: relabelers also list a product
  // inside the author block, which has no name.
  const product = body && find(body, 'manufacturedProduct');
  const innerProduct = product && (child(product, 'manufacturedProduct') ?? product);

  return {
    title: text(child(doc, 'title')),
    // 34390-5 = "HUMAN OTC DRUG LABEL"
    isOtc: child(doc, 'code')?.attrs.code === '34390-5',
    productName: text(child(innerProduct, 'name')) || null,
    genericName: text(at(innerProduct, 'asEntityWithGeneric', 'genericMedicine', 'name')) || null,
    manufacturer:
      text(at(doc, 'author', 'assignedEntity', 'representedOrganization', 'name')) || null,
    effectiveDate: formatDate(child(doc, 'effectiveTime')?.attrs.value),
    sections,
  };
}

/** Directions are sometimes filed under a general section code, so also check the heading. */
export const isDirections = (s: LabelSection) =>
  s.code === SECTION.directions || /^\s*directions\b/i.test(s.title);

/** All text in the given sections, for searching. */
export function sectionText(label: ParsedLabel, codes: string[]): string {
  return label.sections
    .filter((s) => codes.includes(s.code))
    .flatMap((s) =>
      s.blocks.map((b) =>
        b.kind === 'paragraph' ? b.text : b.kind === 'list' ? b.items.join('. ') : b.rows.map((r) => r.join(' ')).join('. '),
      ),
    )
    .join(' ');
}
