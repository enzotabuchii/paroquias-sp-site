#!/usr/bin/env python3
"""Coleta as paróquias da Arquidiocese de São Paulo direto do site arquisp.org.br.

Fluxo:
  1. Lista todas as paróquias pela API pública do WordPress (/wp-json/wp/v2/parish).
  2. Baixa a página de cada paróquia e lê os campos (pároco, decanato, endereço,
     contatos, expediente...) e as coordenadas publicadas no JSON-LD da página.
  3. Se a página não tiver coordenadas, geocodifica o endereço no Nominatim
     (OpenStreetMap), guardando o resultado em data/geocache.json.
  4. Junta informações complementares opcionais de data/complementos.json
     (vindas da planilha original, ex.: ordem/congregação).
  5. Grava data/paroquias.json, que o site lê.

Páginas cuja data de modificação não mudou desde a última coleta são
reaproveitadas, para não sobrecarregar o site da Arquidiocese.

Uso:  python scripts/coletar.py [--tudo]   (--tudo ignora o cache e baixa tudo)
"""
from __future__ import annotations

import html
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup

BASE = "https://arquisp.org.br"
API = f"{BASE}/wp-json/wp/v2"
RAIZ = Path(__file__).resolve().parent.parent
DADOS = RAIZ / "data"
SAIDA = DADOS / "paroquias.json"
GEOCACHE = DADOS / "geocache.json"
COMPLEMENTOS = DADOS / "complementos.json"

UA = "paroquias-sp-site/1.0 (mapa de paroquias; +https://github.com/enzotabuchii/paroquias-sp-site)"
PAUSA = 0.6  # segundos entre requisições ao site da Arquidiocese

sessao = requests.Session()
sessao.headers["User-Agent"] = UA


def get(url: str, **kw) -> requests.Response:
    for tentativa in range(4):
        try:
            r = sessao.get(url, timeout=30, **kw)
            if r.status_code < 500:
                r.raise_for_status()
                return r
        except requests.RequestException as e:
            if tentativa == 3:
                raise
            print(f"  ! {e}; tentando de novo", file=sys.stderr)
        time.sleep(2 ** (tentativa + 1))
    r.raise_for_status()
    return r


def ler_json(caminho: Path, padrao):
    if caminho.exists():
        return json.loads(caminho.read_text(encoding="utf-8"))
    return padrao


def gravar_json(caminho: Path, dados) -> None:
    caminho.write_text(json.dumps(dados, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def limpar(txt: str) -> str:
    txt = html.unescape(txt or "").replace("\xa0", " ").replace("\u2019", "'")
    return re.sub(r"[ \t]+", " ", txt).strip()


def desarquivar(url: str) -> str:
    """Alguns links do site apontam para cópias do web.archive.org; devolve o original."""
    m = re.match(r"https?://web\.archive\.org/web/\d+[a-z_]*/(.+)", url or "")
    return m.group(1) if m else (url or "")


# ---------------------------------------------------------------- listagem

def listar_regioes() -> dict[int, str]:
    cats = get(f"{API}/parish_cat", params={"per_page": 100}).json()
    regioes = {}
    for c in cats:
        if c["slug"].startswith("regiao-"):
            regioes[c["id"]] = limpar(c["name"]).removeprefix("Região ").strip()
    return regioes


def listar_paroquias() -> list[dict]:
    itens, pagina = [], 1
    while True:
        r = get(f"{API}/parish", params={
            "per_page": 100, "page": pagina,
            "_fields": "id,link,title,modified,parish_cat,featured_media",
        })
        lote = r.json()
        itens.extend(lote)
        if pagina >= int(r.headers.get("X-WP-TotalPages", 1)) or not lote:
            return itens
        pagina += 1


# ---------------------------------------------------------------- página

MESES = {m: i for i, m in enumerate(
    "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(), 1)}


def ler_data(txt: str) -> tuple[str | None, int | None]:
    t = txt.lower()
    m = re.search(r"(\d{1,2})\s*(?:º|°)?\s*de\s+([a-zç]+)\s+de\s+(\d{4})", t)
    if m and m.group(2) in MESES:
        return f"{m.group(3)}-{MESES[m.group(2)]:02d}-{int(m.group(1)):02d}", int(m.group(3))
    m = re.fullmatch(r"(1[5-9]\d\d|20\d\d)(\d\d)(\d\d)", t.strip())  # 19601030
    if m and 1 <= int(m.group(2)) <= 12 and 1 <= int(m.group(3)) <= 31:
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}", int(m.group(1))
    m = re.search(r"(\d{1,2})/(\d{1,2})/(\d{4})", t)
    if m:
        return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}", int(m.group(3))
    m = re.search(r"\b(1[5-9]\d\d|20\d\d)\b", t)
    return (None, int(m.group(1))) if m else (None, None)


def linhas(no) -> list[str]:
    """Texto de um bloco, uma linha por parágrafo/quebra."""
    for br in no.find_all("br"):
        br.replace_with("\n")
    out = []
    for parte in no.get_text("\n").split("\n"):
        parte = limpar(parte)
        if parte:
            out.append(parte)
    return out


def analisar_pagina(html_txt: str) -> dict:
    sopa = BeautifulSoup(html_txt, "html.parser")
    info: dict = {}

    # Coordenadas e endereço estruturado (JSON-LD)
    for s in sopa.find_all("script", type="application/ld+json"):
        try:
            ld = json.loads(s.string or "")
        except json.JSONDecodeError:
            continue
        if isinstance(ld, dict) and ld.get("@type") == "CatholicChurch":
            geo = ld.get("geo") or {}
            try:
                lat, lng = float(geo.get("latitude")), float(geo.get("longitude"))
                if -24.2 < lat < -23.2 and -47.2 < lng < -46.2:  # dentro da Grande SP
                    info["lat"], info["lng"] = round(lat, 6), round(lng, 6)
            except (TypeError, ValueError):
                pass
            if ld.get("image"):
                info["imagem"] = ld["image"]
            if ld.get("description"):
                info["resumo"] = limpar(ld["description"])

    artigo = sopa.find("article") or sopa
    titulo = artigo.find("h1")
    if titulo:
        info["nome"] = limpar(titulo.get_text())

    # Campos: cada <h3> é seguido por um bloco com o valor
    secoes: dict[str, object] = {}
    for h3 in artigo.find_all("h3"):
        rotulo = limpar(h3.get_text()).lower()
        valor = h3.find_next_sibling()
        if valor is None or valor.name in ("h1", "h2", "h3") or not linhas(valor):
            continue  # campo vazio no site
        secoes[rotulo] = valor

    def texto(chave_parcial: str) -> list[str]:
        for k, v in secoes.items():
            if chave_parcial in k:
                return linhas(v)
        return []

    if (v := texto("pároco") or texto("administrador") or texto("reitor")):
        v = [x for x in v if len(re.sub(r"\b(pe|padre|frei|mons|dom)\b\.?", "", x, flags=re.I).strip()) > 2]
        if v:
            info["paroco"] = " / ".join(v)
    if (v := texto("fundação") or texto("criação")):
        data, ano = ler_data(v[0])
        if ano:
            info["ano"] = ano
            info["fundacao"] = data or str(ano)
    if (v := texto("decanato")):
        info["decanato"] = re.sub(r"^decanato\s+(de\s+)?", "", v[0], flags=re.I)
    if (v := texto("endereço")):
        info["endereco"] = ", ".join(v)
    if (v := texto("expediente") or texto("secretaria")):
        info["expediente"] = v
    if (v := texto("missa")):
        info["missas"] = v

    for k, bloco in secoes.items():
        if "contato" not in k:
            continue
        telefones, email, site, redes = [], None, None, []
        for a in bloco.find_all("a", href=True):
            href = desarquivar(a["href"].strip())
            if href.startswith("mailto:"):
                email = email or href[7:].split("?")[0]
            elif href.startswith("http"):
                if re.search(r"instagram|facebook|youtube|tiktok|twitter|x\.com", href):
                    redes.append(href)
                else:
                    site = site or href
            a.decompose()
        for l in linhas(bloco):
            if re.search(r"\d{4}[-\s]?\d{4}", l):
                telefones.append(l)
            elif "@" in l and not email:
                email = l
        if telefones:
            info["telefones"] = telefones
        if email:
            info["email"] = email
        if site or redes:
            info["site"] = site or redes[0]
        if redes:
            info["redes"] = redes

    return info


# ---------------------------------------------------------------- geocodificação

def geocodificar(endereco: str, cache: dict) -> tuple[float, float] | None:
    if endereco in cache:
        return tuple(cache[endereco]) if cache[endereco] else None
    time.sleep(1.1)  # política de uso do Nominatim: no máximo 1 req/s
    try:
        r = sessao.get("https://nominatim.openstreetmap.org/search", timeout=30, params={
            "q": f"{endereco}, São Paulo, SP, Brasil", "format": "json", "limit": 1,
            "countrycodes": "br",
        })
        r.raise_for_status()
        res = r.json()
    except requests.RequestException as e:
        print(f"  ! geocodificação falhou ({e})", file=sys.stderr)
        return None
    coord = [round(float(res[0]["lat"]), 6), round(float(res[0]["lon"]), 6)] if res else None
    cache[endereco] = coord
    return tuple(coord) if coord else None


# ---------------------------------------------------------------- principal

def main() -> int:
    tudo = "--tudo" in sys.argv
    DADOS.mkdir(exist_ok=True)
    anterior = {p["id"]: p for p in ler_json(SAIDA, {}).get("paroquias", [])}
    geocache = ler_json(GEOCACHE, {})
    complementos = ler_json(COMPLEMENTOS, {})

    regioes = listar_regioes()
    lista = listar_paroquias()
    print(f"{len(lista)} paróquias listadas na API")

    paroquias, baixadas, falhas = [], 0, 0
    for i, item in enumerate(lista, 1):
        cats = [regioes[c] for c in item.get("parish_cat", []) if c in regioes]
        if not cats:
            continue  # "Outras Igrejas", não é paróquia
        velho = anterior.get(item["id"])
        if velho and not tudo and velho.get("modificado") == item["modified"]:
            p = velho
        else:
            try:
                info = analisar_pagina(get(item["link"]).text)
            except requests.RequestException as e:
                print(f"  ! {item['link']}: {e}", file=sys.stderr)
                falhas += 1
                if velho:
                    paroquias.append(velho)
                continue
            baixadas += 1
            time.sleep(PAUSA)
            p = {
                "id": item["id"],
                "nome": info.pop("nome", None) or limpar(item["title"]["rendered"]),
                "regiao": cats[0],
                "url": item["link"],
                "modificado": item["modified"],
                **info,
            }
            print(f"[{i}/{len(lista)}] {p['nome']}")

        p = {k: v for k, v in p.items() if k not in ("coord_origem",)}
        if "lat" in p and not p.get("geocodificado"):
            p["coord_origem"] = "arquisp"
        elif p.get("endereco"):
            coord = geocodificar(p["endereco"], geocache)
            p.pop("lat", None), p.pop("lng", None)
            if coord:
                p["lat"], p["lng"] = coord
                p["geocodificado"] = True
                p["coord_origem"] = "openstreetmap"

        extra = complementos.get(p["url"].rstrip("/") + "/")
        if extra:
            for k, v in extra.items():
                p.setdefault(k, v)
        paroquias.append(p)

    if not paroquias or falhas > len(lista) // 4:
        print("Coleta incompleta demais; mantendo os dados anteriores.", file=sys.stderr)
        return 1

    paroquias.sort(key=lambda p: (p["regiao"], p.get("decanato") or "", p["nome"]))
    gravar_json(GEOCACHE, geocache)
    gravar_json(SAIDA, {
        "fonte": f"{BASE}/paroquias/",
        "atualizado_em": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "total": len(paroquias),
        "paroquias": paroquias,
    })
    sem = sum(1 for p in paroquias if "lat" not in p)
    print(f"OK: {len(paroquias)} paróquias ({baixadas} páginas baixadas, {sem} sem coordenadas)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
