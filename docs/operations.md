# Operação

Este guia explica como rodar, verificar e diagnosticar o projeto.

## 1. Rodar no seu computador

Requisitos: Git, Node.js 26 (o arquivo `.nvmrc` indica a versão) e npm (vem junto com o Node).

```bash
nvm use                              # se você usa o nvm; senão, instale o Node 26
npm ci                               # instalação limpa, exatamente como no package-lock.json
cp .env.example .env                 # cria a configuração local (o .env nunca vai para o repositório)
npm run storage:init -- .local-data  # cria os dados iniciais numa pasta só sua (também fora do repositório)
npm run storage:migrate -- .local-data  # atualiza o formato de dados antigos para a versão do código
npm run health                       # verificação de saúde: confere tudo e registra uma execução
npm run storage:smoke                # só o teste de fumaça do armazenamento
npm run ci                           # typecheck + testes + build, igual à verificação automática
```

Se aparecer o erro `EBADENGINE`, a versão do Node está errada. Use a 26.

As variáveis do arquivo `.env` (o `.env.example` mostra um modelo):

| Variável | Para que serve | Valores | Se faltar |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | Ambiente | `development`, `test` ou `production` | `development` |
| `LOG_LEVEL` | Quanto detalhe aparece nos logs | `debug`, `info`, `warn` ou `error` | `info` |
| `DATA_DIR` | Pasta onde os dados ficam guardados no seu computador | Caminho de uma pasta que já existe | A aplicação não inicia (código 2) |

`npm run dev` roda a rotina `app-startup`, e `npm run health` roda a rotina `health-check`. As duas fazem a mesma verificação e registram uma execução em `DATA_DIR`. Se a pasta estiver vazia, a verificação falha e diz o que fazer (`npm run storage:init`).

## 2. Configuração de Secrets

A Fase 1 **não usa nenhum Secret**. Se algum dia for preciso (por exemplo, se o Supabase for adotado, veja a D-001 em [`decisions.md`](decisions.md)), o lugar certo é *Settings → Secrets and variables → Actions*, no GitHub, e variáveis de ambiente no seu computador. Chaves e senhas nunca entram em arquivos do repositório, em logs, em prints ou na documentação.

## 3. Verificação automática (CI)

O workflow `CI` (`.github/workflows/ci.yml`) roda em todo pull request para a `main` e em todo envio para a `main`. Ele faz, nesta ordem: instalação limpa (`npm ci`), typecheck, testes unitários, testes de integração e build. Se qualquer passo falhar, o PR não deve ser juntado.

Para ver o resultado, abra a aba **Actions** do repositório ou a seção de verificações dentro do próprio PR.

## 4. Execução manual do Health Check

1. No GitHub, abra a aba **Actions** do repositório.
2. Na lista da esquerda, clique em **Health Check**.
3. Clique em **Run workflow**, deixe a branch `main` e confirme.
4. Espere terminar (costuma levar 1 a 2 minutos) e abra a execução.

Onde ver o resultado:

- **Resumo da execução** (a primeira tela): estado (`succeeded`, `partial` ou `failed`), tipo de disparo, duração e o resultado de cada verificação.
- **Logs** do passo *Rodar a verificação de saúde*: uma linha JSON por evento.
- **Registro da execução:** um arquivo novo em `runs/AAAA/MM/DD/` na branch `data` (veja a seção 7).

O workflow tem dois jobs: *Verificar a saúde* (só lê) e *Salvar os dados* (grava na branch `data`). Os dois precisam ficar verdes. Quando a verificação falha, o job *Verificar a saúde* fica vermelho, mas o *Salvar os dados* ainda roda para guardar o registro da falha. Se a falha acontece antes de existir um registro (por exemplo, a pasta de dados não foi baixada), não há o que guardar e o *Salvar os dados* é pulado.

## 5. Execução agendada

O Health Check roda sozinho todo dia às **06:17 UTC**, que é **03:17 no horário de Brasília**. Para conferir, abra a aba *Actions* → *Health Check* e veja se há uma execução do dia, com o gatilho `schedule`. O registro dela também aparece na branch `data`, com `trigger_type` igual a `scheduled`.

Observações sobre os agendamentos do GitHub:

- eles podem atrasar e não funcionam em tempo real. No primeiro dia deste projeto, o agendamento rodou cerca de 9 horas depois do horário (previsto 06:17 UTC, rodou às 15:31 UTC). O campo `started_at` de cada registro em `runs/` mostra a hora real da execução. Em 30/11 a execução das 06:17 UTC ainda não tinha rodado 6 horas depois. A cadência e a medição do atraso estão na D-026 de [`decisions.md`](decisions.md);
- o primeiro agendamento só acontece depois que o workflow estiver na `main`;
- em repositório público, o GitHub desativa os agendamentos quando passa muito tempo (60 dias) sem atividade no repositório. Para reativar: aba *Actions* → escolher o workflow → *Enable workflow*.

## 6. Diagnóstico de falhas

**Códigos de saída** de `npm run health`, `npm run dev` e `npm run storage:smoke`:

| Código | Significado |
| :--- | :--- |
| 0 | Tudo certo (ou só avisos, quando a execução termina como `partial`) |
| 1 | Falha: alguma verificação essencial falhou, ou aconteceu um erro inesperado |
| 2 | Configuração inválida: o log diz qual variável está errada e por quê (nunca mostra o valor) |

**Logs.** Cada linha é um JSON com `timestamp` (UTC), `level`, `module`, `message` e, durante uma execução, `run_id`. Exemplo:

```json
{"timestamp":"2026-11-28T22:56:18.632Z","level":"info","module":"app","message":"Verificação de saúde concluída","run_id":"aef8bb9e-5ae4-4a10-8325-0c246bba0a79","status":"healthy","checks":{"configuration":"ok","storage":"ok","runs":"ok","sources":"ok","settings":"ok","schema_version":"ok"},"problems":{}}
```

Avisos e erros saem pelo canal de erros; o resto, pelo canal normal. Segredos nunca aparecem: chaves com nome de credencial e textos com formato de credencial são trocados por `[REDACTED]`.

**Problemas comuns:**

| Sintoma | O que verificar |
| :--- | :--- |
| CI vermelho no PR | Aba Actions → abrir a execução → abrir o passo marcado em vermelho e ler a mensagem |
| `npm ci` falha com `EBADENGINE` | A versão do Node é diferente da 26 |
| `npm ci` reclama do `package-lock.json` | O arquivo não combina com o `package.json`. Refazer com `npm install` e enviar os dois arquivos |
| Teste falha só no GitHub | Comparar a versão do Node (aparece no começo do log) com a usada no seu computador |
| Código 2 ao rodar | Ler a mensagem: ela lista as variáveis erradas. Conferir o arquivo `.env` |
| `A pasta de dados (DATA_DIR) não pode ser acessada` | A pasta não existe. Crie com `npm run storage:init -- <pasta>`, ou corrija o `DATA_DIR` |
| `Os dados não foram inicializados` (verificação `schema_version`) | A pasta de dados não tem `settings/schema_version.json`. No computador, rode `npm run storage:init -- <pasta>`. No GitHub, veja a seção 7 (recriar a branch `data`) |
| `A versão do formato dos dados é diferente` | Rode `npm run storage:migrate -- <pasta>` (no GitHub, os workflows já rodam sozinhos). Se continuar, siga a seção 8 de [`data-model.md`](data-model.md) |
| Job *Baixar os dados* falha no Health Check | A branch `data` não existe ou está inacessível. Veja a seção 7 |
| Job *Salvar os dados* vermelho com `Alterações recusadas` | A conferência barrou algo que não devia estar nas alterações. Não force: abra o passo e leia o motivo |
| Job *Salvar os dados* vermelho com `Dados não salvos` | O envio para a branch `data` falhou 5 vezes seguidas. Rode o workflow de novo; se persistir, veja se a branch `data` ganhou alguma regra de proteção |
| Verificação falha com `DUPLICATE_RECORD` | Essa mesma execução do GitHub já tinha sido registrada. Use *Re-run* (que cria uma nova tentativa) em vez de rodar o mesmo job duas vezes |

## 7. Dados: como ver, e como recuperar

Os dados ficam na branch `data` (veja [`data-model.md`](data-model.md)).

**Ver os dados.** No GitHub, troque a branch de `main` para `data` no menu de branches e navegue pelas pastas `runs/`, `sources/` e `settings/`. No computador:

```bash
git clone --branch data --single-branch https://github.com/JustAVibeCodingAddict/NewsMonitor.git dados
```

**Cópia de segurança.** Cada gravação é um commit na branch `data`, então o histórico do Git guarda tudo. Um clone da branch (comando acima) é uma cópia completa que fica no seu computador.

**Recriar a branch `data` vazia** (só se ela for apagada por engano e nenhum clone tiver os dados). Precisa de Git 2.42 ou mais novo. Rode dentro do clone do projeto, na pasta onde está o código:

```bash
git fetch origin
git worktree add --orphan -b data ../NewsMonitor-dados   # cria uma branch nova, sem histórico
npm run storage:init -- ../NewsMonitor-dados             # cria README, pastas e schema_version.json
cd ../NewsMonitor-dados
git add -A
git commit -m "Dados: estrutura inicial"
git push origin data
cd -
git worktree remove ../NewsMonitor-dados
```

Isso recria só a estrutura. Os dados antigos só voltam se alguém tiver um clone com a branch: nesse caso, basta rodar `git push origin data` a partir dele.

**Se a versão do formato não bater** (a verificação de saúde avisa que o `schema_version.json` é diferente do código): siga a seção 8 de [`data-model.md`](data-model.md).

**Registros de teste.** O teste de fumaça grava e apaga registros marcados como teste (rotina `storage-smoke-test`, domínio `smoke-test-*.example.com` e chave `smoke-test.*`). Eles não deveriam ficar nos dados. Se por algum motivo sobrar um, pode ser apagado sem problema.

**Sugestão opcional de proteção.** Em *Settings → Rules*, bloquear a exclusão e o force push da branch `data`, deixando os envios normais liberados para os workflows (D-013).
