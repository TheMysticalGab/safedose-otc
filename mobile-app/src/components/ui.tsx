// Small building blocks shared by the screens.

import { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { colors, radius } from '../theme';

type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'outline' | 'danger' | 'link';
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ title, onPress, variant = 'primary', disabled, busy, style }: ButtonProps) {
  const off = disabled || busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: off }}
      style={({ pressed }) => [
        styles.button,
        styles[variant],
        off && styles.disabled,
        pressed && !off && styles.pressed,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={variant === 'primary' ? colors.primaryText : colors.primary} />
      ) : (
        <Text style={[styles.buttonText, styles[`${variant}Text`]]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput placeholderTextColor={colors.textMuted} {...props} style={[styles.input, props.style]} />
    </View>
  );
}

/** − value + control for whole numbers. `null` shows as `offLabel` (below `min`). */
export function Stepper({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  format,
  allowOff,
  offLabel = 'No limit',
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  min: number;
  max: number;
  step?: number;
  format: (v: number) => string;
  allowOff?: boolean;
  offLabel?: string;
}) {
  const down = () => {
    if (value == null) return;
    if (value - step < min) {
      if (allowOff) onChange(null);
      return;
    }
    onChange(value - step);
  };
  const up = () => onChange(value == null ? min : Math.min(max, value + step));
  const atBottom = value == null || (!allowOff && value <= min);
  return (
    <View style={styles.stepper}>
      <Text style={styles.stepperLabel}>{label}</Text>
      <View style={styles.stepperRow}>
        <Pressable onPress={down} disabled={atBottom} style={[styles.stepButton, atBottom && styles.disabled]} hitSlop={6}>
          <Text style={styles.stepButtonText}>−</Text>
        </Pressable>
        <Text style={styles.stepValue}>{value == null ? offLabel : format(value)}</Text>
        <Pressable
          onPress={up}
          disabled={value != null && value >= max}
          style={[styles.stepButton, value != null && value >= max && styles.disabled]}
          hitSlop={6}
        >
          <Text style={styles.stepButtonText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function Pill({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'good' | 'caution' | 'danger' }) {
  return <Text style={[styles.pill, styles[`pill_${tone}`]]}>{text}</Text>;
}

export function SectionHeading({ children }: { children: ReactNode }) {
  return <Text style={styles.sectionHeading}>{children}</Text>;
}

const styles = StyleSheet.create({
  button: { borderRadius: radius.button, paddingVertical: 15, paddingHorizontal: 16, alignItems: 'center' },
  primary: { backgroundColor: colors.primary },
  outline: { borderWidth: 1.5, borderColor: colors.primary, paddingVertical: 13.5 },
  danger: { borderWidth: 1.5, borderColor: colors.danger, paddingVertical: 13.5 },
  link: { paddingVertical: 10 },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
  buttonText: { fontSize: 17, fontWeight: '600' },
  primaryText: { color: colors.primaryText },
  outlineText: { color: colors.primary },
  dangerText: { color: colors.danger },
  linkText: { color: colors.primary, fontSize: 16 },
  card: { backgroundColor: colors.card, borderRadius: radius.card, padding: 18, gap: 12 },
  field: { gap: 6 },
  fieldLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.button,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 17,
    color: colors.text,
  },
  stepper: { gap: 8 },
  stepperLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonText: { fontSize: 24, color: colors.primary, fontWeight: '600', marginTop: -2 },
  stepValue: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '700', color: colors.text },
  pill: {
    alignSelf: 'flex-start',
    fontSize: 13,
    fontWeight: '700',
    borderRadius: radius.chip,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  pill_neutral: { backgroundColor: colors.background, color: colors.textMuted },
  pill_good: { backgroundColor: colors.primarySoft, color: colors.primary },
  pill_caution: { backgroundColor: colors.cautionSoft, color: colors.caution },
  pill_danger: { backgroundColor: colors.dangerSoft, color: colors.danger },
  sectionHeading: { fontSize: 15, fontWeight: '700', color: colors.textMuted, marginTop: 6, marginLeft: 4 },
});
