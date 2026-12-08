import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig, MotionGlobalConfig } from 'motion/react';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/newsreader/opsz-italic.css';
import '@fontsource-variable/instrument-sans/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './styles.css';
import App from './App';

// With reduced motion, every Motion animation (fades and blurs included) completes at once,
// so content is simply there. Follows the setting if it changes while the page is open.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const syncReducedMotion = () => {
  MotionGlobalConfig.skipAnimations = reducedMotion.matches;
};
syncReducedMotion();
reducedMotion.addEventListener('change', syncReducedMotion);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
);
