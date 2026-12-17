// The current view inside the scrolling main area. Without a database only Settings works (it
// can download one).
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useService, useStore } from '../shared/hooks/services.tsx';
import { Navigator } from '../shared/lib/Navigator.ts';
import { TooltipController } from '../shared/ui/overlays/TooltipController.ts';
import { ClientService } from '../features/client/ClientService.ts';
import { useMaybeGameData } from '../features/database/hooks/useGameData.ts';

const BuildView = lazy(() => import('../features/builds/views/BuildView.tsx').then((m) => ({ default: m.BuildView })));
const DraftView = lazy(() => import('../features/champSelect/views/DraftView.tsx').then((m) => ({ default: m.DraftView })));
const ChampionsView = lazy(() => import('../features/database/views/ChampionsView.tsx').then((m) => ({ default: m.ChampionsView })));
const ChampionView = lazy(() => import('../features/database/views/ChampionView.tsx').then((m) => ({ default: m.ChampionView })));
const ItemsView = lazy(() => import('../features/database/views/ItemsView.tsx').then((m) => ({ default: m.ItemsView })));
const LiveView = lazy(() => import('../features/liveGame/views/LiveView.tsx').then((m) => ({ default: m.LiveView })));
const HistoryView = lazy(() => import('../features/matchHistory/views/HistoryView.tsx').then((m) => ({ default: m.HistoryView })));
const SettingsView = lazy(() => import('../features/settings/views/SettingsView.tsx').then((m) => ({ default: m.SettingsView })));

export function ViewSwitch({ version }: { version: string }) {
  const route = useStore(useService(Navigator).store);
  const tooltip = useService(TooltipController);
  const client = useStore(useService(ClientService).store);
  const data = useMaybeGameData();
  const ref = useRef<HTMLElement>(null);
  const name = data ? route.name : 'settings';
  const unsupported = !!client.mode && !client.mode.supported && client.phase !== 'None';
  useEffect(() => {
    tooltip.hide();
    if (ref.current) ref.current.scrollTop = 0;
  }, [route, tooltip]);
  return (
    <main id="view" className="view" ref={ref}>
      <Suspense fallback={null}>
        {name === 'draft' ? <DraftView unsupported={unsupported} /> : null}
        {name === 'live' ? <LiveView unsupported={unsupported} /> : null}
        {name === 'history' ? <HistoryView /> : null}
        {name === 'build' ? <BuildView /> : null}
        {name === 'champions' ? <ChampionsView /> : null}
        {name === 'champion' ? <ChampionView id={route.params.id} /> : null}
        {name === 'items' ? <ItemsView /> : null}
        {name === 'settings' ? <SettingsView version={version} /> : null}
      </Suspense>
    </main>
  );
}
