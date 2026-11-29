import { useRef, useState } from 'react';
import { importBackup, saveSettings } from '../actions';
import { useT } from '../i18n';
import type { Language, Theme } from '../types';
import { Segmented, useConfirm, useRun, useToast } from './common';
import { downloadBackup } from './backup';
import { useData } from './data';
import { useInstall } from './install';
import { resetSyncCursors } from '../sync';
import { AccountSection } from './sync';

function InstallSection() {
  const t = useT();
  const run = useRun();
  const { mode, install } = useInstall();
  if (mode === 'installed' || mode === 'none') return null;
  return (
    <section className="card settings-group" aria-labelledby="install-h">
      <h2 id="install-h">{t('installTitle')}</h2>
      {mode === 'prompt' ? (
        <>
          <p className="muted small">{t('installExplain')}</p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={() => void run(install)}>
              {t('installApp')}
            </button>
          </div>
        </>
      ) : (
        <p className="muted small">{t('installIOS')}</p>
      )}
    </section>
  );
}

export function Settings() {
  const { settings } = useData();
  const t = useT();
  const run = useRun();
  const toast = useToast();
  const confirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      toast(t('importInvalid'), 'error');
      return;
    }
    const ok = await confirm({
      title: t('importConfirmTitle'),
      message: t('importConfirmMsg', { file: file.name }),
      confirmLabel: t('importConfirm'),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    const imported = await run(() => importBackup(parsed), t('importDone'));
    if (imported) {
      // Table.clear() fires no sync hooks, so mark everything as fresh local changes to push.
      // Safe when signed out/unconfigured: it only resets cursors and syncs if signed in.
      try {
        await resetSyncCursors();
      } catch (e) {
        console.error('resetSyncCursors failed', e);
      }
    }
    setBusy(false);
  }

  return (
    <div className="screen">
      <header className="screen-head">
        <h1>{t('settingsTitle')}</h1>
      </header>

      <AccountSection />

      <section className="card settings-group">
        <div className="setting">
          <div>
            <div className="setting-label">{t('language')}</div>
          </div>
          <Segmented<Language>
            label={t('language')}
            value={settings.language}
            onChange={(language) => void run(() => saveSettings({ language }))}
            options={[
              { value: 'en', label: t('langEn') },
              { value: 'ms', label: t('langMs') },
            ]}
          />
        </div>
        <div className="setting">
          <div>
            <div className="setting-label">{t('theme')}</div>
          </div>
          <Segmented<Theme>
            label={t('theme')}
            value={settings.theme}
            onChange={(theme) => void run(() => saveSettings({ theme }))}
            options={[
              { value: 'light', label: t('themeLight') },
              { value: 'dark', label: t('themeDark') },
              { value: 'system', label: t('themeSystem') },
            ]}
          />
        </div>
      </section>

      <section className="card settings-group">
        <h2>{t('backupTitle')}</h2>
        <p className="muted small">{t('backupExplain')}</p>
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={() => void run(downloadBackup, t('exportDone'))}>
            {t('exportBackup')}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
            {t('importBackup')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void onFile(f);
            }}
          />
        </div>
      </section>

      <InstallSection />

      <section className="card settings-group">
        <h2>{t('aboutTitle')}</h2>
        <p className="muted small">{t('aboutText')}</p>
      </section>
    </div>
  );
}
