import { Redirect, router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import {
  AmountCard,
  Banner,
  Body,
  BrandBar,
  Button,
  Heading,
  ListRow,
  Loading,
  Notice,
  PageTitle,
  Screen,
} from '@/components/ui';
import { useAwards } from '@/hooks/use-awards';
import { homeTab, useSession } from '@/hooks/use-session';
import type { Award } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import { awardStatus } from '@/lib/format/status';
import { AwardCard } from '@/screens/award-card';
import { ROLE_NAME } from '@/screens/projects/labels';
import { ActivityRow, IconTile } from '@/screens/projects/parts';
import { useActivity, useBalances, usePrograms } from '@/screens/projects/queries';
import { useWalletAddress } from '@/screens/wallet-card';

const IN_ESCROW = ['FUNDED', 'SUBMITTED', 'APPROVED', 'REJECTED'];
const isDraft = (a: Award) => !a.last_confirmed_ledger && !a.unresolved_operation;

export default function ProjectsScreen() {
  const { user, reload } = useSession();
  const awards = useAwards();
  const programs = usePrograms();
  const activity = useActivity();
  const wallet = useWalletAddress();
  const [balance] = useBalances(wallet.data ? [wallet.data] : []);

  const elsewhere = homeTab(user);
  if (elsewhere) return <Redirect href={elsewhere} />;
  if (awards.isPending || programs.isPending || !user) return <Loading />;

  const refresh = () => {
    // A failed session re-read keeps the last memberships; the lists below report their own errors.
    reload().catch(() => undefined);
    awards.refetch();
    programs.refetch();
    activity.refetch();
    balance?.refetch();
  };
  const refreshing = awards.isRefetching || programs.isRefetching;

  const all = awards.data?.awards ?? [];
  const list = programs.data?.programs ?? [];
  const mine = all.filter((a) => a.my_roles.includes('RECIPIENT'));
  const sponsored = all.filter((a) => a.my_roles.includes('SPONSOR'));
  const sponsorIds = [
    ...new Set([...list.filter((p) => p.my_role === 'SPONSOR').map((p) => p.id), ...sponsored.map((a) => a.program_id)]),
  ];
  const canCreate = user.can_create_program || sponsorIds.length > 0;
  const error = awards.error ?? programs.error;

  const title = (id: string) =>
    list.find((p) => p.id === id)?.title ?? user.memberships.find((m) => m.program_id === id)?.title ?? 'Project';
  const sponsorName = (id: string) =>
    list.find((p) => p.id === id)?.members.find((m) => m.role === 'SPONSOR')?.username ?? 'Your award';
  const amount = (a: Award) =>
    awards.data
      ? `${formatTestnetXlm(awards.data.amount_base_units)}${
          a.last_confirmed_ledger && IN_ESCROW.includes(a.status) ? ' in escrow' : ''
        }`
      : undefined;

  const brand = <BrandBar name={user.username} onAvatar={() => router.push('/account')} />;

  if (!error && mine.length === 0 && sponsorIds.length === 0) {
    // 37 for someone who may create a project, PROJECTS-STATE for everyone else.
    return (
      <Screen
        top={brand}
        title={canCreate ? 'No projects yet' : 'Projects'}
        refreshing={refreshing}
        onRefresh={refresh}
        footer={
          canCreate ? (
            <Button title="Create project" arrow onPress={() => router.push('/programs/new')} />
          ) : (
            <Button title="Refresh projects" arrow loading={refreshing} onPress={refresh} />
          )
        }>
        <IconTile icon="note" />
        {canCreate ? <Banner title="Sponsor enabled" /> : null}
        <Body>
          {canCreate ? 'Create your first community award.' : 'No projects are available for this membership yet.'}
        </Body>
        {canCreate ? null : <Notice>Refresh to check your current memberships.</Notice>}
      </Screen>
    );
  }

  const roles = [...new Set(user.memberships.map((m) => ROLE_NAME[m.role as keyof typeof ROLE_NAME] ?? m.role))];
  const recent = activity.data?.items.slice(0, 3) ?? [];
  const funds = balance?.data;

  return (
    <Screen top={brand} refreshing={refreshing} onRefresh={refresh}>
      <PageTitle title={user.username} subtitle={roles.join(' · ') || 'Sponsor'} />
      {error ? <Notice tone="danger">{error.message}</Notice> : null}
      <AmountCard
        label="Wallet balance"
        chip="Stellar Testnet"
        amount={
          wallet.isPending
            ? 'Checking…'
            : !wallet.data
              ? 'No wallet'
              : balance?.error
                ? 'Unavailable'
                : funds === undefined
                  ? 'Checking…'
                  : funds === null
                    ? 'Not funded'
                    : formatTestnetXlm(funds)
        }
        caption="Testnet XLM has no real value"
        linkLabel={wallet.data ? 'Wallet details' : 'Set up wallet'}
        onLink={() => router.push('/wallet')}
      />

      {mine.map((a) => (
        <AwardCard
          key={a.id}
          award={a}
          title={title(a.program_id)}
          subtitle={sponsorName(a.program_id)}
          amount={amount(a)}
        />
      ))}

      {sponsorIds.flatMap((programId) => {
        const owned = sponsored.filter((a) => a.program_id === programId);
        const counts = Object.entries(
          owned.reduce<Record<string, number>>((acc, a) => ({ ...acc, [a.status]: (acc[a.status] ?? 0) + 1 }), {}),
        )
          .map(([status, n]) => `${n} ${awardStatus(status).label.toLowerCase()}`)
          .join(' · ');
        return [
          <Heading key={`h-${programId}`}>{title(programId)}</Heading>,
          <ListRow
            key={`m-${programId}`}
            icon="note"
            title="Manage project"
            subtitle={owned.length ? `You sponsor ${owned.length}: ${counts}` : 'No awards yet'}
            onPress={() => router.push(`/programs/${programId}`)}
          />,
          // A draft goes through readiness and terms on the project screen before anything is signed.
          ...owned.map((a) =>
            isDraft(a) ? (
              <ListRow
                key={a.id}
                icon="pending"
                title={`Draft award · ${a.recipient_username}`}
                subtitle="Not deployed. Check readiness and terms."
                onPress={() => router.push(`/programs/${programId}`)}
              />
            ) : (
              <AwardCard
                key={a.id}
                award={a}
                title={title(programId)}
                subtitle={a.recipient_username}
                amount={amount(a)}
              />
            ),
          ),
        ];
      })}

      {canCreate ? (
        <Button title="Create project" variant="secondary" onPress={() => router.push('/programs/new')} />
      ) : null}
      {all.some((a) => a.my_roles.includes('VERIFIER')) ? (
        <Body muted>Awards you review are in the Reviews tab.</Body>
      ) : null}

      <View style={styles.heading}>
        <Heading flush>Recent activity</Heading>
        <Button title="See all" variant="link" compact label="See all activity" onPress={() => router.push('/activity')} />
      </View>
      {activity.error ? <Notice tone="danger">{activity.error.message}</Notice> : null}
      {activity.data && recent.length === 0 ? <Body muted>No transactions yet.</Body> : null}
      {recent.map((item) => (
        <ActivityRow key={item.id} item={item} />
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
