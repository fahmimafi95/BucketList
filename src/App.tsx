import { useEffect } from 'react';
import { useAppData } from './hooks';
import { LangContext, translate } from './i18n';
import { ConfirmProvider, ToastProvider } from './ui/common';
import { DataContext } from './ui/data';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { cacheLang, cachedLang, cachedTheme, cacheTheme } from './ui/prefs';
import { Shell } from './ui/Shell';
import { applyTheme, resolveTheme, ThemeContext, useResolvedTheme } from './ui/theme';

// Apply the last-known theme immediately so there is no light flash before IndexedDB loads.
applyTheme(resolveTheme(cachedTheme()));
document.documentElement.lang = cachedLang();

function Root() {
  const data = useAppData();
  const themePref = data?.settings.theme ?? cachedTheme();
  const lang = data?.settings.language ?? cachedLang();
  const resolved = useResolvedTheme(themePref);

  useEffect(() => {
    applyTheme(resolved);
  }, [resolved]);

  useEffect(() => {
    if (!data) return;
    cacheTheme(data.settings.theme);
    cacheLang(data.settings.language);
    document.documentElement.lang = data.settings.language;
  }, [data]);

  if (!data) {
    return (
      <div className="splash" aria-busy="true">
        <span className="spinner" aria-hidden="true" />
        <span className="sr-only">{translate(lang, 'loading')}</span>
      </div>
    );
  }

  return (
    <LangContext.Provider value={lang}>
      <ThemeContext.Provider value={resolved}>
        <DataContext.Provider value={data}>
          <ToastProvider>
            <ConfirmProvider>
              <Shell />
            </ConfirmProvider>
          </ToastProvider>
        </DataContext.Provider>
      </ThemeContext.Provider>
    </LangContext.Provider>
  );
}

export default function App() {
  return (
    <ErrorBoundary variant="app">
      <Root />
    </ErrorBoundary>
  );
}
