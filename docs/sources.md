# Fontes

Este documento lista as fontes que o News Monitor lê, quando cada feed foi verificado e o que os termos de uso de cada uma dizem. A lista que o programa usa fica em [`config/sources.json`](../config/sources.json). Este arquivo explica a escolha.

## Como cada fonte foi verificada

- **Feed:** baixado de verdade em 30/11/2026, às 23:03 UTC, por um robô no GitHub Actions. Ele usou o mesmo identificador que o projeto vai usar (`NewsMonitor/0.2 (+https://github.com/JustAVibeCodingAddict/NewsMonitor; coleta pessoal)`). Em 01/12/2026, às 04:06 UTC, foi feito um segundo pedido para testar o aviso "nada mudou" (resposta 304).
- **robots.txt:** lido no mesmo dia, no endereço que realmente entrega o feed (depois dos redirecionamentos). Uma fonte sai da lista se o robots.txt bloqueia o caminho do feed.
- **Termos:** lidos nas páginas oficiais em 01/12/2026. Quando não consegui ler a página (o site bloqueou o leitor ou eu não achei a página), está escrito **não verificado**. Nesse caso vale só o aviso de copyright que vem dentro do próprio feed.
- **Trecho (resumo curto):** só é guardado quando os termos permitem de forma clara (decisão do dono em 30/11/2026). Nas outras fontes ficam só título, link, data e nome da fonte (campo `excerpt_allowed`).

## Fontes em uso (15)

### Veículos em português (5)

| Fonte | Feed | Verificação do feed | Termos e aviso do feed | Trecho |
| :--- | :--- | :--- | :--- | :--- |
| G1 | `https://g1.globo.com/rss/g1/` | RSS 2.0, 100 itens, robots permite, 304 funciona | Não verificado. O feed diz "© Copyright Globo Comunicação e Participações S.A." | Não |
| Folha de S.Paulo | `https://feeds.folha.uol.com.br/emcimadahora/rss091.xml` | RSS 2.0 em ISO-8859-1, 100 itens, robots permite, 304 funciona. Os links passam por `redir.folha.com.br` (ajuste `folha`) | Não verificado. O feed diz "Copyright Folha de S.Paulo. Todos os direitos reservados." | Não |
| UOL Notícias | `https://rss.uol.com.br/feed/noticias.xml` | RSS 2.0 em ISO-8859-1 sem declaração XML, 15 itens, sem robots.txt (404), 304 funciona. Datas com dia da semana em português e fuso provavelmente errado (ajuste `uol`) | Não verificado. O feed não traz aviso | Não |
| BBC News Brasil | `https://feeds.bbci.co.uk/portuguese/rss.xml` | RSS 2.0, 31 itens, robots permite, sem validadores (baixa sempre) | Não verificado. O feed diz "Copyright British Broadcasting Corporation". A página de termos da BBC não abriu no meu leitor | Não |
| Poder360 | `https://www.poder360.com.br/feed/` | RSS 2.0, 10 itens, robots permite, 304 funciona | Não verificado. O feed não traz aviso | Não |

### Veículos em inglês (5)

| Fonte | Feed | Verificação do feed | Termos e aviso do feed | Trecho |
| :--- | :--- | :--- | :--- | :--- |
| BBC News | `https://feeds.bbci.co.uk/news/rss.xml` | RSS 2.0, 35 itens, robots permite | Não verificado. O feed remete aos termos de reutilização em `bbc.co.uk/usingthebbc/terms-of-use/#15metadataandrssfeeds`, que não abriram no meu leitor | Não |
| The Guardian | `https://www.theguardian.com/world/rss` | RSS 2.0, 45 itens, robots permite, 304 funciona | Não verificado. O feed diz "All rights reserved" | Não |
| DW | `https://rss.dw.com/xml/rss-en-all` | RSS 2.0, 145 itens (67 dos últimos 7 dias), robots permite | Não verificado. O feed diz "2026 DW" | Não |
| France 24 | `https://www.france24.com/en/rss` | RSS 2.0, 24 itens, robots permite | Não verificado. O feed não traz aviso | Não |
| Euronews | `https://www.euronews.com/rss` | RSS 2.0, 50 itens, robots permite, 304 funciona | Não verificado. O feed diz "Euronews 2026" | Não |

### Fontes oficiais (5)

| Fonte | Feed | Verificação do feed | Termos | Trecho |
| :--- | :--- | :--- | :--- | :--- |
| Agência Brasil (EBC) | `https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml` | RSS 2.0, 10 itens, robots permite, 304 funciona | Página "Sobre", política de reprodução: "Reprodução autorizada para veículos de comunicação com fins jornalísticos, mediante indicação da fonte." Uso comercial exige licença. O News Monitor não é um veículo, então o trecho não é guardado | Não |
| Agência Câmara de Notícias | `https://www.camara.leg.br/noticias/rss/ultimas-noticias` | RSS 2.0, 20 itens, robots permite, 304 funciona | Guia para jornalistas: "As notícias disponíveis no portal e nas mídias digitais da Câmara podem ser reproduzidas pelos meios de comunicação, desde que citada a fonte." | Sim, com crédito |
| Agência Senado | `https://www12.senado.leg.br/noticias/rss` | RSS 2.0, 15 itens, datas em ISO 8601, robots permite, sem validadores | Política de uso: "A reprodução de matérias e fotografias é livre, desde que não haja descaracterização de conteúdo", citando a Agência Senado e o autor | Sim, com crédito |
| Banco Central do Brasil | `https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/noticias` | Atom 1.0 com BOM, 10 itens (2 dos últimos 7 dias), robots permite. Ignora o pedido condicional (sempre devolve 200) | Não verificado (não achei termos para o feed) | Não |
| NASA | `https://www.nasa.gov/feed/` | RSS 2.0, 10 itens, robots permite, 304 funciona. Os links apontam para `www.nasa.gov` e `science.nasa.gov` | Não verificado | Não |

## Serviços de busca

| Serviço | Endereço | Termos | O que é guardado |
| :--- | :--- | :--- | :--- |
| GDELT DOC 2.0 | `https://api.gdeltproject.org/api/v2/doc/doc` | Página "About": uso livre ("unlimited and unrestricted use for any academic, commercial, or governmental use"), com uma condição: "any use or redistribution of the data must include a citation to the GDELT Project and a link to this website". O site da Fase 7 precisa citar o GDELT | Título, link, domínio, idioma, país do veículo e data de detecção. A imagem (`socialimage`) não é guardada |
| Google News RSS | `https://news.google.com/rss/search` | Aviso dentro do próprio feed: "made available solely for the purpose of rendering Google News results within a personal feed reader for personal, non-commercial use. Any other use of the feed is expressly prohibited." O projeto é de uso pessoal, mas os dados ficam num repositório público. Risco aceito pelo dono em 01/12/2026 (D-027) | Título, link do Google (sem resolver), nome e domínio do veículo e data. A descrição não é usada |

**Idioma da busca.** O GDELT DOC 2.0 só procura na **tradução em inglês** das notícias (blog do GDELT, 19/12/2017, e testes reais em D-034). Por isso as consultas dele em `config/keywords.json` usam termos em inglês, e o filtro `sourcelang:` escolhe o idioma em que a notícia foi publicada. O Google News procura em português e usa as consultas `-pt` normais.

## Fontes testadas e não usadas

| Fonte | Motivo |
| :--- | :--- |
| CNN Brasil | O feed redireciona para `admin.cnnbrasil.com.br`, cujo robots.txt bloqueia tudo (`Disallow: /`) |
| ONU News (pt e en) | O robots.txt de `news.un.org` bloqueia `*/news/`, o que inclui o caminho do feed. Só libera o robô do Google (`Feedfetcher-Google`) |
| Al Jazeera | Os termos (cláusula 6) proíbem acessar o serviço com "spider", "scraper", "bot" ou outra tecnologia automatizada |
| OMS (WHO) | Feed válido, mas sem nenhum item dos últimos 7 dias (o mais novo era de 10/10/2026; vários eram de 2020) |
| NPR | O próprio feed diz "For Personal Use Only". Trocada por Euronews, porque os dados ficam públicos |
| IBGE | O site recusou o robô (403) |
| O Globo | Feed vazio, e o robots.txt bloqueia `/rss.xml` |
| Estadão, R7, SBT News | O endereço da lista devolveu 404 |
| Reservas válidas | CartaCapital, Sky News, PBS, CBS e NBC responderam bem, mas os termos não foram lidos |

Os veículos pagos da lista original (NYT, WSJ, FT, Bloomberg, The Economist) não foram testados (D-026, item 5).
