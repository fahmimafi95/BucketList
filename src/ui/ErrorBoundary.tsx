import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { translate } from '../i18n';
import { downloadBackup } from './backup';
import { errMsg } from './format';
import { cachedLang } from './prefs';

interface Props {
  children: ReactNode;
  /** 'app' = whole app failed (full page); 'screen' = one screen failed (nav still works). */
  variant?: 'app' | 'screen';
}

export class ErrorBoundary extends Component<Props, { error: unknown; hasError: boolean }> {
  state = { error: null as unknown, hasError: false };

  static getDerivedStateFromError(error: unknown) {
    return { error, hasError: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('BucketList crashed:', error, info.componentStack);
  }

  reset = () => this.setState({ error: null, hasError: false });

  render() {
    if (!this.state.hasError) return this.props.children;
    return <ErrorFallback error={this.state.error} variant={this.props.variant ?? 'app'} onRetry={this.reset} />;
  }
}

function ErrorFallback({ error, variant, onRetry }: { error: unknown; variant: 'app' | 'screen'; onRetry: () => void }) {
  // Outside the providers, so read the cached language directly.
  const lang = cachedLang();
  const t = (k: Parameters<typeof translate>[1]) => translate(lang, k);
  const [backupFailed, setBackupFailed] = useState(false);

  return (
    <div className={`error-screen ${variant}`} role="alert">
      <div className="error-art" aria-hidden="true">
        🛠️
      </div>
      <h1>{t('errorTitle')}</h1>
      <p>{t('errorBody')}</p>
      <div className="btn-row center">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          {t('tryAgain')}
        </button>
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          {t('reloadApp')}
        </button>
        {variant === 'app' && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              downloadBackup().catch((e: unknown) => {
                console.error(e);
                setBackupFailed(true);
              });
            }}
          >
            {t('exportBackup')}
          </button>
        )}
      </div>
      {backupFailed && <p className="text-danger small">{t('backupFailed')}</p>}
      <details className="error-details">
        <summary>{t('errorDetails')}</summary>
        <pre>{errMsg(error)}</pre>
      </details>
    </div>
  );
}
