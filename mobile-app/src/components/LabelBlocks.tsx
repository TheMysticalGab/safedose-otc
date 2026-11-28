import { StyleSheet, Text, View } from 'react-native';
import { LabelBlock } from '../lib/splParser';
import { colors } from '../theme';

/** Renders a label section's paragraphs, bullet lists and tables. */
export function LabelBlocks({ blocks }: { blocks: LabelBlock[] }) {
  return (
    <View style={styles.stack}>
      {blocks.map((block, i) => {
        if (block.kind === 'paragraph') {
          return (
            <Text key={i} style={styles.text}>
              {block.text}
            </Text>
          );
        }
        if (block.kind === 'list') {
          return (
            <View key={i} style={styles.list}>
              {block.items.map((item, j) => {
                const nested = item.startsWith('– ');
                return (
                  <View key={j} style={[styles.item, nested && styles.nested]}>
                    <Text style={styles.bullet}>{nested ? '◦' : '•'}</Text>
                    <Text style={[styles.text, styles.itemText]}>{nested ? item.slice(2) : item}</Text>
                  </View>
                );
              })}
            </View>
          );
        }
        // Tables on OTC labels are almost always "who" | "how much".
        // Stack the cells so they stay readable on a phone.
        return (
          <View key={i} style={styles.table}>
            {block.rows.map((row, j) => (
              <View key={j} style={[styles.row, j > 0 && styles.rowDivider]}>
                <Text style={styles.rowHead}>{row[0]}</Text>
                {row.slice(1).filter(Boolean).map((cell, k) => (
                  <Text key={k} style={styles.text}>
                    {cell}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 10 },
  text: { fontSize: 16, lineHeight: 23, color: colors.text },
  list: { gap: 6 },
  item: { flexDirection: 'row', gap: 8 },
  nested: { marginLeft: 18 },
  bullet: { fontSize: 16, lineHeight: 23, color: colors.textMuted },
  itemText: { flex: 1 },
  table: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    overflow: 'hidden',
  },
  row: { padding: 12, gap: 4 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  rowHead: { fontSize: 14, fontWeight: '700', color: colors.primary, textTransform: 'uppercase', letterSpacing: 0.3 },
});
