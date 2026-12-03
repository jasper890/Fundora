import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { Body, Button, Card, Hero, Notice, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import type { Evidence } from '@/lib/api/schemas';
import { previewEvidence } from '@/lib/evidence/drafts';
import { formatDeadline } from '@/lib/format/date';
import { shortDigest } from '@/screens/award/actions';

/** Screen spaces its direct children only: this spaces the blocks inside a screen part. */
export function Group({ children }: { children: ReactNode }) {
  return <View style={{ gap: Spacing.three }}>{children}</View>;
}

/** The design's "Back" link under the primary action; a deep link has no history to go back to. */
export function BackLink({ title = 'Back' }: { title?: string }) {
  return <Button title={title} variant="link" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />;
}

/** The award could not be loaded: screen 38 when it is not visible to this account, otherwise retry. */
export function LoadFailed({ error, retry }: { error: Error | null; retry: () => void }) {
  const hidden = !error || (error instanceof ApiError && (error.status === 403 || error.status === 404));
  return (
    <Screen
      header
      footer={
        <>
          {hidden ? (
            <Button title="Back to Projects" arrow onPress={() => router.replace('/')} />
          ) : (
            <Button title="Try again" onPress={retry} />
          )}
          <BackLink />
        </>
      }>
      {hidden ? (
        <Hero icon="lock" tone="neutral" title="Project unavailable">
          This account cannot open the requested project.
        </Hero>
      ) : (
        <Notice tone="danger">{error.message}</Notice>
      )}
    </Screen>
  );
}

/** One evidence revision with its files, which open through the authenticated download route. */
export function EvidenceCard({ version }: { version: Evidence }) {
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const open = async (file: Evidence['files'][number]) => {
    setMessage(null);
    try {
      await previewEvidence(file.id, file.filename, file.content_type);
      setMessage({ tone: 'success', text: 'Opened privately on this phone.' });
    } catch (e) {
      setMessage({ tone: 'danger', text: e instanceof Error ? e.message : 'Could not open this file.' });
    }
  };
  return (
    <Card>
      <Body>{version.source_ref}</Body>
      <Body muted>
        Revision {version.revision} · Digest {shortDigest(version.digest)} · Uploaded {formatDeadline(version.created_at)}
      </Body>
      <Body>{version.explanation}</Body>
      {version.files.map((file) => (
        <Button key={file.id} title={`Open ${file.filename}`} variant="secondary" onPress={() => open(file)} />
      ))}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </Card>
  );
}
