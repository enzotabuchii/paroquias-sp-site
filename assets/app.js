/* Mapa das paróquias da Arquidiocese de São Paulo. Dados: data/paroquias.json */
(() => {
  "use strict";

  const CORES = {
    "Sé": "#b03a2e",
    "Belém": "#1f6fb2",
    "Brasilândia": "#2e8b57",
    "Ipiranga": "#c77d12",
    "Lapa": "#7b4bb0",
    "Santana": "#0f8a8a",
  };
  const corDe = (r) => CORES[r] || "#555";

  const $ = (s) => document.querySelector(s);
  const el = (tag, props = {}, ...filhos) => {
    const n = Object.assign(document.createElement(tag), props);
    for (const f of filhos) if (f != null) n.append(f);
    return n;
  };
  const semAcento = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  const estado = { todas: [], filtradas: [], regiao: "", decanato: "", ordem: "", busca: "", local: null, ativa: null };
  const marcadores = new Map();

  // ------------------------------------------------------------ mapa
  const mapa = L.map("mapa", { zoomControl: true, preferCanvas: false }).setView([-23.56, -46.64], 11);
  L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
    maxZoom: 19,
    subdomains: "abcd",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  }).addTo(mapa);
  const grupo = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 42, spiderfyOnMaxZoom: true });
  mapa.addLayer(grupo);
  let marcaVoce = null;

  const icone = (p, ativo) => L.divIcon({
    className: "",
    html: `<div class="pino${ativo ? " ativo" : ""}" style="--cor:${corDe(p.regiao)}"></div>`,
    iconSize: ativo ? [22, 22] : [16, 16],
    iconAnchor: ativo ? [11, 11] : [8, 8],
    popupAnchor: [0, -8],
  });

  // ------------------------------------------------------------ detalhe
  function detalhe(p) {
    const n = $("#tpl-detalhe").content.firstElementChild.cloneNode(true);
    n.style.setProperty("--cor", corDe(p.regiao));
    const foto = n.querySelector(".foto");
    if (p.imagem) { foto.src = p.imagem; foto.onerror = () => (foto.hidden = true); } else foto.hidden = true;
    n.querySelector(".etiqueta").textContent = `Região ${p.regiao}${p.decanato ? " · Decanato " + p.decanato : ""}`;
    n.querySelector("h2").textContent = p.nome;

    const dl = n.querySelector("dl");
    const item = (rotulo, valor) => { if (valor) dl.append(el("dt", { textContent: rotulo }), el("dd", {}, valor)); };
    const lista = (arr) => el("ul", {}, ...arr.map((t) => el("li", { textContent: t })));

    item("Endereço", p.endereco);
    item("Pároco", p.paroco);
    if (p.ordem) item("Ordem", p.ordem);
    if (p.ano) item("Fundação", fundacao(p));
    if (p.telefones?.length) item("Telefone", el("ul", {}, ...p.telefones.map((t) => {
      const num = t.replace(/[^\d]/g, "").slice(0, 11);
      return el("li", {}, num.length >= 10 ? el("a", { href: "tel:+55" + num, textContent: t }) : t);
    })));
    if (p.email) item("E-mail", el("a", { href: "mailto:" + p.email, textContent: p.email }));
    if (p.expediente?.length) item("Secretaria", lista(p.expediente));
    if (p.missas?.length) item("Missas", lista(p.missas));
    if (p.observacao) item("Obs.", p.observacao);
    if (estado.local && p.lat) item("Distância", formatarDist(distancia(estado.local, p)));

    const acoes = n.querySelector(".acoes");
    const link = (texto, href, principal) => acoes.append(el("a", { textContent: texto, href, target: "_blank", rel: "noopener", className: principal ? "principal" : "" }));
    const destino = p.lat ? `${p.lat},${p.lng}` : encodeURIComponent(p.endereco + ", São Paulo");
    link("Como chegar", `https://www.google.com/maps/dir/?api=1&destination=${destino}`, true);
    if (p.site && /^https?:/.test(p.site)) link(/instagram/.test(p.site) ? "Instagram" : /facebook/.test(p.site) ? "Facebook" : "Site", p.site);
    for (const r of p.redes || []) if (r !== p.site && /^https?:/.test(r)) link(/instagram/.test(r) ? "Instagram" : /facebook/.test(r) ? "Facebook" : /youtube/.test(r) ? "YouTube" : "Rede social", r);
    link("Página na Arquidiocese", p.url);
    return n;
  }

  function fundacao(p) {
    const ano = p.ano;
    const idade = new Date().getFullYear() - ano;
    let txt = String(ano);
    if (/^\d{4}-\d\d-\d\d$/.test(p.fundacao || "")) {
      const [a, m, d] = p.fundacao.split("-");
      txt = `${d}/${m}/${a}`;
    }
    return `${txt} (${idade} anos)`;
  }

  // ------------------------------------------------------------ distâncias
  function distancia(a, b) {
    const R = 6371, rad = (x) => (x * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const formatarDist = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 1 : 0).replace(".", ",")} km`);

  // ------------------------------------------------------------ filtros
  function aplicar() {
    const termos = semAcento(estado.busca).split(/\s+/).filter(Boolean);
    estado.filtradas = estado.todas.filter((p) =>
      (!estado.regiao || p.regiao === estado.regiao) &&
      (!estado.decanato || p.decanato === estado.decanato) &&
      (!estado.ordem || (estado.ordem === "__diocesano" ? !p.ordem : p.ordem === estado.ordem)) &&
      termos.every((t) => p._busca.includes(t)));

    if (estado.local) {
      for (const p of estado.filtradas) p._dist = p.lat ? distancia(estado.local, p) : Infinity;
      estado.filtradas.sort((a, b) => a._dist - b._dist);
    }
    desenharLista();
    desenharMapa();
    atualizarHash();
  }

  function preencherDecanatos() {
    const sel = $("#f-decanato");
    const decs = [...new Set(estado.todas.filter((p) => !estado.regiao || p.regiao === estado.regiao).map((p) => p.decanato).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt"));
    if (!decs.includes(estado.decanato)) estado.decanato = "";
    sel.replaceChildren(el("option", { value: "", textContent: "Todos os decanatos" }), ...decs.map((d) => el("option", { value: d, textContent: d })));
    sel.value = estado.decanato;
  }

  // ------------------------------------------------------------ desenho
  function desenharLista() {
    const ol = $("#lista");
    const total = estado.todas.length, n = estado.filtradas.length;
    $("#contagem").textContent = n === total ? `${total} paróquias${estado.local ? " · ordenadas pela distância" : ""}` : `${n} de ${total} paróquias${estado.local ? " · ordenadas pela distância" : ""}`;
    if (!n) { ol.replaceChildren(el("li", { className: "vazio", textContent: "Nenhuma paróquia encontrada com esses filtros." })); return; }
    const frag = document.createDocumentFragment();
    for (const p of estado.filtradas) {
      const b = el("button", { type: "button" },
        el("span", { className: "barra" }),
        el("strong", { textContent: p.nome }),
        el("small", { textContent: [p.bairro || p.endereco, p.decanato && "Dec. " + p.decanato].filter(Boolean).join(" · ") }),
        estado.local && isFinite(p._dist) ? el("span", { className: "dist", textContent: formatarDist(p._dist) }) : null);
      b.style.setProperty("--cor", corDe(p.regiao));
      b.dataset.id = p.id;
      if (estado.ativa === p.id) b.setAttribute("aria-current", "true");
      b.addEventListener("click", () => abrir(p, true));
      frag.append(el("li", {}, b));
    }
    ol.replaceChildren(frag);
  }

  function desenharMapa() {
    grupo.clearLayers();
    const ms = estado.filtradas.filter((p) => p.lat).map((p) => marcadores.get(p.id));
    grupo.addLayers(ms);
  }

  function enquadrar() {
    const pts = estado.filtradas.filter((p) => p.lat).map((p) => [p.lat, p.lng]);
    if (pts.length) mapa.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
  }

  function abrir(p, daLista) {
    const anterior = estado.ativa && marcadores.get(estado.ativa);
    if (anterior) anterior.setIcon(icone(anterior._p, false));
    estado.ativa = p.id;
    document.querySelectorAll('.lista button[aria-current]').forEach((b) => b.removeAttribute("aria-current"));
    const botao = document.querySelector(`.lista button[data-id="${p.id}"]`);
    if (botao) { botao.setAttribute("aria-current", "true"); if (!daLista) botao.scrollIntoView({ block: "nearest" }); }
    atualizarHash();
    if (!p.lat) return;
    const m = marcadores.get(p.id);
    m.setIcon(icone(p, true));
    if (daLista) trocarVista("mapa");
    grupo.zoomToShowLayer(m, () => {
      const zoom = daLista ? Math.max(mapa.getZoom(), 15) : mapa.getZoom();
      if (mapa.getCenter().distanceTo([p.lat, p.lng]) < 1 && mapa.getZoom() === zoom) { m.openPopup(); return; }
      mapa.once("moveend", () => m.openPopup());
      mapa.setView([p.lat, p.lng], zoom);
    });
  }

  function trocarVista(v) {
    $(".app").dataset.vista = v;
    document.querySelectorAll(".alternar button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.vista === v)));
    if (v === "mapa") mapa.invalidateSize({ pan: false });
  }

  // ------------------------------------------------------------ endereço da página (#)
  function atualizarHash() {
    const q = new URLSearchParams();
    if (estado.busca) q.set("q", estado.busca);
    if (estado.regiao) q.set("regiao", estado.regiao);
    if (estado.decanato) q.set("decanato", estado.decanato);
    if (estado.ordem) q.set("ordem", estado.ordem);
    if (estado.ativa) q.set("p", estado.ativa);
    const h = q.toString();
    history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }

  function lerHash() {
    const q = new URLSearchParams(location.hash.slice(1));
    estado.busca = q.get("q") || "";
    estado.regiao = q.get("regiao") || "";
    estado.decanato = q.get("decanato") || "";
    estado.ordem = q.get("ordem") || "";
    return Number(q.get("p")) || null;
  }

  // ------------------------------------------------------------ início
  async function iniciar() {
    let dados;
    try {
      const r = await fetch("data/paroquias.json", { cache: "no-cache" });
      dados = await r.json();
    } catch (e) {
      $("#contagem").textContent = "Não foi possível carregar os dados das paróquias.";
      return;
    }
    const chave = (p) => semAcento(p.nome.replace(/^Par[óo]quia\s+/i, ""));
    estado.todas = dados.paroquias.map((p) => ({
      ...p,
      _busca: semAcento([p.nome, p.bairro, p.endereco, p.paroco, p.decanato, p.regiao, p.ordem].join(" ")),
    })).sort((a, b) => chave(a).localeCompare(chave(b), "pt"));
    $("#total").textContent = estado.todas.length;
    $("#atualizado").textContent = new Date(dados.atualizado_em).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
    if (dados.fonte) $("#fonte").href = dados.fonte;

    for (const p of estado.todas) {
      if (!p.lat) continue;
      const m = L.marker([p.lat, p.lng], { icon: icone(p, false), title: p.nome, keyboard: true });
      m._p = p;
      m.bindPopup(() => detalhe(p), { maxWidth: 340, minWidth: 260, autoPanPadding: [20, 20] });
      m.on("click", () => abrir(p, false));
      marcadores.set(p.id, m);
    }

    // Seletores
    const regioes = Object.keys(CORES).filter((r) => estado.todas.some((p) => p.regiao === r));
    $("#f-regiao").append(...regioes.map((r) => el("option", { value: r, textContent: "Região " + r })));
    const ordens = [...new Set(estado.todas.map((p) => p.ordem).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt"));
    $("#f-ordem").append(el("option", { value: "__diocesano", textContent: "Clero diocesano" }), ...ordens.map((o) => el("option", { value: o, textContent: o })));

    const legenda = $("#legenda");
    for (const r of regioes) {
      const b = el("button", { type: "button" }, el("i"), r);
      b.style.setProperty("--cor", corDe(r));
      b.dataset.regiao = r;
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", () => { definirRegiao(estado.regiao === r ? "" : r); });
      legenda.append(b);
    }

    const ativa = lerHash();
    $("#busca").value = estado.busca;
    $("#f-ordem").value = estado.ordem;
    definirRegiao(estado.regiao, true);
    if (ativa) {
      const p = estado.todas.find((x) => x.id === ativa);
      if (p) abrir(p, false);
    }
  }

  function definirRegiao(r, inicial) {
    estado.regiao = r;
    $("#f-regiao").value = r;
    document.querySelectorAll("#legenda button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.regiao === r)));
    preencherDecanatos();
    aplicar();
    if (!inicial || r || estado.decanato) enquadrar();
  }

  // Eventos
  let tempo;
  $("#busca").addEventListener("input", (e) => {
    clearTimeout(tempo);
    tempo = setTimeout(() => { estado.busca = e.target.value.trim(); aplicar(); }, 150);
  });
  $("#f-regiao").addEventListener("change", (e) => definirRegiao(e.target.value));
  $("#f-decanato").addEventListener("change", (e) => { estado.decanato = e.target.value; aplicar(); enquadrar(); });
  $("#f-ordem").addEventListener("change", (e) => { estado.ordem = e.target.value; aplicar(); });
  document.querySelectorAll(".alternar button").forEach((b) => b.addEventListener("click", () => trocarVista(b.dataset.vista)));

  $("#perto").addEventListener("click", () => {
    const botao = $("#perto");
    if (estado.local) {
      estado.local = null;
      botao.setAttribute("aria-pressed", "false");
      if (marcaVoce) { mapa.removeLayer(marcaVoce); marcaVoce = null; }
      aplicar();
      return;
    }
    if (!navigator.geolocation) { alert("Seu navegador não permite obter a localização."); return; }
    botao.disabled = true;
    navigator.geolocation.getCurrentPosition((pos) => {
      botao.disabled = false;
      estado.local = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      botao.setAttribute("aria-pressed", "true");
      marcaVoce = L.marker([estado.local.lat, estado.local.lng], {
        icon: L.divIcon({ className: "", html: '<div class="voce"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
        interactive: false, zIndexOffset: 1000,
      }).addTo(mapa);
      aplicar();
      const perto = estado.filtradas.slice(0, 5).filter((p) => p.lat).map((p) => [p.lat, p.lng]);
      mapa.fitBounds([[estado.local.lat, estado.local.lng], ...perto], { padding: [40, 40], maxZoom: 16 });
      $("#lista").scrollTop = 0;
    }, () => {
      botao.disabled = false;
      alert("Não foi possível obter sua localização. Verifique a permissão do navegador.");
    }, { enableHighAccuracy: true, timeout: 10000 });
  });

  iniciar();
})();
