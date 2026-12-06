import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { MoraJawsErrorBoundary } from './components/common/MoraJawsErrorBoundary';
import { clearChunkReloadGuard, registerVitePreloadErrorHandler } from './utils/lazyChunkRecovery';

registerVitePreloadErrorHandler();

createRoot(document.getElementById('root')!).render(
  <MoraJawsErrorBoundary>
    <App />
  </MoraJawsErrorBoundary>
);

if (typeof window !== 'undefined') {
  (window as any).__MORAJAWS_MARK_BOOTED__?.();
  window.setTimeout(() => clearChunkReloadGuard(), 4000);
}
