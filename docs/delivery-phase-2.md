# Relatório de entrega — Fase 2 (coleta de notícias)

> **Estado: rascunho. Não é a entrega final.** Um critério obrigatório não tem prova: **F2-19** (48 execuções agendadas, sem sobreposição). A janela de espera da D-033 (opção A) terminou em 04/12/2026, 04:50 UTC, com **3 coletas agendadas** em vez de 48: o GitHub quase não dispara a coleta de hora em hora deste repositório. A escolha entre as opções B e C da D-033 é do dono. O **F2-04** (GDELT gravando notícias reais) foi atendido em 01/12 (D-034). Os números de volume são de **04/12/2026, 04:50 UTC**. Nada aqui afirma um critério que não tenha sido executado.

Este relatório segue a seção 16 da especificação ([`implementation-phase-2.md`](implementation-phase-2.md)). As decisões estão em [`decisions.md`](decisions.md) (D-026 a D-034).

## 1. Resumo

A Fase 2 entrega o motor de coleta. O comando `npm run collect` busca notícias em quatro coletores (GDELT, Google News, feeds RSS/Atom de veículos e feeds de fontes oficiais), normaliza, grava sem duplicar e registra o que aconteceu. No GitHub, o workflow **Coleta** (`collect.yml`) roda o comando e grava o resultado na branch `data`.

**Pull requests** (todos com a verificação automática verde, juntados por *squash*; o #15 é este relatório):

| # | O que entregou |
| --: | :-- |
| 5 | D-026: agendamento, cadência e limites |
| 6 | Preparação: fontes, configurações e respostas reais guardadas como exemplos de teste |
| 7 | Formato dos dados v2 (artigos, execuções de coletor, checkpoints) e migração 1→2 |
| 8 | Rede segura: `safe-fetch`, proteção SSRF, ritmo, retentativas, disjuntor |
| 9 | Normalização: URL, datas, texto, idioma, hashes |
| 10 | Os quatro coletores |
| 11 | Serviço de coleta, resolvedor de fontes e `npm run collect` |
| 12 | Workflow `collect.yml` e `save-data.yml` reutilizável |
| 13 | D-033: o agendador do GitHub não cumpre os horários e as primeiras coletas reais |
| 14 | `npm run audit:data` e o limite da medição de atraso |
| 16 | D-034: o GDELT passa a usar termos em inglês (ele só procura na tradução) e a métrica `metrics.empty` |

**Tamanho:** 93 arquivos alterados desde o fim da Fase 1, 9.249 linhas acrescentadas e 96 removidas (sem contar este relatório).

| Área | Criados | Alterados |
| :-- | --: | --: |
| `src/collectors/` | 9 | 0 |
| `src/http/` | 5 | 0 |
| `src/normalization/` | 7 | 0 |
| `src/services/` | 3 | 0 |
| `src/repositories/` | 3 | 1 |
| `src/storage/` | 2 | 4 |
| `src/core/` | 3 | 1 |
| `scripts/` (`collect`, `storage-migrate`, `audit-data`) | 3 | 0 |
| `config/` (fontes, consultas, países, parâmetros de rastreamento) | 4 | 0 |
| `.github/workflows/` (`collect`, `save-data`; `health-check` mudou) | 2 | 1 |
| `tests/unit/` | 5 | 4 |
| `tests/integration/` | 4 | 2 |
| `tests/fixtures/` (respostas reais e um README) | 21 | 0 |
| `docs/` (sem este relatório) | 2 | 4 |
| `README.md`, `package.json`, `package-lock.json` | 0 | 3 |

## 2. Critérios de aceite

**Resumo: 22 atendidos (2 deles adaptados e aprovados) e 1 pendente (F2-19).** A fase só avança com todos.

| ID | Estado | Evidência (como conferir) |
| :-- | :-- | :-- |
| F2-01 | Atendido (adaptado, D-028) | Migração 1→2 versionada em `src/storage/migrations.ts`, comando `npm run storage:migrate`. Testes: "migração 1 → 2 > cria as configurações da coleta, muda a versão e é idempotente", "não sobrescreve uma configuração que já existe", "recusa versão desconhecida e dados não inicializados". Aplicada na branch `data` pelo Health Check 46575427150 (commit `8410791`, 01/12 04:24 UTC): `settings/schema_version.json` vale 2. Sem banco, não existe RLS: o que protege é o que a D-028 (item 4) descreve |
| F2-02 | Atendido (adaptado, D-028) | Só os workflows do repositório gravam na `data`; o job que grava não roda código do projeto (D-020). `tests/integration/workflow-save-data.test.ts` (21 testes) cobre o que o job recusa |
| F2-03 | Atendido | Interface comum em `src/collectors/types.ts` e lista em `src/collectors/registry.ts`. Teste "coleta completa > grava artigos dos 4 coletores…". Na prática, cada coleta completa grava 4 registros em `collector-runs/` |
| F2-04 | Atendido, com a limitação da D-034 | Coleta manual só do GDELT, execução **46654267454** (01/12 13:14 UTC, com o PR #16 já na `main`): `status: partial`, 5 pedidos (1 aceito e 4 recusados com HTTP 429), **6 documentos recebidos, 6 válidos, 5 notícias novas gravadas** e 1 atualizada, 6 fontes candidatas novas e `metrics.empty: []`. As 5 notícias estão em `articles/` com `first_collector: gdelt`, `first_query_key: eco-pt-gdelt` e base da data `collector_seen` (observador.pt, techtudo.com.br, midianews.com.br, paranashop.com.br, anoticiadovale.com). Antes do conserto, as consultas em português voltavam sempre vazias, porque o GDELT só procura na tradução em inglês (3 rodadas de teste real, D-034). **Limitação:** o GDELT recusou 76% dos pedidos da última rodada de testes (69 de 91) e 4 de 5 nesta coleta; ele segue como "melhor esforço" (D-027) e a cobertura em português é pequena. Teste: "GDELT > lê a resposta real…" |
| F2-05 | Atendido | 1.645 notícias gravadas pelo Google News nas coletas 46578299880 e 46641941312 (`npm run audit:data`, tabela "Primeiro coletor") |
| F2-06 | Atendido | 10 feeds RSS/Atom de veículos com notícias gravadas (G1, Folha, Euronews, The Guardian, DW, BBC News, UOL, BBC News Brasil, France 24, Poder360), pelo `audit:data` |
| F2-07 | Atendido | 5 fontes oficiais com notícias gravadas: Agência Brasil, Agência Senado, Agência Câmara, NASA e Banco Central (que é Atom) |
| F2-08 | Atendido | `tests/unit/normalization.test.ts` (37 testes: URL canônica, datas, texto, hashes, idioma, documento completo) e `tests/unit/records.test.ts` (96) |
| F2-09 | Atendido | `npm run audit:data` nos dados reais: das 7.181 notícias (em 04/12), **0** sem fonte conhecida e **0** sem datas ou base da data (6.926 com base `source` e 255 do GDELT com base `collector_seen`). Teste de integração confere o mesmo numa coleta de teste |
| F2-10 | Atendido | Teste "coleta completa > idempotência: a mesma coleta de novo não cria nem muda artigos". **Com dados reais:** a coleta 46642583076 recebeu 418 documentos válidos dos feeds e só 27 eram novos; em 04/12, depois de 7 coletas, 7.181 notícias com 7.181 endereços diferentes e 0 repetidas (`audit:data`) |
| F2-11 | Atendido | Testes "a falha de um coletor não interrompe os outros" e "falha de um feed não interrompe os outros (partial)". **Com dados reais:** na coleta 46641941312, o GDELT falhou e os outros três gravaram; a France 24 deu 403 e os outros 9 feeds gravaram |
| F2-12 | Atendido | Teste "retomada: falha de gravação não avança o checkpoint, e a execução seguinte recupera os documentos". Os checkpoints vão no mesmo commit que os artigos (D-028, item 3) |
| F2-13 | Atendido | `tests/unit/network.test.ts`: limitador de ritmo (2), retentativas (6) e disjuntor (2); `safe-fetch.test.ts` > "classifica 429 (com Retry-After), 5xx e 4xx". Na prática, o GDELT parou depois de 3 recusas seguidas (`metrics.stopped_by_rate_limit`) |
| F2-14 | Atendido | Suíte SSRF: 14 testes com servidor local (`safe-fetch.test.ts` > "suíte SSRF"), mais 17 de `checkUrl` e 27 de `isBlockedAddress` (`network.test.ts`). Todos passam na CI |
| F2-15 | Atendido, com uma limitação (veja a seção 9) | Tamanho depois de descomprimir e por `Content-Length`, tempo esgotado e limite de redirecionamentos: `safe-fetch.test.ts`. `DOCTYPE`/`ENTITY` recusados antes da leitura: `collectors.test.ts` > "alteração: DOCTYPE ou ENTITY no começo → recusado antes da leitura" |
| F2-16 | Atendido | Testes na coleta completa (fonte nova vira candidata mínima, tipo `other`, avaliação pendente). **Com dados reais:** 1.006 fontes candidatas (838 do Google News e 168 do GDELT, em 04/12), **0** fora desse padrão (`audit:data`) |
| F2-17 | Atendido | `runs/` e `collector-runs/` guardam métricas e falhas. Exemplo real: GDELT com `status: failed`, `error_code: ERR_TIMEOUT` e a lista de falhas por consulta |
| F2-18 | Atendido | Execuções manuais no GitHub Actions: 46578090719 (ensaio), 46578299880, 46641941312, 46642583076 e 46654267454, todas com sucesso, e as 3 agendadas de 01 a 03/12 (seção 6) |
| F2-19 | **PENDENTE** | Janela de 01/12 04:45 UTC a 04/12 04:50 UTC (72 h, 71 horários previstos): o GitHub disparou só **3 coletas agendadas** (46774476557, 46976622658 e 47208197909). As 3 terminaram com sucesso no GitHub (cerca de 2 min cada), com **0 sobreposição** e intervalos de 22 h e 24 h. A meta é 48. Veja D-033 e a seção 10 |
| F2-20 | Atendido | Três tipos de fonte com dados reais: veículos (`publisher`, 2.497 notícias), oficiais (`official`, 538) e fontes descobertas pelo Google News e pelo GDELT (`other`, 4.146), em 04/12 |
| F2-21 | Atendido | CI verde nos 11 pull requests juntados (#5 a #14 e #16) e nos últimos envios à `main` (por exemplo, 46654256551 em `a808029`) |
| F2-22 | Atendido, com observações (seção 9) | `gitleaks`: 0 achados nos arquivos atuais, 0 na `data` com histórico completo (16 commits, em 04/12) e 0 nos logs de 6 execuções (o ensaio, as 4 coletas e 1 Health Check) e nos 5 trabalhos do último teste do GDELT. Nenhum workflow usa `secrets.*` |
| F2-23 | Atendido | Atualizados: `README.md`, `docs/architecture.md`, `docs/data-model.md` (v2), `docs/operations.md` (seção 8), `docs/decisions.md` (D-026 a D-034). Novos: `docs/sources.md`, `docs/implementation-phase-2.md` e este relatório |

## 3. Dependências e versões efetivas

| Pacote | Versão | Observação |
| :-- | :-- | :-- |
| `undici` | 8.12.4 | **Novo.** Permite conferir o endereço IP antes de conectar (D-029) |
| `fast-xml-parser` | 5.12.1 | **Novo.** Leitura de RSS/Atom |
| `zod` | 4.6.7 | Fase 1 |
| `dotenv` | 18.0.10 | Fase 1 |
| `typescript` | 7.0.2 | Desenvolvimento |
| `vitest` | 5.1.2 | Desenvolvimento |
| `tsx` | 4.23.15 | Desenvolvimento |
| `@types/node` | 26.6.11 | Desenvolvimento |

Node: `.nvmrc` pede a versão 26 (a máquina de desenvolvimento usou 26.13.1). `npm audit`: **0 vulnerabilidades** (01/12).

## 4. Migração aplicada e estrutura real dos dados

Não existe banco de dados (D-001): a estrutura real é a da branch `data`.

- **Migração 1→2:** idempotente e só acrescenta (nunca apaga nem sobrescreve uma configuração). Os workflows rodam `npm run storage:migrate` antes de usar os dados. No log da coleta 46578299880: "Os dados já estão na versão atual. Nada a fazer."
- **Estrutura em 04/12, 04:50 UTC:**

| Pasta | Arquivos | Conteúdo |
| :-- | --: | :-- |
| `articles/<2 hex>/` | 7.181 | Uma notícia por arquivo, nomeado pelo hash da URL canônica |
| `sources/<2 hex>/` | 1.021 | 15 fontes semente e 1.006 candidatas |
| `collector-runs/AAAA/MM/DD/` | 22 | Um registro por coletor em cada execução |
| `runs/AAAA/` | 15 | Uma execução do sistema (coleta ou Health Check) |
| `checkpoints/<coletor>/` | 63 | Onde cada feed ou consulta parou (ETag, datas, falhas seguidas) |
| `settings/` | 8 | 7 configurações da coleta e `schema_version.json` |

Tamanho: cerca de 35 MB em 8.313 arquivos (a pasta `.git` fica de fora), com 16 commits na branch `data`. Isso é cerca de 8 vezes o tamanho de 01/12, mas inclui as 4 coletas manuais e só 3 agendadas; no ritmo de hora em hora o crescimento seria bem maior (pendência 6).

## 5. Testes executados e resultados

`npm run ci` (verificação de tipos, testes unitários, testes de integração e *build*): **tudo passou**, executado em 01/12.

| Grupo | Arquivos | Testes |
| :-- | --: | --: |
| Unitários | 19 | 518 |
| Integração (arquivos de verdade em pasta temporária, sem mocks de armazenamento) | 10 | 114 |
| **Total** | **29** | **632 passaram, 0 falharam** |

Os coletores são testados com **respostas reais** guardadas em `tests/fixtures/` (feeds, GDELT e Google News; nomes de jornalistas trocados por "Autor"). O teste com rede de verdade é feito no GitHub Actions, porque o ambiente de desenvolvimento não alcança esses sites.

## 6. Execuções do GitHub Actions

**Manuais (todas com sucesso):**

| Execução | Quando (UTC) | O que rodou | Duração (coletar + gravar) | Resultado |
| :-- | :-- | :-- | :-- | :-- |
| 46578090719 | 01/12 04:45 | todos, em ensaio | — | nada gravado (ensaio) |
| 46578299880 | 01/12 04:47 | todos | 91 s + 8 s | 1.219 notícias novas; GDELT parcial |
| 46641941312 | 01/12 12:00 | todos | 128 s + 10 s | 1.242 novas, 12 revisadas; GDELT falhou |
| 46642583076 | 01/12 12:04 | só RSS | 17 s + 9 s | 27 novas, 5 revisadas |
| 46654267454 | 01/12 13:14 | só GDELT (depois do PR #16) | 89 s + 13 s | 5 novas, 1 atualizada; GDELT parcial (4 de 5 pedidos recusados) |
| 46578604258 | 01/12 04:50 | Health Check com o `save-data` reutilizável | — | sucesso |

**Agendadas** (a coleta também registra, no dado, o disparo `scheduled`):

| Rotina | Previsto | Real | Observação |
| :-- | :-- | :-- | :-- |
| Health Check (diário, 06:17 UTC) | 29/11 06:17 | 29/11 15:31 | 9 h 14 min depois |
| Health Check | 30/11 06:17 | 30/11 19:09 | 12 h 52 min depois |
| Health Check | 01/12 06:17 | 02/12 02:24 | 20 h 07 min depois |
| Health Check | 02/12 e 03/12 06:17 | 03/12 07:15 | uma execução para os dois horários (o GitHub não informa para qual era) |
| **Coleta (de hora em hora, minuto 22)** | de 01/12 05:22 a 04/12 03:22 (71 horários) | **3 execuções:** 46774476557 (01/12 23:56), 46976622658 (02/12 21:39), 47208197909 (03/12 21:35) | **3 de 71 horários, uma por dia.** Todas com sucesso, cerca de 2 min cada; GDELT parcial nas 3. D-033 |

Sobreposição: **0** entre as coletas registradas (o workflow usa um grupo de concorrência, e o `audit:data` confere pelos horários gravados). Nas 3 coletas agendadas: 0 sobreposição, intervalos de 1.302 e 1.436 minutos. Com só 3 execuções, a medida não prova nada para o F2-19.

## 7. Volume real, taxa de falha e tempo médio

*Posição de 04/12/2026, 04:50 UTC, depois de 4 coletas manuais e 3 agendadas. Saída do comando `npm run audit:data`.*

| Coletor | Execuções | Com falha | Recebidos | Válidos | Inválidos | Novas | Atualizadas | Fontes novas | Tempo médio (s) |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| googleNews | 5 | 0 (0%) | 11.771 | 5.735 | 6.036 | 4.832 | 482 | 838 | 75,1 |
| gdelt | 6 | 6 (100%) | 256 | 256 | 0 | 255 | 1 | 168 | 57,7 |
| rss | 6 | 1 (17%) | 2.954 | 2.738 | 0 | 1.883 | 176 | 0 | 5,2 |
| officialSources | 5 | 1 (20%) | 310 | 266 | 0 | 211 | 6 | 0 | 5,6 |

No GDELT, nenhuma das 6 execuções foi totalmente bem-sucedida (quase tudo por HTTP 429), mas as que deram parcial gravaram 255 notícias no total. No RSS e nas fontes oficiais, 1 execução teve falha de feed (uma fonte com 1 falha seguida, a Agência Senado).

"Inválidos" do Google News são documentos descartados porque a execução já tinha criado o máximo de **200 fontes novas** (limite da especificação); não são erros.

**Por fonte semente** (notícias gravadas): G1 800, Folha 514, Euronews 240, The Guardian 204, Agência Senado 202, Agência Brasil 165, DW 164, BBC News 132, BBC News Brasil 127, UOL 124, France 24 123, Agência Câmara 110, Poder360 69, NASA 56, Banco Central 5. Só a Agência Senado tinha 1 falha seguida no fim.

**Outros números:** 7.181 notícias no total (portuguesas 4.089, inglesas 3.092), 77 delas revisadas pela fonte depois de gravadas (título mudou), 1.006 fontes candidatas, 0 arquivos inválidos, 0 notícias repetidas.

## 8. Divergências entre o esperado e o real

Detalhes em D-027, D-033 e D-034. Em resumo:

- **GDELT** recusa a maior parte dos pedidos vindos do GitHub (HTTP 429, 10 a 17 s cada; 76% na última rodada de testes) e responde erros com HTTP 200 e texto. A janela mínima da especificação (15 min) não funciona; o coletor usa no mínimo 60 min.
- **GDELT só procura na tradução em inglês** (D-034). As consultas em português voltavam sempre vazias, com ou sem acento. Agora o GDELT usa os termos em inglês com o filtro de fonte em português, e o Google News segue em português. A mudança é só em `config/keywords.json` (36 consultas ativas, limite 40).
- **Feeds:** Folha embrulha links em `redir.folha.com.br`; UOL usa ISO-8859-1 sem declaração, dia da semana em português e fuso `-0200` errado; Senado usa data ISO; Banco Central é Atom com BOM e ignora pedido condicional. Cada um tem tratamento e teste com a resposta real.
- **Fontes trocadas** por robots.txt, termos de uso ou feed parado: CNN Brasil, ONU News, Al Jazeera, OMS e NPR saíram; Poder360, Euronews, Banco Central e NASA entraram.
- **Agendador do GitHub:** não cumpre os horários deste repositório (D-033). Fora da especificação, que supõe execuções pontuais.
- **Medição de atraso:** o registro guarda o tempo desde o último horário previsto, que numa coleta horária nunca passa de 59 minutos. Vale contar execuções e medir o intervalo entre elas.
- **Google News** traz domínios demais: o limite de 200 fontes novas por execução foi atingido nas duas coletas completas.
- **France 24** deu HTTP 403 em 1 de 3 coletas e voltou na seguinte.

## 9. Auditoria de segurança

**Rede.** A suíte SSRF passa por completo: endereços internos e de metadados da nuvem, IPv6 local, IPv4 mapeado, nome que resolve para endereço bom e interno ao mesmo tempo, redirecionamento para IP literal ou arquivo, usuário e senha na URL, esquemas `file:` e `ftp:`, e DNS *rebinding* (uma só consulta de DNS por conexão, conferida e usada na conexão). Também há limites de tamanho (depois de descomprimir), de tempo, de redirecionamentos e de tipos de conteúdo, e só `gzip`, `deflate` e `br` são aceitos.

**XML.** `DOCTYPE` e `ENTITY` são recusados antes da leitura, e o XML é validado antes de ser interpretado.

**Limitação conhecida (D-029, item 6).** A recusa de redirecionamento de https para http está no código, mas **não tem teste automático**, porque exigiria um servidor HTTPS com certificado nos testes.

**Segredos.** O que foi conferido e o que foi achado:

| Onde | Resultado |
| :-- | :-- |
| Arquivos atuais da `main` | 0 achados |
| Branch `data`, com os 16 commits (04/12) | 0 achados |
| Logs de 5 execuções (ensaio, 3 coletas e 1 Health Check) | 0 achados. A única linha com cara de credencial é a do GitHub (`AUTHORIZATION: basic ***`), com o valor mascarado |
| Workflows | Nenhum usa `secrets.*`; só o `GITHUB_TOKEN` implícito. Não consegui listar os Secrets do repositório pelo acesso que tenho |
| Histórico da `main` | 1 achado: o valor **falso** `AbCd1234EfGh5678` do teste de segredos (as credenciais falsas são montadas em tempo de execução; a versão atual já marca a linha com `gitleaks:allow`). A mesma linha aparece num segundo commit, que ficou só na branch de um PR da Fase 1 e não entrou na `main` |
| Branch descartável `captura/feeds-1` (nunca entrou na `main`; 15 commits, com as rodadas 3 a 5 do GDELT, que guardam só resumos) | 29 achados próprios (mais os 2 do valor falso acima, herdados do histórico), **nenhum é segredo do projeto**: 28 são assinaturas públicas de imagem (`?auth=`) em links do R7 e do Estadão dentro de uma resposta crua do GDELT, e 1 é o link público de um painel Power BI dentro do feed da OMS |

**Permissões e workflows.** O job que roda código do projeto só tem `contents: read`; o que grava tem `contents: write` e não roda código do projeto, só aplica as alterações depois de conferir caminhos, tamanho e tipo (sem binário, renomeação, troca de permissão ou link simbólico). As *actions* estão fixadas pelo código do commit (SHA). Entradas manuais passam só por variáveis de ambiente.

**Dependências.** `npm audit`: 0 vulnerabilidades. As duas novas foram publicadas há mais de 2 semanas (D-029).

**Respeito às fontes.** O `robots.txt` é conferido; os termos estão em [`sources.md`](sources.md) (10 das 15 fontes com termos **não verificados**); o trecho da notícia só é guardado na Câmara e no Senado.

## 10. Problemas encontrados e pendências

1. **F2-19 pendente: o GitHub disparou 3 de 48 coletas em 3 dias.** A janela da opção A terminou em 04/12 (D-033). Decisão do dono: **B** (relógio externo; exige uma chave de acesso do GitHub guardada no serviço), **C** (mudar o texto do F2-19) ou continuar esperando. Sugestão do Claude: B, contando as execuções do relógio como agendadas no F2-19 (isso também é mudar o critério, então precisa da aprovação do dono).
2. **GDELT: melhor esforço, com pouca cobertura.** O F2-04 está atendido (5 notícias reais gravadas), mas o GDELT recusou 76% dos pedidos nos testes e a cobertura em português é pequena (14 notícias em 6 horas na consulta de política). Combinado em D-027: se nas 48 execuções ele entregar quase nada, o assunto volta para o dono (padrão: manter).
3. **Fontes candidatas em excesso.** 1.006 em 04/12 (838 do Google News e 168 do GDELT). A Fase 3 precisa estar pronta para avaliar centenas.
4. **Termos de uso não verificados** em 10 fontes (D-027, item 4). O dono pode ler e tirar alguma.
5. **Google News:** o aviso do feed restringe o uso a leitor pessoal, e o repositório é público (D-027, item 5; risco aceito pelo dono).
6. **Volume e retenção.** A branch `data` já tem cerca de 35 MB com 3 dias de uso e poucas coletas agendadas; a hora em hora cresce mais. Proposta de teto de tamanho e de retenção (por exemplo, 30 dias) depois de medir o ritmo normal (D-026, item 3). Nada é apagado antes da aprovação.
7. **Texto do resumo da coleta** (`collect.yml`) fala em "atraso", mas mede o tempo desde o último horário previsto. Ajuste depois da observação, para não mexer no workflow durante o experimento (D-033, item 6).
8. **Branch `captura/feeds-1`:** guarda as respostas cruas capturadas na preparação e as rodadas de teste do GDELT. Pode ser apagada pelo dono depois da revisão (eu não consigo apagar branches daqui). Os logs dessas rodadas trazem a mensagem de limite do GDELT, com o e-mail de contato de uma pessoa; não copiei esse endereço para o repositório.
9. **Para a Fase 7:** citar o GDELT com link, encadear a publicação ao fluxo de coleta (`workflow_call`) e repetir o deploy do Pages em caso de falha.

## 11. Como repetir as verificações

```bash
npm ci && npm run ci                                   # tipos, 518 + 114 testes, build
git clone --depth 1 --branch data \
  https://github.com/JustAVibeCodingAddict/NewsMonitor.git dados
npm run audit:data -- dados                            # valida os dados e mede volume, falhas e sobreposição
```

Execuções do GitHub: aba *Actions* → *Coleta*. As execuções agendadas aparecem com o evento `schedule`.
