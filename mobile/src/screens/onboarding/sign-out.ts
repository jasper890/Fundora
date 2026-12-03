import { Alert } from 'react-native';

export function confirmSignOut(onConfirm: () => void) {
  Alert.alert('Sign out?', 'Evidence drafts and reminders on this phone will be deleted. Your Testnet wallet stays on this phone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: onConfirm },
  ]);
}
