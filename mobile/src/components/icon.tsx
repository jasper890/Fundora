import { SymbolView, type SymbolViewProps } from 'expo-symbols';

// Material Symbols names on Android (the only built platform); SF Symbols for a later iOS build.
const ICONS = {
  check: { android: 'check_circle', ios: 'checkmark.circle.fill' },
  pending: { android: 'schedule', ios: 'clock.fill' },
  warning: { android: 'warning', ios: 'exclamationmark.triangle.fill' },
  danger: { android: 'error', ios: 'xmark.octagon.fill' },
  info: { android: 'info', ios: 'info.circle' },
  forward: { android: 'arrow_forward', ios: 'arrow.right' },
  next: { android: 'chevron_right', ios: 'chevron.right' },
  incoming: { android: 'arrow_downward', ios: 'arrow.down' },
  outgoing: { android: 'arrow_upward', ios: 'arrow.up' },
  note: { android: 'description', ios: 'doc.text' },
  lock: { android: 'lock', ios: 'lock' },
  show: { android: 'visibility', ios: 'eye' },
  hide: { android: 'visibility_off', ios: 'eye.slash' },
  copy: { android: 'content_copy', ios: 'doc.on.doc' },
  person: { android: 'person', ios: 'person' },
  key: { android: 'key', ios: 'key' },
  mail: { android: 'mail', ios: 'envelope' },
  restore: { android: 'restore', ios: 'arrow.counterclockwise' },
  add: { android: 'add', ios: 'plus' },
  delete: { android: 'delete', ios: 'trash' },
  reviews: { android: 'fact_check', ios: 'checklist' },
  support: { android: 'support_agent', ios: 'person.wave.2' },
  circle: { android: 'radio_button_unchecked', ios: 'circle' },
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color: string }) {
  const icon = ICONS[name];
  return (
    <SymbolView
      name={{ ios: icon.ios, android: icon.android, web: icon.android } as SymbolViewProps['name']}
      size={size}
      tintColor={color}
      importantForAccessibility="no"
    />
  );
}
