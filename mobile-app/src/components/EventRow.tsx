import { StyleSheet, Text, View } from 'react-native';
import { BoxEvent } from '../lib/boxes';
import { describeEvent, formatWhen } from '../lib/format';
import { colors } from '../theme';

export function EventRow({ event, now }: { event: BoxEvent; now: number }) {
  const d = describeEvent(event);
  return (
    <View style={styles.event}>
      <Text style={styles.icon}>{d.icon}</Text>
      <View style={styles.text}>
        <Text style={[styles.title, d.tone === 'danger' && styles.danger]}>{d.title}</Text>
        {d.detail ? <Text style={styles.detail}>{d.detail}</Text> : null}
      </View>
      <Text style={styles.time}>{event.at ? formatWhen(event.at.toMillis(), now) : ''}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  event: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  icon: { fontSize: 18, width: 24, textAlign: 'center' },
  text: { flex: 1 },
  title: { fontSize: 16, fontWeight: '600', color: colors.text },
  detail: { fontSize: 14, color: colors.textMuted, marginTop: 2 },
  time: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  danger: { color: colors.danger },
});
