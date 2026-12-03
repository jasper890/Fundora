// Screen 25. Each side changes only its own flag; the change itself is reviewed and signed on the sign route.
import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';

import { Banner, Body, Button, Details, Loading, Notice, Screen } from '@/components/ui';
import { useAward } from '@/hooks/use-awards';
import { primaryRole } from '@/lib/format/next-step';

export default function HoldsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isPending, isRefetching, refetch } = useAward(id);

  if (isPending) return <Loading />;
  const back = <Button title="Back" variant="link" onPress={() => router.back()} />;
  if (!data) {
    return (
      <Screen header title="Award holds" footer={back}>
        <Notice tone="danger">{error?.message ?? 'Award not found.'}</Notice>
      </Screen>
    );
  }

  const { award, program } = data;
  const role = primaryRole(award);
  const mine = role === 'SPONSOR' ? 'sponsor' : role === 'VERIFIER' ? 'verifier' : null;
  const myHold = mine === 'sponsor' ? award.sponsor_hold : award.verifier_hold;
  const flag = (who: 'sponsor' | 'verifier') => {
    const active = who === 'sponsor' ? award.sponsor_hold : award.verifier_hold;
    return `${active ? 'Active' : 'Clear'} · ${who === mine ? 'your flag' : `set only by the ${who}`}`;
  };
  const changeable =
    !!award.last_confirmed_ledger && ['FUNDED', 'SUBMITTED', 'APPROVED', 'REJECTED'].includes(award.status);

  return (
    <Screen
      header
      title="Award holds"
      refreshing={isRefetching}
      onRefresh={refetch}
      footer={
        <>
          {award.my_open_operation ? (
            <Button
              title="Check my open transaction"
              arrow
              onPress={() => router.push({ pathname: '/awards/[id]/sign', params: { id } })}
            />
          ) : mine && changeable && !award.unresolved_operation ? (
            <Button
              title={myHold ? `Review clearing my ${mine} hold` : `Review my ${mine} hold`}
              arrow
              onPress={() =>
                router.push(`/awards/${id}/sign?action=SET_HOLD&held=${myHold ? 'false' : 'true'}` as Href)
              }
            />
          ) : null}
          {back}
        </>
      }>
      <Stack.Screen options={{ title: program.title }} />
      <Banner
        tone={award.sponsor_hold || award.verifier_hold ? 'warning' : 'neutral'}
        title={mine ? `Your role: ${mine}` : 'Only the sponsor and verifier can change holds'}
      />
      <Details
        rows={[
          { label: 'Sponsor hold', value: flag('sponsor') },
          { label: 'Verifier hold', value: flag('verifier') },
        ]}
      />
      <Body>Either hold blocks approval and payout.</Body>
      <Notice>
        {mine ? `You can sign changes to your own ${mine} flag. ` : ''}Expiry refunds follow separate eligibility rules; a
        hold does not block them.
      </Notice>
      {!changeable ? <Notice tone="warning">Holds can change only while the award is funded and unpaid.</Notice> : null}
      {award.unresolved_operation && !award.my_open_operation ? (
        <Notice tone="warning">Another transaction on this award is still unresolved. Check back shortly.</Notice>
      ) : null}
    </Screen>
  );
}
