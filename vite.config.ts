import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { createCompanionHandler, type CompanionApiConfig } from './server/companionApi.ts';
import { handleContacts, handleMacContacts, handleSendPhoto } from './server/messagesApi.ts';

/** Serves POST /api/companion from the Vite server itself, so `npm run dev` is all you need. */
function companionApi(config: CompanionApiConfig): Plugin {
  const handle = createCompanionHandler(config);
  return {
    name: 'companion-api',
    configureServer(server) {
      server.middlewares.use('/api/companion', (req, res) => void handle(req, res));
      server.middlewares.use('/api/contacts', (req, res) => void handleContacts(req, res));
      server.middlewares.use('/api/mac-contacts', (req, res) => void handleMacContacts(req, res));
      server.middlewares.use('/api/send-photo', (req, res) => void handleSendPhoto(req, res));
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/companion', (req, res) => void handle(req, res));
      server.middlewares.use('/api/contacts', (req, res) => void handleContacts(req, res));
      server.middlewares.use('/api/mac-contacts', (req, res) => void handleMacContacts(req, res));
      server.middlewares.use('/api/send-photo', (req, res) => void handleSendPhoto(req, res));
    },
  };
}

export default defineConfig(({ mode }) => {
  // The empty prefix loads every variable from .env.local, not only VITE_ ones. They stay on the
  // server: only VITE_-prefixed variables are ever exposed to browser code.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [
      react(),
      companionApi({
        apiKey: env.ANTHROPIC_API_KEY,
        model: env.ANTHROPIC_MODEL,
        baseURL: env.ANTHROPIC_BASE_URL,
      }),
    ],
  };
});
