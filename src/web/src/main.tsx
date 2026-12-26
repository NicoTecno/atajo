import '@fontsource-variable/overpass';
import '@fontsource-variable/overpass-mono';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Home } from './components/Home.tsx';
import { Panel } from './components/Panel.tsx';
import './styles.css';

const panel = /^\/panel\/([A-Za-z0-9_-]{3,32})\/?$/.exec(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <header className="top">
      <a className="brand" href="/">
        <img src="/favicon.svg" alt="" width="30" height="30" />
        Atajo
      </a>
    </header>
    {panel ? <Panel slug={panel[1]!} /> : <Home />}
  </StrictMode>,
);
