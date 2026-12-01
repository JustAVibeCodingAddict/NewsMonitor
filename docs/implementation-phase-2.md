# NEWS MONITOR — Especificação de Implementação — Fase 2

**Coletores de notícias e coleta incremental**

- **Versão:** 0.1
- **Data:** 26/11/2026
- **Projeto:** News Monitor
- **Fase:** 2 de 8
- **Status:** Pronto para implementação após o aceite da Fase 1
- **Orçamento-alvo:** R$ 0/mês

---

## 1. OBJETIVO DA FASE

Construir os coletores do **News Monitor**, para que o motor passe a encontrar notícias reais e a registrá-las de forma segura, padronizada e idempotente.

Ao final da fase, a aplicação deverá:

- Consultar o GDELT DOC 2.0.
- Consultar o Google News RSS.
- Ler feeds RSS e Atom de veículos cadastrados.
- Consultar fontes oficiais cadastradas (feeds e APIs públicas).
- Normalizar os documentos recebidos em um formato único.
- Persistir artigos sem duplicar a mesma URL.
- Coletar de forma incremental, com checkpoints.
- Aplicar timeout, limite de tamanho, rate limiting, retentativas e proteção contra SSRF.
- Registrar métricas e falhas por coletor.
- Executar manualmente e por agendamento no GitHub Actions.

> **Nota:** A Fase 2 não classifica, não agrupa acontecimentos e não avalia fontes. A deduplicação limita-se à unicidade da URL canônica. A única exceção ao escopo de descoberta é a **criação mínima de fonte candidata**, exigida porque nenhum artigo pode existir sem fonte (especificação geral, §6.6).

### 1.1 Pré-requisitos

- Fase 1 aceita, com evidência dos critérios F1-01 a F1-18.
- Secrets `SUPABASE_URL` e `SUPABASE_SECRET_KEY` configurados no GitHub.
- Repositório público (a cadência de \~72 execuções/dia excede a cota gratuita de repositórios privados).

### 1.2 Resultado esperado

Ao final desta fase, deverá existir um comando `npm run collect` que:

- Carrega e valida configurações e sementes de fontes.
- Executa os coletores habilitados de forma isolada.
- Normaliza, valida e persiste os artigos.
- Registra fontes desconhecidas como candidatas.
- Atualiza checkpoints somente após persistência confirmada.
- Registra a execução em `system_runs` e o detalhe por coletor em `collector_runs`.
- Encerra com código de saída apropriado.

---

## 2. DECISÕES TÉCNICAS

### 2.1 Coletores

| Coletor | Origem | Formato | Cadência | Observação |
| :-- | :-- | :-- | :-- | :-- |
| `gdelt` | GDELT DOC 2.0 (`mode=ArtList`, `format=json`) | JSON | 1 hora | Datas são de detecção, não de publicação |
| `googleNews` | Google News RSS de busca | RSS/XML | 1 hora | Sem SLA nem contrato documentado |
| `rss` | Feeds de `sources` com `feed_url` | RSS 2.0, Atom 1.0, RSS 1.0 | 30 minutos | Requisição condicional (ETag) |
| `officialSources` | Feeds e APIs de órgãos oficiais | RSS, Atom, JSON | 30 minutos | Fontes com `source_type = official` |

### 2.2 Princípios

- Coletores apenas **coletam**. Não gravam no banco.
- A persistência pertence ao `collection.service`.
- O checkpoint só avança depois que a persistência é confirmada.
- Falha de um coletor, consulta ou fonte nunca interrompe os demais.
- Ausência de resposta nunca significa exclusão de notícia.
- Falhas nunca apagam dados anteriores.
- Provedores sem SLA são tratados como *best-effort*. Formato inesperado gera erro explícito, nunca dado malformado.
- Os formatos descritos aqui deverão ser conferidos contra respostas reais, salvas como fixtures na Tarefa 1. Divergências serão registradas em `docs/decisions.md`.

### 2.3 Dependências novas

| Pacote | Tipo | Justificativa |
| :-- | :-- | :-- |
| `fast-xml-parser` | Execução | Leitura de RSS e Atom. Escrever um parser XML próprio é arriscado e desnecessário |
| `undici` | Execução | Permite validar o endereço IP resolvido antes da conexão, o que o `fetch` nativo não permite. Essencial para proteção contra SSRF e DNS rebinding |

> Detecção pt/en, parsing de datas e decodificação de entidades serão implementados no projeto, sem novas bibliotecas.

---

## 3. ESTRUTURA DE ARQUIVOS

Adicionar à estrutura da Fase 1:

```text
news-monitor/
├── .github/workflows/
│   └── collect.yml
├── config/
│   ├── keywords.json
│   ├── sources.json
│   ├── countries.json
│   └── tracking-params.json
├── scripts/
│   └── collect.ts
├── src/
│   ├── collectors/
│   │   ├── types.ts
│   │   ├── registry.ts
│   │   ├── query-provider.ts
│   │   ├── gdelt.collector.ts
│   │   ├── google-news.collector.ts
│   │   ├── rss.collector.ts
│   │   └── official-sources.collector.ts
│   ├── http/
│   │   ├── safe-fetch.ts
│   │   ├── url-guard.ts
│   │   ├── rate-limiter.ts
│   │   ├── retry.ts
│   │   └── circuit-breaker.ts
│   ├── normalization/
│   │   ├── normalize.ts
│   │   ├── url.ts
│   │   ├── date.ts
│   │   ├── text.ts
│   │   ├── language.ts
│   │   ├── hash.ts
│   │   └── schemas.ts
│   ├── repositories/
│   │   ├── article.repository.ts
│   │   ├── source.repository.ts
│   │   ├── checkpoint.repository.ts
│   │   └── collector-run.repository.ts
│   └── services/
│       ├── collection.service.ts
│       └── source-resolver.service.ts
├── supabase/migrations/
│   └── <timestamp>_collection_tables.sql
├── tests/
│   ├── fixtures/        (gdelt, google-news, rss, atom, official)
│   ├── unit/
│   ├── integration/
│   └── contract/        (execução manual, usa rede real)
└── docs/
    ├── implementation-phase-2.md
    └── sources.md
```

**Regras:**

- Reutilizar `errors.ts`, `logger.ts` e `run-context.ts` da Fase 1. Não duplicar.
- Coletores não importam repositórios nem o cliente do banco.
- Nenhum arquivo de configuração é lido diretamente por um coletor. Tudo chega pelo contexto.
- Não antecipar módulos de descoberta, classificação ou eventos.

---

## 4. CONFIGURAÇÃO

### 4.1 Arquivos de configuração

| Arquivo | Conteúdo | Validação |
| :-- | :-- | :-- |
| `config/keywords.json` | Consultas: `id`, `enabled`, `collectors`, `language`, `topics` (códigos da taxonomia), `query`, `region_hint` | Zod. IDs únicos. Máximo de 40 consultas ativas. Consulta com até 200 caracteres |
| `config/sources.json` | Sementes: `name`, `domain`, `base_url`, `feed_url`, `source_type`, `country`, `language`, `is_primary_source`, `adapter` | Zod. Domínios únicos |
| `config/countries.json` | Nome (pt/en) e código ISO 3166-1 alfa-2 | Usado para mapear o país de origem informado pelo GDELT. A Fase 4 o estenderá |
| `config/tracking-params.json` | Parâmetros de rastreamento removidos das URLs | Zod |

**Regras para `keywords.json`:**

- Ao menos uma consulta por categoria da taxonomia (12 códigos), em português e em inglês.
- No GDELT, expressões com `OR` ficam entre parênteses e frases ficam entre aspas.
- O filtro de tempo do Google News (`when:`) é acrescentado pelo coletor, nunca escrito na configuração.
- Alterações exigem commit. O banco não é fonte de consultas nesta fase.

### 4.2 Fontes sementes

Cadastrar no mínimo **15 fontes**:

- 8 veículos ou agências com RSS/Atom (ao menos 3 em português e 3 em inglês).
- 5 fontes oficiais (por exemplo: Agência Brasil, Agência Câmara, Agência Senado, IBGE, Banco Central, ONU, OMS).

**Regras:**

- Não presumir URL de feed. Cada `feed_url` deverá ser validada por requisição real e registrada em `docs/sources.md` com a data da verificação.
- Registrar em `docs/sources.md` os termos de uso do feed. Descartar feeds cuja licença proíba uso automatizado.
- Sementes são inseridas de forma idempotente por domínio e nunca sobrescrevem alterações já existentes no banco.
- Fontes oficiais recebem `is_primary_source = true` e `source_status = monitored`. Veículos sementes recebem `monitored`, com `assessment_status = pending`.

### 4.3 Configurações em `system_settings`

Inserir pela migração, validar com Zod na inicialização:

| Chave | Valores iniciais |
| :-- | :-- |
| `collectors.global` | `max_concurrency` 4, `default_timeout_ms` 15000, `max_response_bytes` 5000000, `max_redirects` 5, `user_agent` identificável com URL do repositório, `run_deadline_minutes` 20 |
| `collectors.gdelt` | `enabled`, `max_records` 250, `min_interval_ms` 6000, `timeout_ms` 30000, `overlap_minutes` 15, `initial_backfill_hours` 6, `max_timespan_hours` 24 |
| `collectors.googleNews` | `enabled`, `min_interval_ms` 3000, `max_items_per_query` 100, `overlap_minutes` 15, `initial_backfill_hours` 6 |
| `collectors.rss` | `enabled`, `per_host_min_interval_ms` 2000, `max_items_per_feed` 100, `max_feeds_per_run` 150 |
| `collectors.officialSources` | Mesmos campos de `rss` |
| `collection.limits` | `max_new_candidate_sources_per_run` 200, `max_documents_per_run` 5000, `max_item_age_days` 7, `max_future_skew_hours` 24 |
| `collection.circuit_breaker` | `failure_threshold` 5, `base_backoff_minutes` 30, `max_backoff_hours` 24 |

> Desabilitar um coletor deverá ser possível alterando `enabled`, sem novo deploy.

---

## 5. BANCO DE DADOS — SEGUNDA MIGRAÇÃO

### 5.1 Objetivo

Criar as tabelas necessárias para persistir artigos coletados e controlar a coleta incremental.

**Tabelas:** `articles`, `collector_runs`, `collector_checkpoints`.

**Função:** `ingest_articles`.

> Não criar tabelas de eventos, classificação, evidências ou relatórios.

### 5.2 Tabela `articles`

| Campo | Tipo | Regra |
| :-- | :-- | :-- |
| `id` | `UUID` | Primary key |
| `title` | `TEXT` | Obrigatório, 1 a 500 caracteres |
| `title_normalized` | `TEXT` | Obrigatório |
| `canonical_url` | `TEXT` | Obrigatório, até 2048 caracteres |
| `original_url` | `TEXT` | Obrigatório |
| `url_hash` | `TEXT` | Obrigatório, **único** (SHA-256 da URL canônica) |
| `url_kind` | `TEXT` | `direct` ou `redirect_unresolved` |
| `source_id` | `UUID` | Obrigatório, FK para `sources`, `ON DELETE RESTRICT` |
| `published_at` | `TIMESTAMPTZ` | Opcional, UTC |
| `published_at_basis` | `TEXT` | `source`, `source_date_only`, `collector_seen` ou `unknown` |
| `updated_at_source` | `TIMESTAMPTZ` | Opcional |
| `first_seen_at` | `TIMESTAMPTZ` | Obrigatório |
| `last_seen_at` | `TIMESTAMPTZ` | Obrigatório |
| `seen_count` | `INTEGER` | Default 1 |
| `revision_count` | `INTEGER` | Default zero |
| `content_changed_at` | `TIMESTAMPTZ` | Opcional |
| `language` | `TEXT` | Opcional, ISO 639-1 |
| `language_basis` | `TEXT` | `metadata`, `heuristic` ou `unknown` |
| `publisher_country` | `TEXT` | Opcional, ISO 3166-1 alfa-2. **País do veículo, não do acontecimento** |
| `excerpt` | `TEXT` | Opcional, até 500 caracteres |
| `content_hash` | `TEXT` | Obrigatório |
| `first_collector` | `TEXT` | Obrigatório |
| `first_query_key` | `TEXT` | Opcional |
| `first_run_id` | `UUID` | FK para `system_runs` |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Default `now()` |

**Índices:** único em `url_hash`; `(source_id, published_at DESC)`; `(published_at DESC)`; `(first_seen_at DESC)`; `(content_hash)`.

**Regras de tempo:**

- Quando `published_at_basis = collector_seen`, a data é um limite superior aproximado da publicação.
- O tempo efetivo de um artigo, para janelas e ordenação, é `coalesce(published_at, first_seen_at)`.

### 5.3 Tabela `collector_runs`

Uma linha por coletor em cada execução. O detalhe por consulta ou feed fica em `metrics`, e apenas falhas são detalhadas individualmente.

| Campo | Tipo |
| :-- | :-- |
| `id` | `UUID` |
| `run_id` | `UUID`, FK para `system_runs` |
| `collector` | `TEXT` |
| `status` | `succeeded`, `partial`, `failed` ou `skipped` |
| `started_at`, `finished_at` | `TIMESTAMPTZ` |
| `duration_ms` | `BIGINT` |
| `http_requests` | `INTEGER` |
| `documents_received`, `documents_valid`, `documents_invalid` | `INTEGER` |
| `articles_inserted`, `articles_updated`, `articles_changed` | `INTEGER` |
| `sources_created` | `INTEGER` |
| `error_code` | `TEXT` |
| `error_message` | `TEXT`, já sanitizada |
| `metrics` | `JSONB` |

**Índices:** `(run_id)` e `(collector, started_at DESC)`.

### 5.4 Tabela `collector_checkpoints`

Chave primária composta: `(collector, scope_key)`. O `scope_key` é `query:<id>` para GDELT e Google News e `source:<uuid>` para feeds.

| Campo | Tipo |
| :-- | :-- |
| `last_attempt_at`, `last_success_at` | `TIMESTAMPTZ` |
| `last_item_published_at` | `TIMESTAMPTZ` |
| `etag`, `last_modified` | `TEXT` |
| `cursor` | `JSONB` |
| `consecutive_failures` | `INTEGER` |
| `next_eligible_at` | `TIMESTAMPTZ` (disjuntor) |
| `last_error_code` | `TEXT` |
| `updated_at` | `TIMESTAMPTZ` |

### 5.5 Função `ingest_articles`

Assinatura lógica: recebe `p_run_id` e um array JSONB de artigos e devolve a contagem de inseridos, atualizados e alterados.

**Comportamento:**

- *Upsert* por `url_hash`.
- Em conflito: atualizar `last_seen_at`, incrementar `seen_count` e preencher campos nulos.
- Nunca substituir `published_at` existente por uma base mais fraca (`collector_seen` não sobrescreve `source`).
- Se o `content_hash` mudou e a base é confiável: atualizar título e trecho, incrementar `revision_count` e registrar `content_changed_at`.
- Operação atômica por lote. Lotes de até 200 artigos.

### 5.6 Regras SQL

- Ativar RLS nas três tabelas e **não** criar políticas de acesso público.
- Executar `REVOKE` da função para `PUBLIC`, `anon` e `authenticated`, e conceder apenas ao papel de serviço.
- Criar constraints de domínio (`published_at_basis`, `url_kind`, `status`, formato de idioma e de país).
- Configurar `updated_at` automático.
- Leituras no Supabase são limitadas a 1000 linhas por requisição. Todo repositório deverá paginar.

---

## 6. NÚCLEO DE REDE SEGURO

### 6.1 `safe-fetch`

Todo acesso de rede dos coletores deverá passar por `src/http/safe-fetch.ts`.

**Requisitos:**

- Aceitar somente `http` e `https`, nas portas 80 e 443.
- Rejeitar URLs com credenciais embutidas, IP literal ou mais de 2048 caracteres.
- Resolver o DNS e validar **todos** os endereços. Conectar somente ao endereço validado (`undici` com função de lookup própria).
- Bloquear: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`, `198.18.0.0/15`, multicast, reservados, `::1`, `fc00::/7`, `fe80::/10` e endereços IPv4 mapeados em IPv6.
- Seguir redirecionamentos manualmente, no máximo 5, validando cada salto e rejeitando *downgrade* de https para http.
- Aplicar timeout total e de cabeçalho.
- Limitar o corpo por contagem de bytes **após a descompressão**, abortando ao exceder.
- Validar o `Content-Type` contra uma lista permitida por coletor.
- Suportar `If-None-Match` e `If-Modified-Since`, tratando `304` como sucesso sem documentos.
- Enviar `User-Agent` identificável.

### 6.2 Taxonomia de erros

Estender `errors.ts` com: `ERR_URL_INVALID`, `ERR_BLOCKED_ADDRESS`, `ERR_DNS`, `ERR_TIMEOUT`, `ERR_TOO_LARGE`, `ERR_HTTP_4XX`, `ERR_HTTP_429`, `ERR_HTTP_5XX`, `ERR_CONTENT_TYPE`, `ERR_PARSE`, `ERR_SCHEMA` e `ERR_REDIRECT`.

### 6.3 Rate limiting

- Intervalo mínimo por host e concorrência global (`max_concurrency`).
- Relógio injetável, para testes determinísticos.

### 6.4 Retentativas

- Até 3 tentativas para timeout, erro transitório de DNS, 5xx e 429.
- *Backoff* exponencial (base 1 s, fator 2, limite 30 s) com *jitter* de 20%.
- Respeitar `Retry-After` até 120 s. Acima disso, não esperar: registrar `next_eligible_at`.
- Não repetir erros 4xx, exceto 408 e 429.

### 6.5 Disjuntor

- Após `failure_threshold` falhas consecutivas, o escopo entra em espera com *backoff* exponencial limitado a `max_backoff_hours`.
- Escopos em espera são registrados como `skipped`, não como falha.
- Um sucesso zera o contador.
- Nada é apagado por causa de falhas.

---

## 7. COLETORES

### 7.1 Interface comum

Todo coletor implementa:

```text
interface Collector {
  id: CollectorId
  collect(ctx: CollectorContext): Promise<CollectorResult>
}
```

- `CollectorContext`: `RunContext`, configurações, `safeFetch`, relógio, logger, limites, prazo final e leitura de checkpoints.
- `RawDocument`: coletor, escopo, título, URL, data bruta, dica de fonte (domínio, nome, país, idioma), trecho e idioma.
- `CollectorResult`: status, documentos, resultados por escopo, métricas, erros e **atualizações de checkpoint propostas**.

O coletor deverá respeitar o prazo final. Ao esgotá-lo, interrompe de forma ordenada e retorna `partial`.

### 7.2 GDELT

- Endpoint DOC 2.0 com `mode=ArtList`, `format=json`, `sort=DateDesc` e `maxrecords` conforme configuração.
- Janela incremental: tempo desde o último sucesso mais a sobreposição, arredondado para o formato aceito (mínimo 15 minutos, máximo `max_timespan_hours`).
- Primeira execução: usar `initial_backfill_hours`.
- Mapear `url`, `title`, `domain`, `language` (nome do idioma para ISO 639-1) e `sourcecountry` (nome do país para ISO via `countries.json`; desconhecido vira nulo).
- `seendate` é a data de detecção. Gravar como `published_at` com base `collector_seen`.
- Resposta com HTTP 200 e corpo de texto de limitação de taxa deverá ser tratada como `ERR_HTTP_429`.
- Corpo vazio ou objeto vazio é resultado válido com zero documentos.
- Se o número de resultados atingir `max_records`, registrar `saturated = true` nas métricas.

### 7.3 Google News RSS

- Consulta de busca com filtro de tempo (`when:1h`, `when:6h`, `when:1d` ou `when:7d`, escolhido pela lacuna desde o último sucesso) e parâmetros de idioma e região por consulta.
- O título costuma terminar com o nome do veículo. Remover o sufixo somente quando coincidir com o elemento `source`.
- O elemento `source` fornece nome e domínio do veículo e deverá ser usado como dica de fonte.
- O link é um redirecionamento do Google. Gravar com `url_kind = redirect_unresolved`. **Não** resolver o redirecionamento nesta fase.
- O campo de descrição é uma lista de manchetes relacionadas, não um resumo. Não usar como trecho.
- Item sem `source` ou sem `link` é inválido.

### 7.4 RSS e Atom

- Selecionar fontes com `enabled`, `feed_url`, `source_type` diferente de `official`, `source_status` diferente de `blocked` e `next_eligible_at` vencido.
- Suportar RSS 2.0, Atom 1.0 e RSS 1.0. Outros formatos geram `ERR_CONTENT_TYPE`.
- Rejeitar qualquer documento contendo `<!DOCTYPE` ou `<!ENTITY` **antes** do parsing.
- Resolver links relativos contra a URL do feed. Aceitar apenas http/https.
- Ignorar anexos e mídia. Não seguir links dos itens.
- Usar requisição condicional (ETag e Last-Modified) guardada no checkpoint.
- Registrar alerta de métrica quando um feed responder com sucesso, mas sem itens novos por 7 dias.

### 7.5 Fontes oficiais

- Processa fontes com `source_type = official`.
- Reutiliza o leitor RSS/Atom e suporta adaptadores JSON identificados por `metadata.adapter`. Adaptador desconhecido é erro de configuração na inicialização.
- Mínimo: 3 fontes oficiais com dados reais por feed e, opcionalmente, 1 adaptador JSON.
- Itens oficiais frequentemente têm apenas data, sem hora. Usar base `source_date_only`.
- **Não** acessar páginas HTML nem baixar documentos nesta fase.

### 7.6 Provedor de consultas

Criar a interface `QueryProvider` e a implementação `ConfigQueryProvider`, que lê `keywords.json`. A Fase 3 adicionará consultas descobertas sem alterar os coletores.

---

## 8. NORMALIZAÇÃO

A normalização é uma função pura, com relógio injetável.

### 8.1 URL

- Interpretar com a API `URL`. Normalizar esquema e host em minúsculas e remover porta padrão e fragmento.
- Remover parâmetros listados em `tracking-params.json` (por exemplo `utm_*`, `fbclid`, `gclid`, `msclkid`, `mc_eid`, `igshid`).
- Ordenar os demais parâmetros.
- **Não** remover barra final de caminhos, pois isso pode alterar o destino.
- Não remover `www.` da URL canônica. A comparação sem `www.` ficará para a deduplicação.
- Usar URL canônica informada pelo próprio feed quando existir. Nesta fase, páginas não são baixadas.

### 8.2 Datas

Interpretar RFC 822, RFC 3339, ISO 8601 e o formato do GDELT. Armazenar em UTC.

- Data inválida: nula, com base `unknown`.
- Data posterior a `agora + max_future_skew_hours`: nula e registrada como `future_date`.
- Item mais antigo que `max_item_age_days`: ignorado, e contado nas métricas como `out_of_window`.

### 8.3 Texto

- Normalizar para Unicode NFC, colapsar espaços, remover caracteres de controle e decodificar entidades HTML.
- Remover marcações de descrições. O texto resultante nunca é renderizado como HTML.
- Trecho com até 500 caracteres, cortado em limite de palavra.
- `title_normalized`: sem acentos, minúsculas, pontuação substituída por espaço e espaços colapsados.

### 8.4 Idioma

Ordem de decisão: metadado do coletor ou feed, depois heurística de palavras funcionais para português e inglês, e por fim `unknown`. A heurística exige quantidade mínima de palavras e margem entre os idiomas. **Nunca** inferir o idioma pelo país do veículo.

### 8.5 Hashes

- `url_hash`: SHA-256 da URL canônica.
- `content_hash`: SHA-256 de `title_normalized`, quebra de linha e trecho normalizado.

### 8.6 Validação

- Esquema Zod `NormalizedArticleSchema`. Documentos inválidos **não** são persistidos.
- Contar inválidos por motivo (`invalid_by_reason`) e guardar até 5 exemplos sanitizados no resumo da execução.

---

## 9. SERVIÇO DE COLETA

### 9.1 Fluxo de `collection.service`

1. Criar o `RunContext` (`workflow_name = collect`), usando o identificador externo do GitHub para evitar execuções duplicadas.
2. Carregar e validar configurações e `system_settings`.
3. Sincronizar as sementes de fontes, de forma idempotente.
4. Selecionar os coletores (parâmetro `--collectors` ou os habilitados).
5. Executá-los em paralelo com isolamento de falhas (`Promise.allSettled`) e prazo final.
6. Normalizar e validar os documentos.
7. Resolver fontes, usando cache por execução.
8. Persistir pela função `ingest_articles`, em lotes.
9. Aplicar os checkpoints **somente** dos lotes persistidos.
10. Atualizar `last_checked_at`, `last_successful_fetch_at` e `consecutive_failures` das fontes de feed.
11. Gravar `collector_runs` e finalizar o `system_runs` com resumo.

### 9.2 Resolução de fontes

`source-resolver.service` normaliza o domínio (minúsculas, sem `www.`, ASCII/punycode, sem ponto final), rejeita IP literal, `localhost` e nomes sem ponto, e consulta `sources`.

Se o domínio for desconhecido, cria uma fonte com:

- `source_type = other`, `source_status = candidate`, `assessment_status = pending`, `enabled = true`.
- `name` igual ao nome informado pelo coletor ou ao domínio.
- `metadata` com o coletor, a consulta e a execução que a descobriram.

Não avaliar, enriquecer nem acompanhar o feed dessas fontes. Isso é a Fase 3. Respeitar `max_new_candidate_sources_per_run`. Documentos além do limite são descartados e reaparecerão pela sobreposição de janelas.

### 9.3 Estado final e código de saída

| Situação | Estado | Saída |
| :-- | :-- | :-- |
| Todos os coletores habilitados concluíram | `succeeded` | 0 |
| Algum coletor, feed ou consulta falhou, ou o prazo acabou | `partial` | 0, com anotação de aviso |
| Todos falharam ou a persistência falhou | `failed` | diferente de 0 |

Escopos em espera pelo disjuntor não contam como falha.

### 9.4 CLI

`npm run collect` com as opções `--collectors`, `--dry-run` (coleta e normaliza sem gravar), `--limit` e `--trigger`. Adicionar o script ao `package.json`.

---

## 10. GITHUB ACTIONS

### 10.1 `collect.yml`

**Gatilhos:**

- `workflow_dispatch`, com entradas `collectors` e `dry_run`.
- `schedule`: `7,37 * * * *` para `rss,officialSources` e `22 * * * *` para `gdelt,googleNews`.

**Configuração obrigatória:**

- Concorrência com o grupo único `news-monitor-pipeline` e `cancel-in-progress: false`.
- `timeout-minutes: 25`.
- Permissões mínimas: `contents: read`.
- Secrets: `SUPABASE_URL` e `SUPABASE_SECRET_KEY`.
- Cache de npm. Instalação com `npm ci`.
- Escolher os coletores a partir de `github.event.schedule`.
- Usar `GITHUB_RUN_ID` e a tentativa como identificador externo.

### 10.2 Implantação gradual

1. Execuções manuais até todos os coletores funcionarem.
2. Agendamento a cada hora por 48 horas.
3. Cadências finais.

### 10.3 Observações operacionais

- O agendador do GitHub atrasa e pode pular execuções. A sobreposição de janelas e os checkpoints toleram lacunas de até `max_timespan_hours`.
- A CI continua sem credenciais e roda os testes com fixtures. O teste de contrato é manual.

---

## 11. SEGURANÇA

**Requisitos obrigatórios:**

- Nenhum acesso de rede fora de `safe-fetch`.
- Nenhum conteúdo externo é executado, interpretado como HTML ou aberto como arquivo.
- Nenhum redirecionamento chega a endereço interno.
- Corpo, tempo e quantidade de itens são limitados.
- Mensagens de erro e logs não incluem credenciais, cabeçalhos ou corpo de resposta.
- Títulos e trechos de terceiros são tratados como texto não confiável. Nenhum deles entra em comandos, consultas SQL montadas por texto ou nomes de arquivo.
- Não armazenar imagens, mídia nem cópia integral de matérias.
- Respeitar os termos de uso registrados em `docs/sources.md`.

---

## 12. TESTES

### 12.1 Unitários

Testar: normalização de URL, datas (todos os formatos e fusos), texto e entidades, idioma, hashes, validação de documentos, parsers de GDELT, Google News, RSS, Atom e RSS 1.0, cálculo de janela incremental, rate limiter, retentativas, disjuntor, bloqueio de endereços, resolução de fontes e determinação do estado final.

### 12.2 Fixtures

Capturar respostas reais, pequenas e sem dados pessoais, para cada coletor. Incluir variações: normal, vazia, malformada, truncada, com `DOCTYPE`, com entidades, com itens sem data, com links relativos, com mais itens que o limite e, no GDELT, texto de limitação de taxa.

### 12.3 Integração

Testar, com servidor HTTP local ou transporte simulado:

- Feed vazio e feed indisponível.
- Timeout e resposta malformada.
- Artigo sem data e artigo duplicado.
- Fonte desconhecida.
- Falha de um coletor sem afetar os demais.
- **Retomada após falha:** falha de persistência não avança o checkpoint e a execução seguinte recupera os documentos.
- **Idempotência:** duas execuções com os mesmos dados não criam registros.
- Resposta 304.
- Tentativas de SSRF: `127.0.0.1`, `169.254.169.254`, `[::1]`, IP decimal, `file://`, `ftp://`, credenciais na URL, redirecionamento para endereço privado e simulação de DNS rebinding.

### 12.4 Contrato (manual)

Suíte opcional contra os serviços reais, para detectar mudança de formato. Não executar na CI.

---

## 13. DOCUMENTAÇÃO

Criar ou atualizar:

- `README.md`: como executar `npm run collect` e suas opções.
- `docs/architecture.md`: camadas de coleta, normalização e persistência.
- `docs/operations.md`: desabilitar um coletor, reiniciar um checkpoint, interpretar `collector_runs`, tratar fonte em espera.
- `docs/decisions.md`: decisões da fase, incluindo discrepâncias entre o contrato esperado e as respostas reais.
- `docs/sources.md`: fontes sementes, data de verificação do feed e termos de uso.
- `docs/implementation-phase-2.md`: esta especificação.

---

## 14. ORDEM DE EXECUÇÃO

### Tarefa 1 — Preparação

- Capturar respostas reais e criar fixtures.
- Validar e documentar fontes sementes.
- Registrar divergências de contrato.

### Tarefa 2 — Migração

- Criar e aplicar a migração.
- Validar RLS, permissões da função e estrutura remota.

### Tarefa 3 — Rede segura

- Implementar `safe-fetch`, proteção SSRF, rate limiter, retentativas e disjuntor.
- Criar a suíte de testes de rede.

### Tarefa 4 — Normalização

- Implementar e testar todos os módulos.

### Tarefa 5 — Coletores

- Implementar RSS/Atom, depois oficiais, GDELT e Google News.
- Validar cada um com fixtures e, depois, com rede real em modo `--dry-run`.

### Tarefa 6 — Serviço e persistência

- Implementar repositórios, resolvedor de fontes e `collection.service`.
- Validar idempotência e checkpoints.

### Tarefa 7 — CLI e testes

- Implementar `scripts/collect.ts`.
- Executar a CI localmente.

### Tarefa 8 — GitHub Actions

- Criar `collect.yml`.
- Executar manualmente, depois ativar o agendamento gradual.

### Tarefa 9 — Auditoria final

- Revisar segurança, logs, dependências e migração.
- Confirmar ausência de segredos e atualizar a documentação.

---

## 15. CRITÉRIOS DE ACEITE

| ID | Critério | Obrigatório |
| :-- | :-- | :-- |
| F2-01 | Migração versionada e aplicada, com RLS e sem políticas públicas | Sim |
| F2-02 | `ingest_articles` não é executável por `anon` nem `authenticated` | Sim |
| F2-03 | Quatro coletores implementam a interface comum | Sim |
| F2-04 | GDELT persiste artigos reais | Sim |
| F2-05 | Google News persiste artigos reais | Sim |
| F2-06 | Ao menos 8 feeds RSS/Atom reais coletados | Sim |
| F2-07 | Ao menos 3 fontes oficiais reais coletadas | Sim |
| F2-08 | Normalização de URL, data, texto, idioma e hash coberta por testes | Sim |
| F2-09 | Todo artigo possui fonte, datas e base da data | Sim |
| F2-10 | Duas execuções com os mesmos dados não duplicam registros | Sim |
| F2-11 | A falha de um coletor não interrompe os demais | Sim |
| F2-12 | O checkpoint só avança após persistência confirmada | Sim |
| F2-13 | Rate limiting, retentativas e disjuntor comprovados por teste | Sim |
| F2-14 | A suíte SSRF passa por completo | Sim |
| F2-15 | Limites de tamanho e tempo e rejeição de `DOCTYPE` comprovados | Sim |
| F2-16 | Fonte desconhecida vira candidata mínima, sem avaliação | Sim |
| F2-17 | `collector_runs` e `system_runs` registram métricas e falhas | Sim |
| F2-18 | Execução manual no GitHub Actions concluída | Sim |
| F2-19 | Ao menos 48 execuções agendadas observadas, sem sobreposição | Sim |
| F2-20 | Pelo menos três tipos de fonte com dados reais | Sim |
| F2-21 | CI verde | Sim |
| F2-22 | Nenhum segredo versionado ou registrado em log | Sim |
| F2-23 | Documentação atualizada | Sim |

> Não marcar como concluído um critério que não tenha evidência de execução.

---

## 16. RELATÓRIO OBRIGATÓRIO DE ENTREGA

Ao terminar a fase, fornecer:

- Resumo das implementações, arquivos criados e alterados.
- Dependências instaladas e versões efetivas.
- Migração aplicada e estrutura real do banco.
- Testes executados e resultados.
- Execuções do GitHub Actions, manuais e agendadas.
- Volume real coletado por coletor e por fonte, taxa de falha e tempo médio.
- Divergências entre contratos esperados e respostas reais.
- Auditoria de segurança, incluindo o resultado da suíte SSRF.
- Problemas encontrados e pendências.
- Confirmação de cada critério de aceite, com evidências verificáveis.

**Regras de integridade:**

- Não declarar um coletor funcionando apenas porque o código foi escrito.
- Não declarar um teste aprovado sem executá-lo.
- Não substituir uma integração por mock sem identificar claramente a limitação.

---

## 17. LIMITES DA FASE

**Não começar nesta fase:**

- Enriquecimento ou avaliação de fontes e descoberta de feeds.
- Descoberta de assuntos e consultas automáticas.
- Deduplicação além da URL canônica.
- Classificação, relevância e identificação geográfica do acontecimento.
- Detecção de acontecimentos.
- Resolução de redirecionamentos do Google News.
- Download de páginas HTML ou documentos.
- Interface web, relatórios e IA generativa.

---

## 18. DEFINIÇÃO DE CONCLUSÃO

Ao concluir a Fase 2, o motor encontrará e registrará notícias reais de forma contínua, segura e rastreável.

As informações ainda serão uma coleção de publicações. A organização em categorias, duplicatas e acontecimentos começa na Fase 4, depois da descoberta de fontes da Fase 3.

A Fase 2 deve priorizar **confiabilidade da coleta**, **idempotência** e **segurança de rede**.

---

*Fim da especificação de implementação — Fase 2.*
