# AI Pulse

Revisado em 2026-12-15 · revisar até 2027-01-29. Leia README e docs/ARCHITECTURE.md, CONFIGURATION.md e RELEASING.md antes de atuar. Registre decisões duráveis no documento do assunto, evidências em docs/VERIFICATION.md e nunca segredos.

- Monorepo npm. Node conforme `engines`, `npm ci`, `npx install-electron` se faltar o executável. `npm run gate` inclui build, sintaxe e regressões. A matriz de testes e requisitos Android está em docs/VERIFICATION.md e docs/INSTALL.md.
- `packages/server` usa TypeScript, Express, SQLite N-API e WS. Migre SQLite de forma aditiva e idempotente. O supervisor só adota servidor local identificado em `/api/health`. Interface padrão 127.0.0.1.
- `packages/web` usa módulos sem framework. `packages/widget` empacota o servidor, web e preferências Electron. Classe de janela `ai-pulse`. Hyprland usa Lua. Valide `omarchy plugin validate packages/omarchy-plugin/fernando.ai-pulse`.
- `packages/android` usa WebView com origem interna, sem ponte JS arbitrária, Java e JNI opcional. Compartilhe código puro via `packages/server/src/shared`. Links de terceiros ficam fora da WebView. Nenhum GGUF é embutido ou baixado silenciosamente.
- Preserve fonte, versão, identidade de configuração, notas ausentes, ponderação e datas distintas. LiveBench é a base sem chave. Artificial Analysis usa apenas API oficial com chave. SWE-bench Verified é arquivo de sistemas completos. Nunca combine notas de suítes diferentes nem fabrique dados.
- `config/sources.json` reúne feeds e canais iniciais. Teste novas fontes por GET, parse e data válida nos últimos 90 dias. Tier menor tem prioridade. IDs UC precisam de evidência. Não extraia HTML de perfis. `GET /api/videos` sem `kind` significa criadores. WS `videos` usa `items` e `companyItems`.
- Versões da raiz, server, widget e Android devem concordar. Build local não publica. Push, tags, publicação e gastos dependem de autorização expressa de Fernando. Tags v* disparam release. Pacman apenas para estáveis por causa da ordenação de versões RC.
