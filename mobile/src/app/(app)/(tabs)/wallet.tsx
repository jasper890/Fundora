import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';

import { BrandBar, Screen } from '@/components/ui';
import { useSession } from '@/hooks/use-session';
import { WalletCard } from '@/screens/wallet-card';

export default function WalletScreen() {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const refreshing = useIsFetching({ queryKey: ['wallet-balance'] }) > 0;
  return (
    <Screen
      top={<BrandBar name={user?.username} onAvatar={() => router.push('/account')} />}
      title="Wallet"
      refreshing={refreshing}
      onRefresh={() => queryClient.invalidateQueries({ queryKey: ['wallet-balance'] })}>
      <WalletCard />
    </Screen>
  );
}
