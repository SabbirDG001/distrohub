import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// fixed port: it is the redirect URI in Keycloak and the CORS origin of the gateway
export default defineConfig({ plugins: [react(), tailwindcss()], server: { port: 5173, strictPort: true } });
