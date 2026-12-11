import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { MoraJawsErrorBoundary } from './components/common/MoraJawsErrorBoundary';
import { clearChunkReloadGuard, registerVitePreloadErrorHandler } from './utils/lazyChunkRecovery';

registerVitePreloadErrorHandler();

const root = createRoot(document.getElementById('root')!);

if (
  import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  window.location.pathname === '/__dev/status-family-preview'
) {
  import('./components/dev/StatusFamilyPreviewPage').then(({ StatusFamilyPreviewPage }) => {
    root.render(
      <MoraJawsErrorBoundary>
        <StatusFamilyPreviewPage />
      </MoraJawsErrorBoundary>
    );
  });
} else {
  root.render(
    <MoraJawsErrorBoundary>
      <App />
    </MoraJawsErrorBoundary>
  );
}

if (typeof window !== 'undefined') {
  (window as any).__MORAJAWS_MARK_BOOTED__?.();
  window.setTimeout(() => clearChunkReloadGuard(), 4000);
}
