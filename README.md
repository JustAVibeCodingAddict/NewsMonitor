# News Monitor

Um monitor automático de notícias, de uso pessoal. Ele busca publicações em várias fontes, junta as que falam do mesmo fato e mostra tudo num site simples, com relatórios diários.

> **Estado atual: Fase 2 de 8 (Coletores), em andamento.**
> A base (Fase 1) está pronta. Agora estamos construindo a coleta de notícias reais. As fontes escolhidas e os termos de uso de cada uma estão em [`docs/sources.md`](docs/sources.md).

## O que o News Monitor vai fazer

- **Coletar** publicações de quatro tipos de fonte: GDELT (um grande índice público de notícias), pesquisas no Google News (por RSS), feeds RSS de veículos e fontes oficiais (agências e órgãos públicos).
- **Descobrir** veículos e fontes novos. Toda fonte nova entra como "candidata", com avaliação pendente. Nada é tratado como confiável só por ter sido encontrado.
- **Organizar**: tirar publicações repetidas, classificar por tema, país e região, e dar uma nota de relevância.
- **Agrupar acontecimentos**: reunir publicações diferentes que falam do mesmo fato, com linha do tempo.
- **Mostrar as evidências**: dizer se um fato aparece em uma só fonte, em várias fontes ou em fonte oficial, sem declarar o que é "verdade".
- **Gerar relatórios**: resumo das últimas 24 horas, contexto dos últimos 3 a 7 dias e impactos para o Brasil.
- **Publicar um site** (GitHub Pages) para consultar tudo no computador ou no celular.

## Princípios

- **Custo de R$ 0 por mês.** Só serviços gratuitos.
- **Sempre com a origem.** Cada informação guarda o link da fonte. Matérias inteiras não são copiadas.
- **Informativo, não oficial.** O sistema ajuda a acompanhar notícias. Ele não é uma autoridade de confirmação jornalística.
- **Sem login e sem analytics.** É de uso pessoal.
- **Nenhum segredo no repositório.** Senhas e chaves nunca vão para o código.
- **Dados guardados no próprio GitHub**, sem banco de dados externo por enquanto.

## Como o projeto é construído

O trabalho segue 8 fases. Cada fase tem uma especificação e uma lista de critérios de aceite. Só se avança para a próxima fase quando todos os critérios da fase atual têm evidência de que funcionam.

Toda mudança entra por branch e pull request, com verificação automática antes de ser juntada à `main`.

| Fase | Tema | Estado |
| :--- | :--- | :--- |
| 1 | Fundação: estrutura, testes, verificação automática e verificação de saúde | Entregue |
| 2 | Coletores: GDELT, Google News, RSS e fontes oficiais | Em andamento |
| 3 | Descoberta de fontes | Não iniciada |
| 4 | Processamento: normalização, repetidas, classificação e acontecimentos | Não iniciada |
| 5 | Evidências e contexto | Não iniciada |
| 6 | Relatórios | Não iniciada |
| 7 | Interface (site no GitHub Pages) | Não iniciada |
| 8 | Auditoria e operação contínua | Não iniciada |

## Para rodar no computador

Requisitos: Git, Node.js 26 (o arquivo `.nvmrc` indica a versão) e npm.

```bash
npm ci                               # instala as dependências (instalação limpa)
cp .env.example .env                 # cria a configuração local (nunca vai para o repositório)
npm run storage:init -- .local-data  # cria os dados iniciais numa pasta só sua
npm run dev                          # inicia a aplicação (hoje: confere que a base está pronta)
npm run health                       # verificação de saúde: confere tudo e registra uma execução
npm run collect -- --dry-run         # coleta de notícias sem gravar nada (ensaio)
npm run collect                      # coleta de notícias e grava em DATA_DIR
npm run audit:data -- <pasta>        # auditoria só de leitura dos dados (validação, volume, execuções)
npm test                             # testes rápidos (unitários)
npm run test:integration             # testes de integração (gravam arquivos de verdade numa pasta temporária)
npm run ci                           # typecheck + testes + build, igual à verificação automática
```

### Coleta de notícias (`npm run collect`)

| Opção | O que faz |
| :--- | :--- |
| `--collectors gdelt,googleNews,rss,officialSources` | Roda só estes coletores. Sem a opção, roda todos os que estão ligados nas configurações |
| `--dry-run` | Coleta e normaliza, mas **não grava nada** (nem o registro da execução) |
| `--limit N` | No máximo N documentos por coletor |
| `--trigger manual\|scheduled\|api` | Tipo de disparo guardado na execução. Sem a opção, é deduzido do evento do GitHub |
| `--schedule-cron "22 * * * *"` | Horário agendado que disparou a execução, para medir o atraso (D-026) |

Código de saída: `0` sucesso (ou parcial, com aviso), `1` falha, `2` configuração inválida. O guia completo, inclusive como desligar um coletor, está em [Operação](docs/operations.md).

## Documentação

- [Arquitetura](docs/architecture.md): como o sistema é dividido.
- [Formato dos dados](docs/data-model.md): como os dados são guardados no GitHub.
- [Operação](docs/operations.md): como rodar, verificar e diagnosticar problemas.
- [Decisões](docs/decisions.md): o que foi decidido e por quê.
- [Fontes](docs/sources.md): as fontes lidas, a verificação de cada feed e os termos de uso.
- Especificações: [Fase 1](docs/implementation-phase-1.md) (com o relatório de entrega) e [Fase 2](docs/implementation-phase-2.md) (fase atual).

## Tecnologias

Node.js 26, TypeScript, Vitest, Zod, GitHub Actions e GitHub Pages.
