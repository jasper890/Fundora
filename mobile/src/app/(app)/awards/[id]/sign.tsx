import { useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Button, Details, Hero, Loading, Notice, Screen } from '@/components/ui';
import type { IconName } from '@/components/icon';
import { useAward } from '@/hooks/use-awards';
import { api, ApiError } from '@/lib/api/client';
import { anyOk, openOperationSchema, operationSchema, type Operation, type OpStatus } from '@/lib/api/schemas';
import { config } from '@/lib/config';
import { formatTestnetXlm } from '@/lib/format/amount';
import type { Tone } from '@/lib/format/status';
import { testnetBalance } from '@/lib/wallet/testnet';
import { signOperation } from '@/lib/wallet/wallet';
import { actionCopy } from '@/screens/sign/copy';
import { holdContext, SignReview } from '@/screens/sign/review';
import { choiceFrom, expiryOf, isChainAction, mismatchReason, prepareBody, shortfall } from '@/screens/sign/rules';
import { OperationStatus } from '@/screens/sign/status';
import { useWalletAddress } from '@/screens/wallet-card';

const TERMINAL = new Set<OpStatus>(['CONFIRMED_SUCCESS', 'CONFIRMED_FAILED', 'ABANDONED']);
/** The contract code this build may deploy; the Rust signer checks DEPLOY against the same value. */
const WASM_HASH = process.env.EXPO_PUBLIC_AWARD_WASM_HASH ?? '';

function abandon(id: string) {
  return api(`/api/v1/operations/${id}/abandon`, anyOk, { method: 'POST', body: {} });
}

type Params = { id: string; action?: string; held?: string; member?: string };

export default function SignRoute() {
  const { id, action, held, member } = useLocalSearchParams<Params>();
  // A different request is a different attempt: no idempotency key or sent state carries over.
  return <Sign key={[id, action, held, member].join()} id={id} action={action} held={held} member={member} />;
}

/** A full-page notice: art, headline, actions pinned below. */
function Page({
  heading,
  icon,
  tone = 'neutral',
  title,
  children,
  footer,
}: {
  heading?: string;
  icon: IconName;
  tone?: Tone;
  title: string;
  children?: ReactNode;
  footer: ReactNode;
}) {
  return (
    <Screen header footer={footer}>
      <Stack.Screen options={{ title: heading ?? 'Transaction' }} />
      <Hero icon={icon} tone={tone} title={title}>
        {children}
      </Hero>
    </Screen>
  );
}

function Sign({ id, action, held, member }: Params) {
  // No action means "resume the transaction I already have open on this award".
  const requested = isChainAction(action) ? action : null;
  const queryClient = useQueryClient();
  const award = useAward(id);
  const wallet = useWalletAddress();
  // One key per attempt; "Try again" takes a new one, and the open-operation lookup still finds any earlier one.
  const [idempotencyKey, setIdempotencyKey] = useState(randomUUID);
  const [sentId, setSentId] = useState<string | null>(null);
  const [lostReply, setLostReply] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState<null | 'sign' | 'cancel'>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const settled = useRef(false);
  // Guards the biometric prompt against a double tap and against cancelling while a signature is in flight.
  const signing = useRef(false);

  const start = useQuery({
    queryKey: ['sign', id, action ?? 'resume', held ?? '', member ?? '', idempotencyKey],
    enabled: !!award.data,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async (): Promise<{ op: Operation; preparedHere: boolean } | null> => {
      const { operation } = await api(`/api/v1/awards/${id}/operations/open`, openOperationSchema);
      if (operation) return { op: operation, preparedHere: false };
      // Without the contract code hash the phone cannot deploy, so it does not reserve a preparation either.
      if (!requested || (requested === 'DEPLOY' && !WASM_HASH)) return null;
      const prepared = prepareBody(requested, award.data!, held, member);
      if ('problem' in prepared) throw new Error(prepared.problem);
      const op = await api(`/api/v1/awards/${id}/prepare/${requested}`, operationSchema, {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: prepared.body,
      });
      return { op, preparedHere: true };
    },
  });

  const op = start.data?.op;
  const preparedHereId = start.data?.preparedHere ? start.data.op.id : null;
  // Closing the screen without signing must not leave a preparation that blocks the next attempt for minutes.
  useEffect(() => {
    if (!preparedHereId) return;
    return () => {
      if (settled.current || signing.current) return;
      abandon(preparedHereId)
        .catch(() => undefined)
        .finally(() => queryClient.invalidateQueries({ queryKey: ['award', id] }));
    };
  }, [preparedHereId, queryClient, id]);

  const watchId = sentId ?? (op && op.status !== 'PREPARED' ? op.id : null);
  const status = useQuery({
    queryKey: ['operation', watchId],
    enabled: !!watchId,
    queryFn: async () => {
      const result = await api(`/api/v1/operations/${watchId}/status`, operationSchema);
      if (TERMINAL.has(result.status)) {
        await queryClient.invalidateQueries({ queryKey: ['award', id] });
        await queryClient.invalidateQueries({ queryKey: ['awards'] });
      }
      return result;
    },
    refetchInterval: (query) => (query.state.data && TERMINAL.has(query.state.data.status) ? false : 2500),
  });

  const expires = expiryOf(op?.unsigned_xdr);
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, expires * 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [expires]);

  const live = op?.preview?.mode === 'live';
  const balance = useQuery({
    queryKey: ['wallet-balance', wallet.data],
    queryFn: () => testnetBalance(wallet.data!),
    enabled: live && !!wallet.data,
  });

  if (award.isPending || wallet.isPending) return <Loading />;
  const close = <Button title="Close" variant="link" onPress={() => router.back()} />;
  if (!award.data) {
    return (
      <Page icon="danger" tone="danger" title="Award unavailable" footer={close}>
        {award.error?.message}
      </Page>
    );
  }
  if (start.isPending) return <Loading />;

  const data = award.data;
  const heading = data.program.title;
  const web = () => WebBrowser.openBrowserAsync(`${config.webBaseUrl}/awards/${id}`);
  const openWallet = () => router.navigate('/wallet' as Href);

  const cancel = async () => {
    if (signing.current || !op) return;
    setBusy('cancel');
    try {
      await abandon(op.id);
      settled.current = true;
      await queryClient.invalidateQueries({ queryKey: ['award', id] });
      await queryClient.invalidateQueries({ queryKey: ['awards'] });
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not cancel. Try again.');
      setBusy(null);
    }
  };
  const cancelButton = (
    <Button
      title="Cancel transaction"
      variant="secondary"
      loading={busy === 'cancel'}
      disabled={busy !== null}
      onPress={cancel}
    />
  );

  const retry = async () => {
    await award.refetch();
    setIdempotencyKey(randomUUID());
  };

  const opAction = op ? (op.preview?.action ?? op.action) : undefined;

  const needsWeb = !WASM_HASH && !start.error && (op ? opAction === 'DEPLOY' && !watchId : requested === 'DEPLOY');
  if (needsWeb) {
    return (
      <Page
        heading={heading}
        icon="info"
        title="Deploy on the website"
        footer={
          <>
            <Button title="Continue on the web" onPress={web} hint="Sign there with your Freighter wallet" />
            {op ? cancelButton : null}
            {close}
          </>
        }>
        {error ?? 'This app build does not know which contract code it may deploy, so the phone will not sign a deployment.'}
      </Page>
    );
  }

  if (start.error || !op) {
    const code = start.error instanceof ApiError ? start.error.code : null;
    const needsNote =
      (code === 'REVIEW_REQUIRED' || code === 'STALE_REVIEW') &&
      (requested === 'APPROVE' || requested === 'REJECT' || requested === 'REOPEN');
    return (
      <Page
        heading={heading}
        icon={start.error ? 'danger' : 'info'}
        tone={start.error ? 'danger' : 'neutral'}
        title={start.error ? 'Nothing was prepared' : 'Nothing to sign here'}
        footer={
          <>
            {needsNote ? (
              <Button
                title="Write the review note"
                onPress={() =>
                  router.replace({ pathname: '/awards/[id]/review', params: { id, action: requested! } })
                }
              />
            ) : null}
            {start.error ? <Button title="Try again" variant={needsNote ? 'secondary' : 'primary'} onPress={retry} /> : null}
            {code === 'PREPARATION_FAILED' ? <Button title="Open wallet" variant="secondary" onPress={openWallet} /> : null}
            {start.error && requested === 'REFUND' ? (
              <Button
                title="Check refund eligibility"
                variant="secondary"
                onPress={() => router.replace(`/awards/${id}/refund` as Href)}
              />
            ) : null}
            {close}
          </>
        }>
        {needsNote
          ? 'Save a review note for this decision first. The signature is tied to it.'
          : (start.error?.message ??
            (data.award.unresolved_operation
              ? 'Another member has a transaction open on this award. It settles on its own; check back shortly.'
              : 'There is no open transaction on this award.'))}
      </Page>
    );
  }

  if (!isChainAction(opAction)) {
    return (
      <Page
        heading={heading}
        icon="info"
        title="Finish this on the web"
        footer={
          <>
            <Button title="Continue on the web" onPress={web} hint="Sign there with your Freighter wallet" />
            {close}
          </>
        }>
        This transaction was prepared on the web.
      </Page>
    );
  }

  if (watchId) {
    const latest = status.data;
    const notReceived = !!sentId && latest?.status === 'PREPARED';
    // Until the server answers, a lost reply is unknown; a preparation we did not send is still being built.
    const current: OpStatus = !latest
      ? lostReply
        ? 'UNKNOWN'
        : op.status
      : latest.status === 'PREPARED' && !sentId
        ? 'BUILDING'
        : latest.status;
    return (
      <>
        <Stack.Screen options={{ title: heading }} />
        <OperationStatus
          action={opAction}
          op={op}
          latest={latest}
          current={current}
          data={data}
          error={status.error?.message ?? null}
          checking={status.isFetching}
          onCheck={() => void status.refetch()}
          onReviewAgain={
            notReceived
              ? () => {
                  queryClient.removeQueries({ queryKey: ['operation', op.id] });
                  setLostReply(false);
                  setSentId(null);
                }
              : null
          }
        />
      </>
    );
  }

  const preview = op.preview;
  if (!preview || !op.unsigned_xdr) {
    return (
      <Page heading={heading} icon="pending" title="Still being prepared" footer={close}>
        Close and try again in a moment.
      </Page>
    );
  }

  // Without a requested action (resume) the preview must at least say what it changes.
  const choice = requested
    ? choiceFrom(data, held, member)
    : { held: preview.held ?? undefined, wallet: preview.new_verifier_wallet ?? undefined };
  const refusal = mismatchReason(preview, requested ?? opAction, choice);
  if (refusal) {
    // An older open transaction that differs: it can be looked at on its own, never signed as this request.
    const older = !!requested && !start.data?.preparedHere;
    return (
      <Page
        heading={heading}
        icon="warning"
        tone={older ? 'warning' : 'danger'}
        title={older ? 'Another transaction is open' : 'Signing refused'}
        footer={
          <>
            {older ? (
              <Button
                title="Review the open transaction"
                onPress={() => router.replace({ pathname: '/awards/[id]/sign', params: { id } })}
              />
            ) : null}
            {cancelButton}
            {close}
          </>
        }>
        {error ??
          (older
            ? 'You already have a different transaction open on this award. Sign or cancel it before starting another.'
            : `${refusal} Nothing was signed.`)}
      </Page>
    );
  }

  const copy = actionCopy(opAction, holdContext(data, preview));
  // shortcut: judged by the phone clock (previews live about 2 minutes); use server time if skewed phones show up.
  const expired = expires !== null && now >= expires * 1000;

  /** Drop this preview and prepare a new one (or, when only resuming, just close). */
  const refresh = async () => {
    if (signing.current) return;
    if (!requested) return cancel();
    setBusy('cancel');
    // If it cannot be dropped, the open-operation lookup brings the same one back.
    await abandon(op.id).catch(() => undefined);
    await retry();
    setDismissed(false);
    setError(null);
    setBusy(null);
  };

  if (expired || dismissed) {
    return (
      <Page
        heading={heading}
        icon={expired ? 'pending' : 'note'}
        title={expired ? 'Preview expired' : 'Wallet prompt cancelled'}
        footer={
          <>
            {expired ? null : <Button title="Back to review" disabled={busy !== null} onPress={() => setDismissed(false)} />}
            <Button
              title={requested ? 'Refresh preview' : 'Cancel transaction'}
              variant={expired ? 'primary' : 'secondary'}
              loading={busy === 'cancel'}
              disabled={busy !== null}
              onPress={refresh}
            />
            {close}
          </>
        }>
        {error ??
          (expired
            ? 'Nothing was sent. Refresh the award and fee quote before preparing another preview. If this repeats, set the phone’s time to automatic.'
            : 'Nothing was signed. This preview stays open until it expires.')}
      </Page>
    );
  }

  const wrongWallet = !!wallet.data && wallet.data !== preview.signer;
  const missing =
    live && !!wallet.data && !wrongWallet && balance.data !== undefined ? shortfall(balance.data, preview) : null;

  const sign = async () => {
    if (signing.current) return;
    if (expires !== null && Date.now() >= expires * 1000) return setNow(Date.now());
    signing.current = true;
    setBusy('sign');
    setError(null);
    let signed: string | null = null;
    try {
      signed = await signOperation(op.unsigned_xdr!, preview);
      await api(`/api/v1/operations/${op.id}/submit`, anyOk, { method: 'POST', body: { signed_xdr: signed } });
      settled.current = true;
      setSentId(op.id);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Signing failed. Nothing was sent.';
      if (signed && e instanceof ApiError && (e.status === 0 || e.status >= 500)) {
        // The server may have received it: ask, instead of offering to sign or cancel.
        setLostReply(true);
        setSentId(op.id);
      } else if (!signed && message.startsWith('Wallet unlock was cancelled')) {
        setDismissed(true);
      } else {
        setError(message);
      }
    } finally {
      signing.current = false;
      setBusy(null);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: heading }} />
      <SignReview
        action={opAction}
        preview={preview}
        data={data}
        expires={expires}
        appWasmHash={WASM_HASH}
        footer={
          <>
            {missing ? (
              <Button title="Open wallet" onPress={openWallet} />
            ) : (
              <Button
                title={copy.sign}
                arrow
                hint="Unlocks your wallet with fingerprint or face unlock"
                disabled={!wallet.data || wrongWallet || busy !== null}
                loading={busy === 'sign'}
                onPress={sign}
              />
            )}
            <Button
              title="Cancel"
              label="Cancel transaction"
              variant="link"
              hint={opAction === 'APPROVE' ? 'Your approval note stays until you approve or request changes again' : undefined}
              loading={busy === 'cancel'}
              disabled={busy !== null}
              onPress={cancel}
            />
          </>
        }>
        {!wallet.data ? (
          <Notice tone="warning">
            This phone has no wallet. Restore the award&apos;s wallet on this phone, or sign on the web with it.
          </Notice>
        ) : wrongWallet ? (
          <Notice tone="danger">
            This phone&apos;s wallet is {wallet.data}, which is not the signer above. Sign with that wallet. Wallets cannot
            change after an award is deployed.
          </Notice>
        ) : null}
        {missing ? (
          <>
            <Notice tone="danger">Add Testnet XLM to continue. This wallet cannot cover this transaction.</Notice>
            <Details
              inline
              rows={[
                { label: 'Wallet balance', value: formatTestnetXlm(missing.balance) },
                { label: 'Needed, with 1 XLM reserve', value: formatTestnetXlm(missing.needed) },
                { label: 'Short by', value: formatTestnetXlm(missing.short) },
              ]}
            />
          </>
        ) : null}
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </SignReview>
    </>
  );
}
