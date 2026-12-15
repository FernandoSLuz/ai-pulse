# Fontes e decisões de curadoria

Revisão de **15 de dezembro de 2026**. As datas abaixo distinguem a edição da avaliação, a publicação de um estudo e a consulta aos dados. A página do provedor pode mudar depois da consulta. A amostra desta revisão fica em [verificação](VERIFICATION.md). O aplicativo busca dados na origem e não inclui um placar de demonstração.

## Comparação por capacidade

A base sem chave é o [LiveBench 2.0](https://livebench.ai/). A edição mais recente que o aplicativo conseguiu confirmar foi a de **6 de novembro de 2026**. A [tabela da edição](https://livebench.ai/data/20261106/table.csv), a [definição das categorias](https://livebench.ai/data/20261106/categories.json) e as [notas de avaliação](https://livebench.ai/data/20261106/notes.json) permitem reproduzir a escala, conferir os pesos e inspecionar cada configuração. A mesma edição pode receber novos resultados.

- O identificador completo preserva a variante e o esforço quando o provedor os distingue. Um resultado é uma configuração testada. Não representa toda a empresa.
- A edição registra uma execução por configuração, em escala de 0 a 100. Pequenas diferenças não demonstram superioridade estatística. Zero publicado vale zero, inclusive quando a tarefa é incompatível conforme o protocolo. Campo vazio ou `n/a` não vira zero.
- A categoria exige os campos de tarefas previstos. Primeiro se calcula a média dentro da categoria. No geral, divide-se a soma das médias ponderadas pela soma dos pesos presentes. Uma linha incompleta recebe aviso e fica fora da seleção principal. Valor inválido impede a nota geral. A existência de mais de um líder é preservada.
- As categorias e os pesos são lidos do metadado da edição. O aplicativo conserva a última leitura se houver erro e mostra quando não consegue confirmar uma edição mais recente. Data de coleta não é data de publicação nem de lançamento do modelo.

| Pergunta | Avaliação nesta edição | Peso no geral | Limite |
| --- | --- | --- | --- |
| Conclui tarefas longas com requisitos que mudam? | Long Agentic | 2 | Ambiente e ferramentas da avaliação |
| Resolve um problema lógico? | Reasoning | 1 | Conjunto específico de problemas |
| Corrige defeitos em um repositório? | Coding | 1,5 | Testes e regressões no código congelado |
| Opera aplicações no navegador? | Browser | 1 | Exige capacidade de trabalhar com capturas de tela |
| Extrai respostas de tabelas? | Data Analysis | 1 | Tabelas e perguntas da suíte |
| Produz pesquisa escrita? | Research | 1 | Rubrica do avaliador |
| Produz documentos com estrutura e apresentação adequadas? | Design | 1,5 | Critérios visuais e estruturais da suíte |

Um exemplo reproduzível da leitura de 15/12 mostra por que há um seletor por tarefa. O maior resultado de Coding era `gpt-6.2-astra` com 91,9. Em Research, `claude-fable-5.2` e `gemini-4-neon` empataram com 94,5. Os números vêm da [mesma tabela](https://livebench.ai/data/20261106/table.csv), em colunas diferentes. Eles não são somados para classificar uma família.

### Outras referências

A [API oficial da Artificial Analysis](https://artificialanalysis.ai/data-api/docs/reference) é uma alternativa configurável no desktop. O app lê a versão do índice devolvida em cada resposta, exige todas as páginas consistentes, exclui configurações marcadas como obsoletas e separa o índice geral dos índices por capacidade. Usa `performance_v3` quando presente. O preço de entrada e saída está em dólares por milhão de tokens. O valor combinado é uma estimativa local de três tokens de entrada para cada token de saída e só existe se ambos os preços estiverem presentes. Veja a [metodologia](https://artificialanalysis.ai/methodology/intelligence-benchmarking), as [condições do plano e atribuição](https://artificialanalysis.ai/data-api) e os [termos do site](https://artificialanalysis.ai/terms-of-use). A leitura automatizada das páginas do placar foi retirada. O teste da API usou respostas simuladas, sem chave real.

O catálogo oferece links para [FrontierCode-AA 2.0](https://artificialanalysis.ai/evaluations/frontiercode-2-0), [Terminal-Bench 4.1](https://artificialanalysis.ai/evaluations/terminalbench-4-1), [AutomationBench-AA](https://artificialanalysis.ai/evaluations/automationbench-aa), [HLE-Diamond](https://artificialanalysis.ai/evaluations/hle-diamond), [Terminal-Bench-Science](https://artificialanalysis.ai/evaluations/terminal-bench-science) e [MMMU-Pro](https://artificialanalysis.ai/evaluations/mmmu-pro). Escopo, ferramentas, tentativas e critérios variam. O app não presume que o plano gratuito disponibiliza as notas dessas tarefas.

O [SWE-bench Verified](https://www.swebench.com/) permanece como arquivo, com última data observada em **26 de fevereiro de 2026** nos [dados publicados pela equipe](https://raw.githubusercontent.com/SWE-bench/swe-bench.github.io/master/data/leaderboards.json). Mede o sistema completo, inclusive agente e ambiente de execução. A [análise da OpenAI de 23 de fevereiro de 2026](https://openai.com/index/why-we-no-longer-evaluate-swe-bench-verified/) documenta problemas de contaminação e correção. O aplicativo exclui esse arquivo das recomendações de modelos.

## Equipes acompanhadas

Critérios de inclusão nesta revisão foram presença verificável na mesma tabela, identidade documentada e relevância para ao menos uma capacidade. O filtro inicial cobre as 17 equipes observadas na leitura. A lista permite incluir e excluir equipes. Nomes novos ficam visíveis em **All labs** sem receber atribuição especulativa. Um filtro de equipe não equivale a um selo de qualidade.

| Área de acompanhamento | Páginas de origem |
| --- | --- |
| Sistemas generalistas, raciocínio, agentes e programação | [OpenAI](https://openai.com/news/), [Anthropic](https://www.anthropic.com/news), [Google DeepMind](https://deepmind.google/models/), [xAI](https://x.ai/news), [Meta](https://ai.meta.com/) |
| Modelos eficientes, programação, contexto e famílias multilíngues | [DeepSeek](https://api-docs.deepseek.com/updates/), [Qwen](https://huggingface.co/Qwen), [Moonshot](https://huggingface.co/moonshotai), [Z.ai](https://huggingface.co/zai-org), [MiniMax](https://www.minimax.io/news), [Mistral](https://mistral.ai/news) |
| Modelos implantáveis, multimodais e sistemas interativos | [NVIDIA](https://huggingface.co/nvidia), [Xiaomi MiMo](https://huggingface.co/XiaomiMiMo), [StepFun](https://huggingface.co/stepfun-ai), [Thinking Machines](https://thinkingmachines.ai/blog/), [Amazon Ergo](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html) |
| Ajuste especializado de um modelo de outra equipe | [Smaug da Abacus.AI sobre Nemotron](https://huggingface.co/abacusai/Smaug-Nemotron-3.5-NVFP4) |

## Notícias e perfis

A [lista auditável de feeds](../packages/server/config/sources.json) prioriza origens diretas, como [OpenAI](https://openai.com/news/rss.xml), [Google DeepMind](https://deepmind.google/blog/rss.xml), [Hugging Face](https://huggingface.co/blog/feed.xml) e [lançamentos do Claude Code](https://github.com/anthropics/claude-code/releases.atom). Há fontes em português como [Google Brasil](https://blog.google/intl/pt-br/rss/) e [Microsoft Brasil](https://news.microsoft.com/source/latam/feed/?lang=pt-br). Imprensa e agregadores são identificados separadamente. [arXiv cs.AI](https://rss.arxiv.org/rss/cs.AI) contém pré-publicações, sem pressupor revisão por pares.

Na coleta de 15/12, o podcast [Latent Space](https://www.youtube.com/@LatentSpacePod) oferecia uma publicação de 13/12 e [Two Minute Papers](https://www.youtube.com/@TwoMinutePapers) uma de 14/12. São úteis para entrevistas de engenharia e explicações visuais, respectivamente. Para acompanhar o assunto em português, [Universo Programado](https://www.universoprogramado.com/) apresenta experimentos visuais e [Data Science Academy](https://www.youtube.com/@DataScienceAcademy) traz aplicações e formação. [Sebastian Raschka](https://www.youtube.com/@sebastianraschka) explica implementações. [3Blue1Brown](https://www.youtube.com/@3blue1brown) e [StatQuest](https://www.youtube.com/@statquest) ajudam a interpretar matemática e estatística. [AI Explained](https://www.youtube.com/@aiexplained-official) fornece comentários a conferir com as publicações originais. [DeepLearning.AI](https://www.youtube.com/@DeepLearningAI) cobre ensino aplicado. O canal de [Andrej Karpathy](https://www.youtube.com/@AndrejKarpathy) está marcado como arquivo educacional.

Os perfis de [Simon Willison](https://simonwillison.net/about/) e [Jay Alammar](https://jalammar.github.io/) complementam a curadoria com testes de ferramentas e explicações visuais. Os links de [Andrew Ng](https://www.andrewng.org/), [Lilian Weng](https://lilianweng.github.io/), [Universo Programado](https://www.universoprogramado.com/), [Stanford HAI](https://hai.stanford.edu/) e [Karpathy](https://karpathy.ai/) foram conferidos a partir dos sites correspondentes. O catálogo distingue perfis de uma mesma pessoa em redes diferentes. A indicação editorial é independente de patrocínio ou verificação da plataforma.

### Limites por plataforma

- O [feed de canal do YouTube](https://developers.google.com/youtube/v3/guides/push_notifications) usa um ID de canal. A resolução geral por `forHandle` pertence à [Data API](https://developers.google.com/youtube/v3/docs/channels/list). Sem credencial, o app resolve somente o diretório conhecido e aceita o ID exato. Um novo @ pode ficar salvo como link. O app não lê o HTML de perfis para descobrir IDs. Consulte os [termos](https://www.youtube.com/static?template=terms), os [parâmetros do player](https://developers.google.com/youtube/player_parameters) e os [requisitos de reprodução](https://developers.google.com/youtube/terms/required-minimum-functionality).
- O [endpoint público do Bluesky](https://docs.bsky.app/docs/api/app-bsky-feed-get-author-feed) fornece publicações do autor. A seleção remove respostas e republicações. A disponibilidade do perfil pode mudar.
- O [player oficial do TikTok](https://developers.tiktok.com/doc/embed-player) aceita um vídeo identificado. Isso não concede leitura automática de toda a conta. Apenas esse player e o do YouTube podem carregar sob demanda no desktop.
- [Posts incorporados no X](https://docs.x.com/x-for-websites/embedded-posts/overview) e [timelines do X](https://docs.x.com/x-for-websites/timelines/overview) são recursos diferentes. O [oEmbed do Instagram](https://developers.facebook.com/docs/instagram-platform/oembed/) tem requisitos próprios. A opção atual para X, Instagram, Threads, LinkedIn e GitHub é o link canônico, sem inserir HTML recebido, scripts sociais ou tokens em clientes.

## Modelos pequenos

Os critérios foram execução em CPU, suporte no runtime fixado, artefato identificável por SHA-256, tamanho, licença e resultados em tarefas do app. Comparações de outros fornecedores em hardware diferente não entram nas medições locais.

| Modelo | Origem e revisão do arquivo | Decisão |
| --- | --- | --- |
| [Qwen3.5 0.8B](https://huggingface.co/Qwen/Qwen3.5-0.8B) | [GGUF da Unsloth, Q4_K_M](https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/tree/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0) · Apache 2.0 | Mais rápido no teste. Restringir candidatos e usar tabelas para comparações. |
| [Qwen3.5 2B](https://huggingface.co/Qwen/Qwen3.5-2B) | [GGUF da Unsloth, Q4_K_M](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/tree/f6d5376be1edb4d416d56da11e5397a961aca8ae) · Apache 2.0 | Preferência quando houver memória para triagem e chat curto. |
| [Liquid LFM3 1.7B](https://www.liquid.ai/blog/lfm3) | [GGUF do fabricante, Q4_K_M, outubro de 2026](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/tree/cd0c74c575b5c416f3011b5b4c298077f26ca8c2) | Experimental no desktop. A [LFM Open License v1.0](https://huggingface.co/LiquidAI/LFM3-1.7B/raw/main/LICENSE) define limiar de receita anual de US$ 10 milhões. Confira os termos comerciais antes de adotar. |
| [Gemma 4 E2B](https://huggingface.co/google/gemma-4-E2B-it) | [GGUF ggml-org](https://huggingface.co/ggml-org/gemma-4-E2B-it-GGUF/tree/main) · Q4_0 de 2.841.481.184 bytes, Apache 2.0 | Alternativa avaliada pelo tamanho. Sem medição local e fora da seleção automática. |

A execução usa [llama.cpp b13304](https://github.com/ggml-org/llama.cpp/releases/tag/b13304) nos cinco alvos desktop com artefato disponível e no Android ARM64. O Intel Mac e manifestos legados preservam [b11474](https://github.com/ggml-org/llama.cpp/releases/tag/b11474). As versões e hashes estão no [catálogo de runtime](../packages/server/src/local-ai/catalog.ts). Para repetir as medições, consulte [a verificação](VERIFICATION.md).
