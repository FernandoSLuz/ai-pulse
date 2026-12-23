# AI Pulse

Monorepo npm: servidor (`packages/server`), interface (`packages/web`), widget Electron (`packages/widget`), Android (`packages/android`) e plugin do Omarchy.

- **Provar:** `npm ci` e `npm run gate`. Matriz de testes e Android: `docs/VERIFICATION.md` e `docs/INSTALL.md`.
- **Dados:** preserve fonte, versão, datas, notas ausentes e ponderação. Nunca combine notas de suítes diferentes nem invente dado. Artificial Analysis só pela API oficial, com chave.
- **Fonte nova** entra em `config/sources.json` só depois de um GET com data válida nos últimos 90 dias. Não extraia HTML de perfis.
- **Servidor:** escuta em 127.0.0.1 por padrão, e o supervisor só adota servidor identificado em `/api/health`. Migração do SQLite é aditiva e idempotente.
- **Android:** WebView com origem interna, sem ponte JS arbitrária e com links de terceiros fora dela. Nenhum GGUF é embutido ou baixado em silêncio.
- **Versões** da raiz, server, widget e Android são iguais. Tag `v*` dispara o release: só com autorização do Fernando. Pacman só recebe versão estável.
- Nunca grave segredos. Desenho: `docs/ARCHITECTURE.md`. Configuração: `docs/CONFIGURATION.md`. Publicação: `docs/RELEASING.md`.
