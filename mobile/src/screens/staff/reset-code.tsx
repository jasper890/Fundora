import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { Body, Button, Card, Field, Notice, Row } from '@/components/ui';
import { api } from '@/lib/api/client';
import { codeSchema } from '@/lib/api/schemas';
import { formatDeadline } from '@/lib/format/date';

import { accountError } from './api';

/** One-time password reset code. Kept in component state only: never cached or stored. */
export function ResetCode() {
  const [username, setUsername] = useState('');
  const [issued, setIssued] = useState<{ username: string; code: string; expires_at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Shown once: leaving this screen drops it.
  useFocusEffect(useCallback(() => () => setIssued(null), []));

  const issue = async () => {
    const name = username.trim().toLowerCase();
    setBusy(true);
    setError(null);
    try {
      const result = await api('/api/v1/staff/reset-codes', codeSchema, { method: 'POST', body: { username: name } });
      setIssued({ username: name, ...result });
      setUsername('');
    } catch (e) {
      setError(accountError(e));
    } finally {
      setBusy(false);
    }
  };

  if (issued) {
    return (
      <Card>
        <Row label="Reset code for" value={issued.username} />
        <Body mono>{issued.code}</Body>
        <Row label="Expires" value={formatDeadline(issued.expires_at)} />
        <Notice tone="warning">
          This code is shown only now. Fundora does not send it: give it to the account holder yourself.
        </Notice>
        <Button title="Hide code" variant="secondary" onPress={() => setIssued(null)} />
      </Card>
    );
  }

  return (
    <Card>
      <Body muted>
        A password reset code lets its holder set a new password, so check who is asking first. It works once and replaces
        any earlier code for that account.
      </Body>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Field label="Username to reset" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} />
      <Button title="Issue reset code" variant="secondary" onPress={issue} loading={busy} disabled={!username.trim()} />
    </Card>
  );
}
