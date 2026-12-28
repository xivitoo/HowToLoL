// Entry of the main window.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/base.css';
import '../styles/components.css';
import '../styles/views.css';
import '../styles/live.css';
import '../styles/app.css';
import '../styles/app-history.css';
import { mainWindow } from '../platform/index.ts';
import { ServicesProvider } from '../shared/hooks/services.tsx';
import { BrandHex } from '../shared/ui/BrandHex.tsx';
import { App } from './App.tsx';
import { startApp } from './startApp.ts';

function closeApp() {
  if ('close' in mainWindow && typeof mainWindow.close === 'function') {
    void (mainWindow as { close: () => Promise<void> }).close();
  } else {
    window.close();
  }
}

function StartupErrorScreen({ error }: { error: unknown }) {
  const [copied, setCopied] = useState(false);
  const message = error instanceof Error ? error.message : String(error);
  const detail = error instanceof Error && error.stack ? error.stack : message;

  const copyError = async () => {
    try {
      await navigator.clipboard.writeText(detail);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable */ }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: '#010a13', color: '#f0e6d2' }}>
      <div
        data-tauri-drag-region=""
        style={{
          height: 36,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 12px',
          borderBottom: '1px solid rgba(200, 170, 110, 0.25)',
          userSelect: 'none',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 700, letterSpacing: '0.12em', color: '#f4ebd7' }}>
          <BrandHex size={20} />
          HOWTOLOL
        </span>
        <button
          type="button"
          className="btn small"
          onClick={closeApp}
          title="Cerrar"
          style={{ padding: '2px 8px', lineHeight: 1.2 }}
        >
          ✕
        </button>
      </div>
      <main style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="card" style={{ maxWidth: 540, width: '100%', display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, color: '#f0e6d2' }}>HowToLoL no pudo iniciarse</h2>
          <p className="muted" style={{ margin: 0, wordBreak: 'break-word' }}>{message}</p>
          <pre
            style={{
              margin: 0,
              padding: 10,
              maxHeight: 160,
              overflow: 'auto',
              fontSize: 11,
              borderRadius: 4,
              background: 'rgba(0, 0, 0, 0.35)',
              border: '1px solid rgba(200, 170, 110, 0.2)',
              color: '#a09b8c',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {detail}
          </pre>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={() => { void copyError(); }}>
              {copied ? 'Copiado' : 'Copiar error'}
            </button>
            <button type="button" className="btn" onClick={() => location.reload()}>
              Reintentar
            </button>
            <button type="button" className="btn primary" onClick={closeApp}>
              Cerrar
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  startApp().then(({ registry, version }) => {
    createRoot(root).render(<ServicesProvider registry={registry}><App version={version} /></ServicesProvider>);
  }).catch((e: unknown) => {
    // Show the window anyway with controls to copy the error, retry, or close.
    createRoot(root).render(<StartupErrorScreen error={e} />);
    void mainWindow.show();
  });
}
