# Fixtures (respostas reais usadas nos testes)

Todos os arquivos daqui são **respostas reais**, baixadas pelo GitHub Actions em 30/11/2026 (23:03 UTC). As exceções são `gdelt/timespan-too-short.txt` e os pedidos condicionais, baixados em 01/12/2026 (04:06 UTC). Para ficarem pequenos e sem dados pessoais:

- cada feed ficou só com os **3 primeiros itens**;
- descrições e resumos foram cortados em cerca de 350 caracteres, sem quebrar marcações; o HTML completo (`content:encoded`) saiu;
- nomes de jornalistas (`dc:creator`, `author`) viraram "Autor";
- a codificação original foi mantida (Folha e UOL são ISO-8859-1; a UOL nem tem declaração XML);
- `gdelt/normal.json` tem os 5 primeiros de 250 artigos reais, recortados do texto original.

| Pasta | Conteúdo |
| :--- | :--- |
| `rss/` | 10 veículos (RSS 2.0) |
| `atom/` | Banco Central (Atom 1.0, com BOM) |
| `official/` | Agência Brasil, Câmara, Senado e NASA |
| `google-news/` | busca em português (`pt.xml`) e busca sem resultado (`empty.xml`) |
| `gdelt/` | resposta normal, aviso de limite (`rate-limit.txt`, que veio com HTTP 429) e erro de janela curta (`timespan-too-short.txt`, que veio com HTTP 200 e `text/html`) |

As variações que a especificação pede (com `DOCTYPE`, com entidades, item sem data, link relativo, truncada, malformada, com mais itens que o limite, objeto vazio do GDELT) são **montadas nos próprios testes**, alterando estes arquivos reais. Cada teste diz qual alteração fez. Nenhuma das fontes escolhidas usa RSS 1.0, então o exemplo de RSS 1.0 dos testes é escrito à mão e está marcado como tal.
