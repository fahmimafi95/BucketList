import type { ReactNode } from 'react';
import { useT, type TKey } from '../i18n';
import { Achieved } from './Achieved';
import { AddGoal } from './AddGoal';
import { Dashboard } from './Dashboard';
import { ErrorBoundary } from './ErrorBoundary';
import { GoalDetail } from './GoalDetail';
import { History } from './History';
import { IconHistory, IconHome, IconSettings, IconTrophy } from './icons';
import { NavContext, useRouter, type Route } from './nav';
import { Settings } from './Settings';

type Tab = 'home' | 'history' | 'achieved' | 'settings';

const TABS: { name: Tab; label: TKey; icon: ReactNode }[] = [
  { name: 'home', label: 'navHome', icon: <IconHome /> },
  { name: 'history', label: 'navHistory', icon: <IconHistory /> },
  { name: 'achieved', label: 'navAchieved', icon: <IconTrophy /> },
  { name: 'settings', label: 'navSettings', icon: <IconSettings /> },
];

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case 'home':
      return <Dashboard />;
    case 'goal':
      return <GoalDetail id={route.id} />;
    case 'addGoal':
      return <AddGoal />;
    case 'history':
      return <History />;
    case 'achieved':
      return <Achieved />;
    case 'settings':
      return <Settings />;
  }
}

export function Shell() {
  const nav = useRouter();
  const t = useT();
  const { route } = nav;
  const activeTab: Tab = route.name === 'goal' || route.name === 'addGoal' ? 'home' : route.name;
  const routeKey = route.name === 'goal' ? `goal:${route.id}` : route.name;

  return (
    <NavContext.Provider value={nav}>
      <div className="app">
        <nav className="nav" aria-label={t('navLabel')}>
          <div className="brand">
            <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={32} height={32} />
            <span>{t('appName')}</span>
          </div>
          {TABS.map((tab) => {
            const on = tab.name === activeTab;
            return (
              <button
                key={tab.name}
                type="button"
                className={`nav-item${on ? ' on' : ''}`}
                aria-current={on ? 'page' : undefined}
                onClick={() => {
                  if (route.name !== tab.name) nav.go({ name: tab.name });
                }}
              >
                {tab.icon}
                <span>{t(tab.label)}</span>
              </button>
            );
          })}
        </nav>
        <main className="main">
          <ErrorBoundary key={routeKey} variant="screen">
            <Screen route={route} />
          </ErrorBoundary>
        </main>
      </div>
    </NavContext.Provider>
  );
}
