import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

const container = document.getElementById('root')!;
if (new URLSearchParams(window.location.search).get('scene') === 'basin') {
  void import('./scene/mountHealingBasinDemo').then(({ mountHealingBasinDemo }) => {
    const demo = mountHealingBasinDemo(container);
    import.meta.hot?.dispose(() => demo.dispose());
  });
} else {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
