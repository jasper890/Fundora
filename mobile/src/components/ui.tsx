// The design's building blocks (docs/mobile/REDESIGN_PLAN.md). Screens compose these; they do not
// restyle them. All motion comes from constants/motion.
import { Image } from 'expo-image';
import { Children, isValidElement, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect } from 'react';

import { Icon, type IconName } from '@/components/icon';
import { appear, Duration, enter, PRESS_SCALE, pressSpring, reflow } from '@/constants/motion';
import { Fonts, Radius, Spacing, toneColors, Type, useTheme, type Palette } from '@/constants/theme';
import { awardStatus, type Tone } from '@/lib/format/status';

const leafMark = require('../../assets/figma/leaf-mark.svg');
const contours = require('../../assets/figma/contours.svg');

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Every tappable surface: the same small spring on press. */
export function Tap({ style, children, disabled, ...props }: PressableProps & { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...props}
      disabled={disabled}
      onPressIn={(e) => {
        scale.set(withSpring(PRESS_SCALE, pressSpring));
        props.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withSpring(1, pressSpring));
        props.onPressOut?.(e);
      }}
      style={[style, animated]}>
      {children}
    </AnimatedPressable>
  );
}

/** Shown on every screen (A10). */
export function TestnetBanner() {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel="Testnet only. Testnet XLM has no real monetary value."
      style={[styles.testnet, { backgroundColor: theme.coralSoft }]}>
      <Text style={[Type.meta, { color: theme.coral }]}>Testnet XLM — no real monetary value</Text>
    </View>
  );
}

/**
 * Scrollable screen body. Direct children arrive top to bottom with the shared stagger.
 * `header`: under a native stack header, which already clears the status bar.
 * `footer`: actions pinned above the system gesture area.
 * `top`: content above the Testnet banner, normally <BrandBar/> on tab roots.
 */
export function Screen({
  title,
  subtitle,
  top,
  children,
  footer,
  refreshing,
  onRefresh,
  header = false,
}: {
  title?: string;
  subtitle?: string;
  top?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  header?: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    // Android draws edge to edge, so the keyboard would otherwise cover the fields and the pinned actions.
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.fill, { backgroundColor: theme.background }, !header && { paddingTop: insets.top }]}>
      <ScrollView
        style={styles.fill}
        contentInsetAdjustmentBehavior={header ? 'automatic' : 'never'}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.screen, !header && { paddingTop: Spacing.two }]}
        refreshControl={
          onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={theme.accent} /> : undefined
        }>
        {top}
        <TestnetBanner />
        {title ? (
          <Animated.View entering={enter(0)}>
            <PageTitle title={title} subtitle={subtitle} />
          </Animated.View>
        ) : null}
        {Children.toArray(children).map((child, index) => (
          <Animated.View key={isValidElement(child) ? child.key : index} entering={enter(index + 1)} layout={reflow}>
            {child}
          </Animated.View>
        ))}
      </ScrollView>
      {footer ? (
        <Animated.View
          entering={appear}
          style={[styles.footer, { backgroundColor: theme.background, paddingBottom: Math.max(insets.bottom, Spacing.three) }]}>
          {footer}
        </Animated.View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.pageTitle}>
      <Text accessibilityRole="header" style={[Type.title, { color: theme.text }]}>
        {title}
      </Text>
      {subtitle ? <Text style={[Type.label, { color: theme.textSecondary }]}>{subtitle}</Text> : null}
    </View>
  );
}

export function LeafMark({ size = 32 }: { size?: number }) {
  return <Image source={leafMark} style={{ width: size, height: (size * 28) / 32 }} contentFit="contain" />;
}

export function initials(name: string) {
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase();
}

export function Avatar({ name, size = 48, onPress, label }: { name: string; size?: number; onPress?: () => void; label?: string }) {
  const theme = useTheme();
  const style = [styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.accentSoft }];
  const text = <Text style={[Type.label, { color: theme.accent }]}>{initials(name)}</Text>;
  if (!onPress) return <View style={style}>{text}</View>;
  return (
    <Tap accessibilityLabel={label} onPress={onPress} style={style}>
      {text}
    </Tap>
  );
}

/** Tab-root header: leaf mark, wordmark, and the signed-in user's initials. */
export function BrandBar({ name, onAvatar }: { name?: string; onAvatar?: () => void }) {
  const theme = useTheme();
  return (
    <View style={styles.brandBar}>
      <View style={styles.brand}>
        <LeafMark />
        <Text style={[Type.section, { color: theme.text }]}>Fundora</Text>
      </View>
      {name ? <Avatar name={name} onPress={onAvatar} label="Open account" /> : null}
    </View>
  );
}

export function Card({
  children,
  onPress,
  label,
  tinted,
}: {
  children: ReactNode;
  onPress?: () => void;
  label?: string;
  tinted?: boolean;
}) {
  const theme = useTheme();
  const style = [
    styles.card,
    { backgroundColor: tinted ? theme.accentSoft : theme.surface, borderColor: tinted ? theme.accentSoft : theme.line },
  ];
  if (!onPress) return <View style={style}>{children}</View>;
  return (
    <Tap accessibilityLabel={label} onPress={onPress} style={style}>
      {children}
    </Tap>
  );
}

/** The dark gradient money card: escrow amount or wallet balance. */
export function AmountCard({
  label,
  amount,
  caption,
  chip,
  linkLabel,
  onLink,
}: {
  label: string;
  amount: string;
  caption?: string;
  chip?: string;
  linkLabel?: string;
  onLink?: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.amountCard,
        { backgroundColor: theme.cardFallback, borderColor: theme.cardLine, experimental_backgroundImage: theme.cardGradient },
      ]}>
      <Image source={contours} style={styles.contours} contentFit="contain" importantForAccessibility="no" />
      <View style={styles.inline}>
        <Text style={[Type.label, { color: theme.onDark }]}>{label}</Text>
        {chip ? (
          <View style={[styles.pill, { backgroundColor: '#e4f3e6' }]}>
            <Text style={[Type.meta, { color: '#103e2b' }]}>{chip}</Text>
          </View>
        ) : null}
      </View>
      <Animated.Text key={amount} entering={appear} style={[Type.amount, { color: '#ffffff' }]} adjustsFontSizeToFit numberOfLines={1}>
        {amount}
      </Animated.Text>
      {caption ? <Text style={[Type.label, { color: theme.quietDark }]}>{caption}</Text> : null}
      {linkLabel && onLink ? (
        <Tap onPress={onLink} style={styles.cardLink}>
          <Text style={[Type.label, { color: theme.onDark }]}>{linkLabel}</Text>
          <Icon name="forward" size={18} color={theme.onDark} />
        </Tap>
      ) : null}
    </View>
  );
}

/** Project identity row with the leaf mark where a cover would go (awards have no photos). */
export function ProjectSummary({
  title,
  subtitle,
  detail,
  chip,
}: {
  title: string;
  subtitle?: string;
  detail?: string;
  chip?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.project}>
      <View style={[styles.cover, { backgroundColor: theme.accentSoft }]}>
        <LeafMark size={36} />
      </View>
      <View style={styles.flexGap}>
        <Text style={[Type.section, { color: theme.text }]}>{title}</Text>
        {subtitle ? <Text style={[Type.meta, { color: theme.textSecondary }]}>{subtitle}</Text> : null}
        {detail || chip ? (
          <View style={styles.inline}>
            {detail ? <Text style={[Type.label, { color: theme.text }]}>{detail}</Text> : null}
            {chip}
          </View>
        ) : null}
      </View>
    </View>
  );
}

export type Detail = { label: string; value: string; mono?: boolean; chip?: Tone };

/** Bordered card of label/value rows. `inline`: label left, value right, with dividers. */
export function Details({ rows, inline }: { rows: (Detail | null | false | undefined)[]; inline?: boolean }) {
  const theme = useTheme();
  const shown = rows.filter(Boolean) as Detail[];
  return (
    <View style={[styles.details, { backgroundColor: theme.surface, borderColor: theme.line }]}>
      {shown.map((row, i) => (
        <View
          key={row.label}
          accessible
          accessibilityLabel={`${row.label}: ${row.value}`}
          style={[
            inline ? styles.detailInline : styles.detailStacked,
            inline && i > 0 && { borderTopWidth: 1, borderTopColor: theme.line },
          ]}>
          <Text style={[inline ? Type.label : Type.meta, { color: theme.textSecondary }]}>{row.label}</Text>
          {row.chip ? (
            <Pill label={row.value} tone={row.chip} />
          ) : (
            <Text
              selectable={row.mono}
              style={[Type.label, { color: theme.text }, row.mono && { fontFamily: Fonts?.mono }, inline && styles.valueRight]}>
              {row.value}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

const TONE_ICON: Partial<Record<Tone, IconName>> = { warning: 'pending', danger: 'danger', success: 'check' };

/** State strip at the top of a task screen: "Funded", "Checking payout", "Payout failed". */
export function Banner({ tone = 'neutral', title, children }: { tone?: Tone; title: string; children?: ReactNode }) {
  const theme = useTheme();
  const c = tone === 'neutral' || tone === 'progress' ? { fg: theme.accent, bg: theme.accentSoft } : toneColors(theme, tone);
  const icon = TONE_ICON[tone];
  return (
    <Animated.View
      key={title}
      entering={appear}
      accessibilityRole={tone === 'danger' ? 'alert' : 'text'}
      accessibilityLiveRegion="polite"
      style={[styles.bannerStrip, { backgroundColor: c.bg }]}>
      {icon ? <Icon name={icon} size={20} color={c.fg} /> : null}
      <View style={styles.flexGap}>
        <Text style={[Type.label, { color: c.fg }]}>{title}</Text>
        {children ? <Text style={[Type.meta, { color: c.fg }]}>{children}</Text> : null}
      </View>
    </Animated.View>
  );
}

/** Centred art + headline for empty, waiting and failure screens. */
export function Hero({
  icon,
  tone = 'success',
  title,
  children,
}: {
  icon: IconName;
  tone?: Tone;
  title: string;
  children?: ReactNode;
}) {
  const theme = useTheme();
  const c = tone === 'neutral' ? { fg: theme.accent, bg: theme.accentSoft } : toneColors(theme, tone);
  return (
    <View style={styles.hero}>
      <Animated.View entering={appear} style={[styles.heroArt, { backgroundColor: c.bg }]}>
        <Icon name={icon} size={44} color={c.fg} />
      </Animated.View>
      <Text accessibilityRole="header" style={[Type.title, styles.center, { color: theme.text }]}>
        {title}
      </Text>
      {children ? <Text style={[Type.body, styles.center, { color: theme.textSecondary }]}>{children}</Text> : null}
    </View>
  );
}

export type Check = { label: string; detail?: string; state: 'done' | 'pending' | 'failed' | 'todo' };

/** Readiness and eligibility lists, and numbered next steps. */
export function Checklist({ items }: { items: Check[] }) {
  const theme = useTheme();
  const look: Record<Check['state'], { icon: IconName; color: string }> = {
    done: { icon: 'check', color: theme.accent },
    pending: { icon: 'pending', color: theme.warning },
    failed: { icon: 'danger', color: theme.danger },
    todo: { icon: 'circle', color: theme.textSecondary },
  };
  return (
    <View style={[styles.details, { backgroundColor: theme.surface, borderColor: theme.line }]}>
      {items.map((item) => (
        <View key={item.label} accessible accessibilityLabel={`${item.label}, ${item.state}. ${item.detail ?? ''}`} style={styles.checkRow}>
          <Icon name={look[item.state].icon} size={22} color={look[item.state].color} />
          <View style={styles.flexGap}>
            <Text style={[Type.label, { color: theme.text }]}>{item.label}</Text>
            {item.detail ? <Text style={[Type.meta, { color: theme.textSecondary }]}>{item.detail}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** A tappable row: settings, choices, activity. */
export function ListRow({
  icon,
  title,
  subtitle,
  value,
  chip,
  onPress,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  value?: string;
  chip?: ReactNode;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const body = (
    <>
      {icon ? (
        <View style={[styles.rowIcon, { backgroundColor: theme.accentSoft }]}>
          <Icon name={icon} size={22} color={theme.accent} />
        </View>
      ) : null}
      <View style={styles.flexGap}>
        <Text style={[Type.label, { color: theme.text }]}>{title}</Text>
        {subtitle ? <Text style={[Type.meta, { color: theme.textSecondary }]}>{subtitle}</Text> : null}
      </View>
      {value || chip ? (
        <View style={styles.rowEnd}>
          {value ? <Text style={[Type.label, { color: theme.accent }]}>{value}</Text> : null}
          {chip}
        </View>
      ) : null}
      {onPress ? <Icon name="next" size={20} color={theme.textSecondary} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.listRow}>{body}</View>;
  return (
    <Tap
      accessibilityLabel={[title, subtitle, value].filter(Boolean).join(', ')}
      onPress={onPress}
      style={[styles.listRow, styles.listRowCard, { backgroundColor: theme.surface, borderColor: theme.line }]}>
      {body}
    </Tap>
  );
}

/** `flush`: no top margin, for a heading inside a card. */
export function Heading({ children, flush }: { children: ReactNode; flush?: boolean }) {
  const theme = useTheme();
  return (
    <Text accessibilityRole="header" style={[Type.section, styles.heading, { color: theme.text }, flush && { marginTop: 0 }]}>
      {children}
    </Text>
  );
}

export function Body({ children, muted, mono }: { children: ReactNode; muted?: boolean; mono?: boolean }) {
  const theme = useTheme();
  return (
    <Text
      selectable={mono}
      style={[Type.body, { color: muted ? theme.textSecondary : theme.text }, mono && { fontFamily: Fonts?.mono }]}>
      {children}
    </Text>
  );
}

export function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.detailStacked} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[Type.meta, { color: theme.textSecondary }]}>{label}</Text>
      <Body mono={mono}>{value}</Body>
    </View>
  );
}

export function Pill({ label, tone }: { label: string; tone: Tone }) {
  const theme = useTheme();
  const c = toneColors(theme, tone);
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]}>
      <Text style={[Type.meta, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

export function StatusPill({ status }: { status: string }) {
  const s = awardStatus(status);
  return <Pill label={s.label} tone={s.tone} />;
}

export function Notice({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  const theme = useTheme();
  const c = tone === 'neutral' ? { fg: theme.text, bg: theme.accentSoft } : toneColors(theme, tone);
  return (
    <Animated.View entering={appear} accessibilityRole={tone === 'danger' ? 'alert' : 'text'} style={[styles.notice, { backgroundColor: c.bg }]}>
      <Icon name={TONE_ICON[tone] ?? 'info'} size={20} color={tone === 'neutral' ? theme.accent : c.fg} />
      <Text style={[Type.label, styles.fill, { color: c.fg }]}>{children}</Text>
    </Animated.View>
  );
}

function buttonColors(theme: Palette, variant: ButtonVariant) {
  switch (variant) {
    case 'primary':
      return { fg: theme.onPrimary, bg: theme.primary, border: theme.primary };
    case 'secondary':
      return { fg: theme.text, bg: 'transparent', border: theme.textSecondary };
    case 'danger':
      return { fg: theme.danger, bg: 'transparent', border: theme.danger };
    case 'link':
      return { fg: theme.text, bg: 'transparent', border: 'transparent' };
  }
}

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'link';

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  hint,
  label,
  compact,
  grow,
  arrow,
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  hint?: string;
  /** Spoken name when the visible title is short ("Remove" → "Remove photo-1.jpg"). */
  label?: string;
  /** Smaller inline button; still a 48 dp touch target. */
  compact?: boolean;
  /** Share a row equally with sibling buttons. */
  grow?: boolean;
  /** Trailing arrow: the button moves the task forward. */
  arrow?: boolean;
}) {
  const theme = useTheme();
  const c = buttonColors(theme, variant);
  const inactive = disabled || loading;
  return (
    <Tap
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}
      style={[
        styles.button,
        { backgroundColor: c.bg, borderColor: c.border },
        variant === 'primary' && styles.raised,
        compact && styles.compact,
        grow && styles.grow,
        variant === 'link' && styles.link,
        inactive && styles.inactive,
      ]}>
      {loading ? <ActivityIndicator color={c.fg} /> : null}
      <Text style={[Type.body, { color: c.fg }]}>{title}</Text>
      {arrow && !loading ? <Icon name="forward" size={18} color={c.fg} /> : null}
    </Tap>
  );
}

export function Field({
  label,
  error,
  max,
  value,
  secureTextEntry,
  ...input
}: TextInputProps & { label: string; error?: string; max?: number; value: string }) {
  const theme = useTheme();
  const [reveal, setReveal] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={[Type.label, { color: theme.text }]}>{label}</Text>
      <View
        style={[
          styles.inputBox,
          { backgroundColor: theme.surface, borderColor: error ? theme.danger : focused ? theme.accent : theme.line },
        ]}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={theme.textSecondary}
          value={value}
          secureTextEntry={secureTextEntry && !reveal}
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
          style={[styles.input, Type.body, { color: theme.text }, input.multiline && styles.multiline]}
        />
        {secureTextEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={reveal ? `Hide ${label}` : `Show ${label}`}
            onPress={() => setReveal(!reveal)}
            style={styles.reveal}>
            <Icon name={reveal ? 'hide' : 'show'} color={theme.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {error || max ? (
        <View style={styles.fieldFoot}>
          {error ? <Text style={[Type.meta, styles.fill, { color: theme.danger }]}>{error}</Text> : <View />}
          {max ? (
            <Text style={[Type.meta, { color: value.length > max ? theme.danger : theme.textSecondary }]}>
              {value.length}/{max}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Placeholder blocks that breathe while data loads. */
export function Loading() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const opacity = useSharedValue(1);
  useEffect(() => {
    opacity.set(withRepeat(withTiming(0.45, { duration: Duration.slow * 2 }), -1, true));
  }, [opacity]);
  const breathe = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <View style={[styles.loading, { backgroundColor: theme.background, paddingTop: insets.top + Spacing.two }]}>
      <TestnetBanner />
      <Animated.View accessible accessibilityLabel="Loading" accessibilityRole="progressbar" style={[styles.skeletons, breathe]}>
        {[28, 150, 96, 52].map((height) => (
          <View key={height} style={{ height, borderRadius: Radius.card, backgroundColor: theme.accentSoft }} />
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flexGap: { flex: 1, gap: 2 },
  center: { textAlign: 'center' },
  screen: { paddingHorizontal: Spacing.page, paddingTop: Spacing.three, paddingBottom: Spacing.six, gap: Spacing.three },
  footer: { paddingHorizontal: Spacing.page, paddingTop: Spacing.three, gap: Spacing.two },
  testnet: { borderRadius: Radius.small, paddingVertical: Spacing.one, paddingHorizontal: Spacing.three, alignItems: 'center' },
  pageTitle: { gap: Spacing.one, marginTop: Spacing.one },
  brandBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  card: { borderWidth: 1, borderRadius: Radius.card, padding: Spacing.three + 2, gap: Spacing.three },
  amountCard: {
    borderWidth: 1,
    borderRadius: Radius.card,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three + 2,
    gap: Spacing.one,
    overflow: 'hidden',
    boxShadow: '0px 5px 15px rgba(18, 56, 35, 0.27)',
  },
  contours: { position: 'absolute', right: 0, bottom: 0, width: 142, height: 170 },
  cardLink: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, alignSelf: 'flex-start' },
  inline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
  project: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  cover: { width: 72, height: 72, borderRadius: Radius.small, alignItems: 'center', justifyContent: 'center' },
  details: { borderWidth: 1, borderRadius: Radius.card, paddingHorizontal: Spacing.three + 2, paddingVertical: Spacing.two },
  detailStacked: { gap: 2, paddingVertical: 5 },
  detailInline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 40,
    paddingVertical: Spacing.two,
  },
  valueRight: { flexShrink: 1, textAlign: 'right' },
  bannerStrip: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center', borderRadius: Radius.small, paddingHorizontal: 10, paddingVertical: Spacing.two },
  hero: { alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.five },
  heroArt: { width: 112, height: 112, borderRadius: 56, alignItems: 'center', justifyContent: 'center' },
  checkRow: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center', minHeight: 44, paddingVertical: Spacing.one },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 56 },
  listRowCard: { borderWidth: 1, borderRadius: Radius.button, padding: Spacing.three },
  rowIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  rowEnd: { alignItems: 'flex-end', gap: 2 },
  heading: { marginTop: Spacing.three },
  pill: { alignSelf: 'flex-start', borderRadius: Radius.button, paddingHorizontal: 10, paddingVertical: Spacing.one },
  notice: { flexDirection: 'row', gap: Spacing.three, borderRadius: Radius.small, padding: Spacing.three + 2, alignItems: 'flex-start' },
  button: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: Radius.button,
    paddingHorizontal: Spacing.four,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  raised: { boxShadow: '0px 3px 8px rgba(55, 74, 19, 0.11)' },
  compact: { minHeight: 48, paddingHorizontal: Spacing.three, alignSelf: 'center' },
  grow: { flex: 1, paddingHorizontal: Spacing.two },
  link: { minHeight: 48 },
  inactive: { opacity: 0.5 },
  field: { gap: 6 },
  inputBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: Radius.small },
  input: { flex: 1, minHeight: 48, paddingHorizontal: Spacing.three },
  multiline: { minHeight: 110, paddingTop: Spacing.three, textAlignVertical: 'top' },
  reveal: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  fieldFoot: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  loading: { flex: 1, paddingHorizontal: Spacing.page, gap: Spacing.three },
  skeletons: { gap: Spacing.three },
});
