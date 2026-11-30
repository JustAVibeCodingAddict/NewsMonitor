# NEWS MONITOR — Especificação de Implementação — Fase 1

> **Nota do repositório (27/11/2026):** este arquivo é o texto original da especificação da Fase 1, guardado sem alterações de conteúdo para consulta. As mudanças aprovadas pelo dono do projeto (por exemplo, **não usar Supabase**) estão registradas em [`decisions.md`](decisions.md). O relatório de entrega da fase será anexado ao final deste arquivo.

**Fundação, infraestrutura e persistência**

- **Versão:** 0.1
- **Data:** 26/11/2026
- **Projeto:** News Monitor
- **Fase:** 1 de 8
- **Status:** Pronto para implementação
- **Orçamento-alvo:** R$ 0/mês

---

## 1. OBJETIVO DA FASE

Construir a infraestrutura técnica inicial do **News Monitor**, garantindo que a aplicação consiga:

- Executar corretamente em ambiente local.
- Ser compilada e validada automaticamente pelo GitHub Actions.
- Conectar-se com segurança ao Supabase.
- Registrar e consultar informações no banco.
- Criar registros de execução do motor.
- Registrar logs e erros.
- Executar verificações automatizadas de saúde.
- Preservar uma estrutura organizada para as próximas fases.

> **Nota:** A Fase 1 não deverá implementar ainda os coletores GDELT, Google News ou RSS. Essas integrações pertencem à Fase 2.

### 1.1 Resultado esperado

Ao final desta fase, deverá existir uma aplicação executável que:

- Inicia corretamente;
- Valida suas configurações;
- Conecta-se ao banco;
- Verifica as tabelas necessárias;
- Registra uma execução de teste;
- Encerra com código de saída apropriado;
- Possui testes automatizados;
- Possui integração contínua;
- Pode executar uma verificação programada na nuvem.

---

## 2. DECISÕES TÉCNICAS

### 2.1 Stack definida

| Tecnologia | Utilização |
| :--- | :--- |
| Node.js 26 LTS | Runtime |
| TypeScript | Linguagem |
| npm | Gerenciador de pacotes |
| Supabase PostgreSQL | Banco de dados |
| Supabase JS | Comunicação com banco |
| Supabase CLI | Migrações |
| Zod | Validação |
| Vitest | Testes |
| GitHub Actions | Automação |
| Git | Versionamento |

- Não utilizar versões experimentais, alpha ou nightly em componentes essenciais.
- Todas as dependências deverão ser registradas no `package-lock.json`.

### 2.2 Repositório

- **Nome sugerido:** `news-monitor`
- **Recomendação inicial:** repositório público.

**Justificativa:**

- Utilização gratuita dos executores padrão do GitHub Actions em repositórios públicos.
- Facilidade para utilizar GitHub Pages futuramente.
- Menos dependência de planos pagos de hospedagem.
- Nenhum segredo, dado privado ou credencial poderá ser armazenado no repositório.

Se houver necessidade de manter o código privado, a arquitetura deverá continuar compatível, mas o consumo gratuito de Actions e as condições de hospedagem deverão ser reavaliados.

### 2.3 Banco de dados

Criar um projeto Supabase independente para o News Monitor.

**Configuração:**

- **Plano:** Free.
- **Banco:** PostgreSQL gerenciado.
- **Região:** mais próxima e adequada entre as disponíveis.
- **Nome do projeto:** `news-monitor`.
- Sem autenticação de usuários nesta fase.
- Sem acesso direto do navegador ao banco.
- O banco deverá ser administrado exclusivamente pelo backend.

---

## 3. ESTRUTURA INICIAL DO REPOSITÓRIO

Criar a seguinte estrutura:

```text
news-monitor/
├── .github/
│   └── workflows/
│       ├── ci.yml
│       └── health-check.yml
├── docs/
│   ├── architecture.md
│   ├── implementation-phase-1.md
│   ├── operations.md
│   └── decisions.md
├── scripts/
│   ├── health-check.ts
│   └── db-smoke-test.ts
├── src/
│   ├── config/
│   │   └── env.ts
│   ├── core/
│   │   ├── errors.ts
│   │   ├── logger.ts
│   │   └── run-context.ts
│   ├── database/
│   │   ├── client.ts
│   │   └── health.ts
│   ├── repositories/
│   │   └── run.repository.ts
│   ├── services/
│   │   └── health.service.ts
│   └── index.ts
├── supabase/
│   ├── migrations/
│   └── config.toml
├── tests/
│   ├── unit/
│   │   ├── env.test.ts
│   │   └── run-context.test.ts
│   └── integration/
│       └── database.test.ts
├── .env.example
├── .gitignore
├── .nvmrc
├── .npmrc
├── package.json
├── package-lock.json
├── tsconfig.json
├── vitest.config.ts
└── README.md
```

**Regras:**

- Não criar arquivos sem responsabilidade definida.
- Não concentrar toda a lógica no `index.ts`.
- Não misturar configuração, conexão, regras de negócio e persistência.
- Não antecipar módulos de coleta ainda não implementados.
- Manter documentação atualizada conforme o código evoluir.

---

## 4. CONFIGURAÇÃO DO PROJETO

### 4.1 `package.json`

Criar os scripts de execução:

```json
{
  "name": "news-monitor",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=26 <27"
  },
  "scripts": {
    "dev": "tsx src/index.ts",
    "health": "tsx scripts/health-check.ts",
    "db:smoke": "tsx scripts/db-smoke-test.ts",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "build": "tsc",
    "ci": "npm run typecheck && npm run test && npm run build"
  }
}
```

Instalar as dependências necessárias:

- **Dependências de execução:**
  - `@supabase/supabase-js`
  - `zod`
  - `dotenv`
- **Dependências de desenvolvimento:**
  - `typescript`
  - `tsx`
  - `vitest`
  - `@types/node`
  - `supabase`

> Não instalar bibliotecas adicionais sem justificativa documentada.

### 4.2 TypeScript

Configurar:

- `strict: true`
- `noUncheckedIndexedAccess: true`
- `forceConsistentCasingInFileNames: true`
- `esModuleInterop: true`
- `skipLibCheck: true`
- `module: "NodeNext"`
- `moduleResolution: "NodeNext"`
- `target` compatível com Node.js 26.

**Regras de tipagem:**

- O código deverá evitar `any`.
- Quando uma tipagem externa exigir exceções, documentar a razão.

### 4.3 Versão do Node

Criar `.nvmrc` com:

```text
26
```

- A CI deverá utilizar Node 26.
- A versão efetivamente utilizada nos testes deverá ser registrada nos logs.

### 4.4 Configuração de ambiente

Criar `.env.example`:

```env
NODE_ENV=development
LOG_LEVEL=info
SUPABASE_URL=
SUPABASE_SECRET_KEY=
```

**Regras:**

- `.env` nunca poderá ser versionado.
- `.env.example` deverá conter somente nomes de variáveis e valores vazios ou demonstrativos.
- Credenciais não poderão aparecer nos logs.
- Variáveis obrigatórias deverão ser validadas na inicialização.
- A aplicação deverá interromper a inicialização se uma credencial obrigatória estiver ausente ou inválida.
- Preferir a chave secreta atual do Supabase (`sb_secret_...`) no backend. A chave antiga `service_role` está em processo de descontinuação, previsto para o início de 2027.
- A chave secreta terá privilégios elevados e nunca poderá ser incluída no frontend.

---

## 5. BANCO DE DADOS — PRIMEIRA MIGRAÇÃO

### 5.1 Objetivo

Criar somente as tabelas necessárias para sustentar a infraestrutura e as próximas fases.

**Tabelas iniciais:**

- `system_runs`
- `sources`
- `system_settings`

> Não criar antecipadamente todas as tabelas de notícias e acontecimentos nesta etapa. Elas serão implementadas nas fases em que seus modelos e regras estiverem definidos.

### 5.2 Tabela `system_runs`

Responsável por registrar cada execução do sistema.

| Campo | Tipo | Regra |
| :--- | :--- | :--- |
| `id` | `UUID` | Primary key |
| `workflow_name` | `TEXT` | Obrigatório |
| `trigger_type` | `TEXT` | `manual`, `scheduled` ou `api` |
| `status` | `TEXT` | Estado da execução |
| `started_at` | `TIMESTAMPTZ` | Obrigatório |
| `finished_at` | `TIMESTAMPTZ` | Opcional |
| `duration_ms` | `BIGINT` | Opcional |
| `summary` | `JSONB` | Resumo da execução |
| `error_summary` | `TEXT` | Opcional |
| `created_at` | `TIMESTAMPTZ` | Default `now()` |

**Estados permitidos:**

- `pending`
- `running`
- `succeeded`
- `partial`
- `failed`

**Regras de transição:**

- O sistema deverá validar as transições de estado.
- Não permitir que uma execução já encerrada retorne automaticamente para `running`.

### 5.3 Tabela `sources`

Responsável pelo cadastro inicial de fontes monitoráveis.

| Campo | Tipo | Regra |
| :--- | :--- | :--- |
| `id` | `UUID` | Primary key |
| `name` | `TEXT` | Obrigatório |
| `domain` | `TEXT` | Obrigatório |
| `base_url` | `TEXT` | Obrigatório |
| `feed_url` | `TEXT` | Opcional |
| `source_type` | `TEXT` | Tipo de fonte |
| `source_status` | `TEXT` | Estado |
| `assessment_status` | `TEXT` | Avaliação |
| `country` | `TEXT` | Opcional |
| `language` | `TEXT` | Opcional |
| `is_primary_source` | `BOOLEAN` | Default `false` |
| `enabled` | `BOOLEAN` | Default `true` |
| `consecutive_failures` | `INTEGER` | Default zero |
| `last_checked_at` | `TIMESTAMPTZ` | Opcional |
| `last_successful_fetch_at` | `TIMESTAMPTZ` | Opcional |
| `metadata` | `JSONB` | Default objeto vazio (`{}`) |
| `created_at` | `TIMESTAMPTZ` | Default `now()` |
| `updated_at` | `TIMESTAMPTZ` | Default `now()` |

**Tipos permitidos (`source_type`):**

- `official`
- `publisher`
- `news_agency`
- `aggregator`
- `community`
- `other`

**Estados da fonte (`source_status`):**

- `candidate`
- `monitored`
- `restricted`
- `blocked`

**Estados de avaliação (`assessment_status`):**

- `pending`
- `assessed`
- `rejected`

> Criar índice único para o domínio normalizado, evitando duplicação de fontes com diferenças apenas de maiúsculas e minúsculas.

### 5.4 Tabela `system_settings`

Responsável por guardar configurações não secretas.

| Campo | Tipo |
| :--- | :--- |
| `key` | `TEXT` (Primary key) |
| `value` | `JSONB` |
| `description` | `TEXT` |
| `updated_at` | `TIMESTAMPTZ` |

> Não guardar API keys, senhas, tokens ou credenciais nesta tabela.

### 5.5 Regras SQL

A primeira migração deverá:

- Criar as três tabelas.
- Criar os índices necessários.
- Criar as constraints.
- Definir os valores padrão.
- Ativar Row Level Security (RLS).
- Não criar políticas de acesso público.
- Configurar atualização de `updated_at` quando necessário.

**Governança de esquema:**

- O acesso ao banco nesta fase será feito exclusivamente por backend autorizado.
- A migração deverá ser versionada em `supabase/migrations/`.
- Toda alteração futura no esquema deverá possuir uma migração própria.
- Não realizar alterações manuais no banco remoto sem posteriormente registrar a mudança em uma migração.

---

## 6. CLIENTE DE BANCO DE DADOS

### 6.1 Arquivo

`src/database/client.ts`

**Responsabilidades:**

- Ler as variáveis de ambiente.
- Criar o cliente Supabase.
- Desativar persistência de sessão.
- Não permitir uso no navegador.
- Exportar uma instância controlada do cliente.

**Configuração de autenticação:**

- `autoRefreshToken: false`
- `persistSession: false`
- `detectSessionInUrl: false`

### 6.2 Tratamento de falhas

A conexão deverá tratar:

- URL inválida.
- Chave ausente.
- Falha de DNS.
- Timeout.
- Falha de autenticação.
- Banco indisponível.
- Tabela inexistente.
- Falha de permissão.

**Segurança nos erros:**

- Não expor detalhes sensíveis das requisições em mensagens públicas.
- Os erros técnicos completos deverão ser registrados nos logs internos, com qualquer credencial ou dado sensível removido.

---

## 7. CONTEXTO DE EXECUÇÃO

### 7.1 `RunContext`

Criar `src/core/run-context.ts`.

Cada execução deverá possuir:

- UUID.
- Nome da rotina.
- Origem da execução.
- Data de início.
- Estado atual.
- Métricas.
- Erros encontrados.

A execução deverá ser criada no banco no começo do processo. Ao terminar, atualizar:

- Estado final.
- Horário final.
- Duração.
- Resumo.
- Erro resumido, quando aplicável.

### 7.2 Idempotência

- O sistema deverá evitar criar duas execuções para o mesmo identificador de execução externa quando isso for explicitamente fornecido.
- Não utilizar apenas horário de início como identificador.

### 7.3 Encerramento

A aplicação deverá:

- Registrar sucesso quando todas as verificações forem concluídas.
- Registrar falha quando uma etapa essencial falhar.
- Registrar encerramento parcial quando houver etapas opcionais com falhas.
- Encerrar com código `0` em sucesso.
- Encerrar com código diferente de `0` em falhas críticas.
- Erros não deverão ser engolidos silenciosamente.

---

## 8. LOGS E OBSERVABILIDADE

Criar `src/core/logger.ts`.

**Níveis:**

- `debug`
- `info`
- `warn`
- `error`

**Formato preferencial:** JSON estruturado.

```json
{
  "timestamp": "2026-11-26T10:00:00.000Z",
  "level": "info",
  "module": "database.health",
  "message": "Database connection verified",
  "run_id": "UUID"
}
```

**Regras de logging:**

- O logger deverá permitir configurar o nível por variável de ambiente.
- Não registrar:
  - Senhas.
  - Tokens.
  - Chaves de API.
  - Headers de autenticação.
  - Dados sensíveis desnecessários.
- Toda execução deverá produzir informações suficientes para diagnóstico posterior.

---

## 9. SERVIÇOS DE SAÚDE

### 9.1 Health Check

Criar um serviço para verificar:

- Aplicação inicializada.
- Configuração validada.
- Cliente Supabase criado.
- Comunicação com o banco funcionando.
- Tabelas essenciais acessíveis.
- Registro de execução funcionando.

**Formato da resposta interna esperada:**

```json
{
  "status": "healthy",
  "checks": {
    "configuration": "ok",
    "database": "ok",
    "system_runs": "ok",
    "sources": "ok",
    "system_settings": "ok"
  }
}
```

> *Nota:* O exemplo acima representa um resultado esperado, não um resultado já obtido.

### 9.2 Smoke Test

Criar um teste que:

1. Consulte o banco.
2. Crie uma execução de teste.
3. Atualize o estado para concluído.
4. Consulte novamente o registro.
5. Valide os campos obrigatórios.

**Regras:**

- O teste deverá utilizar um identificador claramente marcado como teste.
- Não criar registros de teste indistinguíveis de execuções reais.

---

## 10. GITHUB ACTIONS

Criar dois workflows em `.github/workflows/`.

### 10.1 `ci.yml`

**Gatilhos:**

- `push` para `main`.
- `pull_request` direcionados à `main`.

**Etapas:**

1. Checkout.
2. Configurar Node.js 26.
3. Instalar dependências com `npm ci`.
4. Executar TypeScript typecheck.
5. Executar testes unitários.
6. Executar build.

**Regras:**

- Encerrar com falha quando qualquer etapa não passar.
- A CI inicial não deverá exigir credenciais reais do Supabase para executar os testes unitários.

### 10.2 `health-check.yml`

**Gatilhos:**

- Manualmente pelo `workflow_dispatch`.
- Uma vez por dia por agendamento (`schedule`).
- **Horário sugerido:** `06:17 UTC`.

**Etapas:**

1. Fazer checkout.
2. Configurar Node.js 26.
3. Instalar dependências.
4. Carregar os secrets.
5. Executar `npm run health`.
6. Registrar resultado.
7. Falhar se uma verificação essencial não passar.

**Configurações obrigatórias:**

- Utilizar grupo de concorrência (`concurrency`) para impedir execuções sobrepostas.
- Permissões mínimas:
  - `contents: read`
- Secrets necessários:
  - `SUPABASE_URL`
  - `SUPABASE_SECRET_KEY`
- Nunca colocar valores reais diretamente no arquivo YAML.

### 10.3 Observações operacionais

- O agendador do GitHub não é um sistema de execução em tempo real; horários programados podem atrasar.
- A rotina diária da Fase 1 é suficiente para validar a infraestrutura. A frequência de 30 minutos será introduzida somente quando os coletores forem implementados e testados.
- O agendamento utiliza o horário UTC por padrão, salvo configuração explícita de fuso.

---

## 11. SEGURANÇA

**Requisitos obrigatórios:**

- Não versionar `.env`.
- Não expor chave secreta do Supabase.
- Não utilizar chave administrativa no frontend.
- Não publicar logs com credenciais.
- Não permitir acesso público às tabelas internas.
- Não conceder permissões excessivas aos workflows.
- Não utilizar dependências desconhecidas sem justificativa.
- Não executar arquivos de origem externa.
- Manter `package-lock.json` atualizado.
- Não armazenar senhas em `system_settings`.
- Não incluir credenciais em documentação ou screenshots.

**`.gitignore` obrigatório contemplando:**

- `.env`
- `.env.*`, exceto `.env.example`
- `node_modules`
- `dist`
- `.supabase`
- Arquivos temporários
- Arquivos de log locais

> A chave secreta deverá existir somente no ambiente local protegido e nos GitHub Secrets.

---

## 12. TESTES

### 12.1 Unitários

Testar:

- Validação de ambiente.
- Configuração ausente.
- Configuração inválida.
- Criação de `RunContext`.
- Transições de estado.
- Cálculo de duração.
- Formatação de logs.
- Tratamento de exceções.

### 12.2 Integração

Testar:

- Conexão real com Supabase.
- Consulta às tabelas.
- Criação de execução.
- Atualização de execução.
- Consulta do registro atualizado.
- Falha de autenticação.
- Tabela ausente.
- Banco indisponível.

> Testes de integração deverão ser executados separadamente dos testes unitários, pois dependem de serviços externos.

### 12.3 CI

- A CI deverá ser verde antes de permitir integração na branch principal.
- Não ignorar testes que falhem para conseguir concluir a implementação.

---

## 13. DOCUMENTAÇÃO

Criar e manter atualizados os seguintes arquivos:

- **`README.md`**: Deverá explicar:
  - Objetivo do projeto.
  - Requisitos de instalação.
  - Como instalar dependências.
  - Como configurar ambiente local.
  - Como executar testes.
  - Como iniciar a aplicação.
  - Como executar health check.
- **`docs/architecture.md`**: Descrever arquitetura inicial e responsabilidades.
- **`docs/operations.md`**: Descrever:
  - Configuração de secrets.
  - Execução manual.
  - Execução agendada.
  - Diagnóstico de falhas.
  - Recuperação de conexão.
- **`docs/decisions.md`**: Registrar decisões técnicas importantes e suas justificativas.

> Toda alteração que modifique arquitetura deverá ser registrada.

---

## 14. ORDEM DE EXECUÇÃO

A implementação deverá obedecer à seguinte sequência:

### Tarefa 1 — Preparação
- Criar repositório.
- Configurar branch principal.
- Criar estrutura de arquivos.
- Criar `.gitignore`.
- Criar documentação inicial.

### Tarefa 2 — Projeto TypeScript
- Configurar `package.json`.
- Instalar dependências.
- Configurar `tsconfig.json`.
- Configurar Vitest.
- Validar instalação limpa.

### Tarefa 3 — Supabase
- Criar projeto.
- Configurar credenciais.
- Inicializar CLI.
- Criar primeira migração.
- Aplicar migração.
- Validar estrutura remota.

### Tarefa 4 — Core
- Implementar validação de ambiente.
- Implementar cliente Supabase.
- Implementar logger.
- Implementar `RunContext`.
- Implementar repositório de execuções.

### Tarefa 5 — Health Check
- Implementar verificação de configuração.
- Implementar conexão.
- Implementar validação das tabelas.
- Implementar smoke test.
- Validar códigos de saída.

### Tarefa 6 — Testes
- Criar testes unitários.
- Criar testes de integração.
- Validar erros.
- Executar CI localmente.

### Tarefa 7 — GitHub Actions
- Criar `ci.yml`.
- Criar `health-check.yml`.
- Configurar secrets.
- Executar workflow manualmente.
- Validar execução agendada.

### Tarefa 8 — Auditoria final
- Revisar segurança.
- Revisar dependências.
- Revisar migração.
- Verificar logs.
- Validar documentação.
- Confirmar ausência de segredos no repositório.

---

## 15. CRITÉRIOS DE ACEITE

A Fase 1 somente estará concluída quando todos os critérios abaixo forem atendidos:

| ID | Critério | Obrigatório |
| :--- | :--- | :--- |
| F1-01 | Projeto instala com `npm ci` | Sim |
| F1-02 | TypeScript compila sem erros | Sim |
| F1-03 | Configuração de ambiente é validada | Sim |
| F1-04 | Supabase conecta corretamente | Sim |
| F1-05 | Migração é versionada | Sim |
| F1-06 | Três tabelas essenciais existem | Sim |
| F1-07 | RLS está habilitado | Sim |
| F1-08 | Não há acesso público indevido | Sim |
| F1-09 | Execução é registrada no banco | Sim |
| F1-10 | Estados são atualizados corretamente | Sim |
| F1-11 | Logs estruturados funcionam | Sim |
| F1-12 | Testes unitários passam | Sim |
| F1-13 | Testes de integração passam | Sim |
| F1-14 | CI passa no GitHub | Sim |
| F1-15 | Health Check executa manualmente | Sim |
| F1-16 | Health Check executa por agendamento | Sim |
| F1-17 | Nenhum segredo está versionado | Sim |
| F1-18 | Documentação está atualizada | Sim |

> Não marcar como concluído um critério que não tenha evidência de execução.

---

## 16. RELATÓRIO OBRIGATÓRIO DE ENTREGA

Ao terminar a fase, o desenvolvedor deverá fornecer um relatório contendo:

- Resumo das implementações.
- Arquivos criados.
- Arquivos alterados.
- Dependências instaladas.
- Versões efetivamente utilizadas.
- Migrações aplicadas.
- Estrutura real do banco.
- Testes executados e resultados.
- Execuções do GitHub Actions.
- Teste de conectividade com Supabase.
- Auditoria de segurança.
- Problemas encontrados.
- Pendências.
- Confirmação de cada critério de aceite.
- Evidências verificáveis dos resultados.

**Regras de integridade:**

- Não declarar uma integração funcionando apenas porque seu código foi escrito.
- Não declarar um teste aprovado sem executá-lo.
- Não substituir uma funcionalidade incompleta por um mock sem identificar claramente essa limitação.

---

## 17. LIMITES DA FASE

**Não começar nesta fase:**

- Integração com GDELT.
- Google News RSS.
- Coletores RSS.
- Descoberta de notícias.
- Descoberta de fontes.
- Classificação editorial.
- Deduplicação de artigos.
- Detecção de acontecimentos.
- Resumos com IA.
- Interface web.
- Relatórios jornalísticos.

> Esses módulos dependem da infraestrutura que será construída agora.

---

## 18. DEFINIÇÃO DE CONCLUSÃO

Ao concluir a Fase 1, teremos uma infraestrutura funcional, segura e testável.

A aplicação ainda não saberá pesquisar notícias, mas estará preparada para receber os coletores e processar informações nas próximas etapas.

A Fase 1 deve priorizar **confiabilidade**, **rastreabilidade** e **organização**. Não deve antecipar funcionalidades da Fase 2.

---

*Fim da especificação de implementação — Fase 1.*

---

# RELATÓRIO DE ENTREGA — FASE 1

*Este relatório foi anexado ao final do arquivo, como pede a seção 16. Todo o texto acima é a especificação original, sem alterações.*

- **Data:** 30/11/2026 (horário de Brasília). A auditoria final foi feita entre 28/11 e 30/11/2026.
- **Repositório:** https://github.com/JustAVibeCodingAddict/NewsMonitor
- **Versão auditada:** `main` no commit `b61cbc8` (PR #3), mais o PR #4, que traz esta auditoria e este relatório
- **Resultado:** os 18 critérios de aceite têm evidência de execução (seção 12). Sete deles (F1-04 a F1-09 e F1-13) foram **adaptados com a aprovação do dono do projeto**, porque os dados ficam no GitHub e não no Supabase (decisões D-001 e D-012).

## 1. Resumo das implementações

| PR | O que entregou |
| :--- | :--- |
| #1 | Base do projeto (Node.js 26, TypeScript, npm com versões exatas, Vitest) e a verificação automática `ci.yml` |
| #2 | Formato dos dados: três coleções (`runs`, `sources`, `settings`) como arquivos JSON na branch `data`, com esquemas, caminhos, serialização, proteção contra segredos e versão do formato |
| #3 | Núcleo (erros, logs, `RunContext`, UUID v5), configuração, `FileStore`, repositórios, verificação de saúde e teste de fumaça, `src/app.ts`, comandos npm e o workflow **Health Check** (diário e manual, em dois jobs) |
| #4 | Auditoria final, correções de documentação e este relatório |

## 2. Arquivos criados e alterados

**Criados (57 arquivos, do commit inicial até o PR #3):**

- Raiz (7): `.env.example`, `.npmrc`, `.nvmrc`, `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`.
- `.github/workflows/` (2): `ci.yml`, `health-check.yml`.
- `docs/` (5): `architecture.md`, `data-model.md`, `decisions.md`, `implementation-phase-1.md`, `operations.md`.
- `scripts/` (3): `health-check.ts`, `storage-init.ts`, `storage-smoke-test.ts`.
- `src/` (19): `app.ts`, `index.ts`, `config/env.ts`, `core/` (`errors`, `logger`, `run-context`, `run-state`, `secrets`, `uuid`), `repositories/` (`run`, `settings`, `source`), `services/` (`health.service`, `storage-smoke.service`), `storage/` (`file-store`, `initial-data`, `layout`, `records`, `serialize`).
- `tests/` (21): 14 arquivos em `tests/unit/` e 7 em `tests/integration/` (6 de testes e o auxiliar `temp-dir.ts`).

**Alterados:** `README.md` (a apresentação do commit inicial ganhou as instruções de uso). O `.gitignore` do commit inicial já cobria tudo o que a seção 11 pede e não mudou. O PR #4 altera ainda `docs/architecture.md`, `docs/decisions.md` (D-025), `docs/operations.md`, este arquivo e uma linha de `tests/unit/secrets.test.ts` (marca de valor falso, veja a seção 9).

## 3. Dependências e versões efetivamente utilizadas

| Pacote | Versão | Para que serve | Licença |
| :--- | :--- | :--- | :--- |
| `zod` | 4.6.7 | Validar configuração e registros (produção) | MIT |
| `dotenv` | 18.0.10 | Carregar o `.env` local (produção) | BSD-2-Clause |
| `typescript` | 7.0.2 | Compilar e checar tipos (desenvolvimento) | Apache-2.0 |
| `tsx` | 4.23.15 | Rodar TypeScript direto nos comandos (desenvolvimento) | MIT |
| `vitest` | 5.1.2 | Testes (desenvolvimento) | MIT |
| `@types/node` | 26.6.11 | Tipos do Node.js (desenvolvimento) | MIT |

- Lista igual à da especificação (§4.1), **sem** as dependências do Supabase (D-007). Versões exatas no `package.json` e no `package-lock.json` (D-006).
- Produção sem dependências indiretas (`npm ls --omit=dev --all` mostra só `zod` e `dotenv`). Com as de desenvolvimento, `npm ci` instala 46 pacotes.
- `npm audit`: **0 vulnerabilidades**, tanto no conjunto completo quanto só na produção. `npm ci --dry-run` confirma que o `package-lock.json` está em sincronia.
- Node.js **v26.13.1** (no computador e nos logs reais do GitHub Actions) e npm 10.9.9 (no computador).
- Ações do GitHub, fixadas pelo código do commit (D-008): `actions/checkout` v7.0.1 (`3d3c42e`), `actions/setup-node` v7.1.0 (`949feb2`), `actions/upload-artifact` v7.0.2 (`cf430e0`) e `actions/download-artifact` v8.0.2 (`9000827`).
- Ferramentas usadas só para conferir (não fazem parte do projeto): `actionlint` + `shellcheck` (workflows) e `gitleaks` v8.30.1 (segredos).

## 4. Migrações aplicadas

Nenhuma migração SQL, porque não há banco de dados (D-001). O equivalente é a **versão do formato dos dados: 1** (`SCHEMA_VERSION`, D-019). Ela foi criada junto com a branch `data` (commit `00b7dd8`, arquivo `settings/schema_version.json`) e é conferida em toda verificação de saúde. Como mudar o formato no futuro: seção 8 de [`data-model.md`](data-model.md).

## 5. Estrutura real do armazenamento

Branch `data`, no commit `32162ed`. Arquivos conferidos um a um com os esquemas do código: **todos válidos** (esquema, caminho esperado, texto no formato padrão e nenhum segredo).

```text
README.md
runs/.gitkeep
runs/2026/11/29/5bad81b0-c6f9-5d44-837e-ee7a39ac68b7.json   execução disparada por um push (validação antes do merge; o registro guarda trigger_type manual)
runs/2026/11/29/4dcf2598-404b-56c0-af0c-6007a4570211.json   execução manual (workflow_dispatch, F1-15)
runs/2026/11/29/cea9c59f-aa62-5fe9-8af1-6e8f6a908481.json   execução agendada (schedule, F1-16)
settings/schema_version.json                                 versão do formato = 1
sources/.gitkeep                                             ainda sem fontes reais (chegam na Fase 2)
```

Os commits da branch (3284922, 6606b98, 32162ed) foram feitos pelo `github-actions[bot]`, um por execução. Detalhes dos campos: [`data-model.md`](data-model.md).

## 6. Testes executados e resultados

Rodados num **clone limpo** da `main` (commit `b61cbc8`), depois de `npm ci`, e também no CI do GitHub.

| Conjunto | Resultado | Por arquivo |
| :--- | :--- | :--- |
| Unitários (`npm test`) | **364 de 364** passaram | `layout` 84, `records` 96, `secrets` 78, `run-context` 15, `app-env` 15, `run-state` 14, `logger` 11, `errors` 10, `env` 9, `initial-data` 9, `health` 7, `project-config` 6, `architecture` 5, `uuid` 5 |
| Integração (`npm run test:integration`) | **70 de 70** passaram | `file-store` 21, `workflow-save-data` 20, `repositories` 12, `routine` 7, `health.service` 5, `storage-smoke` 5 |
| `npm run typecheck` e `npm run build` | sem erros (código de saída 0) | |

Os testes de integração usam o disco e o Git de verdade, sem mocks do armazenamento (D-023). Cobrem criação, atualização e consulta de execuções, pasta de dados ausente, arquivos corrompidos, versão do formato ausente ou diferente, execução repetida e os passos de shell do job que grava os dados.

Além dos testes, foram introduzidos **bugs de propósito** no código (por exemplo, inverter um código de saída, tirar uma verificação ou enfraquecer a conferência do workflow) para provar que os testes enxergam o erro. No PR #3 foram 21: 20 foram detectados na hora e 1 sobreviveu na primeira rodada, um trecho da conferência do workflow que os testes ainda não exercitavam. Para ele foram escritos 2 testes novos, e as 4 variações seguintes do bug nesse trecho foram todas detectadas. No PR #2 foram 6, todos detectados (número do registro feito na época). Total: 27.

Demonstrações reais dos comandos (clone limpo): sem `DATA_DIR` → código 2; `LOG_LEVEL` inválido → código 2; pasta inexistente → código 1 e a pasta **não** é criada; pasta vazia → código 1 (`unhealthy`, falta a versão do formato); dados iniciais → código 0 (`healthy`, 6 verificações `ok`); `npm run storage:smoke` → `ok` nas três coleções; `npm run dev` → código 0.

## 7. Execuções do GitHub Actions

Endereço de cada uma: `https://github.com/JustAVibeCodingAddict/NewsMonitor/actions/runs/<número>`.

| Número | Workflow | Disparo | Resultado | Para que serve |
| :--- | :--- | :--- | :--- | :--- |
| 46066036542 / 46066183229 | CI | PR #1 / `main` | sucesso | F1-14 (PR #1 e merge) |
| 46122042917 / 46122088434 | CI | PR #2 / `main` | sucesso | F1-14 (PR #2 e merge) |
| 46222265540, 46222344011, 46222427240 | CI | PR #3 | sucesso | F1-14 (a última é a versão final do PR) |
| **46222514489** | CI | `main` (`b61cbc8`) | sucesso | F1-01, F1-02, F1-12, F1-13, F1-14 |
| 46222251653 | Health Check | push (branch do PR #3) | sucesso | Validação real antes do merge: os dois jobs, e o registro `5bad81b0…` na branch `data` |
| 46222337932 | Health Check | push (branch do PR #3) | falha **de propósito** | Pasta de dados inexistente: o job de verificação ficou vermelho (código 1), o job que grava foi pulado e a branch `data` não mudou |
| 46222251658 e 46222337892 | arquivo temporário de validação | push | falha **de propósito** | Provou que o segundo job roda e recebe a saída do primeiro mesmo quando o primeiro falha (é o que guarda o registro de uma verificação que falhou). O arquivo já foi removido |
| **46222567219** | Health Check | `workflow_dispatch` (`main`) | sucesso | **F1-15**, registro `4dcf2598…` |
| **46278919204** | Health Check | `schedule` (`main`) | sucesso | **F1-16**, registro `cea9c59f…` |

A execução agendada começou às 15:31 UTC de 29/11, cerca de **9 horas e 14 minutos depois** do horário marcado (06:17 UTC). A especificação (§10.3) já avisa que o agendador do GitHub pode atrasar. Veja a seção 11.

## 8. Teste de conectividade com Supabase

**Não se aplica**: o Supabase não é usado (D-001, aprovado pelo dono). O equivalente é o **teste de fumaça do armazenamento** (`npm run storage:smoke` e as verificações `runs`, `sources` e `settings` do Health Check): em cada coleção grava um registro de teste, lê de volta, compara e apaga. Passou no computador, no CI e nas três execuções reais do Health Check que gravaram dados.

## 9. Auditoria de segurança

| Requisito (seção 11) | Resultado | Evidência |
| :--- | :--- | :--- |
| Não versionar `.env` | Atende | `.gitignore` cobre `.env` e `.env.*` (menos `.env.example`), `node_modules`, `dist`, `.supabase`, temporários e logs. Em todas as branches do repositório, o único arquivo desse tipo versionado é o `.env.example` (só nomes e valores de exemplo, conferido por teste) |
| Não expor chave do Supabase / não usar chave administrativa no frontend | Não se aplica | Sem Supabase e sem frontend. A Fase 1 **não usa nenhum Secret** |
| Não publicar logs com credenciais | Atende | `redactSecrets` e filtro por nome de chave (D-017 e D-021). Os 6 arquivos de log reais de 3 execuções foram varridos com o `gitleaks`: **0 achados** |
| Não permitir acesso público indevido aos dados | Atende (adaptado) | Os dados são públicos de propósito, porque o repositório é público (D-001). Só entram dados públicos por natureza. Antes de gravar, o código recusa o que parece segredo. Branch `data`: `gitleaks` com 0 achados e validação de todos os registros |
| Não conceder permissões excessivas aos workflows | Atende | `contents: read` no workflow inteiro; `contents: write` só no job `save-data`, que não instala nem roda código do projeto e só aplica alterações aprovadas pela conferência (D-020). A conferência é testada com Git de verdade: recusa workflow, arquivo oculto, link simbólico, binário, renomeação, mudança de permissão, arquivo fora de `runs/`, `sources/` e `settings/`, e arquivo acima de 5 MB |
| Sem injeção de comandos nos workflows | Atende | Nenhuma expressão `${{ }}` dentro de blocos `run:`; as expressões só aparecem em `with:`, `if:`, `outputs` e na configuração de concorrência |
| Não executar arquivos de origem externa | Atende | O projeto não baixa nem executa nada de fora. Ações fixadas pelo código do commit (D-008) |
| Não usar dependências desconhecidas sem justificativa | Atende | Só as da especificação (D-007); produção com 2 pacotes e nenhuma dependência indireta; `npm audit` com 0 vulnerabilidades; licenças permissivas |
| Manter o `package-lock.json` atualizado | Atende | `npm ci` funciona em clone limpo e `npm ci --dry-run` confirma a sincronia |
| Não armazenar senhas nas configurações | Atende | Os registros de configuração passam pela mesma varredura de segredos (`findSecretLikeValues`), com testes |
| Não incluir credenciais em documentação ou imagens | Atende | `gitleaks` na árvore atual: só o valor falso descrito abaixo |
| Proteção da `main` | Atende | Verificada de novo pela API do GitHub em 30/11/2026: `{"admins":true,"checks":["CI"],"delete":false,"force":false,"pr":0,"strict":false}` (exige pull request e o CI verde, vale também para administradores, sem force push e sem apagar; `pr: 0` quer dizer que nenhuma aprovação de outra pessoa é exigida, e `strict: false` dispensa atualizar a branch do PR com a `main` antes de juntar) |

**Varredura de segredos em todo o histórico** (`gitleaks` v8.30.1, 13 commits em todas as branches): 2 achados, ambos **falsos positivos**: a mesma linha de `tests/unit/secrets.test.ts` (linha 8), que monta em tempo de execução um valor **falso** para provar que o detector de segredos funciona. Nos commits `5f3ae69` (branch do PR #2) e `dfbc598` (merge do PR #2). Nenhum segredo real. Neste PR a linha ganhou a marca `gitleaks:allow`, para a árvore atual não ser sinalizada de novo; os commits antigos continuam sendo apontados por quem rodar a ferramenta sobre o histórico.

**Configurações de segurança do repositório (somente leitura pela API):** a verificação de segredos do GitHub (*Secret scanning*), a *Push protection* e o *Dependabot security updates* estão **desligados**. É recomendação, não requisito (seção 11).

## 10. Problemas encontrados

Todos corrigidos durante a fase, com teste:

1. Datas impossíveis como `31/02` eram aceitas pelo JavaScript (viravam março). O caminho das execuções agora confere a data exata.
2. Domínios de 251 a 253 caracteres gerariam nome de arquivo maior que o limite do sistema (255). Limite de 250 caracteres.
3. Um trecho da detecção de segredos podia ficar lento com texto malicioso. Limites nos tamanhos e teste de tempo.
4. Valor padrão compartilhado entre registros (`metadata`). Passou a ser criado novo a cada vez.
5. `RunContext.start()` aceitava ser chamado duas vezes. Agora só vale a partir de `pending`.
6. Na gravação de arquivos, uma falha na limpeza do arquivo temporário podia esconder o erro verdadeiro, e o erro de "arquivo já existe" era explicado de forma errada. Agora a limpeza nunca esconde o erro de verdade, e "registro duplicado" e "arquivo no lugar de uma pasta" têm mensagens separadas.
7. Se `DATA_DIR` não existisse, a gravação criava a pasta em silêncio e gravava no lugar errado. Agora a pasta de dados nunca é criada por uma rotina, e a verificação falha com mensagem clara.
8. A regra de camadas tinha uma exceção (o núcleo importava do armazenamento). Foi corrigida e passou a ter teste automático.

Limitações do ambiente de trabalho, já contornadas: o `gh pr create` e a exclusão de branches são bloqueados (PRs criados pela API; as branches `fase-1/*` já juntadas continuam existindo, veja a seção 11).

## 11. Pendências, riscos e recomendações

**Nada bloqueia a Fase 1.** Itens para você decidir ou saber:

1. **Recomendado, 1 minuto, sem custo:** ligar a *Secret scanning* e a *Push protection* em *Settings → Code security* do repositório (e, se quiser avisos de pacotes vulneráveis, o *Dependabot alerts*). Padrão sugerido: ligar. Hoje todos estão desligados.
2. **Atraso do agendamento (risco para a Fase 2).** O primeiro agendamento (29/11) atrasou cerca de 9 horas. Em 30/11, até as 06:57 UTC (a execução do dia estava marcada para 06:17 UTC), o GitHub ainda não tinha iniciado a execução. É pouca amostra, e a Fase 1 só precisa de uma execução por dia. Mas a especificação prevê a coleta a cada 30 minutos nas próximas fases, e um atraso assim seria um problema. Como medir: o campo `started_at` de cada registro mostra a hora real; os próximos dias já dão uma ideia. Proponho decidir isso no começo da Fase 2 (D-025).
3. **Limpeza opcional (só visual):** (a) a lista de workflows mostra uma entrada "TEMPORARIO validar saida de job com falha", porque houve 2 execuções dela. O arquivo já foi removido do código; a entrada some se as 2 execuções forem apagadas na aba *Actions*. (b) As branches `fase-1/base-do-projeto`, `fase-1/formato-dos-dados` e `fase-1/aplicacao-e-health-check` (e, depois deste PR, `fase-1/auditoria-e-relatorio`) já foram juntadas e podem ser apagadas na página de branches (ou ligue *Automatically delete head branches* nas configurações).
4. **O estado `failed` gravado em dados reais do GitHub** não foi exercitado de ponta a ponta (a falha forçada de propósito não grava, porque a pasta de dados não existia). Esse caminho foi testado com disco e Git reais (testes `routine` e `workflow-save-data`) e a saída do job com falha foi provada no GitHub.
5. **Revisão independente por outro agente:** tentei duas vezes e o limite de uso da conta interrompeu as duas. **Não foi feita.** A garantia da fase ficou nos 434 testes, nos 27 bugs de propósito, nas execuções reais e nesta auditoria. Vale repetir na Fase 8.
6. Não construído, por não ser pedido na Fase 1: verificação dos limites do GitHub (tamanho de pastas e arquivos; D-022) e defesa contra links simbólicos dentro da pasta de dados (comentário `shortcut:` em `file-store.ts`). Em repositório público, o GitHub desativa agendamentos após 60 dias sem atividade (operations.md, seção 5).
7. **Fase 2 não foi iniciada**, como combinado: só começa depois da sua aprovação.

## 12. Confirmação de cada critério de aceite

Legenda: **Adaptado** = equivalente aprovado em D-012 por não haver Supabase.

| ID | Critério | Situação | Evidência |
| :--- | :--- | :--- | :--- |
| F1-01 | Projeto instala com `npm ci` | **Atendido** | Clone limpo da `main`: `npm ci` com código 0, 0 vulnerabilidades. CI: passo de instalação limpa verde (execução 46222514489) |
| F1-02 | TypeScript compila sem erros | **Atendido** | `npm run typecheck` e `npm run build` com código 0 no clone limpo; os dois passos verdes no CI |
| F1-03 | Configuração de ambiente é validada | **Atendido** | `env.test.ts` (9) e `routine.test.ts`; demonstração real: sem `DATA_DIR` e com `LOG_LEVEL` inválido a aplicação termina com código 2, dizendo qual variável está errada e sem mostrar o valor |
| F1-04 | Supabase conecta corretamente | **Atendido (adaptado)**: o armazenamento funciona | `npm run storage:smoke` com `ok` nas 3 coleções; verificações `runs`, `sources`, `settings` em `ok` nas execuções reais 46222251653, 46222567219 e 46278919204 |
| F1-05 | Migração é versionada | **Atendido (adaptado)**: formato dos dados versionado | `SCHEMA_VERSION = 1`; `settings/schema_version.json` na branch `data` (verificação `schema_version` em `ok`); `data-model.md`; testes `initial-data` |
| F1-06 | Três tabelas essenciais existem | **Atendido (adaptado)**: três coleções | `runs/`, `sources/` e `settings/` na branch `data`; esquemas com os campos da especificação (`records.test.ts`, 96 testes); todos os registros reais válidos |
| F1-07 | RLS está habilitado | **Atendido (adaptado)**: só quem tem permissão grava | `main` protegida (JSON da seção 9); `contents: read` no workflow e escrita só no job `save-data`; conferência com 20 testes |
| F1-08 | Não há acesso público indevido | **Atendido (adaptado)**: dados públicos por natureza, sem segredos | `gitleaks`: 0 achados na branch `data` e nos logs reais; recusa de segredos antes de gravar (`secrets.test.ts`, 78 testes) |
| F1-09 | Execução é registrada no banco | **Atendido (adaptado)**: registrada como arquivo na branch `data` | 3 arquivos reais em `runs/2026/11/29/`, criados pelo GitHub Actions (seção 5) |
| F1-10 | Estados são atualizados corretamente | **Atendido** | `run-state.test.ts` (14), `run-context.test.ts` (15), `repositories.test.ts` (12) e `routine.test.ts` (7): `pending → running → succeeded/partial/failed`, estados finais imutáveis, execução repetida recusada. Registros reais com `status: succeeded`, `started_at`, `finished_at` e `duration_ms`. Veja a ressalva sobre `failed` na seção 11 |
| F1-11 | Logs estruturados funcionam | **Atendido** | `logger.test.ts` (11); logs reais do GitHub Actions: uma linha JSON por evento com `timestamp`, `level`, `module`, `message` e, durante a execução, `run_id` (a linha de início também traz `node_version`) |
| F1-12 | Testes unitários passam | **Atendido** | 364 de 364 no clone limpo e no CI (execução 46222514489) |
| F1-13 | Testes de integração passam | **Atendido (adaptado)**: contra o disco real, mais execução real no GitHub | 70 de 70 no clone limpo e no CI; execuções reais do Health Check |
| F1-14 | CI passa no GitHub | **Atendido** | Execução 46222514489 na `main` e as execuções dos PRs (seção 7); a `main` exige o CI verde |
| F1-15 | Health Check executa manualmente | **Atendido** | Execução 46222567219 (`workflow_dispatch` em `main`): dois jobs com sucesso; registro `4dcf2598…` com `trigger_type: manual` |
| F1-16 | Health Check executa por agendamento | **Atendido** | Execução 46278919204 (evento `schedule`, 29/11 às 15:31 UTC): dois jobs com sucesso; registro `cea9c59f…` com `trigger_type: scheduled`, `status: succeeded` e as 6 verificações `ok`. Atrasou ~9h14 (seção 11, item 2) |
| F1-17 | Nenhum segredo está versionado | **Atendido** | `gitleaks` em todo o histórico: só um valor falso de teste (seção 9); nenhum `.env` versionado; nenhum Secret em uso |
| F1-18 | Documentação está atualizada | **Atendido** | `README.md`, `architecture.md`, `operations.md`, `data-model.md` e `decisions.md` (D-001 a D-025). Conferido: nenhum link quebrado, nenhum comando `npm` inexistente, e o README e o `operations.md` cobrem os itens da seção 13 |

## 13. Declaração de integridade

- Nenhum critério foi marcado sem execução. Cada evidência acima foi obtida rodando o comando ou o workflow.
- Os testes de integração usam o disco e o Git de verdade. As únicas simulações são a captura dos logs na tela e um armazenamento com defeito proposital (`CorruptingStore`), que prova que o teste de fumaça percebe diferenças (D-023).
- O que só o GitHub faz (baixar a branch `data`, passar o arquivo entre jobs, o token de escrita, o agendamento) foi validado em execuções reais, não só simulado.
- **Não verificado:** o estado `failed` gravado em dados reais; refazer uma execução pelo botão *Re-run* do GitHub (nova tentativa); o comportamento do agendamento além de uma amostra; a revisão independente por outro agente. Todos estão descritos acima.
