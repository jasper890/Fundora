import { router } from 'expo-router';

import { BrandBar, Loading, Notice, Screen } from '@/components/ui';
import { useSession } from '@/hooks/use-session';
import { ActivityRow } from '@/screens/projects/parts';
import { useActivity } from '@/screens/projects/queries';

export default function ActivityScreen() {
  const { user } = useSession();
  const { data, error, isPending, isRefetching, refetch } = useActivity();
  if (isPending) return <Loading />;

  return (
    <Screen
      top={<BrandBar name={user?.username} onAvatar={() => router.push('/account')} />}
      title="Activity"
      subtitle="Transactions and review notes for your projects."
      refreshing={isRefetching}
      onRefresh={refetch}>
      {error ? <Notice tone="danger">{error.message}</Notice> : null}
      {data && data.items.length === 0 ? <Notice>No transactions yet.</Notice> : null}
      {data?.items.map((item) => (
        <ActivityRow key={item.id} item={item} />
      ))}
    </Screen>
  );
}
