import { router, Stack } from 'expo-router';

import { Banner, Body, Button, Details, Notice, Screen } from '@/components/ui';
import type { Evidence } from '@/lib/api/schemas';
import { formatDeadline } from '@/lib/format/date';
import { shortDigest } from '@/screens/award/actions';
import { BackLink } from '@/screens/award/parts';

/** An uploaded revision waiting for the recipient's signature (48), or one found after an interrupted upload (49A). */
export function StoredDraft({
  awardId,
  title,
  version,
  recovered,
  canSubmit,
}: {
  awardId: string;
  title: string;
  version: Evidence;
  recovered: boolean;
  canSubmit: boolean;
}) {
  return (
    <Screen
      header
      title={recovered ? 'Stored draft recovered' : 'Evidence draft'}
      footer={
        <>
          {canSubmit ? (
            <Button
              title="Review submission"
              arrow
              onPress={() =>
                router.replace({ pathname: '/awards/[id]/sign', params: { id: awardId, action: 'SUBMIT' } })
              }
            />
          ) : null}
          <BackLink />
        </>
      }>
      <Stack.Screen options={{ title }} />
      <Banner title={recovered ? 'Draft recovered' : 'Stored draft'} />
      <Details
        rows={[
          { label: 'Attachments', value: version.files.map((f) => f.filename).join(', ') },
          { label: 'Source record', value: version.source_ref },
          { label: 'Explanation', value: version.explanation },
          { label: 'Revision', value: String(version.revision) },
          { label: 'Digest', value: shortDigest(version.digest) },
          { label: 'Saved', value: formatDeadline(version.created_at) },
        ]}
      />
      {recovered ? <Body>The earlier upload was already saved. Continue with this same revision.</Body> : null}
      <Body>The sponsor can see this draft. The verifier gets access after the matching submission confirms.</Body>
      {canSubmit ? null : <Notice tone="warning">This draft cannot be signed right now. Check the award for the reason.</Notice>}
    </Screen>
  );
}
