import { dirname } from 'node:path';
import { runLong } from '../update/run';

// What Apple asks of an app people download outside the App Store: a Developer ID signature, then a notarization.

// The certificate of the keychain codesign signs with.
export const DEVELOPER_ID = 'Developer ID Application';

// Sends a file to Apple (the zip of an app, a disk image), which checks all the code it carries and vouches for it.
// It takes minutes: no time limit, and notarytool says where it is. Throws with Apple's log when refused. The ticket is
// stapled after, by the caller, to what people download.
export async function submitForNotarization(file: string, profile: string): Promise<void> {
  const cwd = dirname(file);
  const submit = ['xcrun', 'notarytool', 'submit', file, '--keychain-profile', profile, '--wait'];
  const output = await runLong([...submit, '--output-format', 'json'], cwd);
  const submitted = JSON.parse(output) as { id: string; status: string };
  if (submitted.status === 'Accepted') return;
  const log = await runLong(['xcrun', 'notarytool', 'log', submitted.id, '--keychain-profile', profile], cwd);
  throw new Error(`Notarization ${submitted.status}:\n${log}`);
}
