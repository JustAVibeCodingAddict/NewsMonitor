# Decisões técnicas

Aqui ficam registradas as decisões importantes do projeto e o motivo de cada uma. Toda mudança de arquitetura entra neste arquivo.

Quando a especificação e a realidade não combinam (por exemplo, um limite diferente do documentado), a divergência também é registrada aqui e o dono do projeto é consultado antes de seguir.

Cada decisão tem número, data, quem decidiu e o estado.

---

## D-001 — Dados guardados no GitHub, sem Supabase

- **Data:** 27/11/2026
- **Decidido por:** dono do projeto
- **Estado:** vale

**O que mudou.** A especificação técnica e a da Fase 1 usam o Supabase (PostgreSQL) como banco de dados. O dono do projeto pediu para construir sem o Supabase, guardando tudo no próprio GitHub. Se achar conveniente, ele cria o Supabase mais tarde e dá acesso ao Claude para gerenciá-lo.

**Motivo.** Simplicidade e custo zero, sem conta externa e sem chaves.

**Como fica.** O código só fala com o armazenamento por uma camada de repositórios (`src/repositories`). Hoje ela vai gravar arquivos. No futuro, uma versão para Supabase poderá ser acrescentada sem reescrever o resto. Isso já era um requisito da especificação técnica (§1.2: "substituir fontes, banco de dados e hospedagem sem reescrever o núcleo").

**Consequências.**

1. Os critérios de aceite F1-04 a F1-09 e F1-13 falam de banco de dados. Os equivalentes foram aprovados pelo dono do projeto e estão na D-012.
2. As Fases 2 a 8 têm migrações SQL, regras de acesso do banco (RLS) e funções de banco. A persistência de cada fase será adaptada e apresentada no plano daquela fase.
3. Os Secrets `SUPABASE_URL` e `SUPABASE_SECRET_KEY` deixam de existir. A Fase 1 não precisa de nenhum Secret.

**Limites de usar o GitHub como armazenamento** (documentação "repository limits" do GitHub, consultada em 27/11/2026):

- repositório com até 10 GB (recomendado);
- cada arquivo idealmente abaixo de 1 MB (bloqueio em 100 MB);
- no máximo 3.000 itens por pasta (recomendado);
- no máximo cerca de 6 envios (pushes) por minuto no repositório (recomendado);
- não há consultas rápidas nem transações como num banco;
- o repositório é público, então todos os dados guardados nele também são públicos.

---

## D-002 — Commit inicial direto na `main` (exceção única)

- **Data:** 27/11/2026
- **Decidido por:** dono do projeto
- **Estado:** vale (já usada)

O repositório estava vazio, e uma branch só existe depois do primeiro commit. O dono do projeto autorizou criar o documento inicial direto na `main`. Foi feito um único commit (`4b04a26`) com `README.md` e `.gitignore`. Daqui em diante, tudo entra por branch e pull request.

## D-003 — Verificação automática (`ci.yml`) já no PR 1

- **Data:** 27/11/2026
- **Decidido por:** Claude
- **Estado:** vale

A especificação lista o `ci.yml` na Tarefa 7, mas também exige CI verde antes de integrar à `main` (§12.3). Para valer desde o primeiro PR, o `ci.yml` entra no PR 1. O `health-check.yml` continua na Tarefa 7.

## D-004 — Quem junta os PRs

- **Data:** 27/11/2026
- **Decidido por:** Claude (o dono do projeto pode mudar quando quiser)
- **Estado:** vale

Depois que a verificação automática fica verde, o Claude junta o PR à `main` (modo "squash": um commit por PR) e avisa o dono do projeto. Nunca há push direto na `main`, fora a exceção da D-002.

## D-005 — Nome do repositório

- **Data:** 27/11/2026
- **Decidido por:** dono do projeto (o repositório já estava criado)
- **Estado:** vale

A especificação sugere `news-monitor`, e o repositório se chama `NewsMonitor`. O nome do pacote continua `news-monitor`. O endereço base do site (GitHub Pages) será definido na Fase 7, levando em conta o nome real do repositório.

## D-006 — Versões

- **Data:** 27/11/2026
- **Decidido por:** Claude
- **Estado:** vale

- Node.js 26 (`.nvmrc` = `26`; `engines` = `>=26 <27`; `engine-strict` ligado). Em 27/11/2026, o Node 26 é a versão LTS ativa.
- Versões estáveis mais recentes no npm em 27/11/2026, gravadas **exatas** (`save-exact`) em `package.json` e `package-lock.json`: TypeScript 7.0.2, Vitest 5.1.2, tsx 4.23.15, Zod 4.6.7, dotenv 18.0.10 e @types/node 26.6.11.
- Nada de versões alpha, beta, rc ou nightly.

## D-007 — Dependências da Tarefa 2 sem as do Supabase

- **Data:** 27/11/2026
- **Decidido por:** Claude, em consequência da D-001
- **Estado:** vale

A lista da especificação (§4.1) foi seguida, sem `@supabase/supabase-js` e sem `supabase` (a ferramenta de linha de comando). `zod` e `dotenv` já são instalados na Tarefa 2, como a especificação pede, e passam a ser usados nos PRs seguintes.

## D-008 — Ações do GitHub fixadas pelo código do commit (SHA)

- **Data:** 27/11/2026
- **Decidido por:** Claude
- **Estado:** vale

As ações oficiais (`actions/checkout`, `actions/setup-node`) são referenciadas pelo SHA completo do commit, com a versão em comentário. Assim, uma etiqueta movida no GitHub não altera o que roda no nosso workflow. Para atualizar, troca-se o SHA de forma consciente.

## D-009 — Permissões mínimas e sem credenciais gravadas no workflow

- **Data:** 27/11/2026
- **Decidido por:** Claude
- **Estado:** vale

Os workflows usam `permissions: contents: read` e `persist-credentials: false` no checkout. Uma permissão maior só entra onde for realmente necessária e fica registrada aqui.

## D-010 — Teste de configuração base

- **Data:** 27/11/2026
- **Decidido por:** Claude
- **Estado:** vale

`tests/unit/project-config.test.ts` garante que o Node usado é o 26, que `.nvmrc` e `engines` combinam, que o `.gitignore` bloqueia o `.env` e que o `.env.example` só tem nomes e valores de exemplo.

A versão do Node é registrada nos logs de duas formas: o passo "Mostrar as versões em uso" do CI e o teste, que imprime a versão (visível com `npx vitest run --reporter=verbose`), como a especificação pede (§4.3).

## D-011 — O CI cancela execuções antigas só em pull requests

- **Data:** 27/11/2026
- **Decidido por:** Claude
- **Estado:** vale

Num PR, um novo envio cancela a verificação anterior, o que economiza tempo. Na `main`, nenhuma verificação é cancelada, para que todo commit tenha o seu resultado.

## D-012 — Critérios de aceite sem banco de dados

- **Data:** 27/11/2026
- **Decidido por:** dono do projeto (aprovou a proposta do Claude)
- **Estado:** vale

Sem o Supabase, sete critérios da seção 15 da especificação da Fase 1 não podem ser cumpridos ao pé da letra. Cada um ganhou um equivalente, aprovado pelo dono do projeto. Os outros onze (F1-01, 02, 03, 10, 11, 12, 14, 15, 16, 17 e 18) continuam como estão. O F1-03 passa a validar as variáveis do novo desenho (`NODE_ENV`, `LOG_LEVEL` e `DATA_DIR`), no lugar das do Supabase.

| ID | Critério original | Critério aprovado | Evidência |
| :--- | :--- | :--- | :--- |
| F1-04 | Supabase conecta corretamente | O armazenamento funciona: grava, lê e apaga um registro de teste | `npm run storage:smoke` e as verificações `runs`, `sources` e `settings` do Health Check, no computador e no GitHub Actions |
| F1-05 | Migração é versionada | O formato dos dados é versionado | `SCHEMA_VERSION`, `settings/schema_version.json`, [`data-model.md`](data-model.md) e `npm run storage:init` |
| F1-06 | Três tabelas essenciais existem | Três coleções existem, com os campos da especificação | Esquemas, testes e o `storage:smoke`, que usa as três |
| F1-07 | RLS está habilitado | Não se aplica, porque não há banco. Equivalente: só quem tem permissão grava nos dados | `main` protegida (D-014), permissões mínimas nos workflows e escrita isolada num job próprio (D-020) |
| F1-08 | Não há acesso público indevido | Os dados são públicos por natureza e nenhum segredo vai para eles | Proteção contra segredos (D-017), testes e varredura do histórico |
| F1-09 | Execução é registrada no banco | Execução é registrada como arquivo na branch `data` | Arquivo criado por uma execução real no GitHub Actions |
| F1-13 | Testes de integração passam | Testes de integração contra o sistema de arquivos real, mais uma execução real no GitHub Actions | `npm run test:integration`, o CI e uma execução real do Health Check no GitHub Actions |

## D-013 — Os dados ficam na branch `data` (única exceção à regra "tudo por pull request")

- **Data:** 27/11/2026 (aprovada); branch criada em 28/11/2026
- **Decidido por:** dono do projeto
- **Estado:** vale

Os dados ficam numa branch separada chamada `data`, sem nenhum código. A `main` guarda só código e documentação.

**A exceção.** A regra de trabalho diz "nenhum push direto na ramificação principal". Ela continua valendo para a `main`. A `data` não é a ramificação principal e recebe dados gerados automaticamente, uma gravação por execução. Exigir um pull request para cada execução diária seria inviável. Por isso os workflows gravam direto na `data`. É a **única** exceção.

**Como a gravação é protegida.** O workflow usa um job só para gravar, com permissão de escrita e sem rodar o código do projeto. O job que roda o código só tem permissão de leitura. Os detalhes estão na D-020.

**Sugestão opcional** (o dono do projeto decide): em *Settings → Rules*, bloquear a exclusão e o force push na `data`, deixando os envios normais liberados para os workflows.

## D-014 — Proteção da `main`

- **Data:** 27/11/2026
- **Decidido por:** dono do projeto (configurou no GitHub); verificado pelo Claude pela API do GitHub
- **Estado:** vale

Configuração ativa na `main`:

- pull request obrigatório, com 0 aprovações exigidas (o dono do projeto é a única pessoa);
- verificação `CI` obrigatória e verde antes de juntar;
- "Do not allow bypassing the above settings": vale também para administradores;
- force push e exclusão da branch bloqueados.

Para mudar ou desfazer: *Settings → Branches*, editar a regra da `main`. Sem aprovações obrigatórias, o dono do projeto pode juntar o próprio PR. O Claude só junta depois que o CI fica verde (D-004).

## D-015 — Formato dos arquivos de dados

- **Data:** 28/11/2026
- **Decidido por:** Claude
- **Estado:** vale

- Um arquivo JSON por registro. O nome do arquivo é a chave do registro, por isso não existem duas chaves iguais.
- JSON com recuo de 2 espaços e quebra de linha no final; datas em UTC terminadas em `Z`; campos na ordem das tabelas. O mesmo registro gera sempre o mesmo texto, e o histórico do Git mostra só o que mudou.
- Pastas: `runs/AAAA/MM/DD/`, `sources/<2 caracteres do SHA-256 do domínio>/` e `settings/`. Cada pasta fica bem abaixo dos 3.000 itens que o GitHub recomenda.
- Os registros guardados são estritos: campo desconhecido ou faltando é erro.

**Alternativas descartadas.** Um arquivo só por coleção (uma linha JSON por registro): duas gravações ao mesmo tempo conflitariam e o arquivo cresceria sem limite. Um arquivo SQLite no repositório: é binário, não mostra diferenças no GitHub e também conflita.

O formato completo está em [`data-model.md`](data-model.md).

## D-016 — Identificação das execuções

- **Data:** 28/11/2026
- **Decidido por:** Claude
- **Estado:** vale

Num banco de dados, a chave única impede registrar duas vezes a mesma execução. Sem banco, a solução é esta:

- Foi acrescentado o campo `external_run_id` em `runs`. **Ele não existe na tabela `system_runs` da especificação.** Guarda o identificador da execução de fora, por exemplo `github-actions:<run_id>:<tentativa>:<rotina>` (veja a D-024).
- Quando ele é informado, o `id` é um UUID versão 5 calculado a partir dele, com um identificador fixo do projeto (`RUN_ID_NAMESPACE`, em `src/core/uuid.ts`, que nunca deve mudar, senão todos os `id` mudariam). A mesma execução externa sempre gera o mesmo `id`, portanto o mesmo arquivo, e o sistema percebe a repetição ao ver que o arquivo já existe.
- Sem `external_run_id`, o `id` é um UUID aleatório.
- O estado de uma execução só avança pelas transições permitidas. Ao gravar, o sistema lê o arquivo que já existe e confere a transição. Execução terminada não muda mais.

## D-017 — Proteção contra segredos nos dados

- **Data:** 28/11/2026
- **Decidido por:** Claude
- **Estado:** vale

Como o repositório é público, um segredo gravado nos dados ficaria exposto para sempre (o histórico do Git guarda tudo). O código em `src/core/secrets.ts` barra o problema antes de gravar:

- reconhece formatos conhecidos de credenciais (Supabase, GitHub, AWS, Google, Slack, `sk-`, JWT, chave privada, `Bearer` e endereços com usuário e senha);
- desconfia de qualquer texto dentro de um campo cujo nome sugere uma credencial (`senha`, `token`, `api_key`...);
- recusa estruturas fundas demais para verificar (mais de 32 níveis);
- nunca repete o valor encontrado: a mensagem diz só o caminho e o motivo;
- usa expressões com limites de tamanho, para continuar rápido mesmo com textos enormes.

**Limite conhecido.** Nenhuma detecção é perfeita. Só texto é verificado (um número dentro de um campo com nome de credencial passa), e um segredo num formato desconhecido também passa. É uma segunda barreira: a regra principal continua sendo nunca colocar segredo nos dados. A mesma proteção vale para os logs e para as mensagens de erro: `redactSecrets` troca o trecho suspeito por `[REDACTED]` (D-021).

Os testes montam os segredos falsos na hora, em pedaços, para que nenhum texto parecido com uma credencial real entre no repositório.

## D-018 — Regras das fontes

- **Data:** 28/11/2026
- **Decidido por:** Claude
- **Estado:** vale

- Toda fonte nova começa como candidata (`candidate`), com avaliação pendente (`pending`), `is_primary_source` falso, `enabled` verdadeiro e zero falhas, como a especificação manda ("nada é tratado como confiável só por ter sido encontrado").
- O domínio é a chave da fonte. Ele é normalizado: minúsculas, sem espaços nem ponto final, e acentos em punycode. O `www.` não é removido, porque pode ser outro site.
- Não são aceitos domínios com `http://`, caminho, porta, usuário ou endereço IP, nem nomes de rede interna (`localhost`, `.local`, `.internal`, `.lan`...), porque o sistema nunca deve tentar acessar a rede interna. O limite é de 250 caracteres, para o nome do arquivo caber nos 255 que os sistemas de arquivos aceitam.
- URLs: só `http` e `https`, até 2.048 caracteres, sem usuário e senha e sem parâmetros de credencial (`api_key`, `token`, `signature`...). Uma URL assim iria para o repositório público.

## D-019 — Versão do formato dos dados

- **Data:** 28/11/2026
- **Decidido por:** Claude
- **Estado:** vale

É o equivalente das "migrações" do banco de dados. A versão atual é 1. Ela fica no código (`SCHEMA_VERSION`) e nos dados (`settings/schema_version.json`). A verificação de saúde (`schema_version`) compara as duas e falha se forem diferentes. O procedimento para mudar o formato está na seção 8 de [`data-model.md`](data-model.md). O conteúdo inicial da branch `data` é criado por `npm run storage:init`.

## D-020 — Health Check em dois jobs (escrita isolada)

- **Data:** 28/11/2026
- **Decidido por:** Claude, dentro da exceção aprovada na D-013
- **Estado:** vale

A especificação manda o `health-check.yml` usar só `contents: read`. Sem banco de dados, guardar o registro da execução exige escrever na branch `data`. Para deixar a escrita o mais isolada possível, o workflow tem dois jobs:

1. **`health`** (só leitura): baixa o código e a branch `data`, instala as dependências, roda `npm run health` e transforma o que mudou nos dados num arquivo de alterações (`git diff`), enviado como artefato (guardado por 1 dia). Se a verificação falhar, o job só falha no último passo, depois de guardar o resultado, para que a falha também fique registrada.
2. **`save-data`** (`contents: write`): não instala nem roda código do projeto. Confere o arquivo de alterações e o aplica na branch `data`, num commit do `github-actions[bot]`.

A conferência aceita só arquivos `.json` comuns dentro de `runs/`, `sources/` e `settings/`, com nomes simples (nada começa com ponto), e recusa binários, links simbólicos, renomeações, cópias, mudanças de permissão e arquivos acima de 5 MB. Assim, mesmo que o código ou uma dependência do job `health` fosse comprometido, o arquivo de alterações não conseguiria colocar um workflow nem outro arquivo estranho na branch `data`.

Se o envio for recusado porque outro chegou antes, o job recomeça a partir da versão mais recente da branch, até 5 vezes, com espera crescente (5, 10, 15 e 20 segundos). O grupo de concorrência `health-check`, sem cancelar execuções em andamento, impede duas execuções ao mesmo tempo.

**Desvio da especificação.** "Permissões mínimas: `contents: read`" vale para o workflow e para o job que roda código. O job `save-data` tem `contents: write`. É consequência direta de guardar os dados no GitHub (D-001 e D-013), aprovada pelo dono do projeto.

**Alternativas descartadas.** Um job só, com permissão de escrita (o código do projeto e todas as dependências rodariam com permissão de gravar). Gravar pela API de conteúdos do GitHub (um arquivo por chamada e mais difícil de conferir). Abrir um pull request a cada execução (inviável).

**Limites conhecidos.** O GitHub recomenda no máximo cerca de 6 envios por minuto por repositório. Com uma execução por dia há muita folga, mas isso deve ser revisto na Fase 2, quando os coletores rodarem a cada 30 minutos. Se o dono do projeto ativar uma regra que exija pull request na branch `data`, o job `save-data` deixa de funcionar.

**Validação.** Os passos de shell do `save-data` têm testes com Git de verdade (`tests/integration/workflow-save-data.test.ts`). O que só o GitHub faz (baixar a branch e o artefato, o token de escrita) é validado numa execução real do workflow, descrita no relatório de entrega.

## D-021 — Códigos de saída e logs

- **Data:** 28/11/2026
- **Decidido por:** Claude
- **Estado:** vale

**Códigos de saída.** `0`: sucesso (inclusive o encerramento parcial). `1`: falha crítica, ou seja, uma verificação essencial falhou ou houve um erro inesperado. `2`: configuração inválida. As rotinas não terminam com nenhum outro código.

**Logs.** Uma linha JSON por evento, com `timestamp` (UTC), `level`, `module`, `message`, `run_id` (quando existe) e os campos do evento. Os campos centrais não podem ser sobrescritos. Níveis: `debug`, `info`, `warn` e `error`, escolhidos por `LOG_LEVEL`. Avisos e erros saem pelo canal de erros; o resto, pelo canal normal. As mensagens são em português.

**Proteção.** Chaves com nome de credencial e textos com formato de credencial viram `[REDACTED]` (D-017). Nos registros de execução, que são públicos, o `error_summary` usa só o código e a mensagem dos erros do próprio sistema; um erro inesperado aparece apenas pelo nome do tipo, sem a mensagem. O texto é limitado a 2.000 caracteres. Os logs de um repositório público também são públicos, por isso passam pelos mesmos filtros.

## D-022 — Rotinas e verificações de saúde

- **Data:** 28/11/2026
- **Decidido por:** Claude
- **Estado:** vale

- **Rotinas.** `app-startup` (`npm run dev`) e `health-check` (`npm run health`) fazem a mesma verificação, com nomes diferentes no registro. As rotinas dos coletores entram nas próximas fases.
- **Verificações**, equivalentes às da especificação (§9.1): `configuration`, `storage` (no lugar de `database`), `runs` (`system_runs`), `sources`, `settings` (`system_settings`) e `schema_version` (acréscimo, D-019).
- **Teste de fumaça** (§9.2). Em cada coleção, grava um registro claramente marcado como teste, lê de volta, compara e apaga. A execução de teste tem `workflow_name` `storage-smoke-test` e `external_run_id` `smoke-test:<8 caracteres>`; a fonte, o domínio `smoke-test-<8 caracteres>.example.com`; a configuração, a chave `smoke-test.<8 caracteres>`. Os registros são apagados no fim, mesmo se o teste falhar, e a ausência deles é conferida. Por isso não ficam nos dados e não se confundem com execuções reais.
- **Encerramento parcial** (§7.3). Se só uma verificação opcional falha, o relatório fica `degraded`, a execução termina como `partial` e o código de saída é 0. Hoje nenhuma verificação é opcional: o mecanismo existe e tem testes, mas não é usado.
- **A pasta de dados nunca é criada por uma rotina.** Se `DATA_DIR` não existe, a verificação falha, para não gravar no lugar errado. Quem cria é `npm run storage:init`.
- **Não construído:** uma verificação dos limites do GitHub (tamanho de pastas e arquivos). Não faz parte dos critérios da Fase 1. Rever na Fase 2, quando houver volume real de dados.

## D-023 — Testes: rápidos e de integração, sem mocks

- **Data:** 28/11/2026
- **Decidido por:** Claude
- **Estado:** vale

- `tests/unit` (`npm test`): rápidos, sem gravar dados.
- `tests/integration` (`npm run test:integration`): gravam arquivos de verdade numa pasta temporária e usam o Git de verdade. Não usam rede nem credenciais. O CI roda os dois conjuntos. (A especificação pede só os testes unitários no CI; rodar também os de integração é possível porque, sem banco externo, eles são locais.)
- **Sem mocks do armazenamento** (regra de trabalho nº 3). As únicas simulações são a captura dos logs da tela e um armazenamento com defeito proposital (`CorruptingStore`), que prova que o teste de fumaça percebe quando o que é lido não é o que foi gravado.
- `tests/unit/architecture.test.ts` confere a regra de camadas de [`architecture.md`](architecture.md).
- **Limite:** o que só o GitHub exerce (baixar a branch `data`, o artefato entre jobs, o token de escrita) só é exercitado numa execução real do workflow, descrita no relatório de entrega.

## D-024 — Disparo e identificador da execução

- **Data:** 28/11/2026
- **Decidido por:** Claude
- **Estado:** vale

- **Tipo de disparo** (`trigger_type`), a partir de `GITHUB_EVENT_NAME`: `schedule` vira `scheduled`; `repository_dispatch` vira `api`; qualquer outro (inclusive `workflow_dispatch` e `push`) vira `manual`. Fora do GitHub, é `manual`.
- **`external_run_id`** é `github-actions:<RUN_ID>:<RUN_ATTEMPT>:<rotina>`. Só é gerado se `GITHUB_RUN_ID` (até 20 dígitos) e `GITHUB_RUN_ATTEMPT` (até 5 dígitos) forem só números; qualquer outro valor é ignorado e o campo fica vazio, para que texto estranho do ambiente nunca vá para os dados. A rotina faz parte do identificador porque todos os jobs de uma execução do GitHub compartilham o mesmo número.
- *Re-run* no GitHub cria uma nova tentativa (`RUN_ATTEMPT` maior), portanto um novo `id`. Rodar duas vezes a mesma tentativa é recusado (`DUPLICATE_RECORD`) e o registro original fica intacto.
- **Limite conhecido.** O sistema só percebe a repetição se a segunda tentativa começar no mesmo dia (UTC) da primeira ou no dia seguinte, porque o arquivo fica na pasta do dia em que a execução começou (D-015).

## D-025 — Fechamento da Fase 1

- **Data:** 30/11/2026
- **Decidido por:** Claude
- **Estado:** vale (o item 2 ainda tem uma ação pela frente, veja a D-026)

1. **Valor falso de teste e o `gitleaks`.** O `gitleaks` aponta `tests/unit/secrets.test.ts` (linha 8) como segredo, mas é um valor falso, montado em tempo de execução para provar que o detector de segredos funciona. A linha ganhou a marca `gitleaks:allow`. Os commits antigos continuam sendo apontados por quem rodar a ferramenta sobre o histórico (falsos positivos conhecidos, relatório de entrega, seção 9). O histórico não foi reescrito, porque nenhum segredo real vazou.
2. **Atraso do agendamento.** O primeiro Health Check agendado rodou cerca de 9h14 depois do horário (marcado para 06:17 UTC, rodou às 15:31 UTC). A especificação (§10.3) já avisa que o GitHub pode atrasar, e a Fase 1 só precisa de uma verificação por dia, então não é um defeito desta fase. Mas as fases de coleta pedem execuções a cada 30 minutos, e um atraso desse tamanho seria um problema. Em 30/11, às 12:37 UTC, a execução das 06:17 ainda não tinha rodado (mais de 6 horas), e só existia 1 execução agendada em 2 dias. Com poucas amostras não dá para concluir nada, então nada foi mudado. O campo `started_at` de cada registro em `runs/` mostra a hora real. Decisão: medir por alguns dias e decidir no plano da Fase 2 (aceitar o atraso, ou acionar a coleta de outro jeito).
3. **Revisão independente por outro agente: não feita.** Foram duas tentativas, e o limite de uso da conta interrompeu as duas com resultado só parcial. Não tentei de novo. A confiança na fase vem dos testes, das execuções reais no GitHub e da auditoria do relatório de entrega. Repetir a revisão na Fase 8.
4. **Proteções de segurança do repositório no GitHub.** *Secret scanning*, *Push protection* e *Dependabot* estavam desligados (conferido pela API em 30/11/2026). A especificação não exige. O dono ligou o *Secret scanning* e a *Push protection* no mesmo dia (conferido pela API). O *Dependabot security updates* segue desligado de propósito, para não gerar pull requests automáticos no meio da Fase 2.

## D-026 — Agendamento, cadência e limites (análise do repositório de referência)

- **Data:** 30/11/2026
- **Decidido por:** Claude, com aprovação do dono
- **Estado:** vale; a cadência final será confirmada com as medições da Fase 2

**Contexto.** O dono indicou o repositório público `4lwayz/portwatch-vi`, que atualiza um site a cada 3 horas pelo GitHub Actions. Li o código e o histórico (sem executar nada) e medi o agendamento.

**O que foi observado**
- Lá: 70 execuções do scout em 9 dias (21 a 30/11), exatamente 8 por dia nos dias completos, nenhuma pulada. O atraso até o commit ficou entre 40 e 142 minutos, com mediana de 66 (o número inclui o tempo do próprio scout).
- Aqui: 1 execução agendada em 2 dias, e a de 30/11 (06:17 UTC) não tinha rodado às 12:37 UTC. A causa da diferença é desconhecida. Hipóteses, nenhuma comprovada: gatilho de 3 em 3 horas contra um diário, mais atividade no repositório deles, ou acaso.
- IA lá: roda só quando algo mudou; no máximo 12 chamadas por execução; notícias escritas por IA no máximo a cada 11 horas; em caso de 429 pula o item e segue, sem insistir; a resposta é limitada e validada; sem a chave tudo continua funcionando. Não usam MapReduce.

**Decisões**
1. **Cadência.** Na implantação gradual (Tarefa 8 da Fase 2) todos os coletores rodam de hora em hora, para juntar as 48 execuções do F2-19 em cerca de 2 dias. A cadência final (30 minutos e 1 hora na especificação) só é fixada depois da medição. A expectativa é a cada 3 horas, porque com cerca de 1 hora de atraso rodar a cada 30 minutos não faz sentido. Se o atraso ou as falhas persistirem, avaliar um disparo externo (exige guardar uma chave fora do GitHub, decisão do dono).
2. **Medição.** A partir da Fase 2, o registro de cada execução agendada guarda o atraso (hora prevista contra hora real de início), e o relatório de entrega mostra a distribuição.
3. **Limite de dados.** O volume é medido nas primeiras 48 horas. Depois, propor um teto de tamanho e uma retenção simples (por exemplo, 30 dias), antecipando parte da Fase 8. Nada é apagado antes da aprovação do dono.
4. **Coleta sem IA.** A IA, se entrar, será depois e opcional, com estas regras: só sobre o que mudou; teto por execução e por período; em caso de 429, pular sem insistir e respeitar o tempo que o provedor pedir; cache por conteúdo; entrada com teto de tamanho; saída validada; trabalho por acontecimento, não por artigo; sem a chave, tudo segue funcionando. A chave do dono é gratuita e tem limite de uso. MapReduce não é necessário hoje. Só faria sentido para resumir grupos pequenos e juntar os resumos.
5. **Fontes.** Começar com 15 fontes validadas, escolhidas da lista de 70 enviada pelo dono, e ampliar depois. 9 dos 70 itens são páginas iniciais, não feeds, e alguns veículos pagos costumam proibir uso automatizado nos termos. Cada feed é validado por requisição real e tem os termos registrados em `docs/sources.md`.
6. **Para a Fase 7.** Um commit feito pelo Actions com o `GITHUB_TOKEN` não dispara outros workflows, então a publicação do site deve ser encadeada ao fluxo de coleta (como `workflow_call`). O deploy do Pages também deve ter até 3 tentativas.
7. **Não copiado do repositório de referência:** commit direto na `main`, arquivo único para todos os dados e fontes fora do escopo (redes sociais).

## D-027 — Fase 2: respostas reais diferentes do esperado e escolha das fontes

- **Data:** 01/12/2026
- **Decidido por:** Claude, com a autorização do dono ("pode continuar o projeto e tomar as decisões recomendadas", 01/12/2026, 01:14)
- **Estado:** vale; o volume real do GDELT será medido nas 48 horas da Fase 2

**Contexto.** A Tarefa 1 da Fase 2 manda conferir os formatos contra respostas reais e registrar as diferenças. Duas capturas foram feitas pelo GitHub Actions (30/11, 23:03 UTC, e 01/12, 04:06 UTC), numa branch descartável (`captura/feeds-1`, que não vai para a `main`). Detalhes por fonte estão em [`sources.md`](sources.md).

**Diferenças entre a especificação e a realidade**

1. **GDELT recusa a maior parte dos pedidos vindos do GitHub.** A documentação fala em 1 pedido a cada 5 segundos. Mesmo com 15 segundos de pausa, só 2 de 11 pedidos deram certo: 1 estourou o tempo de conexão (10 s) e 8 voltaram com **HTTP 429 de verdade**, cada um demorando 11 a 17 segundos para responder. A explicação mais provável, não comprovada, é que os robôs do GitHub saem por endereços compartilhados com outros usuários do GDELT.
2. **GDELT responde erros com HTTP 200 e texto, não JSON.** Exemplo real: `Timespan is too short.` com `content-type: text/html`. Por isso, a janela mínima de 15 minutos da especificação (§7.2) não funciona. A menor janela que funcionou foi de 120 minutos, e o coletor vai usar **no mínimo 60 minutos**.
3. **GDELT:** a data de detecção vem em blocos de 15 minutos, e alguns títulos chegam sem letras acentuadas (ex.: "operao" no lugar de "operação"). As duas coisas ficam como vieram.
4. **Folha:** os links passam por `redir.folha.com.br/...*https://www1.folha.uol.com.br/...`. O endereço real vem escrito depois do `*`, e o ajuste `folha` só recorta o texto (nenhum acesso à rede). O feed é ISO-8859-1 e as datas não têm dia da semana.
5. **UOL:** o feed é ISO-8859-1 sem declaração XML (a codificação vem só no cabeçalho HTTP). As datas usam dia da semana em português ("Seg,") e fuso `-0200`, quando os horários batem com o de Brasília (`-0300`). O ajuste `uol` troca `-0200` por `-0300`. Se a UOL corrigir o fuso, o ajuste simplesmente deixa de agir. Alguns links terminam em `.ghtm`, e ficam como vieram.
6. **Senado:** `pubDate` em ISO 8601 (`2026-11-30T21:31:05Z`), e não no formato RFC 822. **Banco Central:** Atom com BOM, e ignora o pedido condicional. **Senado** não manda validadores, então é baixado sempre.
7. **Codificação:** alguns servidores respondem em `zstd` quando o pedido aceita. O projeto vai pedir só `gzip` e `br`.

**Decisões**

1. **GDELT fica como coleta de "melhor esforço".** O coletor faz poucas consultas por execução, em rodízio, e **para de consultar o GDELT naquela execução depois de 3 recusas seguidas** (429). As consultas que faltaram vão nas próximas. Isso não afeta os outros coletores. O critério F2-04 é provado com artigos reais gravados e o relatório mostra a taxa real de recusa. Se nas 48 horas o GDELT entregar quase nada, o assunto volta para o dono.
2. **Fontes trocadas** (regra aprovada pelo dono: trocar por reserva se faltar feed válido ou se o uso automático for proibido). CNN Brasil e ONU News saem por causa do robots.txt, Al Jazeera pelos termos (proíbem robôs) e OMS porque o feed não tem notícia recente. Entram Poder360, Euronews, Banco Central e NASA. NPR também foi trocada, porque o próprio feed diz "For Personal Use Only" e os dados ficam públicos.
3. **robots.txt é respeitado.** A fonte é descartada se o robots.txt do endereço que entrega o feed bloqueia o caminho.
4. **Termos não verificados:** onde não consegui ler os termos, a fonte continua, guardando só título, link, data e nome. **O trecho só é guardado na Câmara e no Senado**, que permitem a reprodução citando a fonte (campo `excerpt_allowed` em `config/sources.json`).
5. **Google News continua** (F2-05 é obrigatório). O aviso do feed restringe o uso a "personal feed reader for personal, non-commercial use". O projeto é pessoal, mas o repositório é público. Para reduzir o risco, só são guardados título, link do Google, nome do veículo e data. Risco aceito pelo dono.
6. **GDELT pede citação.** O site da Fase 7 precisa citar o GDELT com link (anotado para a Fase 7).
7. **Fonte de cada artigo de feed** é a fonte dona do feed, e não o domínio do link. Por exemplo, o feed da UOL tem links da Folha, e esses artigos ficam como UOL. No GDELT e no Google News, a fonte vem do domínio informado pelo serviço.
8. **`www.` no domínio:** a especificação da Fase 2 (§9.2) manda o resolvedor de fontes tirar o `www.` antes de procurar a fonte. A chave guardada continua sendo o domínio normalizado da Fase 1, e as sementes já estão sem `www.`. Isso só muda como o resolvedor procura.
9. **RSS 1.0:** nenhuma das fontes usa. O suporte existe e é testado com um exemplo escrito à mão, marcado como tal.

## D-028 — Fase 2: tabelas da coleta guardadas em arquivos (formato dos dados v2)

- **Data:** 01/12/2026
- **Decidido por:** Claude. A adaptação de F2-01/F2-02 e a atualização no máximo diária foram aprovadas pelo dono no plano da Fase 2 (30/11/2026)
- **Estado:** vale

**Contexto.** A Fase 2 pede uma migração SQL com as tabelas `articles`, `collector_runs` e `collector_checkpoints` e a função `ingest_articles` (§5). Sem Supabase (D-001), tudo fica na branch `data`.

**Decisão**

1. **Formato v2** (`docs/data-model.md`, seções 2 e 12): `articles/<hh>/<url_hash>.json`, `collector-runs/AAAA/MM/DD/<id>.json` e `checkpoints/<coletor>/<escopo>.json`. A chave do artigo é o `url_hash`, então a mesma URL nunca vira dois arquivos: é o "índice único".
2. **`ingest_articles` vira `ArticleRepository.ingest`.** O comportamento é o mesmo, com uma diferença aprovada: `last_seen_at` e `seen_count` mudam **no máximo uma vez por dia**, e não a cada coleta. Sem isso, cada execução reescreveria milhares de arquivos e o histórico do Git cresceria sem necessidade.
3. **Atomicidade:** o lote só vira definitivo no commit da branch `data`, feito no fim da execução. Os checkpoints vão no mesmo commit que os artigos. Se a gravação falhar, nada é enviado, e a próxima execução recupera os documentos pela sobreposição das janelas.
4. **F2-01 adaptado:** "migração versionada e aplicada, com RLS e sem políticas públicas" vira: migração 1→2 versionada (`src/storage/migrations.ts`, `npm run storage:migrate`), testada e aplicada na branch `data`. Como o repositório é público, não existe acesso restrito para proteger. O que existe é: nenhum segredo nos dados (barrado antes de gravar), gravação só pelo job `save-data` e conferência dos caminhos antes de salvar.
5. **F2-02 adaptado:** "`ingest_articles` não executável por `anon`/`authenticated`" vira: só os workflows do próprio repositório gravam na branch `data`. A `main` é protegida, e o job que grava não roda código do projeto, só aplica as alterações já conferidas (D-020).
6. **Chaves de configuração:** `collectors.google_news` e `collectors.official_sources` (com sublinhado), porque as chaves só aceitam minúsculas (Fase 1). O GDELT ganhou três campos (D-027).
7. **Migração automática nos workflows:** o Health Check (e a coleta, quando existir) roda `npm run storage:migrate -- data-store` antes de usar os dados. Ela é idempotente e só acrescenta: nunca apaga nem sobrescreve uma configuração já existente.

## D-029 — Fase 2: rede segura

- **Data:** 01/12/2026
- **Decidido por:** Claude
- **Estado:** vale

1. **Dependências novas**, com versão exata e publicadas há pelo menos 2 semanas: `undici` 8.12.4 (permite conferir o endereço IP antes de conectar, o que o `fetch` nativo não permite) e `fast-xml-parser` 5.12.1 (leitura de RSS/Atom, usada a partir da Tarefa 5).
2. **Um único DNS por conexão.** O `safe-fetch` resolve o nome, confere **todos** os endereços (se um só for interno, recusa) e entrega à conexão exatamente o resultado conferido. Não há segunda consulta, então não há DNS rebinding.
3. **IPv4 mapeado em IPv6** (`::ffff:a.b.c.d`) é sempre recusado, como a especificação pede. Também são bloqueadas as redes de documentação, NAT64 e descarte, além das listadas na especificação.
4. **Conexão recusada ou interrompida** (sem resposta HTTP) vira `ERR_TIMEOUT`. A taxonomia da especificação não tem um código para isso, e as duas situações pedem o mesmo tratamento: tentar de novo.
5. **Compressão:** o pedido aceita só `gzip`, `deflate` e `br`. Uma resposta em outra codificação (ex.: `zstd`) vira `ERR_CONTENT_TYPE`. O limite de tamanho vale depois de descomprimir.
6. **Limitação conhecida:** a recusa de redirecionamento de https para http está no código, mas não tem teste automático, porque exigiria um servidor HTTPS com certificado nos testes. Todo o resto da suíte SSRF roda na CI.

## D-030 — Fase 2: detalhes da normalização

- **Data:** 01/12/2026
- **Decidido por:** Claude
- **Estado:** vale

1. **Data sem fuso** é lida como UTC. **Data sem hora** recebe a base `source_date_only`. A base `collector_seen` é usada quando o coletor só sabe quando viu o item (GDELT).
2. **Dia da semana** é ignorado, em inglês ou português ("Seg,"), porque a UOL usa português. Meses também são aceitos nas duas línguas.
3. **Título com mais de 500 caracteres** é cortado em limite de palavra, em vez de o artigo ser descartado. Título vazio (depois de tirar marcações) descarta o artigo.
4. **Trecho:** o coletor só entrega trecho quando a fonte permite (D-027). O `content_hash` usa o trecho guardado, então uma fonte sem trecho só registra revisão quando o título muda.
5. **`original_url`** é o link como veio (até 4.096 caracteres). A `canonical_url` (até 2.048) é a chave. Se a URL canônica passar do limite, o artigo é descartado como `invalid_url`.
6. **Idioma:** o metadado aceita códigos (`pt-BR`, `en_US`) e nomes ("Portuguese", usado pelo GDELT). A heurística só decide entre português e inglês, com pelo menos 2 palavras funcionais e margem de 2.

## D-031 — Fase 2: coletores

- **Data:** 01/12/2026
- **Decidido por:** Claude
- **Estado:** vale

1. **`rss` e `officialSources` usam o mesmo código** (`feed.collector.ts`), com a mesma leitura de RSS 2.0, Atom 1.0 e RSS 1.0. A única diferença é o filtro: fonte oficial ou não. Nenhuma fonte oficial escolhida tem API JSON, então não há adaptador JSON. Um `metadata.adapter` desconhecido é erro de configuração.
2. **Leitura segura do XML:** `<!DOCTYPE`/`<!ENTITY` são recusados antes da leitura, e o XML é validado antes de ser interpretado. Assim, um feed truncado ou malformado vira `ERR_PARSE`, e nunca dado pela metade. A codificação vem da declaração XML, depois do cabeçalho HTTP, depois UTF-8. É assim que a UOL, que não tem declaração XML, é lida certo.
3. **GDELT** (D-027): rodízio de no máximo 8 consultas por execução, as que esperam há mais tempo primeiro. A recusa 429 não é repetida na hora, e depois de 3 recusas seguidas o GDELT para naquela execução. Isso troca, só para o GDELT, a regra geral de "até 3 tentativas para 429" (§6.4), porque cada recusa do GDELT demora cerca de 12 segundos. País do veículo vem pelo nome (`config/countries.json`). Nome desconhecido vira `null` e aparece em `unknown_countries` nas métricas, para a lista ser ampliada com dados reais.
4. **Alerta de feed parado:** se o feed respondeu, mas o item mais novo tem mais de 7 dias, o domínio aparece em `stale_feeds` nas métricas.
5. **Prazo final:** escopos que não começaram antes do prazo contam como "não iniciados" e deixam o coletor `partial`. O que já começou termina normalmente.
6. **Testes com transporte simulado:** os coletores são testados com as respostas reais de `tests/fixtures`, sem rede. O teste com rede real é feito no GitHub Actions, em `--dry-run` (Tarefa 8), porque o ambiente de desenvolvimento não alcança esses sites.

## D-032 — Fase 2: workflow de coleta

- **Data:** 01/12/2026
- **Decidido por:** Claude
- **Estado:** vale; a cadência muda depois das 48 execuções de observação (D-026)

1. **`collect.yml` segue o desenho do Health Check** (D-020): o job que roda o código só lê, e o job que grava não roda código do projeto. O job que grava virou o **workflow reutilizável `save-data.yml`**, usado pelos dois, para a conferência das alterações existir num lugar só. A lista de pastas permitidas ganhou `articles`, `collector-runs` e `checkpoints`.
2. **Agendamento na implantação:** `22 * * * *` para os quatro coletores (D-026), no lugar dos dois horários da especificação (`7,37` e `22`). A especificação também pede, nesta etapa, "agendamento a cada hora por 48 horas".
3. **Sem Secrets** (D-001). Concorrência `news-monitor-pipeline` sem cancelar, `timeout-minutes: 25` e o identificador externo `GITHUB_RUN_ID` + tentativa. Isso segue a especificação.
4. **Arquivo de alterações de até 25 MB na coleta** (5 MB no Health Check). A primeira coleta pode trazer alguns milhares de artigos, e cada um tem cerca de 1 KB.
5. **Entradas manuais** (`collectors`, `dry_run`) passam só por variáveis de ambiente e nunca são coladas dentro do comando, para evitar injeção. O próprio programa valida os nomes dos coletores.

## D-033 — Fase 2: o agendador do GitHub atrasa ou não dispara, e o que as primeiras coletas reais mostraram

- **Data:** 01/12/2026
- **Registrado por:** Claude. **A escolha entre as opções abaixo é do dono** (regra: contradição entre a especificação e a realidade)
- **Estado:** aberta; vale o padrão (opção A) até o dono escolher outra

**Contexto.** A Fase 2 conta com 48 execuções agendadas em cerca de 2 dias (F2-19, D-026). O agendador do GitHub não está cumprindo os horários deste repositório.

**O que foi observado** (até 01/12, 12:05 UTC)
1. **Coleta (de hora em hora, minuto 22).** O fluxo foi ativado em 01/12 às 04:45 UTC. Em 7 h 20 min, **nenhuma execução agendada** (7 horários perdidos, de 05:22 a 11:22).
2. **Health Check (diário, 06:17 UTC).** Rodou em 29/11 às 15:31 UTC (9 h 14 min depois do horário) e em 30/11 às 19:09 (12 h 52 min depois). O de 01/12 ainda não tinha rodado às 12:05 (5 h 48 min depois).
3. **Execuções manuais começam em segundos** (disparo às 12:00:44, início às 12:00:49). O atraso está no agendador, não nos servidores que executam o trabalho.
4. **Outras pessoas relatam o mesmo.** Discussão [#201738](https://github.com/orgs/community/discussions/201738) da comunidade do GitHub (julho/2026): repositório público novo com execuções diárias 8 a 14 horas atrasadas e algumas que nunca apareceram. O GitHub não deu explicação. A documentação diz só que o evento agendado "pode atrasar em períodos de carga alta". A ideia de que repositórios e contas novos ficam numa fila de baixa prioridade circula na comunidade, sem fonte oficial. Não consegui abrir a página de status do GitHub daqui, então não sei se há incidente em andamento.
5. **Efeito prático.** Sem execução, não há coleta. Os feeds mostram só as últimas dezenas de notícias; com intervalos de 10 horas ou mais, notícias de feeds muito movimentados podem escapar entre uma execução e outra.
6. **Limite da medição de atraso (D-026, item 2).** O registro de cada coleta agendada guarda o tempo desde o **último** horário previsto do cron. Com cron de hora em hora esse número nunca passa de 59 minutos e não mostra o atraso real, porque o GitHub não diz para qual horário o evento era. Para a coleta horária valem duas medidas: quantas execuções agendadas chegaram e o intervalo entre elas. O comando `npm run audit:data` calcula as duas e confere se houve sobreposição. A frase do resumo da execução em `collect.yml` fica como está até o fim da observação, para não mexer no workflow durante o experimento; ajusto depois.

**Opções (decisão do dono)**
- **A. Esperar (padrão e recomendada).** Sem custo. A janela vai até **04/12/2026, 04:45 UTC (01:45 em Brasília)**, 72 horas depois da ativação. Se até lá houver menos de 48 execuções agendadas, volto com a quantidade e o atraso medidos para escolher entre B e C.
- **B. Relógio externo.** Um serviço gratuito de terceiros chama a API do GitHub na hora certa. Exige criar uma chave (token) restrita a este repositório e guardá-la no serviço externo, ou seja, fora dos Secrets do GitHub; por isso precisa da aprovação do dono. Essas execuções contam como "disparo manual", não como "agendadas": o F2-19 só as aceitaria se o dono aprovar a mudança.
- **C. Aceitar o relógio do GitHub e mudar o F2-19** (por exemplo, "todas as execuções agendadas em 7 dias, sem sobreposição, com o atraso medido"). Reduz o escopo, então só com aprovação do dono.

**O que as três primeiras coletas reais mostraram** (01/12, todas por disparo manual no GitHub Actions)

| Execução | Hora (UTC) | O que rodou | Notícias novas | Revisadas | Resultado |
| :-- | :-- | :-- | --: | --: | :-- |
| 46578299880 | 04:47 | todos os coletores | 1.219 | 0 | GDELT parcial (3 de 4 pedidos recusados) |
| 46641941312 | 12:00 | todos os coletores | 1.242 | 12 | GDELT falhou; France 24 deu erro 403 |
| 46642583076 | 12:04 | só RSS | 27 | 5 | os 10 feeds responderam |

1. **Repetir a coleta não duplica (F2-10, com dados reais).** Ao final: 2.488 notícias, 2.488 endereços diferentes e nenhum arquivo inválido pelos esquemas do projeto. A terceira coleta recebeu 418 documentos válidos dos feeds e só 27 eram novos. 17 notícias tiveram o título mudado pela fonte e viraram revisão, e não cópia (exemplo: uma matéria em inglês trocou "How gaming chip maker Nvidia became an AI giant worth trillions – in charts" por "How Nvidia became a money-making machine worth trillions").
2. **O limite de 200 fontes novas por execução (§9.2) foi atingido nas duas coletas completas.** O Google News traz domínios demais: 1.452 e 1.237 documentos foram descartados por falta de vaga. Ficaram 400 fontes candidatas, sem avaliação, como manda a Fase 2. Mantive o limite da especificação. Com coletas mais frequentes a tendência é cair, e a Fase 3 precisa estar pronta para avaliar centenas de candidatas.
3. **France 24 deu HTTP 403 em 1 das 3 coletas** e voltou a responder na seguinte (as falhas seguidas voltaram a 0). A falha não parou os outros 9 feeds. Se virar rotina, o disjuntor segura e a fonte é trocada pela regra já aprovada (D-027, item 2).
4. **GDELT segue sem gravar nenhuma notícia.** Nas duas coletas completas foram 8 consultas tentadas: 1 aceita (veio vazia), 6 recusadas com 429 e 1 com tempo esgotado (nas capturas anteriores: 2 de 11). **O F2-04 continua sem prova.** O combinado em D-027 vale: se nas 48 execuções ele entregar quase nada, o assunto volta para o dono.
5. **Tamanho.** A branch `data` tem 4,3 MB em 2.979 arquivos (JSON) depois das 3 coletas, e cada coleta completa de cerca de 7 horas de notícias gravou cerca de 2 MB. O ritmo normal só se mede com execuções regulares (D-026, item 3).

**Resultado da opção A (fechado em 04/12/2026, 04:50 UTC).** Em 72 h (71 horários previstos), o GitHub disparou só **3 coletas agendadas** (46774476557, 46976622658 e 47208197909), uma por dia, por volta das 21h de Brasília. Todas terminaram com sucesso, sem sobreposição, com intervalos de 1.302 a 1.436 minutos. A meta do F2-19 é 48. Esperar mais não resolve: o GitHub limita os disparos agendados deste repositório. O F2-19 continua **pendente**; a escolha entre B (relógio externo) e C (mudar o critério) é do dono.

## D-034 — Fase 2: o GDELT só procura na tradução em inglês, e as consultas em português voltavam vazias

- **Data:** 01/12/2026
- **Registrado por:** Claude (regra: contradição entre a especificação e a realidade). A correção é técnica e fica só na configuração, então Claude decidiu, com a autorização do dono ("pode continuar o projeto e tomar as decisões recomendadas", 01/12/2026, 01:14; "Pode continuar", 08:56). O dono revisa depois
- **Estado:** vale; falta uma coleta real gravar notícias do GDELT (F2-04)

**Contexto.** O F2-04 pede notícias reais do GDELT gravadas. As 3 coletas reais e as rodadas de teste 3 a 5 mostraram dois problemas separados: o GDELT **recusa** a maior parte dos pedidos (D-027 item 1, D-033 item 4) e, nos poucos que ele **aceitou** nas consultas em português, a resposta veio **vazia**, enquanto a mesma consulta em inglês trouxe 75 notícias.

**O que foi testado** (pelo GitHub Actions, numa branch descartável. Na última rodada, 5 execuções em paralelo, o GDELT aceitou 21 de 91 pedidos; os outros deram 429 ou tempo esgotado). Todas as consultas abaixo usam `sourcelang:portuguese` e janela de 6 horas:

| Consulta | Respostas aceitas | Resultado |
| :-- | --: | :-- |
| A. a consulta de política do projeto, sem acentos: `(eleicoes OR congresso OR senado OR "camara dos deputados" OR ...)` | 5 | todas vazias |
| B. `(congresso OR senado OR presidente)` | 4 | todas vazias |
| C. um termo com acento: `eleições` | 4 | todas vazias |
| D. um termo sem acento: `presidente` | 4 | todas vazias |
| E. os termos em inglês de política: `(election OR congress OR senate OR president)` | 4 | **14 notícias em português, de 7 sites, em todas as 4** |

Antes disso, a consulta `pol-pt` do projeto (com acentos) já tinha voltado vazia 3 vezes (1 coleta real e 2 testes), e uma variante sem frases entre aspas também. Já a busca sem palavras, só com filtros (`sourcelang:portuguese sourcecountry:brazil`, 2 horas), trouxe 38 notícias.

**Causa.** Os acentos não são o problema: "presidente", sem acento e sozinho, também volta vazio. O blog do próprio GDELT explica ("Updates To The DOC 2.0 API", 19/12/2017): a API busca nas **traduções em inglês** de tudo o que ele lê, em 65 idiomas, e a busca por palavras no idioma original ia ser desligada (99,6% das buscas já eram em inglês). O filtro `sourcelang:` só escolhe o idioma em que a notícia foi publicada. Para achar notícias em português, o termo é escrito em inglês e o filtro é `sourcelang:portuguese`.

**Decisão**
1. **O GDELT usa só termos em inglês.** Em `config/keywords.json`, as 12 consultas `-pt` passam a valer só para o Google News, que procura em português e fica como estava. O GDELT ganha 12 consultas novas `<tema>-pt-gdelt`, com os mesmos termos em inglês do tema e idioma da fonte `pt` (o coletor acrescenta `sourcelang:portuguese`). Total: 36 consultas ativas (limite de 40), 24 do GDELT (12 em inglês e 12 para fontes em português) e 24 do Google News.
2. **Teste que trava isso.** Consulta do GDELT com letra acentuada reprova na verificação automática.
3. **Aviso novo:** `metrics.empty` lista as consultas que o GDELT aceitou e devolveu vazias. Vazio continua sendo resultado válido (especificação, §7.2), mas agora aparece no registro da coleta. Se a mesma consulta aparecer ali em várias execuções, os termos precisam de revisão.
4. **Sobra na branch `data`:** os 4 arquivos de checkpoint antigos do GDELT (`query-pol-pt`, `query-eco-pt`, `query-geo-pt`, `query-con-pt`) deixam de ser usados. Não fazem mal e não foram apagados.

**Limites e riscos**
- **Isso não prova o F2-04.** Ele só vale quando uma coleta real gravar notícias do GDELT. Falta rodar.
- A cobertura em português é pequena: 14 notícias em 6 horas na consulta de política, contra 75 em inglês.
- O 429 vem do servidor do GDELT, com a mensagem "Please limit requests to one every 5 seconds", e cada resposta demora cerca de 10 a 15 segundos. Nesta rodada foram 69 de 91 pedidos recusados (76%). O GDELT segue como "melhor esforço" (D-027); a pergunta ao dono é a pendência 2.
- As rodadas 3, 4 e 5 de captura ficaram na branch descartável `captura/feeds-1` (pendência 5).

---

## D-035 — Fase 2: relógio externo para as 48 coletas e retenção de 30 dias

- **Data:** 04/12/2026
- **Estado:** vale (aprovada pelo dono em 04/12/2026, 02:52 em Brasília)

**Contexto.** A opção A da D-033 terminou com 3 de 48 coletas agendadas. O dono escolheu a opção B e aprovou guardar as notícias por 20 a 30 dias (D-026, item 3).

**Decisão**
1. **Relógio externo:** o cron-job.org (gratuito) faz um pedido ao GitHub de hora em hora, no **minuto 7**, para iniciar a coleta (`POST /repos/JustAVibeCodingAddict/NewsMonitor/actions/workflows/collect.yml/dispatches`, corpo `{"ref":"main"}`). O minuto 7 fica longe do agendamento do próprio GitHub (minuto 22), que continua ligado como reserva.
2. **A chave fica só no cron-job.org.** Ela é criada pelo dono e vale só para este repositório, só com a permissão *Actions: leitura e escrita* (consegue iniciar ou cancelar fluxos, mas não muda código nem lê segredos). Ela não vai para o repositório nem para os Secrets do GitHub. É uma exceção à regra 4, aprovada pelo dono, porque o próprio GitHub não consegue disparar o horário.
3. **Como o F2-19 é medido:** valem **48 coletas seguidas, de hora em hora, iniciadas pelo relógio** (no GitHub aparecem com o evento `workflow_dispatch`; nos dados, com o disparo `manual`), sem sobreposição. Durante a janela o Claude não inicia coletas manuais, então toda coleta `workflow_dispatch` da janela é do relógio. As coletas agendadas pelo GitHub na janela contam à parte. A janela começa na primeira coleta do relógio.
4. **Retenção: 30 dias** (o dono aceitou de 20 a 30). Só entra depois da janela, para não mexer no fluxo durante a medição. A forma (qual data vale e como limpar também o histórico da branch `data`, sem o que o espaço não volta) vem em pull request próprio. Nada é apagado antes disso.

**Limites e riscos**
- O cron-job.org não dá garantia de funcionamento. Se ele parar, a coleta cai para o agendamento do GitHub (cerca de uma vez por dia).
- Se a chave vazar, alguém pode iniciar ou cancelar coletas deste repositório até ela ser apagada no GitHub. Mais que isso, não.
- A chave tem prazo de validade. Quando vencer, a coleta de hora em hora para até o dono criar outra.
- O GitHub guarda no máximo uma coleta esperando por vez; se o relógio e o agendamento do GitHub caírem juntos com uma coleta já rodando, uma das que esperam é cancelada. Isso não causa sobreposição.

---

## Pendências de decisão

1. **Cadência final do agendamento** (D-026, item 1). Confirmar depois das 48 horas de observação da Fase 2.
2. **GDELT** (D-027, item 1; D-034). Se nas 48 horas ele entregar quase nada, decidir com o dono se continua. Padrão: manter como "melhor esforço". As consultas em português foram corrigidas (D-034).
3. **Termos não verificados** (D-027, item 4). O dono pode ler os termos das fontes marcadas como "não verificado" em `sources.md` e tirar alguma.
4. **Agendamento do GitHub** (D-033, D-035). O dono escolheu o relógio externo; falta ele criar a chave e o horário no cron-job.org. Retenção de 30 dias aprovada, aplicada depois da janela.
5. **Branch descartável `captura/feeds-1`** (D-027, D-034). Guarda as capturas de respostas reais. Não vai para a `main`. Padrão: apagar depois que o dono revisar a Fase 2. Só o dono consegue apagar (o ambiente do Claude não tem essa permissão).
