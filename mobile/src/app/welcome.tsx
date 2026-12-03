import { router } from 'expo-router';

import { BrandBar, Button, ListRow, Screen } from '@/components/ui';

export default function WelcomeScreen() {
  return (
    <Screen
      top={<BrandBar />}
      title="Fund public works together."
      subtitle="Community project awards on Stellar Testnet."
      footer={
        <>
          <Button title="Sign in" onPress={() => router.push('/sign-in')} />
          <Button title="Join with an invite code" variant="secondary" onPress={() => router.push('/join')} />
        </>
      }>
      <ListRow icon="person" title="Community projects" subtitle="Sponsors fund awards for public works" />
      <ListRow icon="lock" title="Built on Stellar" subtitle="Each award is held in a Testnet contract" />
      <ListRow icon="reviews" title="Checked before payment" subtitle="A verifier reviews the evidence" />
    </Screen>
  );
}
