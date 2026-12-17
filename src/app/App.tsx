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

class ViewBoundary extends Component<{ children: ReactNode }, { error: Error | null; copied: boolean }> {
  override state: { error: Error | null; copied: boolean } = { error: null, copied: false };
  static getDerivedStateFromError(error: Error) { return { error, copied: false }; }
  private copyError = () => {
    if (!this.state.error) return;
    const text = this.state.error.stack || this.state.error.message;
    void navigator.clipboard?.writeText(text).then(() => {
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2000);
    });
  };
  override render() {
    if (this.state.error) {
      return (
        <main className="view">
          <div className="card">
            <h2>Error en la interfaz</h2>
            <p className="muted">{this.state.error.message}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn" onClick={this.copyError}>{this.state.copied ? 'Copiado' : 'Copiar error'}</button>
              <button className="btn primary" onClick={() => this.setState({ error: null, copied: false })}>Reintentar</button>
            </div>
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
