// The parent checks the limits read from the label and chooses the rules the
// box will enforce (README step 4).

import { router, useLocalSearchParams } from 'expo-router';
import { Timestamp } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Pill, SectionHeading, Stepper } from '../../../components/ui';
import { useNow } from '../../../hooks';
import { Box, BoxPolicy, savePolicy, watchBox } from '../../../lib/boxes';
import { LabelResult, loadLabel, LookupError } from '../../../lib/dailymed';
import { describeGroup, DoseLimits, DoseRule } from '../../../lib/doseLimits';
import { describePolicy, formatDate, formatHoursValue, plural } from '../../../lib/format';
import { colors, radius } from '../../../theme';

type Params = { id: string; setId?: string; matchedBy?: string; ndc?: string };

type Draft = {
  /** Index into limits.rules, or -1 for custom. */
  ruleIndex: number;
  minHoursBetween: number;
  maxPerDay: number | null;
  maxDays: number | null;
  returnMinutes: number;
  restart: boolean;
};

const COUNT_UNITS = /^(?:doses?|times?)$/i;

/** The limits a label rule suggests. The parent can change any of them. */
function fromRule(rule: DoseRule, limits: DoseLimits): Pick<Draft, 'minHoursBetween' | 'maxPerDay' | 'maxDays'> {
  const perDay =
    rule.maxTimesPerDay ?? (rule.maxPer24h && COUNT_UNITS.test(rule.maxPer24h.unit) ? rule.maxPer24h.value : null);
  return {
    minHoursBetween: rule.hoursBetweenDoses?.min ?? 0,
    maxPerDay: perDay,
    maxDays: rule.maxDays ?? limits.maxDays,
  };
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function Schedule() {
  const params = useLocalSearchParams<Params>();
  const [box, setBox] = useState<Box | null | undefined>(undefined);
  const [result, setResult] = useState<LabelResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [verified, setVerified] = useState(false);
  const [saving, setSaving] = useState(false);
  const now = useNow(60000);

  useEffect(() => watchBox(params.id, setBox, () => setError('Couldn’t load this box.')), [params.id]);

  // Editing keeps the current medicine; coming from a scan uses the new one.
  const setId = params.setId || box?.policy?.medicine.setId;
  useEffect(() => {
    if (!setId) return;
    const matchedBy = (params.matchedBy as LabelResult['matchedBy']) || box?.policy?.medicine.matchedBy || 'search';
    loadLabel(setId, matchedBy, params.ndc || box?.policy?.medicine.ndc || null)
      .then(setResult)
      .catch((e) => setError(e instanceof LookupError ? e.message : 'Couldn’t load the label.'));
    // Only reload when the medicine changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setId]);

  // Start from the saved schedule when editing, or the label's first dosing rule.
  if (result && box && !draft) {
    const existing = box.policy?.medicine.setId === result.setId ? box.policy : null;
    const rules = result.limits.rules;
    const firstDose = rules.findIndex((r) => r.action === 'dose');
    const savedIndex = existing ? rules.findIndex((r) => r.group?.labelText === existing.forGroup) : -1;
    const ruleIndex = existing ? savedIndex : firstDose;
    const base = existing
      ? { minHoursBetween: existing.minHoursBetween, maxPerDay: existing.maxPerDay, maxDays: existing.maxDays }
      : ruleIndex >= 0
        ? fromRule(rules[ruleIndex], result.limits)
        : { minHoursBetween: 0, maxPerDay: null, maxDays: result.limits.maxDays };
    setDraft({ ruleIndex, ...base, returnMinutes: existing?.returnMinutes ?? 1, restart: !existing });
  }

  if (error) return <Text style={styles.message}>{error}</Text>;
  if (box === null) return <Text style={styles.message}>This box is no longer linked to your account.</Text>;
  if (!setId && box) return <Text style={styles.message}>Scan a medicine first.</Text>;
  if (!result || !box || !draft) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.message}>Reading the label…</Text>
      </View>
    );
  }

  const { label, limits } = result;
  const existing = box.policy?.medicine.setId === result.setId ? box.policy : null;
  const rule = draft.ruleIndex >= 0 ? limits.rules[draft.ruleIndex] : null;
  const update = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });

  const chooseRule = (i: number) => {
    if (i < 0) update({ ruleIndex: -1 });
    else update({ ruleIndex: i, ...fromRule(limits.rules[i], limits) });
  };

  const startsAt = existing && !draft.restart ? existing.startsAt.toMillis() : now;
  const name = label.productName || label.title || 'Unknown product';

  const save = async () => {
    setSaving(true);
    const policy: Omit<BoxPolicy, 'verifiedAt'> = {
      medicine: {
        setId: result.setId,
        name,
        genericName: label.genericName,
        manufacturer: label.manufacturer,
        matchedBy: result.matchedBy,
        ndc: result.ndc,
      },
      forGroup: rule ? rule.group?.labelText ?? 'Everyone' : 'Custom',
      dose: rule?.dose ?? null,
      minHoursBetween: draft.minHoursBetween,
      maxPerDay: draft.maxPerDay,
      maxDays: draft.maxDays,
      startsAt: Timestamp.fromMillis(startsAt),
      returnMinutes: draft.returnMinutes,
    };
    try {
      await savePolicy(box.id, policy);
      router.dismissTo({ pathname: '/box/[id]', params: { id: box.id } });
    } catch {
      setError('Couldn’t save the schedule. Check your internet connection and try again.');
      setSaving(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>For {box.name}</Text>
        <Text style={styles.name}>{name}</Text>
        {label.manufacturer ? <Text style={styles.body}>{label.manufacturer}</Text> : null}
      </View>

      {!label.isOtc && (
        <Card style={styles.dangerCard}>
          <Text style={styles.dangerText}>
            This isn’t an over-the-counter label. Use the schedule your doctor gave you, not the label’s limits.
          </Text>
        </Card>
      )}

      <SectionHeading>Who is it for?</SectionHeading>
      <Text style={styles.hint}>These come from the Directions on the label. Pick the one that matches your child.</Text>
      {limits.rules.map((r, i) => {
        const usable = r.action === 'dose';
        const selected = draft.ruleIndex === i;
        return (
          <Pressable
            key={i}
            disabled={!usable}
            onPress={() => chooseRule(i)}
            style={[styles.option, selected && styles.optionSelected, !usable && styles.optionOff]}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: !usable }}
          >
            <View style={styles.optionHeader}>
              <Text style={styles.optionTitle}>{describeGroup(r.group)}</Text>
              {r.action === 'do not use' && <Pill text="Do not use" tone="danger" />}
              {r.action === 'ask a doctor' && <Pill text="Ask a doctor" tone="caution" />}
              {selected && <Pill text="Selected" tone="good" />}
            </View>
            {r.group?.labelText ? <Text style={styles.optionLabel}>“{capitalize(r.group.labelText)}”</Text> : null}
            {r.dose ? <Text style={styles.optionBody}>Dose: {r.dose}</Text> : null}
            {usable ? (
              <Text style={styles.optionBody}>{describePolicy(fromRule(r, limits)).join(' · ')}</Text>
            ) : null}
          </Pressable>
        );
      })}
      <Pressable
        onPress={() => chooseRule(-1)}
        style={[styles.option, draft.ruleIndex === -1 && styles.optionSelected]}
        accessibilityRole="radio"
        accessibilityState={{ selected: draft.ruleIndex === -1 }}
      >
        <View style={styles.optionHeader}>
          <Text style={styles.optionTitle}>Custom</Text>
          {draft.ruleIndex === -1 && <Pill text="Selected" tone="good" />}
        </View>
        <Text style={styles.optionBody}>
          {limits.rules.length === 0
            ? 'No dosing limits were found in this label, so set them from the printed label.'
            : 'Set your own limits, for example the ones a doctor gave you.'}
        </Text>
      </Pressable>

      <SectionHeading>Rules the box enforces</SectionHeading>
      <Card style={styles.steppers}>
        <Stepper
          label="Time between doses"
          value={draft.minHoursBetween}
          onChange={(v) => update({ minHoursBetween: v ?? 0 })}
          min={0}
          max={48}
          format={formatHoursValue}
        />
        <Stepper
          label="Doses in any 24 hours"
          value={draft.maxPerDay}
          onChange={(v) => update({ maxPerDay: v })}
          min={1}
          max={24}
          allowOff
          format={(v) => `Up to ${plural(v, 'dose')}`}
        />
        <Stepper
          label="Days of use"
          value={draft.maxDays}
          onChange={(v) => update({ maxDays: v })}
          min={1}
          max={60}
          allowOff
          format={(v) => plural(v, 'day')}
        />
        <Text style={styles.hint}>
          {draft.maxDays == null
            ? 'The box keeps allowing doses until you change the schedule.'
            : `Counting from ${formatDate(startsAt)}, so the last day is ${formatDate(startsAt + (draft.maxDays - 1) * 86400e3)}.`}
        </Text>
        {existing ? (
          <Pressable onPress={() => update({ restart: !draft.restart })} style={styles.check} accessibilityRole="checkbox" accessibilityState={{ checked: draft.restart }}>
            <Text style={styles.checkBox}>{draft.restart ? '☑' : '☐'}</Text>
            <Text style={styles.checkText}>Start counting the days again from today</Text>
          </Pressable>
        ) : null}
        <Stepper
          label="Alert me if the bottle is out longer than"
          value={draft.returnMinutes}
          onChange={(v) => update({ returnMinutes: v ?? 1 })}
          min={1}
          max={60}
          format={(v) => plural(v, 'minute')}
        />
      </Card>

      <Pressable
        onPress={() => setVerified((v) => !v)}
        style={[styles.verify, verified && styles.verifyOn]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: verified }}
      >
        <Text style={styles.checkBox}>{verified ? '☑' : '☐'}</Text>
        <Text style={styles.verifyText}>
          I checked these rules against the Drug Facts printed on the box, and they’re right for my child.
        </Text>
      </Pressable>

      <Button title="Save schedule" onPress={save} busy={saving} disabled={!verified} />
      <Text style={styles.footnote}>
        The box’s button only unlocks when these rules allow it. You can always use Emergency unlock in the app.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  loading: { alignItems: 'center', marginTop: 40, gap: 8 },
  message: { fontSize: 16, color: colors.textMuted, textAlign: 'center', padding: 24 },
  hero: { gap: 4, paddingHorizontal: 4, marginBottom: 4 },
  eyebrow: { fontSize: 13, fontWeight: '700', color: colors.primary, textTransform: 'uppercase', letterSpacing: 0.6 },
  name: { fontSize: 26, fontWeight: '800', color: colors.text },
  body: { fontSize: 16, color: colors.textMuted },
  hint: { fontSize: 14, lineHeight: 20, color: colors.textMuted, marginHorizontal: 4 },
  dangerCard: { backgroundColor: colors.dangerSoft },
  dangerText: { fontSize: 15, lineHeight: 21, color: colors.danger, fontWeight: '600' },
  option: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    padding: 16,
    gap: 6,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  optionSelected: { borderColor: colors.primary },
  optionOff: { opacity: 0.6 },
  optionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  optionTitle: { fontSize: 17, fontWeight: '700', color: colors.text, marginRight: 'auto' },
  optionLabel: { fontSize: 14, color: colors.textMuted, fontStyle: 'italic' },
  optionBody: { fontSize: 15, lineHeight: 21, color: colors.text },
  steppers: { gap: 18 },
  check: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  checkBox: { fontSize: 22, color: colors.primary },
  checkText: { fontSize: 15, color: colors.text, flex: 1 },
  verify: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: colors.cautionSoft,
    borderRadius: radius.card,
    padding: 16,
    alignItems: 'flex-start',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  verifyOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  verifyText: { fontSize: 15, lineHeight: 21, color: colors.text, flex: 1 },
  footnote: { fontSize: 13, color: colors.textMuted, textAlign: 'center' },
});
