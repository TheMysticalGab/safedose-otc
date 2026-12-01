import { StyleSheet, Text, View } from 'react-native';
import { describeGroup, DoseLimits, DoseRule, Range } from '../lib/doseLimits';
import { colors, radius } from '../theme';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

function formatHours({ min, max }: Range): string {
  if (max <= 1 && min < 1) {
    const toMin = (h: number) => Math.round(h * 60);
    return min === max ? `Every ${toMin(min)} minutes` : `Every ${toMin(min)}–${toMin(max)} minutes`;
  }
  const fmt = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${h}`);
  return min === max ? `Every ${fmt(min)} ${plural(min, 'hour', 'hours')}` : `Every ${fmt(min)}–${max} hours`;
}

function timesPerDay(n: number): string {
  if (n === 1) return 'Once a day';
  if (n === 2) return 'Up to twice a day';
  return `Up to ${n} times a day`;
}

/** The facts for one age group, as short phrases. */
function facts(rule: DoseRule, overallMaxDays: number | null): string[] {
  const out: string[] = [];
  if (rule.dose) out.push(rule.dose.charAt(0).toUpperCase() + rule.dose.slice(1));
  if (rule.hoursBetweenDoses) out.push(formatHours(rule.hoursBetweenDoses));
  if (rule.maxPer24h) {
    const { value, unit } = rule.maxPer24h;
    out.push(unit === 'times' ? timesPerDay(value) : `No more than ${value} ${unit} in 24 hours`);
  } else if (rule.maxTimesPerDay) {
    out.push(timesPerDay(rule.maxTimesPerDay));
  }
  if (rule.maxDays && rule.maxDays !== overallMaxDays) {
    out.push(`Up to ${rule.maxDays} ${plural(rule.maxDays, 'day', 'days')}`);
  }
  return out;
}

function RuleRow({ rule, maxDays, first }: { rule: DoseRule; maxDays: number | null; first: boolean }) {
  const stop = rule.action === 'do not use';
  const ask = rule.action === 'ask a doctor';
  const items = facts(rule, maxDays);

  return (
    <View style={[styles.row, !first && styles.rowDivider]}>
      <Text style={styles.group}>{describeGroup(rule.group)}</Text>
      {stop || ask ? (
        <View style={[styles.pill, stop ? styles.pillStop : styles.pillAsk]}>
          <Text style={[styles.pillText, { color: stop ? colors.danger : colors.caution }]}>
            {stop ? 'Do not use' : 'Ask a doctor first'}
          </Text>
        </View>
      ) : (
        <View style={styles.facts}>
          {items.map((f) => (
            <View key={f} style={styles.fact}>
              <Text style={styles.factText}>{f}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

export function LimitsCard({ limits }: { limits: DoseLimits }) {
  const { rules, maxDays } = limits;

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Key limits</Text>
      <Text style={styles.sub}>
        Found automatically in the label text. Check them against the directions below.
      </Text>

      {maxDays ? (
        <View style={styles.daysBanner}>
          <Text style={styles.daysValue}>
            {maxDays} {plural(maxDays, 'day', 'days')}
          </Text>
          <Text style={styles.daysText}>Longest use before asking a doctor</Text>
        </View>
      ) : null}

      {rules.length > 0 ? (
        <View>
          {rules.map((r, i) => (
            <RuleRow key={i} rule={r} maxDays={maxDays} first={i === 0} />
          ))}
        </View>
      ) : (
        <Text style={styles.empty}>No dosing limits were found in this label. Read the directions below.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.card, padding: 18, gap: 12 },
  heading: { fontSize: 20, fontWeight: '700', color: colors.text },
  sub: { fontSize: 14, lineHeight: 20, color: colors.textMuted, marginTop: -6 },
  daysBanner: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
    backgroundColor: colors.primarySoft,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  daysValue: { fontSize: 22, fontWeight: '800', color: colors.primary },
  daysText: { fontSize: 15, color: colors.text, flex: 1 },
  row: { paddingVertical: 12, gap: 8 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  group: { fontSize: 13, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  fact: { backgroundColor: colors.primarySoft, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  factText: { fontSize: 15, fontWeight: '600', color: colors.text },
  pill: { alignSelf: 'flex-start', borderRadius: radius.chip, paddingHorizontal: 12, paddingVertical: 6 },
  pillStop: { backgroundColor: colors.dangerSoft },
  pillAsk: { backgroundColor: colors.cautionSoft },
  pillText: { fontSize: 15, fontWeight: '700' },
  empty: { fontSize: 15, lineHeight: 21, color: colors.textMuted },
});
