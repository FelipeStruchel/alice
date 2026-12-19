"use strict";
(() => {
  // ---------- utilidades ----------
  const h = (tag, attrs, ...filhos) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const f of filhos.flat()) if (f != null && f !== false) el.append(f);
    return el;
  };
  const svg = (inner, w = 18) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("width", w); s.setAttribute("height", w); s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.8");
    s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
    s.innerHTML = inner; // só constantes deste arquivo
    return s;
  };
  const logo = () => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("width", 34); s.setAttribute("height", 22); s.setAttribute("viewBox", "0 0 34 22"); s.setAttribute("aria-hidden", "true");
    s.innerHTML = '<path d="M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8" fill="none" stroke="#A9ADFF" stroke-width="2" stroke-linecap="round"/><circle cx="29" cy="7" r="4" fill="#FBE38E"/>';
    return s;
  };
  const fmtDia = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });
  const fmtDiaSemana = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const fmtHora = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const dia = (iso) => fmtDia.format(new Date(iso));
  const $app = document.getElementById("app");

  async function api(caminho, opcoes = {}) {
    const init = { method: opcoes.metodo || "GET", headers: {} };
    if (opcoes.corpo !== undefined) { init.body = JSON.stringify(opcoes.corpo); init.headers["Content-Type"] = "application/json"; }
    const r = await fetch(caminho, init);
    if (r.status === 204) return null;
    let dados = null;
    try { dados = await r.json(); } catch { /* sem corpo */ }
    if (!r.ok) {
      const det = dados && (dados.detail || (dados.detalhes && dados.detalhes.join("; ")) || dados.erro);
      throw new Error(typeof det === "string" ? det : "Algo deu errado. Tente de novo.");
    }
    return dados;
  }

  // ---------- diálogo de confirmação ----------
  function confirmar({ titulo, trecho, texto, rotuloSim, rotuloNao = "Manter", perigo = true, campo }) {
    return new Promise((resolve) => {
      const antes = document.activeElement;
      let entrada = null;
      const dlg = h("dialog", { "aria-labelledby": "dlg-t" },
        h("h2", { id: "dlg-t" }, titulo),
        trecho && h("p", { class: "trecho" }, trecho),
        texto && h("p", { class: "texto" }, texto),
        campo && h("div", { class: "campo dentro-dialogo" },
          h("label", { for: "dlg-campo" }, campo.rotulo),
          (entrada = h("input", { id: "dlg-campo", type: "password", autocomplete: "off", required: true }))),
        h("div", { class: "acoes" },
          h("button", { class: "btn sec", type: "button", onclick: () => dlg.close("nao") }, rotuloNao),
          h("button", { class: "btn" + (perigo ? " perigo" : ""), type: "button",
            onclick: () => { if (entrada && !entrada.value) { entrada.focus(); return; } dlg.close("sim"); } }, rotuloSim)));
      dlg.addEventListener("close", () => {
        const sim = dlg.returnValue === "sim";
        const valor = entrada ? entrada.value : undefined;
        if (entrada) entrada.value = "";
        dlg.remove();
        if (antes && antes.isConnected) antes.focus();
        resolve(sim ? (campo ? valor : true) : false);
      });
      document.body.append(dlg);
      dlg.showModal();
      (entrada || dlg.querySelector(".btn.sec")).focus();
    });
  }

  // ---------- estado e casca ----------
  let conversas = [];
  let rota = { tela: "nova" };
  let envio = null; // { cid, abortar }

  async function carregarConversas() {
    try { conversas = await api("/api/conversas"); } catch { conversas = []; }
    desenharLista();
  }

  function grupo(iso) {
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const d = new Date(iso); d.setHours(0, 0, 0, 0);
    const n = Math.round((hoje - d) / 86400000);
    return n <= 0 ? "Hoje" : n === 1 ? "Ontem" : n < 7 ? "Esta semana" : "Mais antigas";
  }

  function desenharLista() {
    const el = document.getElementById("lista");
    if (!el) return;
    el.replaceChildren();
    if (!conversas.length) { el.append(h("p", {}, "Nenhuma conversa ainda. As conversas aparecem aqui.")); return; }
    let atual = null;
    for (const c of conversas) {
      const g = grupo(c.atualizada_em);
      if (g !== atual) { el.append(h("h2", {}, g)); atual = g; }
      el.append(h("a", { href: "#/c/" + c.id, "aria-current": rota.tela === "conversa" && rota.id === c.id ? "page" : false, title: c.titulo }, c.titulo || "Conversa"));
    }
  }

  function casca() {
    $app.replaceChildren(
      h("aside", { class: "lateral" },
        h("a", { class: "marca", href: "#/", "aria-label": "Alice, início" }, logo(), h("span", {}, "alice")),
        h("a", { class: "btn-nova", href: "#/" }, "Nova conversa"),
        h("nav", { class: "lista", id: "lista", "aria-label": "Conversas" }),
        h("div", { class: "rodape-lateral" },
          h("a", { href: "#/cofre", id: "link-cofre" },
            svg('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'), "Cofre de segredos"),
          h("div", { class: "estado-local" }, h("i", { "aria-hidden": "true" }), h("span", {}, "Claude, com o seu login. Tudo fica neste computador.")))),
      h("main", { class: "principal", id: "principal", tabindex: "-1" }),
      h("div", { class: "so-leitor", role: "status", "aria-live": "polite", id: "anuncio" }));
  }

  const principal = () => document.getElementById("principal");
  const anunciar = (t) => { const a = document.getElementById("anuncio"); if (a) a.textContent = t; };

  // ---------- conversa ----------
  function saudacao() {
    const hora = new Date().getHours();
    return hora < 5 ? "Boa noite" : hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  }
  const SUGESTOES = [
    "Meu cachorro se chama Thor e o veterinário dele é o Dr. Paulo.",
    "Minha irmã Marina faz aniversário em 14 de março.",
    "Prefiro reuniões de manhã e nada marcado depois das 18h.",
  ];

  function renderMarcado(el, texto, cursor) {
    el.replaceChildren();
    const partes = texto.split(/(\[\[|\]\])/);
    let marcado = false;
    for (const p of partes) {
      if (p === "[[") { marcado = true; continue; }
      if (p === "]]") { marcado = false; continue; }
      if (!p) continue;
      el.append(marcado ? h("span", { class: "mem" }, p) : document.createTextNode(p));
    }
    if (cursor) el.append(h("span", { class: "cursor", "aria-hidden": "true" }));
  }
  const temMarca = (t) => t.includes("[[");

  function resumir(t, n = 140) { t = t.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; }

  function renderNotas(lembrancas, nota) {
    nota.replaceChildren();
    for (const l of lembrancas.slice(0, 4)) {
      let aberta = false;
      const sec = h("section", { class: "nota", "data-ep": l.episodio_id });
      const corpo = h("div", {});
      const desenhar = () => {
        corpo.replaceChildren();
        const btn = h("button", { class: "link-btn", type: "button", "aria-expanded": String(aberta),
          onclick: () => { aberta = !aberta; desenhar(); } }, aberta ? "Fechar" : "Ver o que você disse");
        corpo.append(btn);
        if (aberta) corpo.append(h("div", { class: "fonte" },
          h("p", {}, "“" + l.texto + "”"),
          h("button", { class: "link-btn perigo", type: "button", onclick: () => esquecer(l, sec) }, "Esquecer isto")));
      };
      sec.append(h("div", { class: "quando" }, "Você contou em " + dia(l.ocorreu_em)), h("p", { class: "resumo" }, resumir(l.texto)), corpo);
      desenhar();
      nota.append(sec);
    }
  }

  async function esquecer(l, sec) {
    const sim = await confirmar({
      titulo: "Esquecer esta lembrança?", trecho: "“" + l.texto + "”",
      texto: "Apago o trecho da memória e não guardo de novo, mesmo que você repita. Não dá para desfazer.",
      rotuloSim: "Esquecer", rotuloNao: "Manter" });
    if (!sim) return;
    try {
      await api("/api/memoria/" + encodeURIComponent(l.episodio_id), { metodo: "DELETE" });
      document.querySelectorAll('.nota[data-ep="' + CSS.escape(l.episodio_id) + '"]').forEach((n) => n.remove());
      anunciar("Lembrança esquecida.");
    } catch (e) {
      sec.append(h("p", { class: "msg-form ruim", role: "alert" }, "Não consegui esquecer: " + e.message));
    }
  }

  function textoDoErro(msg) {
    if (/n[ãa]o encontrado|not found|ENOENT/i.test(msg))
      return [h("strong", {}, "Não encontrei o Claude neste computador. "), "Abra o terminal, rode ", h("code", {}, "claude"), " e entre na sua conta. Depois volte e tente de novo."];
    if (/limite|limit|quota|rate|usage/i.test(msg))
      return [h("strong", {}, "A Alice não conseguiu responder. "), "O limite do seu plano do Claude acabou por agora. Sua mensagem ficou guardada, então nada se perde."];
    return [h("strong", {}, "A Alice não conseguiu responder. "), "Sua mensagem ficou guardada. " + (msg ? "Detalhe: " + resumir(msg, 200) : "")];
  }

  function blocoFelipe(texto) { return h("div", { class: "msg-felipe" }, h("p", {}, texto)); }
  function blocoAlice(texto, lembrancas) {
    const p = h("p", { class: "alice-texto" });
    const notas = h("div", { class: "notas" });
    const bloco = h("div", { class: "alice" }, p, notas);
    const atualizar = (t, cursor) => {
      renderMarcado(p, t, cursor);
      notas.hidden = !(lembrancas && lembrancas.length && temMarca(t));
    };
    if (lembrancas && lembrancas.length) renderNotas(lembrancas, notas);
    atualizar(texto, false);
    return { bloco, p, atualizar, definirNotas: (ls) => { lembrancas = ls; renderNotas(ls, notas); } };
  }

  async function telaConversa(id, { enviarTexto } = {}) {
    rota = { tela: "conversa", id };
    document.querySelectorAll(".rodape-lateral a").forEach((a) => a.removeAttribute("aria-current"));
    desenharLista();
    const raiz = principal();
    let msgs = [];
    if (id) {
      try { msgs = await api("/api/conversas/" + id + "/mensagens"); }
      catch { location.hash = "#/"; return; }
    }
    const miolo = h("div", { class: "fio-miolo" });
    const fio = h("div", { class: "fio", id: "fio" }, miolo);
    const titulo = h("h1", {}, "Nova conversa");
    const cab = h("header", { class: "cab-conversa" }, titulo, h("span", {}, capitalizar(fmtDiaSemana.format(new Date()))));
    const vazio = h("div", { class: "vazio" });
    const ta = h("textarea", { id: "msg", rows: "1", placeholder: "Escreva para a Alice", "aria-label": "Mensagem para a Alice" });
    const enviar = h("button", { class: "btn", type: "submit" }, "Enviar");
    const form = h("form", { class: "compositor" }, ta, enviar);
    const area = h("div", { class: "compositor-area" }, form,
      h("p", { class: "dica" }, "Enter envia, Shift+Enter quebra a linha. Tudo que você escreve fica guardado; senhas e chaves vão no cofre."));

    let cid = id;
    const noFim = () => { fio.scrollTop = fio.scrollHeight; };
    const perto = () => fio.scrollHeight - fio.scrollTop - fio.clientHeight < 120;

    function mostrarVazio(sim) {
      vazio.hidden = !sim; fio.hidden = sim; cab.hidden = sim;
    }
    vazio.append(h("div", { class: "vazio-miolo" },
      h("h1", {}, saudacao() + ", Felipe."),
      h("p", { class: "sub" }, "Me conte o que importa e eu guardo. Pergunte depois, em outra conversa ou em outro dia, e eu lembro."),
      h("p", { class: "chamada" }, "Para começar, toque numa frase ou escreva a sua:"),
      h("div", { class: "sugestoes" }, SUGESTOES.map((s) => h("button", { type: "button", onclick: () => { ta.value = s; ajustar(); ta.focus(); } }, s)))));

    for (const m of msgs) {
      if (m.papel === "felipe") miolo.append(blocoFelipe(m.texto));
      else miolo.append(blocoAlice(m.texto, m.lembrancas).bloco);
    }
    if (id && msgs.length) { const c = conversas.find((x) => x.id === id); titulo.textContent = (c && c.titulo) || msgs[0].texto.slice(0, 60); }
    mostrarVazio(!msgs.length);
    raiz.replaceChildren(cab, vazio, fio, area);

    function ajustar() { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 220) + "px"; }
    ta.addEventListener("input", ajustar);
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    });

    async function enviarMensagem(texto, reenviar = false) {
      if (envio) return;
      if (!cid) {
        try { cid = (await api("/api/conversas", { metodo: "POST" })).id; }
        catch (e) { miolo.append(blocoErro(e.message, null)); return; }
        history.replaceState(null, "", "#/c/" + cid);
        rota = { tela: "conversa", id: cid };
      }
      mostrarVazio(false);
      if (!reenviar) { miolo.append(blocoFelipe(texto)); titulo.textContent = titulo.textContent === "Nova conversa" ? texto.slice(0, 60) : titulo.textContent; }
      const a = blocoAlice("", null);
      a.atualizar("", true);
      miolo.append(a.bloco);
      noFim();
      enviar.disabled = true; ta.disabled = true;
      miolo.setAttribute("aria-busy", "true");
      anunciar("A Alice está respondendo.");
      envio = { cid };
      let acumulado = "", erro = null;
      try {
        const r = await fetch("/api/conversas/" + cid + "/mensagens", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(reenviar ? { reenviar: true } : { texto }) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || "Não consegui enviar.");
        const leitor = r.body.getReader(); const dec = new TextDecoder(); let buf = "";
        for (;;) {
          const { value, done } = await leitor.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n\n")) >= 0) {
            const bloco = buf.slice(0, i); buf = buf.slice(i + 2);
            const ev = /^event: (.+)$/m.exec(bloco)?.[1];
            const dados = JSON.parse(/^data: (.+)$/m.exec(bloco)?.[1] || "{}");
            if (ev === "lembrancas") a.definirNotas(dados.itens);
            else if (ev === "texto") { const colar = perto(); acumulado += dados.texto; a.atualizar(acumulado, true); if (colar) noFim(); }
            else if (ev === "erro") erro = dados.mensagem;
          }
        }
      } catch (e) { erro = erro || e.message; }
      envio = null;
      miolo.removeAttribute("aria-busy");
      enviar.disabled = false; ta.disabled = false;
      a.atualizar(acumulado, false);
      if (erro) {
        if (!acumulado) a.bloco.remove();
        miolo.append(blocoErro(erro, () => { miolo.lastElementChild.remove(); enviarMensagem("", true); }));
        anunciar("A Alice não conseguiu responder.");
      } else anunciar("Resposta pronta.");
      noFim();
      ta.focus();
      carregarConversas();
    }

    function blocoErro(msg, tentar) {
      return h("div", { class: "erro", role: "alert" }, h("p", {}, textoDoErro(msg)),
        tentar && h("div", { class: "acao-erro" }, h("button", { class: "btn", type: "button", onclick: tentar }, "Tentar de novo")));
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const t = ta.value.trim();
      if (!t || envio) return;
      ta.value = ""; ajustar();
      enviarMensagem(t);
    });

    requestAnimationFrame(() => { noFim(); ta.focus(); });
    if (enviarTexto) enviarMensagem(enviarTexto);
  }
  const capitalizar = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- cofre ----------
  const TIPOS = { chave_api: "Chave de API", token: "Token", senha: "Senha", outro: "Outro" };

  async function telaCofre() {
    rota = { tela: "cofre" };
    desenharLista();
    document.querySelectorAll(".rodape-lateral a").forEach((a) => a.setAttribute("aria-current", "page"));
    const raiz = principal();
    const lista = h("ul", { class: "segredos" });
    const usos = h("ul", { class: "usos" });
    const msg = h("p", { class: "msg-form", role: "status" });

    async function recarregar() {
      let segs = [], hist = [];
      try { [segs, hist] = await Promise.all([api("/api/cofre"), api("/api/cofre/historico")]); }
      catch (e) { lista.replaceChildren(h("li", {}, h("span", { class: "vazio-lista" }, "Não consegui abrir o cofre: " + e.message))); return; }
      lista.replaceChildren();
      if (!segs.length) lista.append(h("li", {}, h("span", { class: "vazio-lista" }, "Nenhum segredo guardado. Cadastre o primeiro ao lado: o valor fica cifrado neste computador.")));
      for (const s of segs) {
        const trocado = s.criado_em === s.rotacionado_em ? "Guardado em " : "Trocado em ";
        const extra = [trocado + dia(s.rotacionado_em)];
        if (s.validade) extra.push("Vence em " + dia(s.validade));
        lista.append(h("li", {},
          h("div", { class: "info" },
            h("div", { class: "nome" }, s.nome),
            h("div", { class: "meta" }, [s.descricao, TIPOS[s.tipo] || s.tipo].filter(Boolean).join(" · ")),
            h("div", { class: "meta pequeno" }, extra.join(" · "))),
          h("button", { class: "btn sec pequeno", type: "button", onclick: () => trocar(s) }, "Trocar valor"),
          h("button", { class: "btn texto-perigo", type: "button", onclick: () => apagar(s) }, "Apagar")));
      }
      usos.replaceChildren();
      if (!hist.length) usos.append(h("li", {}, "Nenhum uso ainda."));
      for (const u of hist.slice(0, 8)) usos.append(h("li", {}, fmtHora.format(new Date(u.em)) + " · " + u.nome + " · " + u.quem + ", " + u.motivo));
    }

    async function trocar(s) {
      const v = await confirmar({ titulo: "Trocar o valor de " + s.nome, texto: "O valor antigo é apagado. O novo fica cifrado e não volta a aparecer.",
        rotuloSim: "Trocar valor", rotuloNao: "Cancelar", perigo: false, campo: { rotulo: "Novo valor" } });
      if (!v) return;
      try { await api("/api/cofre/" + encodeURIComponent(s.nome) + "/valor", { metodo: "PUT", corpo: { valor: v } }); await recarregar(); anunciar("Valor trocado."); }
      catch (e) { aviso("Não consegui trocar: " + e.message, true); }
    }
    async function apagar(s) {
      const sim = await confirmar({ titulo: "Apagar " + s.nome + "?", texto: "O valor sai do cofre e não dá para recuperar.", rotuloSim: "Apagar", rotuloNao: "Manter" });
      if (!sim) return;
      try { await api("/api/cofre/" + encodeURIComponent(s.nome), { metodo: "DELETE" }); await recarregar(); anunciar("Segredo apagado."); }
      catch (e) { aviso("Não consegui apagar: " + e.message, true); }
    }
    function aviso(t, ruim) { msg.textContent = t; msg.className = "msg-form " + (ruim ? "ruim" : "boa"); }

    const nome = h("input", { id: "nome", type: "text", placeholder: "openai", required: true, maxlength: "80", autocomplete: "off" });
    const tipo = h("select", { id: "tipo" }, Object.entries(TIPOS).map(([k, v]) => h("option", { value: k }, v)));
    const desc = h("input", { id: "desc", type: "text", placeholder: "Chave pessoal", maxlength: "300", autocomplete: "off" });
    const valor = h("input", { id: "valor", type: "password", required: true, autocomplete: "new-password" });
    const form = h("form", { class: "form-segredo" },
      h("h2", {}, "Novo segredo"),
      h("div", { class: "campo" }, h("label", { for: "nome" }, "Nome"), nome),
      h("div", { class: "campo" }, h("label", { for: "tipo" }, "Tipo"), tipo),
      h("div", { class: "campo" }, h("label", { for: "desc" }, "Para que serve"), desc),
      h("div", { class: "campo" }, h("label", { for: "valor" }, "Valor"), valor,
        h("span", { class: "ajuda" }, "Fica cifrado neste computador e não volta a aparecer, nem aqui nem para a Alice.")),
      h("button", { class: "btn", type: "submit" }, "Guardar no cofre"), msg);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const corpo = { nome: nome.value.trim(), valor: valor.value, tipo: tipo.value, descricao: desc.value.trim() };
      valor.value = ""; // o valor não fica na tela depois do envio
      try {
        await api("/api/cofre", { metodo: "POST", corpo });
        nome.value = ""; desc.value = "";
        aviso("Guardado no cofre.", false); anunciar("Segredo guardado.");
        await recarregar();
      } catch (err) { aviso(err.message + " Digite o valor de novo.", true); }
      corpo.valor = "";
    });

    raiz.replaceChildren(h("div", { class: "pagina" }, h("div", { class: "pagina-miolo" },
      h("div", { class: "col-lista" },
        h("h1", {}, "Cofre de segredos"),
        h("p", { class: "lide" }, "A Alice sabe que estes segredos existem, mas nunca vê o valor. Só o programa no seu computador usa, e cada uso fica no histórico."),
        lista, h("h2", {}, "Últimos usos"), usos),
      form)));
    recarregar();
  }

  // ---------- rotas ----------
  function rotear() {
    const hash = location.hash.replace(/^#/, "") || "/";
    if (hash === "/cofre") telaCofre();
    else if (hash.startsWith("/c/")) telaConversa(decodeURIComponent(hash.slice(3)));
    else telaConversa(null);
  }
  window.addEventListener("hashchange", () => {
    if (!envio) return rotear();
    // não troca de tela no meio de uma resposta: volta o endereço para a conversa atual
    history.replaceState(null, "", rota.tela === "conversa" && rota.id ? "#/c/" + rota.id : "#/");
  });

  casca();
  carregarConversas().then(rotear);
})();
