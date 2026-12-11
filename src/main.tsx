import {createRoot} from 'react-dom/client';
import '@fontsource/bricolage-grotesque/500.css';
import '@fontsource/bricolage-grotesque/600.css';
import '@fontsource/bricolage-grotesque/700.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import App from './App.tsx';
import './index.css';

// Eagerly warm all locally bundled font weights on boot so offline/air-gapped
// sessions never trigger lazy @font-face fetches when switching tabs later.
if (typeof document !== 'undefined' && 'fonts' in document) {
  for (const spec of [
    '500 16px "Bricolage Grotesque"',
    '600 16px "Bricolage Grotesque"',
    '700 16px "Bricolage Grotesque"',
    '400 16px "Plus Jakarta Sans"',
    '500 16px "Plus Jakarta Sans"',
    '600 16px "Plus Jakarta Sans"',
    '700 16px "Plus Jakarta Sans"',
    '400 14px "JetBrains Mono"',
    '500 14px "JetBrains Mono"',
    '600 14px "JetBrains Mono"',
  ]) {
    document.fonts.load(spec).catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(<App />);
