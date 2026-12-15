# Verificação local de 15/12/2026

**2.1.0-rc.1** em Linux x86_64. Base conferida em [FernandoSLuz/ai-pulse](https://github.com/FernandoSLuz/ai-pulse/commit/afea2d0902e4836094075d50edb85aff57bac1f4), quatro commits depois da [tag v2.0.1](https://github.com/FernandoSLuz/ai-pulse/releases/tag/v2.0.1). A candidata é local. Nenhuma tag foi criada e nenhum artefato foi enviado. O diretório `out/` é ignorado pelo Git. O arquivo `out/SHA256SUMS` identifica os oito artefatos desta execução. Os registros locais ficam em `out/evidence/`.

## Entrega por plataforma

| Alvo | Verificação realizada | Limite da evidência |
| --- | --- | --- |
| Linux x86_64 | Empacotamento, executável, SQLite, abertura em Xvfb com perfil temporário, serviço filho, janela de preferências, placar, encerramento e nova execução a partir do AppImage extraído | Montagem FUSE e painel real do compositor não exercitados |
| Linux ARM64 | AppImage, ELF, SQLite ARM64, recursos e catálogo | Sem execução nativa |
| Windows x64 e ARM64 | ZIP portátil, CRC, executável PE e SQLite da arquitetura, recursos e catálogo | Sem execução no Windows, instalador NSIS ou assinatura de produção |
| macOS x64 e ARM64 | ZIP, CRC, aplicação Mach-O, symlinks internos, SQLite e recursos | Sem execução nativa, assinatura de distribuição ou notarização |
| Android ARM64 | APK instalado no emulador Android 16 com tradução ARM, atualização pública, filtros, cache após reinício, importação do GGUF e resposta offline | Sem aparelho físico. Velocidade do emulador não representa um celular |
| Android Basic | APK sem biblioteca nativa, instalação e abertura offline no emulador Android 16, indicação de modo básico | Não oferece geração por GGUF |

O validador de plugins do Omarchy retornou sucesso. A prévia do painel nativo dependia de uma tela ativa e ficou pendente com o monitor desligado. A barra e as preferências pessoais permaneceram intactas. O teste de lógica do painel foi independente da sessão gráfica.

## Testes reproduzíveis

Pré-requisitos em [instalação](INSTALL.md). A execução local usou Node 26.13.1, Electron 45.7.0, electron-builder 26.18.1, better-sqlite3 13.2.0, Python 3.14 e Chromium. As provas funcionais usam diretórios temporários, dados fabricados apenas nos testes e bloqueio ou interceptação das requisições externas.

| Comando na raiz | Resultado nesta execução |
| --- | --- |
| `npm run gate` | Passou. TypeScript, empacotamento dos recursos, sintaxe, regressões de dados e migração, curadoria, classes de fonte, reinício offline e lógica da barra. |
| `npm run test:ui` | Passou em Chromium com o serviço e SQLite isolados, larguras de 320, 390 e 1360 px, falhas de rede, links, busca, perfis e controle de carregamento dos embeds. |
| `npm run test:android` | Passou. Ordenação de versões, política de URLs, tamanho máximo, hash do modelo, cópia parcial e preservação do arquivo anterior. |
| `npm run android:verify` | Passou para os dois APKs. Verificou assinatura v3, alinhamento, permissões, versão, recursos e bibliotecas. Acrescentar uma entrada ao ZIP da cópia de teste fez a verificação de assinatura falhar. |
| `npm run test:android:web` | Passou. Exercitou recursos do APK com transporte simulado, primeiro uso manual, filtros, empates, XML hostil, erros parciais, falha total, reabertura offline e links sem assinatura automática. |
| `python3 -B tests/package-local.py` e `python3 -B tests/verify-desktop.py` | Passaram nos seis alvos. Conferem versões, formatos, arquitetura do SQLite, conteúdo do pacote, recursos desatualizados, arquivos indevidos e integridade dos ZIPs durante a criação. |
| `npm run test:desktop` | Passou no Linux x64. Passou também com `node tests/electron-linux.mjs /caminho/extraido/ai-pulse`. Use `PULSE_XVFB` para selecionar o Xvfb e `PULSE_CHROMIUM` para o Chromium. |
| `omarchy plugin validate packages/omarchy-plugin/fernando.ai-pulse` | Passou. |
| `npm audit --omit=dev` | Zero ocorrências conhecidas nessa consulta. A auditoria completa apontou dez ocorrências moderadas na árvore de build, ligadas a [um aviso do glob](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g). A sugestão automática faria downgrade do electron-builder. Não foi aplicada. |

Os testes da API da Artificial Analysis e do Tavily foram feitos com respostas controladas, incluindo rejeição, paginação inconsistente e limites. A reprodução externa dos players foi bloqueada no teste de navegador. Verificaram-se a ausência de contato prévio, a construção do endereço, o acionamento e a alternativa de abrir o link. A execução não comprova reprodução em todas as contas e regiões.

## Fontes públicas reais

- `npm run check:default -- --browser` passou com **48 configurações completas, 17 equipes e 27 notícias** na amostra de dois feeds. Após reinício sem rede, as contagens foram preservadas. O Chromium conferiu a página de notícias, o filtro de fonte e o empate real de Research na tabela e no chat em português nas duas condições. Cinco notícias estavam visíveis na primeira página. Nenhum recurso externo foi solicitado pelo navegador. A tabela de referência é o [LiveBench 2.0 de 06/11/2026](https://livebench.ai/data/20261106/table.csv).
- `npm run check:sources` às **05:23:48 UTC** terminou com código **1**. Havia 25 fontes de notícias disponíveis entre 26 e 329 itens únicos. O [RSS do arXiv cs.AI](https://rss.arxiv.org/rss/cs.AI) devolveu um documento válido sem entradas. O teste exige pelo menos um item recente. Não foi inventada uma notícia para preencher a fonte.
- Na mesma coleta, 16 canais do YouTube devolveram conteúdo recente e o canal de Karpathy ficou como arquivo. O Bluesky devolveu 14 posts de Simon Willison e um de Jay Alammar. Uma leitura anterior, às 05:00 UTC, recebeu HTTP 503 em 14 consultas de canal e HTTP 429 em uma fonte de imprensa. O link direto continua disponível em caso de falha. O estado dos provedores varia.
- Todas as sete categorias do LiveBench tinham 48 medições. O [arquivo do SWE-bench](https://www.swebench.com/) continha 180 sistemas com data mais recente em 26/02/2026. Nenhuma dessas notas entrou na classificação do LiveBench.

Os logs `live-browser.log`, `default-live.log`, `sources-delivery.log` e `sources-final.log` distinguem as coletas. `empty-arxiv.xml` registra a resposta vazia. Veja [método e fontes](RESEARCH.md).

## Inferência em CPU

Ensaio local e offline, com GGUF já disponível para o teste, Intel Core i7-12700K, cerca de 31 GiB de RAM utilizável, afinidade restrita a três CPUs lógicas, duas threads do modelo, contexto de 4.096 tokens, [llama.cpp b13304](https://github.com/ggml-org/llama.cpp/releases/tag/b13304) e zero camadas na GPU. Cada perfil foi verificado, iniciado, encerrado e reaberto. Uma chamada sem autorização ao runtime retornou 401.

```sh
npm run check:models -- /diretorio/dos/gguf /caminho/llama-b13304-bin-ubuntu-x64.tar.gz
```

O ensaio exige os nomes, tamanhos e hashes exatos do [catálogo](../packages/server/src/shared/models.ts). Não baixa arquivos. Para restringir a execução, acrescente `compact`, `standard` ou `efficient`. Em Linux, `VmHWM` mede o pico residente do processo de inferência. A configuração inicial inclui validação dos arquivos e abertura do serviço. A taxa divide a soma dos tokens previstos pela soma dos tempos de geração reportados pelo runtime, sem pré-processamento do prompt. Os tempos por caso incluem a chamada inteira.

| Perfil Q4_K_M | Início | Pico RSS | Geração | Critérios atendidos | Triagem de 20 títulos |
| --- | --- | --- | --- | --- | --- |
| Qwen3.5 0,8B | 1,19 s | 1.316 MiB | 53,24 tokens/s | 6 de 8 | 5,33 s, nenhuma seleção, 8 relevantes omitidos |
| Qwen3.5 2B | 1,70 s | 2.334 MiB | 26,08 tokens/s | 6 de 8 | 11,16 s, 8 acertos entre 10 escolhas |
| LFM3 1,7B | 1,59 s | 1.971 MiB | 30,08 tokens/s | 5 de 8 | 9,31 s, 8 acertos entre 10 escolhas |

O [ensaio](../packages/server/scripts/model-check.ts) terminou com código **1** porque exige acerto integral. Todos passaram nos casos curtos de seleção, manchete, instrução maliciosa no título e períodos sobrepostos. O 0,8B errou o pedido de devolver apenas o nome em português. O 2B falhou no critério de frase em português com nome e valor. O LFM3 errou o nome e o valor ausente. Nenhum reproduziu exatamente a lista de oito itens relevantes entre vinte. Os resultados brutos estão em `cpu-final.jsonl`. O conjunto sintético é pequeno e uma única execução não mede precisão geral.

Por isso o perfil compacto limita a quatro os candidatos enviados ao modelo. As regras continuam a considerar as janelas completas e descartam seleções indiscriminadas. As perguntas diretas de liderança e manchetes usam registros salvos. Para triagem mais ampla, prefira 2B se a memória permitir. Os limites em [configuração](CONFIGURATION.md) são estimativas de planejamento. RSS do processo, memória livre do sistema, tamanho em disco e PSS do aplicativo Android medem coisas diferentes.

### Repetir o teste da interface nativa

O teste de JNI em Linux x64 requer Python 3.12+, g++, JDK, o servidor compilado, o tarball de código-fonte em `out/android-cache` gerado pela preparação do APK ARM64, a distribuição de CPU x64 correspondente e os dois GGUFs. Valida os hashes e compila temporariamente as mesmas fontes C++ e Java. Use `--cpu alderlake` apenas em processadores compatíveis. O padrão usa o backend x64 genérico.

```sh
python3 -B packages/android/test_native.py /diretorio/dos/gguf /caminho/llama-b13304-bin-ubuntu-x64.tar.gz --cpu alderlake
```

O arquivo `jni-host.log` registra o resultado e a reprovação explícita do perfil compacto. Esse ensaio independe da tradução ARM usada pelo emulador.

## Android em execução

Emulador isolado, API 36, Android 16, sistema x86_64 com tradução arm64-v8a, dois vCPUs, 5 GiB configurados, renderização por software, WebView 133.0.6943.137. A sessão e o servidor ADB foram encerrados após a validação. Nenhum telefone pessoal foi alterado.

1. Instalado o APK ARM64 de 4.061.865 bytes em perfil de teste. Importado o Qwen3.5 0,8B pelo seletor do Android. Com Wi-Fi e dados móveis desligados e sem rede padrão, a pergunta “Responda somente PULSO” produziu **PULSO** em 22,63 s até observação pela automação. O maior PSS amostrado do app foi 766.105 KiB. A medição inclui interface, emulação e intervalo de coleta.
2. Em uma prova anterior de comparação numérica no mesmo ambiente, o 0,8B repetiu os dois valores e não devolveu apenas o nome correto. A busca inicial por uma palavra teria aceitado essa resposta. A revisão exigiu igualdade da resposta inteira. No teste JNI em Linux com a mesma pergunta, o 0,8B falhou e o 2B passou. Ambos rejeitaram excesso de contexto. Não houve teste do 2B em celular físico.
3. Reativada a conexão, o app recebeu avaliações e 25 de 26 feeds de notícias. Após desligar a rede, encerrar o processo e reabrir, a resposta de liderança recuperou `gemini-4-neon`, 87,44/100, data e indicação de cache. Os filtros de sete dias e lançamentos permaneceram utilizáveis. O teste de perfis também verificou falha offline, silenciamento, reativação e remoção.
4. Instalado o APK Basic de 1.153.256 bytes no perfil descartável após retirar a outra variante. A tela indicou corretamente a ausência do runtime. O aplicativo usa somente as permissões de internet e estado da rede. As assinaturas temporárias impedem tratar builds diferentes como atualização no mesmo aparelho.

As capturas, hierarquias de interface e registros selecionados estão em `out/evidence/android/`. Consulte o arquivo de hashes da mesma execução antes de reutilizar um artefato. Um novo build cria outro certificado e muda o hash.
