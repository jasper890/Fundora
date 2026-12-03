import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { StyleSheet, View } from 'react-native';

import { Body, Button, Card, Pill, ProjectSummary, StatusPill, Tap } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import type { Award } from '@/lib/api/schemas';
import { config } from '@/lib/config';
import { nextStep, type NextStep } from '@/lib/format/next-step';
import { awardStatus } from '@/lib/format/status';

const LABEL = {
  'add-evidence': 'Add evidence',
  review: 'Review evidence',
  holds: 'View holds',
  refund: 'Check refund',
  web: 'Open on the web',
} as const;

function go(id: string, step: NextStep) {
  const params = { id };
  switch (step.action) {
    case 'add-evidence':
      return router.push({ pathname: '/awards/[id]/evidence/new', params });
    case 'review':
      return router.push({ pathname: '/awards/[id]/review', params: { id, action: 'APPROVE' } });
    case 'sign':
      return router.push({ pathname: '/awards/[id]/sign', params: step.sign ? { id, action: step.sign } : params });
    case 'holds':
      return router.push({ pathname: '/awards/[id]/holds', params });
    case 'refund':
      return router.push({ pathname: '/awards/[id]/refund', params });
    case 'web':
      return void WebBrowser.openBrowserAsync(`${config.webBaseUrl}/awards/${id}`);
    default:
      return router.push({ pathname: '/awards/[id]', params });
  }
}

/** One award with its next step. `subtitle` says whose award it is from the viewer's point of view. */
export function AwardCard({
  award,
  subtitle,
  title,
  amount,
}: {
  award: Award;
  subtitle: string;
  title?: string;
  amount?: string;
}) {
  const held = award.sponsor_hold || award.verifier_hold;
  const step = nextStep(award);
  const name = title ?? subtitle;
  return (
    <Card>
      <Tap
        accessibilityLabel={`${name}, ${title ? `${subtitle}, ` : ''}${awardStatus(award.status).label}. Open award`}
        onPress={() => router.push(`/awards/${award.id}`)}>
        <ProjectSummary
          title={name}
          subtitle={title ? subtitle : undefined}
          detail={amount}
          chip={<StatusPill status={award.status} />}
        />
      </Tap>
      {held || award.unresolved_operation ? (
        <View style={styles.pills}>
          {held ? <Pill label="On hold" tone="warning" /> : null}
          {award.unresolved_operation ? <Pill label="Transaction pending" tone="warning" /> : null}
        </View>
      ) : null}
      <Body muted>{step.text}</Body>
      {step.action ? (
        <Button
          title={step.action === 'sign' ? (step.sign ? 'Review and sign' : 'Check transaction') : LABEL[step.action]}
          arrow
          onPress={() => go(award.id, step)}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
