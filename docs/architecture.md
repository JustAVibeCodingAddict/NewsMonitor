# Arquitetura

Estado: Fase 1 entregue (aguardando revisão). O que ainda não existe no código está marcado como **planejado**. Esta página é atualizada a cada PR.

## 1. Os quatro blocos

A especificação técnica (§4.3) divide o sistema em quatro blocos independentes:

| Bloco | O que faz | Quando entra |
| :--- | :--- | :--- |
| Engine | Coleta, processamento, classificação e correlação das notícias | A partir da Fase 2 |
| Storage | Guarda dados, histórico, configurações e cópias de segurança | Base na Fase 1 |
| Publisher | Gera os dados públicos e os relatórios | Fase 6 |
| Frontend | O site (GitHub Pages) | Fase 7 |

O site nunca coleta notícias e nunca recebe credenciais.

## 2. Onde ficam o código e os dados

- **Código e documentação:** branch `main`. Ela só muda por pull request, com a verificação automática (CI) verde.
- **Dados:** guardados no próprio GitHub, sem banco de dados externo (decisão D-001 em [`decisions.md`](decisions.md)). Ficam na branch `data`, que não tem código e é gravada pelos workflows (D-013). Um arquivo JSON por registro, em três coleções: `runs` (execuções), `sources` (fontes) e `settings` (configurações). O formato completo está em [`data-model.md`](data-model.md).

## 3. Camadas do código

Cada camada só usa as camadas que aparecem **acima** dela nesta tabela. Configuração, armazenamento e regras do sistema nunca ficam misturados no mesmo arquivo. O teste `tests/unit/architecture.test.ts` confere essa regra.

| Camada | Pasta | Responsabilidade | Estado |
| :--- | :--- | :--- | :--- |
| core | `src/core` | Erros (`errors.ts`), logs estruturados sem segredos (`logger.ts`), contexto de execução (`run-context.ts`), detecção de segredos (`secrets.ts`), estados da execução (`run-state.ts`) e identificadores (`uuid.ts`) | pronto |
| config | `src/config` | Ler e validar as variáveis de ambiente (`env.ts`). A aplicação não inicia se algo estiver ausente ou inválido | pronto |
| http | `src/http` | **Único caminho de rede** (Fase 2): `safe-fetch.ts` (proteção contra SSRF, limites de tempo e tamanho, redirecionamentos conferidos), `url-guard.ts`, `rate-limiter.ts`, `retry.ts` e `circuit-breaker.ts`. Um teste confere que nenhum outro arquivo acessa a rede | pronto |
| storage | `src/storage` | Formato dos registros (`records.ts`), caminhos (`layout.ts`), texto dos arquivos (`serialize.ts`), arquivos iniciais (`initial-data.ts`), leitura e gravação segura (`file-store.ts`), configurações da coleta (`collection-settings.ts`) e migração do formato (`migrations.ts`) | pronto |
| normalization | `src/normalization` | Funções puras (Fase 2): URL canônica, datas, texto, idioma, hashes e o formato `RawDocument` que os coletores entregam | pronto |
| collectors | `src/collectors` | Os quatro coletores (Fase 2): `feed.collector.ts` (rss e officialSources), `gdelt.collector.ts`, `google-news.collector.ts`, a leitura de RSS/Atom (`feed-parser.ts`), os ajustes por fonte (`feed-adapters.ts`) e o provedor de consultas. Só coletam: não gravam nada nem leem arquivos de configuração | pronto |
| repositories | `src/repositories` | Única porta de entrada para guardar e consultar dados: execuções, fontes, configurações e, na Fase 2, artigos (`article.repository.ts`, que faz o papel de `ingest_articles`), checkpoints e execuções de coletor. Permite trocar o armazenamento no futuro | pronto |
| services | `src/services` | Regras do sistema: verificação de saúde (`health.service.ts`), teste de fumaça do armazenamento (`storage-smoke.service.ts`) e, na Fase 2, a coleta (`collection.service.ts`: coletores → normalização → fonte → gravação em lotes → checkpoints), a resolução de fontes (`source-resolver.service.ts`) e a leitura de `config/` (`collection-config.ts`) | pronto |
| aplicação | `src/app.ts` | Liga as peças, roda uma rotina do começo ao fim e devolve o código de saída | pronto |
| comandos | `src/index.ts`, `scripts/` | O que se executa: `npm run dev`, `npm run health`, `npm run storage:smoke`, `npm run storage:init`, `npm run storage:migrate`, `npm run collect` e `npm run audit:data`. Só chamam as camadas acima | pronto |

## 4. Verificação automática (CI)

O arquivo `.github/workflows/ci.yml` roda em todo pull request e em todo envio para a `main`:

1. baixa o código;
2. configura o Node.js 26 (versão do `.nvmrc`);
3. instala as dependências com `npm ci` (instalação limpa);
4. roda o typecheck;
5. roda os testes unitários;
6. roda os testes de integração (gravam arquivos de verdade numa pasta temporária, sem rede e sem credenciais);
7. roda o build.

Se um passo falha, o CI fica vermelho e o PR não deve ser juntado. O CI não usa nenhuma credencial.

## 5. A aplicação e a verificação de saúde

`src/app.ts` roda uma **rotina** do começo ao fim. Hoje existem duas, que fazem a mesma verificação: `app-startup` (`npm run dev`) e `health-check` (`npm run health`, a que o GitHub executa todo dia). Os coletores de notícias entram nas próximas fases como novas rotinas.

1. Lê e valida a configuração (`NODE_ENV`, `LOG_LEVEL`, `DATA_DIR`). Se algo estiver errado, termina com código 2, sem gravar nada.
2. Cria o registro da execução na pasta de dados (`pending`) e passa para `running`.
3. Roda as verificações de saúde, nesta ordem:

   | Verificação | O que confere |
   | :--- | :--- |
   | `configuration` | A configuração já foi validada no passo 1 |
   | `storage` | A pasta de dados existe e é uma pasta |
   | `runs`, `sources`, `settings` | Teste de fumaça: em cada coleção, grava um registro de teste, lê de volta, compara e apaga. Os registros de teste têm marca própria e não ficam nos dados |
   | `schema_version` | `settings/schema_version.json` existe e tem a mesma versão do código |

4. Termina a execução como `succeeded` (tudo certo), `partial` (só verificações opcionais falharam) ou `failed` (alguma verificação essencial falhou), guardando o relatório e as métricas no próprio registro.
5. Escreve o resultado nos logs e devolve o código de saída: **0** (sucesso ou parcial), **1** (falha) ou **2** (configuração inválida).

Hoje todas as verificações são essenciais. O suporte a verificações opcionais existe porque a especificação pede o encerramento parcial (D-022).

Os logs são uma linha JSON por evento, com data, nível, módulo, mensagem e o identificador da execução. Chaves e textos que parecem segredo são escondidos antes de escrever (D-021).

## 6. Workflow diário (Health Check)

O arquivo `.github/workflows/health-check.yml` roda todo dia às 06:17 UTC e também quando o dono do projeto clica em *Run workflow*. Ele não usa nenhum Secret. São dois jobs (decisão D-020):

| Job | Permissão | O que faz |
| :--- | :--- | :--- |
| `health` | só leitura | Baixa o código e a branch `data`, instala as dependências, roda `npm run health` e guarda o que mudou nos dados num arquivo de alterações. É o único job que roda código do projeto. Se a verificação falhar, o job falha **depois** de guardar o resultado |
| `save-data` | escrita (só neste job) | Confere o arquivo de alterações e o aplica na branch `data`. Não instala nem roda código do projeto |

A conferência do `save-data` recusa qualquer alteração que não seja um arquivo `.json` comum dentro de `runs/`, `sources/` ou `settings/`, e também arquivos ocultos, binários, links, renomeações, mudanças de permissão e arquivos acima de 5 MB. Se outro envio chegar antes, o job recomeça a partir da versão mais recente da branch, até 5 vezes. O grupo de concorrência `health-check` impede duas execuções ao mesmo tempo.

## 7. Segurança

- Nenhum segredo no repositório, nos logs ou na documentação.
- Workflows com a menor permissão possível: `contents: read` em tudo, e `contents: write` somente no job `save-data`, que não roda código do projeto (D-013 e D-020). Ações oficiais fixadas pelo SHA do commit (D-008 e D-009).
- O `.gitignore` bloqueia o `.env`. O `.env.example` só tem nomes de variáveis e valores de exemplo, e um teste automático confere isso.
- O repositório é público, então tudo o que for guardado nele é público. Só entram dados que já são públicos por natureza.
- Antes de gravar qualquer registro, o código recusa o que parece um segredo (chaves, tokens, senhas, URLs com credenciais). Os registros também têm tamanho máximo (D-017 e D-018). Os logs e as mensagens de erro passam pela mesma proteção.
- A `main` só muda por pull request com o CI verde (D-014). A branch `data` é a única que recebe gravação direta, e só do job `save-data` (D-013).

## 8. O que a Fase 1 não faz

Os coletores (GDELT, Google News, RSS), a descoberta de fontes, a classificação, a detecção de acontecimentos, os relatórios e o site pertencem às fases seguintes. A Fase 1 entrega apenas a base: estrutura, armazenamento, registro de execuções, logs, testes e verificação de saúde.
