// The main window: title bar, update banner, sidebar with the current view, and the modal,
// tooltip and toast layers. The window is shown once the first frame is rendered.
import { Component, type ReactNode, useEffect } from 'react';
import { mainWindow } from '../platform/index.ts';
import { ModalHost } from '../shared/ui/overlays/ModalHost.tsx';
import { ToastHost } from '../shared/ui/overlays/ToastHost.tsx';
import { TooltipHost } from '../shared/ui/overlays/TooltipHost.tsx';
import { UpdateBanner } from '../features/appUpdate/index.ts';
import { Sidebar } from './Sidebar.tsx';
import { Titlebar } from './Titlebar.tsx';
import { useAutoNavigation } from './useAutoNavigation.ts';
import { ViewSwitch } from './ViewSwitch.tsx';

class ViewBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  override render() {
    if (this.state.error) {
      return (
        <main className="view" style={{ padding: 24 }}>
          <div className="card">
            <h2>Error en la interfaz</h2>
            <p className="muted">{this.state.error.message}</p>
            <button className="btn primary" onClick={() => this.setState({ error: null })}>Reintentar</button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

export function App({ version }: { version: string }) {
  useAutoNavigation();
  useEffect(() => { void mainWindow.show(); }, []);
  return (
    <>
      <Titlebar />
      <UpdateBanner version={version} />
      <div className="shell">
        <Sidebar />
        <ViewBoundary>
          <ViewSwitch version={version} />
        </ViewBoundary>
      </div>
      <ModalHost />
      <TooltipHost />
      <ToastHost />
    </>
  );
}