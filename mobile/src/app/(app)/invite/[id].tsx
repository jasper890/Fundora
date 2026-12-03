import { router, useLocalSearchParams } from 'expo-router';

import { Button, Hero, Screen } from '@/components/ui';
import { JoinFlow } from '@/screens/onboarding/join-flow';

/** `/invite/new` takes a code; `/invite/<id>` resumes the wallet step of an accepted invitation. */
export default function InviteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (id === 'new') return <JoinFlow signedIn />;
  return (
    <Screen
      header
      footer={<Button title="Continue wallet setup" onPress={() => router.replace(`/onboarding/wallet?invite=${id}`)} />}>
      <Hero icon="check" title="Invitation already accepted">
        Continue your existing wallet setup for this project.
      </Hero>
    </Screen>
  );
}
