import { useCallback, useEffect, useState } from 'react';
import { useServices } from '../../app/ServicesContext';
import { Button } from '../../components/Buttons';
import { GlassCard } from '../../components/Glass';
import {
  getStorageEstimate,
  requestPersistentStorage,
  runStorageSelfTest,
  type SelfTestResult,
  type StorageEstimate,
} from '../../services/file-storage/storageInfo';
import { formatBytes } from '../library/format';

const BACKEND_LABEL = { opfs: 'Origin Private File System (OPFS)', indexeddb: 'IndexedDB fallback' } as const;

export function StorageSettings() {
  const { files, fileStorageFallbackReason } = useServices();
  const [estimate, setEstimate] = useState<StorageEstimate | null>(null);
  const [test, setTest] = useState<{ running: boolean; result: SelfTestResult | null; error: string | null }>({
    running: false,
    result: null,
    error: null,
  });
  const [persistMessage, setPersistMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setEstimate(await getStorageEstimate());
    } catch (e) {
      console.error('Storage estimate failed:', e);
      setEstimate({ usage: null, quota: null, persisted: null });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getStorageEstimate().then(
      (value) => !cancelled && setEstimate(value),
      (e: unknown) => {
        console.error('Storage estimate failed:', e);
        if (!cancelled) setEstimate({ usage: null, quota: null, persisted: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function runTest() {
    setTest({ running: true, result: null, error: null });
    try {
      setTest({ running: false, result: await runStorageSelfTest(files), error: null });
    } catch (e) {
      console.error('Storage self-test failed:', e);
      setTest({ running: false, result: null, error: e instanceof Error ? e.message : 'The self-test failed.' });
    }
  }

  async function askPersistence() {
    const granted = await requestPersistentStorage();
    setPersistMessage(
      granted
        ? 'Persistent storage granted: the browser will not clear your library when space runs low.'
        : 'The browser did not grant persistent storage. Create a backup regularly (Settings → Backup & restore).',
    );
    await refresh();
  }

  const persisted = estimate?.persisted;
  return (
    <GlassCard className="settings-card">
      <h2>Storage on this device</h2>
      <dl className="details__meta">
        <div>
          <dt>Document file storage</dt>
          <dd>{BACKEND_LABEL[files.kind]}</dd>
        </div>
        {fileStorageFallbackReason && (
          <div>
            <dt>Why not OPFS</dt>
            <dd>{fileStorageFallbackReason}</dd>
          </div>
        )}
        <div>
          <dt>Used / available</dt>
          <dd>{estimate ? `${formatBytes(estimate.usage)} of ${formatBytes(estimate.quota)}` : 'Checking…'}</dd>
        </div>
        <div>
          <dt>Protected from eviction</dt>
          <dd>{persisted === null || persisted === undefined ? 'Unknown' : persisted ? 'Yes' : 'No'}</dd>
        </div>
      </dl>
      <div className="details__row">
        {persisted === false && <Button onClick={() => void askPersistence()}>Request persistent storage</Button>}
        <Button icon="check" loading={test.running} onClick={() => void runTest()}>
          Run storage self-test
        </Button>
      </div>
      <div role="status" aria-live="polite">
        {persistMessage && <p className="muted">{persistMessage}</p>}
        {test.result && (
          <p className={test.result.ok ? 'text-success' : 'text-danger'}>
            {test.result.ok ? 'Passed' : 'Failed'}: {test.result.detail}
          </p>
        )}
        {test.error && <p className="text-danger">Failed: {test.error}</p>}
      </div>
    </GlassCard>
  );
}
