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

## Atualização semanal

O workflow `.github/workflows/atualizar-e-publicar.yml` roda toda segunda-feira
às 06:23 (horário de Brasília), executa a coleta, faz commit se algo mudou e
publica o site no GitHub Pages. Também dá para rodar na mão em
**Actions → Atualizar dados e publicar site → Run workflow**.

### Para ativar (uma vez só)

1. Leve estes arquivos para a branch `main` (merge do pull request).
2. Em **Settings → Pages**, em *Build and deployment → Source*, escolha
   **GitHub Actions**.
3. Em **Settings → Actions → General → Workflow permissions**, marque
   **Read and write permissions** (para o robô salvar os dados novos).
4. Rode o workflow uma vez em **Actions**. O endereço do site aparece no
   resumo da execução (algo como `https://enzotabuchii.github.io/paroquias-sp-site/`).

## Rodar localmente

```bash
pip install -r requirements.txt
python scripts/coletar.py          # atualiza data/paroquias.json
python -m http.server 8000         # abra http://localhost:8000
```

`python scripts/coletar.py --tudo` baixa todas as páginas de novo, ignorando o cache.

## Créditos

Dados: Arquidiocese de São Paulo. Mapa: Leaflet, OpenStreetMap e CARTO.
Projeto independente, sem vínculo oficial com a Arquidiocese.
