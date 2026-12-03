import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import { BackHandler } from 'react-native';

import { AmountCard, Banner, Body, Button, Details, Notice, Pill, ProjectSummary, Screen } from '@/components/ui';
import { api } from '@/lib/api/client';
import { anyOk, type Award, type Program } from '@/lib/api/schemas';
import { config } from '@/lib/config';
import { formatTestnetXlm } from '@/lib/format/amount';
import { formatDeadline } from '@/lib/format/date';
import { nextStep } from '@/lib/format/next-step';
import { useWalletAddress } from '@/screens/wallet-card';

import { walletState } from './labels';
import { IconTile } from './parts';
import { useBalances } from './queries';

/** An undeployed award: wallet readiness (06C, 40D), terms (10) and discard (42A). */
export function DraftAward({
  program,
  award,
  amount,
  onClose,
  onRefresh,
}: {
  program: Program;
  award: Award;
  amount: string;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const queryClient = useQueryClient();
  const wallet = useWalletAddress();
  const [view, setView] = useState<'readiness' | 'terms' | 'discard'>('readiness');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const members = [award.sponsor_member, award.recipient_member, award.verifier_member];
  const balances = useBalances(members.map((m) => m.public_wallet));

  const previous = useCallback(
    () => (view === 'readiness' ? onClose() : setView(view === 'terms' ? 'readiness' : 'terms')),
    [view, onClose],
  );
  // The steps live on one route, so Android's back button walks them here, only while this screen is on top.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        previous();
        return true;
      });
      return () => sub.remove();
    }, [previous]),
  );

  const name = (userId: string) => program.members.find((m) => m.user_id === userId)?.username ?? 'Member';
  const sponsorName = name(award.sponsor_member.user_id);
  const recipientName = name(award.recipient_member.user_id);
  const verifierName = name(award.verifier_member.user_id);
  const [sponsor, recipient, verifier] = balances.map((b, i) => walletState(b.data, i === 0 ? amount : '0'));
  const ready = recipient.ready && verifier.ready;
  const balanceError = balances.find((b) => b.error)?.error;
  const summary = <ProjectSummary title={program.title} subtitle={sponsorName} />;
  const header = <Stack.Screen options={{ title: program.title }} />;
  const backLink = <Button title="Back" variant="link" disabled={busy} onPress={previous} />;

  const refresh = () => {
    onRefresh();
    balances.forEach((b) => b.refetch());
  };

  const discard = async () => {
    setError(undefined);
    setBusy(true);
    try {
      await api(`/api/v1/awards/${award.id}`, anyOk, { method: 'DELETE' });
      onClose();
      await Promise.all(
        ['awards', 'programs', 'activity'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
      setBusy(false);
    }
  };

  if (view === 'discard') {
    return (
      <Screen
        header
        title="Discard award draft?"
        footer={
          <>
            <Button title="Discard draft" loading={busy} onPress={discard} />
            <Button title="Keep draft" variant="secondary" disabled={busy} onPress={previous} />
          </>
        }>
        {header}
        <ProjectSummary
          title={program.title}
          subtitle={`${sponsorName} · award for ${recipientName}`}
          chip={<Pill label="Draft (not deployed)" tone="neutral" />}
        />
        <IconTile icon="delete" />
        <Body>This removes the undeployed award from the project. It does not affect any deployed award.</Body>
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </Screen>
    );
  }

  if (view === 'readiness') {
    return (
      <Screen
        header
        title={ready ? 'Both wallets ready' : 'Wallet readiness'}
        refreshing={balances.some((b) => b.isRefetching)}
        onRefresh={refresh}
        footer={
          <>
            {ready ? (
              <Button title="Review award terms" arrow onPress={() => setView('terms')} />
            ) : (
              <>
                <Button title="Refresh readiness" arrow loading={balances.some((b) => b.isFetching)} onPress={refresh} />
                <Button title="Review award terms" variant="secondary" onPress={() => setView('terms')} />
              </>
            )}
            {backLink}
          </>
        }>
        {header}
        <Banner title={ready ? 'Both wallets ready' : 'Readiness check'} />
        {ready ? summary : null}
        <Details
          rows={
            ready
              ? [
                  { label: 'Recipient', value: `${recipientName} · ${recipient.text}` },
                  { label: 'Verifier', value: `${verifierName} · ${verifier.text}` },
                  { label: 'Sponsor wallet (escrow and fees)', value: sponsor.text },
                  { label: 'Award state', value: 'Draft · escrow unfunded' },
                ]
              : [
                  { label: 'Recipient', value: recipientName },
                  { label: 'Recipient wallet', value: recipient.text },
                  { label: 'Verifier', value: verifierName },
                  { label: 'Verifier wallet', value: verifier.text },
                  { label: 'Sponsor wallet (escrow and fees)', value: sponsor.text },
                ]
          }
        />
        {balanceError ? <Notice tone="danger">{balanceError.message}</Notice> : null}
        <Body>
          {ready
            ? 'Review the locked terms before deployment.'
            : 'Each person can get free Testnet XLM on their own Wallet tab.'}
        </Body>
      </Screen>
    );
  }

  const step = nextStep(award);
  const phoneCanSign = wallet.data === award.sponsor_member.public_wallet;
  const openWeb = () => WebBrowser.openBrowserAsync(`${config.webBaseUrl}/awards/${award.id}`);
  const party = (label: string, username: string, address: string) => ({
    label,
    value: `${username} · ${address}`,
    mono: true,
  });

  return (
    <Screen
      header
      title="Review award terms"
      refreshing={false}
      onRefresh={refresh}
      footer={
        <>
          {step.action === 'sign' && (!step.sign || phoneCanSign) ? (
            <Button
              title={step.sign ? 'Review deployment' : 'Check transaction'}
              arrow
              onPress={() =>
                router.push({
                  pathname: '/awards/[id]/sign',
                  params: step.sign ? { id: award.id, action: step.sign } : { id: award.id },
                })
              }
            />
          ) : step.action === 'web' || step.action === 'sign' ? (
            <Button title="Deploy on the web" arrow onPress={openWeb} />
          ) : null}
          {backLink}
        </>
      }>
      {header}
      <Banner title={ready && step.action ? 'Ready to deploy' : 'Draft'} />
      <AmountCard label="Planned award" amount={formatTestnetXlm(amount)} caption="Stellar Testnet" />
      <Details
        rows={[
          party('Sponsor', sponsorName, award.sponsor_member.public_wallet),
          party('Recipient', recipientName, award.recipient_member.public_wallet),
          party('Verifier', verifierName, award.verifier_member.public_wallet),
          { label: 'Claim cutoff', value: formatDeadline(program.claim_deadline) },
          { label: 'Review cutoff', value: formatDeadline(program.review_deadline) },
          { label: 'Payout cutoff', value: formatDeadline(program.payout_deadline) },
        ]}
      />
      {step.action === 'sign' && step.sign && !phoneCanSign && !wallet.isPending ? (
        <Notice tone="warning">
          This phone does not hold the sponsor wallet for this award. Deploy on the web with that wallet.
        </Notice>
      ) : null}
      {step.action ? null : <Notice tone="warning">{step.text}</Notice>}
      {award.unresolved_operation ? null : (
        <Button title="Discard draft" variant="danger" onPress={() => setView('discard')} />
      )}
    </Screen>
  );
}
