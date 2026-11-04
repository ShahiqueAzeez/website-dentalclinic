import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

export const colors = {
  bg: '#0f172a', card: '#1e293b', border: '#334155', text: '#f1f5f9', muted: '#94a3b8',
  red: '#dc2626', orange: '#f97316', green: '#16a34a', blue: '#2563eb', grey: '#6b7280', sky: '#0284c7',
};

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={s.title}>{children}</Text>;
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={s.muted}>{children}</Text>;
}

export function Button({ label, onPress, color = colors.sky, disabled, busy, big, style }: {
  label: string; onPress: () => void; color?: string; disabled?: boolean; busy?: boolean; big?: boolean; style?: ViewStyle;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled || busy}
      style={({ pressed }) => [s.btn, big && s.btnBig, { backgroundColor: color, opacity: disabled ? 0.4 : pressed ? 0.8 : 1 }, style]}>
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={[s.btnText, big && s.btnTextBig]}>{label}</Text>}
    </Pressable>
  );
}

export function Pill({ label, color }: { label: string; color: string }) {
  return <View style={[s.pill, { backgroundColor: color }]}><Text style={s.pillText}>{label}</Text></View>;
}

export function Banner({ title, body, color, onClose }: { title: string; body?: string; color: string; onClose?: () => void }) {
  return (
    <Pressable onPress={onClose} style={[s.banner, { backgroundColor: color }]}>
      <Text style={s.bannerTitle}>{title}</Text>
      {body ? <Text style={s.bannerBody}>{body}</Text> : null}
    </Pressable>
  );
}

export const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: colors.border, marginBottom: 12 },
  title: { color: colors.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 },
  muted: { color: colors.muted, fontSize: 13 },
  text: { color: colors.text, fontSize: 15 },
  btn: { borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  btnBig: { paddingVertical: 26, borderRadius: 18 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  btnTextBig: { fontSize: 26, letterSpacing: 2 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' },
  pillText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  banner: { borderRadius: 12, padding: 12, marginBottom: 12 },
  bannerTitle: { color: '#fff', fontWeight: '800', fontSize: 15 },
  bannerBody: { color: '#fff', marginTop: 4, fontSize: 13 },
  row: { flexDirection: 'row', gap: 8 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, color: colors.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, backgroundColor: '#0b1220' },
});
