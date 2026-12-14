import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { login } from './auth.ts';
import './index.css';

const root = createRoot(document.getElementById('root')!);
login().then(
  () => root.render(<App />),
  (err) => {
    console.error(err);
    root.render(<p className="p-8">Could not reach Keycloak. Is the compose stack up?</p>);
  },
);
