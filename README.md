# Paróquias de São Paulo

Mapa interativo das paróquias católicas da Arquidiocese de São Paulo, com busca,
filtros por região episcopal, decanato e ordem religiosa, botão "Perto de mim"
e ficha de cada paróquia (endereço, pároco, telefones, e-mail, horário da
secretaria, links e rota no Google Maps).

## De onde vêm os dados

Os dados são coletados direto do site da Arquidiocese
([arquisp.org.br/paroquias](https://arquisp.org.br/paroquias/)) pelo script
`scripts/coletar.py`:

1. lista todas as paróquias pela API pública do WordPress do site;
2. lê a página de cada uma (pároco, fundação, decanato, endereço, contatos,
   expediente) e as coordenadas que o próprio site publica;
3. se faltar coordenada, geocodifica o endereço no OpenStreetMap (Nominatim);
4. acrescenta o que veio só da planilha original (`data/complementos.json`:
   ordem/congregação, bairro e observações);
5. grava `data/paroquias.json`, que o site lê.

Páginas que não mudaram desde a última coleta não são baixadas de novo.

## Atualização semanal e publicação

O workflow `.github/workflows/atualizar-e-publicar.yml` roda toda segunda-feira
às 06:23 (horário de Brasília), executa a coleta e faz commit se algo mudou.
Também dá para rodar na mão em
**Actions → Atualizar dados e publicar site → Run workflow**.

O site é publicado pela Vercel (projeto `paroquias-sp`), ligada a este
repositório: cada push no branch de produção, inclusive o commit semanal dos
dados, gera um deploy novo. O `vercel.json` serve o site como estático, sem
build, e o `.vercelignore` deixa de fora o script de coleta e o
`requirements.txt`, para a Vercel não tratar o projeto como app Python.

## Rodar localmente

```bash
pip install -r requirements.txt
python scripts/coletar.py          # atualiza data/paroquias.json
python -m http.server 8000         # abra http://localhost:8000
```

`python scripts/coletar.py --tudo` baixa todas as páginas de novo, ignorando o cache.

## Créditos

Dados: Arquidiocese de São Paulo. Mapa: Leaflet e OpenStreetMap.
Projeto independente, sem vínculo oficial com a Arquidiocese.
