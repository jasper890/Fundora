import { useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useLocalSearchParams } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { Banner, Body, Button, Card, Field, Hero, Loading, Notice, Screen } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useAward } from '@/hooks/use-awards';
import { api, ApiError } from '@/lib/api/client';
import { addPdf, addPhoto, clearDrafts, listDrafts, putDraft, removeDraft } from '@/lib/evidence/drafts';
import { MAX_EVIDENCE_FILES, MAX_EXPLANATION, MAX_SOURCE_REF, validateFields } from '@/lib/evidence/rules';
import { uploadEvidence, type DraftFile, type UploadStep } from '@/lib/evidence/upload';
import { nextStep } from '@/lib/format/next-step';
import { allowedActions, sameFiles, storedDraft } from '@/screens/award/actions';
import { BackLink, LoadFailed } from '@/screens/award/parts';
import { StoredDraft } from '@/screens/award/stored-draft';

const STEP_TEXT: Record<UploadStep, (n: number, total: number) => string> = {
  beginning: () => 'Preparing a private upload…',
  uploading: (n, total) => `Uploading file ${n + 1} of ${total}…`,
  finalizing: () => 'Checking files on the server…',
};

// The server may or may not have saved these: ask it before uploading again.
const interruptedBy = (e: unknown) =>
  e instanceof ApiError && (e.code === 'NETWORK' || e.code === 'UPLOAD_FAILED' || e.status >= 500);

export default function AddEvidenceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  usePreventScreenCapture(); // Android FLAG_SECURE: no screenshots or app-switcher thumbnails of evidence
  const queryClient = useQueryClient();
  const { data, error, isPending, refetch } = useAward(id);
  // Drafts from an interrupted attempt are still on the phone: start with them.
  const [files, setFiles] = useState<DraftFile[]>(() => listDrafts(id));
  const [explanation, setExplanation] = useState('');
  const [sourceRef, setSourceRef] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<{ text: string; settings?: boolean } | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  // Revision count when an upload was cut off, until the server has been asked what it kept.
  const [interrupted, setInterrupted] = useState<number | null>(null);
  const [recovered, setRecovered] = useState(false);
  const [checking, setChecking] = useState(false);

  if (isPending) return <Loading />;
  if (!data) return <LoadFailed error={error} retry={refetch} />;
  const title = <Stack.Screen options={{ title: data.program.title }} />;
  const room = MAX_EVIDENCE_FILES - files.length;
  const busy = progress !== null;

  const add = async (pick: () => Promise<DraftFile[]>) => {
    setProblem(null);
    try {
      const added = await pick();
      setFiles((current) => {
        const next = [...current, ...added];
        next.slice(MAX_EVIDENCE_FILES).forEach(removeDraft); // never keep files the form will not send
        return next.slice(0, MAX_EVIDENCE_FILES);
      });
    } catch (e) {
      setProblem({ text: e instanceof Error ? e.message : 'Could not add that file.' });
    }
  };

  const takePhoto = () =>
    add(async () => {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setProblem({ text: 'Camera access is off for Fundora. You can still choose photos or a PDF.', settings: true });
        return [];
      }
      const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false });
      return result.canceled ? [] : [await addPhoto(id, result.assets[0].uri, nextIndex(files))];
    });

  const choosePhotos = () =>
    add(async () => {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: room,
        quality: 1,
        exif: false,
      });
      if (result.canceled) return [];
      const added: DraftFile[] = [];
      for (const asset of result.assets.slice(0, room)) {
        added.push(await addPhoto(id, asset.uri, nextIndex([...files, ...added])));
      }
      return added;
    });

  const choosePdf = () =>
    add(async () => {
      const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
      if (result.canceled) return [];
      return [addPdf(id, result.assets[0].uri, result.assets[0].name)];
    });

  const upload = async () => {
    const fieldErrors = validateFields(explanation, sourceRef);
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length || files.length === 0) {
      setProblem({ text: files.length === 0 ? 'Add at least one photo or PDF.' : 'Fill in the fields above.' });
      return;
    }
    setProblem(null);
    const revision = data.award.evidence_revision;
    try {
      await uploadEvidence(
        { awardId: id, expectedRevision: revision, explanation, sourceRef, files },
        { api, put: putDraft },
        (step, n) => setProgress(STEP_TEXT[step](n, files.length)),
      );
      clearDrafts(id);
      setFiles([]);
      // The refreshed award carries the stored revision, which switches this screen to the draft view.
      await queryClient.invalidateQueries({ queryKey: ['award', id] });
      await queryClient.invalidateQueries({ queryKey: ['awards'] });
    } catch (e) {
      if (interruptedBy(e)) setInterrupted(revision);
      else setProblem({ text: e instanceof Error ? e.message : 'Upload failed. Your draft is kept — try again.' });
      await queryClient.invalidateQueries({ queryKey: ['award', id] });
    } finally {
      setProgress(null);
    }
  };

  const check = async (since: number) => {
    setChecking(true);
    setProblem(null);
    const fresh = await refetch();
    setChecking(false);
    if (fresh.isError || !fresh.data) {
      setProblem({ text: fresh.error?.message ?? 'Could not check the upload. Try again.' });
      return;
    }
    setInterrupted(null);
    const stored = storedDraft(fresh.data);
    if (stored && stored.revision > since) {
      if (sameFiles(stored.files, files)) {
        clearDrafts(id);
        setFiles([]);
      }
      setRecovered(true);
    } else {
      setProblem({ text: 'No saved revision was found. Your files are still on this phone, so save again.' });
    }
  };

  if (interrupted !== null) {
    return (
      <Screen
        header
        footer={
          <>
            {problem ? <Notice tone="danger">{problem.text}</Notice> : null}
            <Button title="Check upload status" arrow loading={checking} onPress={() => check(interrupted)} />
            <BackLink />
          </>
        }>
        {title}
        <Hero icon="pending" tone="warning" title="Upload interrupted">
          Your files are still on this phone.
        </Hero>
        <Banner tone="warning" title="Upload paused" />
        <Notice>Check the original upload before starting another.</Notice>
      </Screen>
    );
  }

  const can = allowedActions(data);
  const isRecipient = data.award.my_roles.includes('RECIPIENT');
  const stored = storedDraft(data);
  if (isRecipient && stored && !busy) {
    return (
      <StoredDraft awardId={id} title={data.program.title} version={stored} recovered={recovered} canSubmit={can.submit} />
    );
  }
  if (!can.addEvidence && !busy) {
    return (
      <Screen header title="Prepare evidence" footer={<BackLink />}>
        {title}
        <Notice tone="warning">Evidence cannot be added right now. {nextStep(data.award).text}</Notice>
        {files.length > 0 ? <Body muted>Your unsent files stay on this phone.</Body> : null}
      </Screen>
    );
  }

  return (
    <Screen
      header
      title="Prepare evidence"
      footer={
        <>
          {progress ? <Notice tone="progress">{progress}</Notice> : null}
          {problem ? <Notice tone="danger">{problem.text}</Notice> : null}
          {problem?.settings ? (
            <Button title="Open Settings" variant="secondary" onPress={() => Linking.openSettings()} />
          ) : null}
          <Button
            title="Save draft"
            arrow
            onPress={upload}
            loading={busy}
            disabled={files.length === 0}
            hint={files.length === 0 ? 'Add a photo or PDF first' : undefined}
          />
          <BackLink />
        </>
      }>
      {title}
      <Banner title="Draft on this phone" />
      <Body muted>
        Add up to {MAX_EVIDENCE_FILES} photos or PDFs (5 MB each). Photos are resized and their location data is removed
        before upload.
      </Body>
      <View style={styles.actions}>
        <Button grow title="Camera" label="Take a photo" variant="secondary" onPress={takePhoto} disabled={room === 0 || busy} />
        <Button grow title="Photos" label="Choose photos" variant="secondary" onPress={choosePhotos} disabled={room === 0 || busy} />
        <Button grow title="PDF" label="Choose a PDF" variant="secondary" onPress={choosePdf} disabled={room === 0 || busy} />
      </View>
      <Body muted>
        {files.length}/{MAX_EVIDENCE_FILES} files added{room === 0 ? '. Remove one to add another.' : ''}
      </Body>
      {files.map((file) => (
        <Card key={file.uri}>
          <View style={styles.file}>
            {file.type === 'application/pdf' ? null : (
              <Image
                source={{ uri: file.uri }}
                cachePolicy="none"
                style={styles.thumb}
                accessibilityLabel={`Preview of ${file.name}`}
              />
            )}
            <View style={styles.fileText}>
              <Body>{file.name}</Body>
              <Body muted>{fileSize(file.size)}</Body>
            </View>
            <Button
              compact
              title="Remove"
              label={`Remove ${file.name}`}
              variant="secondary"
              disabled={busy}
              onPress={() => {
                removeDraft(file);
                setFiles((current) => current.filter((f) => f.uri !== file.uri));
              }}
            />
          </View>
        </Card>
      ))}
      <Field
        label="Source record for the verifier"
        placeholder="e.g. Site inspection log, page 4"
        value={sourceRef}
        onChangeText={setSourceRef}
        max={MAX_SOURCE_REF}
        error={errors.sourceRef}
        editable={!busy}
      />
      <Field
        label="What does this evidence show?"
        value={explanation}
        onChangeText={setExplanation}
        multiline
        max={MAX_EXPLANATION}
        error={errors.explanation}
        editable={!busy}
      />
      <Body>Save your draft before reviewing the signature.</Body>
      <Notice>
        Files stay on this phone until you save. The sponsor can see a saved draft; the verifier gets access after your
        signed submission confirms.
      </Notice>
    </Screen>
  );
}

function fileSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Next free photo-N slot, so a removed photo's name is reused rather than overwritten. */
function nextIndex(files: DraftFile[]): number {
  const used = new Set(files.map((f) => f.name));
  let i = 0;
  while (used.has(`photo-${i + 1}.jpg`)) i += 1;
  return i;
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: Spacing.two },
  file: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center' },
  thumb: { width: 64, height: 64, borderRadius: Radius.small },
  fileText: { flex: 1, gap: 2 },
});
