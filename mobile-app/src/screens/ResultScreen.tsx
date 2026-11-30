import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LabelBlocks } from '../components/LabelBlocks';
import { LimitsCard } from '../components/LimitsCard';
import { LabelResult } from '../lib/dailymed';
import { isDirections, LabelSection, SECTION } from '../lib/splParser';
import { colors, radius } from '../theme';

type Props = {
  result: LabelResult;
  onScanAgain: () => void;
  /** When given, a main button uses this medicine (e.g. to set up a box). */
  onUse?: () => void;
  useLabel?: string;
};

const WARNING_CODES = new Set<string>([
  SECTION.warnings,
  SECTION.doNotUse,
  SECTION.askDoctor,
  SECTION.askDoctorOrPharmacist,
  SECTION.whenUsing,
  SECTION.stopUse,
  SECTION.pregnancy,
  SECTION.keepOutOfReach,
]);
// Shown in the header instead of their own cards.
const HEADER_CODES = new Set<string>([SECTION.activeIngredient, SECTION.purpose]);

/** Group each top-level section with the subsections that follow it. */
function groupSections(sections: LabelSection[]): LabelSection[][] {
  const groups: LabelSection[][] = [];
  for (const s of sections) {
    if (s.depth === 0 || groups.length === 0) groups.push([s]);
    else groups[groups.length - 1].push(s);
  }
  return groups;
}

/** "SEVERE NASAL SPRAY" or "nasal" -> "Severe Nasal Spray" / "Nasal". Mixed case is left alone. */
function tidyName(name: string): string {
  if (name !== name.toUpperCase() && name !== name.toLowerCase()) return name;
  return name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function firstText(sections: LabelSection[], code: string): string | null {
  const block = sections.find((s) => s.code === code)?.blocks[0];
  if (!block) return null;
  return block.kind === 'paragraph' ? block.text : block.kind === 'list' ? block.items[0] : null;
}

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function SectionGroup({ group, tone }: { group: LabelSection[]; tone?: 'directions' | 'warnings' }) {
  return (
    <View style={[styles.card, tone === 'directions' && styles.directionsCard]}>
      {group.map((s, i) => (
        <View key={`${s.code}-${i}`} style={[styles.section, s.depth > 0 && styles.subsection]}>
          {s.title ? (
            <Text style={s.depth === 0 ? styles.sectionTitle : styles.subsectionTitle}>{s.title}</Text>
          ) : null}
          {s.blocks.length > 0 && <LabelBlocks blocks={s.blocks} />}
        </View>
      ))}
    </View>
  );
}

function Collapsible({ group }: { group: LabelSection[] }) {
  const [open, setOpen] = useState(false);
  const title = group[0].title || 'Label section';
  // Heading-only sections (e.g. "Questions? Call 800-...") have nothing to expand.
  if (group.length === 1 && group[0].blocks.length === 0) {
    return (
      <View style={styles.card}>
        <Text style={styles.collapsibleTitle}>{title}</Text>
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Pressable onPress={() => setOpen((o) => !o)} style={styles.collapsibleHeader} accessibilityRole="button">
        <Text style={styles.collapsibleTitle}>{title}</Text>
        <Text style={styles.chevron}>{open ? '−' : '+'}</Text>
      </Pressable>
      {open && (
        <View style={styles.collapsibleBody}>
          {group.map((s, i) => (
            <View key={`${s.code}-${i}`} style={styles.section}>
              {i > 0 && s.title ? <Text style={styles.subsectionTitle}>{s.title}</Text> : null}
              <LabelBlocks blocks={s.blocks} />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

export function ResultScreen({ result, onScanAgain, onUse, useLabel = 'Use this medicine' }: Props) {
  const { label, limits } = result;
  const groups = groupSections(label.sections);

  const directions = groups.filter((g) => isDirections(g[0]));
  const warnings = groups.filter((g) => WARNING_CODES.has(g[0].code));
  const other = groups.filter(
    (g) => !isDirections(g[0]) && !WARNING_CODES.has(g[0].code) && !HEADER_CODES.has(g[0].code),
  );

  const name = tidyName(label.productName || label.title || 'Unknown product');
  const active = firstText(label.sections, SECTION.activeIngredient);
  const purpose = firstText(label.sections, SECTION.purpose);
  const updated = formatDate(label.effectiveDate);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>Official label · DailyMed</Text>
          <Text style={styles.name}>{name}</Text>
          {label.genericName ? <Text style={styles.generic}>{tidyName(label.genericName)}</Text> : null}
          {(active || purpose) && (
            <View style={styles.factRow}>
              {active ? <Text style={styles.fact}>{active}</Text> : null}
              {purpose ? <Text style={styles.factPurpose}>{purpose}</Text> : null}
            </View>
          )}
          <Text style={styles.meta}>
            {[label.manufacturer, updated && `Label updated ${updated}`].filter(Boolean).join(' · ')}
          </Text>
        </View>

        {!label.isOtc && (
          <View style={styles.notOtc}>
            <Text style={styles.notOtcText}>
              This is not an over-the-counter label. It may be a prescription medicine, so follow the doctor’s
              instructions instead of these limits.
            </Text>
          </View>
        )}

        <View style={styles.verify}>
          <Text style={styles.verifyText}>
            Make sure this matches the box you scanned, and check every limit against the printed label before
            setting a schedule.
          </Text>
        </View>

        <LimitsCard limits={limits} />

        {directions.map((g, i) => (
          <SectionGroup key={`d${i}`} group={g} tone="directions" />
        ))}
        {warnings.map((g, i) => (
          <SectionGroup key={`w${i}`} group={g} tone="warnings" />
        ))}

        {other.length > 0 && <Text style={styles.moreHeading}>More from the label</Text>}
        {other.map((g, i) => (
          <Collapsible key={`o${i}`} group={g} />
        ))}

        <Pressable style={styles.secondaryButton} onPress={() => Linking.openURL(result.dailyMedUrl)}>
          <Text style={styles.secondaryButtonText}>View full label on DailyMed</Text>
        </Pressable>
        <Text style={styles.footnote}>
          {result.matchedBy === 'ndc'
            ? `Matched by NDC ${result.ndc}. `
            : result.matchedBy === 'search'
              ? 'Chosen from search. '
              : 'Matched by barcode. '}
          SafeDose is a prototype, not a medical device.
        </Text>
      </ScrollView>

      <SafeAreaView edges={['bottom']} style={styles.bottomBar}>
        {onUse ? (
          <View style={styles.barRow}>
            <Pressable style={[styles.barSecondary]} onPress={onScanAgain}>
              <Text style={styles.secondaryButtonText}>Scan another</Text>
            </Pressable>
            <Pressable style={[styles.button, styles.barMain]} onPress={onUse}>
              <Text style={styles.buttonText}>{useLabel}</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable style={styles.button} onPress={onScanAgain}>
            <Text style={styles.buttonText}>Scan another</Text>
          </Pressable>
        )}
      </SafeAreaView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  hero: { paddingHorizontal: 4, paddingTop: 8, gap: 6 },
  eyebrow: { fontSize: 13, fontWeight: '700', color: colors.primary, textTransform: 'uppercase', letterSpacing: 0.6 },
  name: { fontSize: 28, lineHeight: 34, fontWeight: '800', color: colors.text },
  generic: { fontSize: 17, color: colors.textMuted },
  factRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  fact: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    backgroundColor: colors.card,
    borderRadius: radius.chip,
    paddingHorizontal: 12,
    paddingVertical: 6,
    overflow: 'hidden',
  },
  factPurpose: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.primary,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.chip,
    paddingHorizontal: 12,
    paddingVertical: 6,
    overflow: 'hidden',
  },
  meta: { fontSize: 14, color: colors.textMuted, marginTop: 2 },
  notOtc: { backgroundColor: colors.dangerSoft, borderRadius: radius.card, padding: 14 },
  notOtcText: { fontSize: 15, lineHeight: 21, color: colors.danger, fontWeight: '600' },
  verify: { backgroundColor: colors.cautionSoft, borderRadius: radius.card, padding: 14 },
  verifyText: { fontSize: 15, lineHeight: 21, color: colors.caution },
  card: { backgroundColor: colors.card, borderRadius: radius.card, padding: 18, gap: 14 },
  directionsCard: { borderWidth: 2, borderColor: colors.primary },
  section: { gap: 8 },
  subsection: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 },
  sectionTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
  subsectionTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  moreHeading: { fontSize: 15, fontWeight: '700', color: colors.textMuted, marginTop: 6, marginLeft: 4 },
  collapsibleHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  collapsibleTitle: { fontSize: 17, fontWeight: '600', color: colors.text, flex: 1 },
  chevron: { fontSize: 24, color: colors.textMuted, width: 24, textAlign: 'center' },
  collapsibleBody: { gap: 12 },
  secondaryButton: {
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  secondaryButtonText: { color: colors.primary, fontSize: 16, fontWeight: '600' },
  footnote: { fontSize: 13, color: colors.textMuted, textAlign: 'center', lineHeight: 18 },
  bottomBar: {
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: 15,
    alignItems: 'center',
    marginBottom: 8,
  },
  buttonText: { color: colors.primaryText, fontSize: 17, fontWeight: '600' },
  barRow: { flexDirection: 'row', gap: 10 },
  barMain: { flex: 1.4 },
  barSecondary: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 8,
  },
});
