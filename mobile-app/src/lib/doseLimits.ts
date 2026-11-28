// Finds dosing limits in an OTC label's Directions, grouped by age.
//
// This is a first version of the medication rule engine. It works by
// matching the standard wording of OTC "Drug Facts" labels, so results are
// suggestions that a parent must check against the full label.

import { isDirections, LabelBlock, ParsedLabel, SECTION } from './splParser';

export type Amount = { value: number; unit: string };
export type Range = { min: number; max: number };

export type AgeGroup = {
  /** Age range in years; maxYears is exclusive. null = no limit. */
  minYears: number | null;
  maxYears: number | null;
  /** The wording used on the label, e.g. "adults and children 12 years and over". */
  labelText: string;
};

export type DoseRule = {
  /** null = applies to everyone (or the label doesn't say). */
  group: AgeGroup | null;
  action: 'dose' | 'ask a doctor' | 'do not use';
  dose: string | null;
  hoursBetweenDoses: Range | null;
  maxPer24h: Amount | null;
  maxTimesPerDay: number | null;
  maxDays: number | null;
};

export type DoseLimits = {
  rules: DoseRule[];
  /** Longest use allowed before asking a doctor, from Directions or Warnings. */
  maxDays: number | null;
};

// --- Numbers --------------------------------------------------------------

const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fourteen: 14, once: 1, twice: 2, half: 0.5, '½': 0.5, '1/2': 0.5,
};
const NUM = '(\\d+(?:\\.\\d+)?|1\\/2|½|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen)';
const num = (s: string) => WORDS[s.toLowerCase()] ?? Number(s);

const UNIT =
  '(?:(?:extended-release|chewable|soft chewable|liquid|coated|dissolving)\\s+)?' +
  '(?:tablets?|caplets?|capsules?|softgels?|gelcaps?|geltabs?|lozenges?|pieces?|gums?|packets?|strips?|' +
  'sprays?|drops?|mL|ml|TBSP|tablespoons?|teaspoons?|tsp|doses?|suppositor(?:y|ies)|applications?|patch(?:es)?)';

// --- Age groups -----------------------------------------------------------

const AGE_UNIT = '(?:years?|yrs?\\.?)(?:\\s+of\\s+age)?';
// Matches "adults and children 12 years and over", "children 6 to under 12 yrs.",
// "children ages 6 to 11 years", "children under 2 years of age", "adults 65 years and over" ...
const AGE_GROUP = new RegExp(
  '(?:(?:for\\s+)?adults(?:\\s*(?:and|&)\\s*children)?|children(?:\\s+ages?)?|chlldren|\\b(?=\\d+\\s*' +
    AGE_UNIT +
    '\\s*(?:and|&|or)\\s*(?:over|older)))\\s*\\(?\\s*' +
    '(?:under\\s+(\\d+)|(\\d+)\\s*(?:to\\s+under|to|-|–)\\s*(\\d+)|(\\d+))\\s*' +
    AGE_UNIT +
    '(?:\\s*(?:and|&|or)\\s*(?:over|older|up))?\\s*\\)?',
  'gi',
);

function ageGroup(m: RegExpExecArray): AgeGroup {
  const [text, under, from, to, single] = m;
  const labelText = text.trim().replace(/[\s:(]+$/, '');
  if (under) return { minYears: null, maxYears: Number(under), labelText };
  if (from) {
    // "6 to under 12" is exclusive, "6 to 11" / "9-11" is inclusive.
    const exclusive = /under/i.test(text);
    return { minYears: Number(from), maxYears: Number(to) + (exclusive ? 0 : 1), labelText };
  }
  return { minYears: Number(single), maxYears: null, labelText };
}

// --- Limits within one piece of text ---------------------------------------

// "do not use" as an instruction, not "do not use more than directed".
const STOP_ACTION = /^(?:do not use|do not give|do not take|not for use)(?!\s+(?:more|for more|longer))/i;
const ASK_ACTION = /^(?:ask|consult)\s+(?:a\s+|your\s+)?(?:doctor|dentist|health)/i;
/** Strip leading punctuation and notes like "(24-47 lbs)" so the instruction comes first. */
const lead = (t: string) => t.replace(/^(?:[^\w(]+|\([^)]*\))+/, '');
// Clauses like "do not take more than 10 tablets in 24 hours" state a limit, not the dose.
const LIMIT_CLAUSE = /(?:do not (?:take|use|exceed|give)|not to exceed|no more than|not more than|more than|exceed)\s+[^.;]*/gi;

const DOSE = new RegExp(
  `${NUM}(?:\\s*(?:to|or|-|–)\\s*${NUM})?\\s+(?:\\d+(?:\\.\\d+)?\\s*(?:mg|mcg|g)\\s+)?${UNIT}(?:\\s+\\([^)]*\\))?(?:\\s+in each (?:nostril|eye)|\\s+in the affected eye\\(s\\))?`,
  'i',
);
const HOURS = new RegExp(`every\\s+${NUM}(?:\\s*(?:to|-|–)\\s*${NUM})?[\\s-]*(?:hours?|hrs?)\\b`, 'i');
const ONCE_A_DAY = /\b(?:once (?:a day|daily)|every 24 hours)\b/i;
const PER_24H = new RegExp(
  `(?:exceed|more than|limit the total to|maximum of)\\s+${NUM}\\s+((?:[a-z-]+\\s+){0,4}?)` +
    `(?:\\([^)]*\\)\\s*)?(?:in|per|within|a)\\s+(?:any\\s+|a\\s+)?(?:24[\\s-]*hours?(?:[\\s-]*period)?|day)\\b`,
  'i',
);
const TIMES_PER_DAY = new RegExp(
  `(?:up to|not more than|no more than|or)?\\s*${NUM}(?:\\s*(?:to|or|-|–)\\s*${NUM})?\\s+times\\s+(?:a day|daily|per day|in 24 hours)`,
  'i',
);
const TWICE = /\btwice (?:a day|daily)\b/i;
const DAYS = new RegExp(`(?:more than|longer than)\\s+${NUM}\\s+(?:consecutive\\s+)?(days?|weeks?)\\b`, 'i');

function amount(m: RegExpMatchArray): Amount {
  let unit = m[2].trim().replace(/\s+of this product$/i, '').replace(/\s+/g, ' ');
  if (!unit) unit = 'doses';
  return { value: num(m[1]), unit };
}

function limitsIn(text: string) {
  const hours = text.match(HOURS);
  const per24 = text.match(PER_24H);
  const times = text.match(TIMES_PER_DAY);
  const days = text.match(DAYS);
  const dose = text.replace(LIMIT_CLAUSE, '').match(DOSE);
  return {
    dose: dose ? dose[0].trim() : null,
    hoursBetweenDoses: hours ? { min: num(hours[1]), max: num(hours[2] ?? hours[1]) } : null,
    maxPer24h: per24 ? amount(per24) : null,
    // Explicit counts win over "twice daily", which wins over "once daily".
    maxTimesPerDay: times ? num(times[2] ?? times[1]) : TWICE.test(text) ? 2 : ONCE_A_DAY.test(text) ? 1 : null,
    maxDays: days ? num(days[1]) * (/week/i.test(days[2]) ? 7 : 1) : null,
  };
}

// --- Turning the Directions section into lines -----------------------------

/** Each paragraph, list item and table row as its own line. */
function directionLines(label: ParsedLabel): string[] {
  const lines: string[] = [];
  const add = (b: LabelBlock) => {
    if (b.kind === 'paragraph') lines.push(b.text);
    else if (b.kind === 'list') lines.push(...b.items);
    else lines.push(...tableLines(b.rows));
  };
  label.sections.filter(isDirections).forEach((s) => s.blocks.forEach(add));
  return lines;
}

/**
 * Dosing charts put the age in its own column ("2-3 years" | "5 mL").
 * Rewrite those rows as "children 2-3 years: 5 mL" so they read like other labels.
 */
function tableLines(rows: string[][]): string[] {
  const header = rows[0] ?? [];
  const ageCol = header.findIndex((c) => /^\s*age/i.test(c));
  if (ageCol < 0 || header.length < 2) return rows.map((r) => r.filter(Boolean).join(': '));
  const doseCol = header.length - 1 === ageCol ? 0 : header.length - 1;
  return rows.slice(1).map((r) => {
    const age = (r[ageCol] ?? '').trim();
    const ageText = /year|yr/i.test(age) ? age : `${age} years`;
    const prefix = /adult|child/i.test(age) ? age : `children ${ageText}`;
    return `${prefix}: ${r[doseCol] ?? ''}`;
  });
}

type Segment = { group: AgeGroup | null; text: string };

/** Split lines into pieces that each belong to one age group. */
function segments(lines: string[]): Segment[] {
  const out: Segment[] = [];
  let current: AgeGroup | null = null;
  for (const line of lines) {
    AGE_GROUP.lastIndex = 0;
    const matches = [...line.matchAll(AGE_GROUP)];
    if (matches.length === 0) {
      out.push({ group: current, text: line });
      continue;
    }
    const before = line.slice(0, matches[0].index).trim();
    if (before) out.push({ group: current, text: before });
    matches.forEach((m, i) => {
      const end = i + 1 < matches.length ? matches[i + 1].index : line.length;
      current = ageGroup(m as RegExpExecArray);
      out.push({ group: current, text: line.slice(m.index! + m[0].length, end) });
    });
  }
  return out;
}

const sameGroup = (a: AgeGroup | null, b: AgeGroup | null) =>
  a === b || (!!a && !!b && a.minYears === b.minYears && a.maxYears === b.maxYears);

const hasLimits = (r: DoseRule) =>
  !!(r.dose || r.hoursBetweenDoses || r.maxPer24h || r.maxTimesPerDay || r.maxDays);

// --- Entry point ----------------------------------------------------------

export function findDoseLimits(label: ParsedLabel): DoseLimits {
  const rules: DoseRule[] = [];

  for (const seg of segments(directionLines(label))) {
    const text = lead(seg.text);
    let rule = rules.find((r) => sameGroup(r.group, seg.group));
    if (!rule) {
      rule = {
        group: seg.group,
        action: 'dose',
        dose: null,
        hoursBetweenDoses: null,
        maxPer24h: null,
        maxTimesPerDay: null,
        maxDays: null,
      };
      rules.push(rule);
    }

    if (seg.group && rule.dose === null) {
      if (STOP_ACTION.test(text)) rule.action = 'do not use';
      else if (ASK_ACTION.test(text)) rule.action = 'ask a doctor';
    }

    const found = limitsIn(text);
    rule.dose ??= found.dose;
    rule.hoursBetweenDoses ??= found.hoursBetweenDoses;
    rule.maxPer24h ??= found.maxPer24h;
    rule.maxTimesPerDay ??= found.maxTimesPerDay;
    rule.maxDays ??= found.maxDays;
  }

  // "not for use in children under 12" / "do not give to children under 12".
  for (const line of directionLines(label)) {
    const m = line.match(/(?:not (?:for use|intended for use) in|do not (?:give|use) (?:to|in)) children under (\d+)/i);
    if (!m) continue;
    const existing = rules.find((r) => r.group?.maxYears === Number(m[1]) && r.group.minYears === null);
    if (existing) {
      if (existing.action === 'dose' && !hasLimits(existing)) existing.action = 'do not use';
    } else {
      rules.push({
        group: { minYears: null, maxYears: Number(m[1]), labelText: `children under ${m[1]} years` },
        action: 'do not use',
        dose: null,
        hoursBetweenDoses: null,
        maxPer24h: null,
        maxTimesPerDay: null,
        maxDays: null,
      });
    }
  }

  // A rule that only says "ask a doctor" or "do not use" shouldn't carry dose limits.
  for (const r of rules) {
    if (r.action !== 'dose') {
      r.dose = r.hoursBetweenDoses = r.maxPer24h = r.maxTimesPerDay = r.maxDays = null;
    }
  }

  // Drop rules with nothing to show ("shake well", "adult supervision should be given").
  const useful = rules.filter((r) => r.action !== 'dose' || hasLimits(r));

  // Oldest age group first, "everyone" rules at the top.
  useful.sort((a, b) => {
    if (!a.group) return -1;
    if (!b.group) return 1;
    return (b.group.minYears ?? -1) - (a.group.minYears ?? -1) || (b.group.maxYears ?? 999) - (a.group.maxYears ?? 999);
  });

  // Longest use: Directions first, then the "do not use for more than" warning.
  let maxDays = useful.find((r) => r.maxDays)?.maxDays ?? null;
  if (maxDays === null) {
    const warnings = label.sections
      .filter((s) => [SECTION.whenUsing, SECTION.doNotUse, SECTION.warnings].includes(s.code as never))
      .flatMap((s) => s.blocks.flatMap((b) => (b.kind === 'paragraph' ? [b.text] : b.kind === 'list' ? b.items : [])));
    for (const w of warnings) {
      const m = w.match(new RegExp(`do not use (?:this product |it )?(?:for )?more than ${NUM}\\s+(days?|weeks?)`, 'i'));
      if (m) {
        maxDays = num(m[1]) * (/week/i.test(m[2]) ? 7 : 1);
        break;
      }
    }
  }

  return { rules: useful, maxDays };
}

/** "12 years and over", "6 to 11 years", "Under 2 years". */
export function describeGroup(g: AgeGroup | null): string {
  if (!g) return 'All ages';
  if (g.minYears === null && g.maxYears !== null) return `Under ${g.maxYears} years`;
  if (g.minYears !== null && g.maxYears === null) return `${g.minYears} years and over`;
  if (g.minYears !== null && g.maxYears !== null) return `${g.minYears} to ${g.maxYears - 1} years`;
  return 'All ages';
}
