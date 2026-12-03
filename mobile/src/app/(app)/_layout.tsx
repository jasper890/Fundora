import { router, Stack } from 'expo-router';
import { useEffect } from 'react';

import { useTheme } from '@/constants/theme';
import { useSession } from '@/hooks/use-session';

export default function AppLayout() {
  const theme = useTheme();
  const sheet = { presentation: 'modal', animation: 'slide_from_bottom' } as const;
  const { takeLanding } = useSession();
  // A just-created account continues to wallet setup; the signed-out screen that asked is already gone.
  useEffect(() => {
    const href = takeLanding();
    if (href) router.push(href);
  }, [takeLanding]);
  return (
    <Stack
      screenOptions={{
        animation: 'slide_from_right',
        headerTintColor: theme.text,
        headerBackButtonDisplayMode: 'minimal',
        headerShadowVisible: false,
        headerStyle: { backgroundColor: theme.background },
        headerTitleStyle: { fontSize: 16, fontWeight: '500' },
        contentStyle: { backgroundColor: theme.background },
      }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="awards/[id]/index" options={{ title: 'Award' }} />
      <Stack.Screen name="awards/[id]/evidence/new" options={{ title: 'Add evidence', ...sheet }} />
      <Stack.Screen name="awards/[id]/review" options={{ title: 'Send a note', ...sheet }} />
      <Stack.Screen name="awards/[id]/sign" options={{ title: 'Sign on Testnet', ...sheet }} />
      <Stack.Screen name="awards/[id]/holds" options={{ title: 'Award holds' }} />
      <Stack.Screen name="awards/[id]/verifier" options={{ title: 'Replace verifier' }} />
      <Stack.Screen name="awards/[id]/refund" options={{ title: 'Refund' }} />
      <Stack.Screen name="receipts/[id]" options={{ title: 'Receipt' }} />
      <Stack.Screen name="programs/new" options={{ title: 'Create project' }} />
      <Stack.Screen name="programs/[id]/index" options={{ title: 'Project' }} />
      <Stack.Screen name="programs/[id]/invites" options={{ title: 'Invite participants' }} />
      <Stack.Screen name="onboarding/wallet" options={{ title: 'Set up your wallet' }} />
      <Stack.Screen name="onboarding/restore" options={{ title: 'Restore wallet' }} />
      <Stack.Screen name="invite/[id]" options={{ title: 'Join project' }} />
      <Stack.Screen name="cases/[id]" options={{ title: 'Case status' }} />
      <Stack.Screen name="staff/cases/[id]" options={{ title: 'Case outcome' }} />
      <Stack.Screen name="staff/sponsors" options={{ title: 'Enable a sponsor' }} />
      <Stack.Screen name="staff/appointments" options={{ title: 'Verifier appointments' }} />
    </Stack>
  );
}
