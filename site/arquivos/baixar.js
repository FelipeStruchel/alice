// Escolhe o botão de baixar do sistema de quem visita, na página inicial e em /baixar. A página já chega pronta sem
// este arquivo, com os três sistemas; ele só troca o quadro pelo do sistema certo. O próprio navegador diz qual é, e
// isso não é enviado nem guardado.

const SEM_INSTALADOR = {
  mac: ["Mac com processador Intel", "Ainda não há instalador para este Mac"],
  windows: ["Windows com processador ARM"],
  linux: ["Linux com processador ARM"],
  chromebook: ["Chromebook"],
};

/** Qual quadro mostrar: { quadro, sem }. Sem saber, quadro null, e a página fica como chegou. */
export async function reconhecer(nav) {
  const ua = nav.userAgent || "";
  const plataforma = nav.platform || "";
  if (nav.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return { quadro: "celular" };
  // O iPad se apresenta como Mac; Mac de verdade não tem tela de toque.
  const mac = /Macintosh/.test(ua);
  if (mac && nav.maxTouchPoints > 1) return { quadro: "celular" };
  if (/\bCrOS\b/.test(ua)) return { quadro: "sem", sem: "chromebook" };

  let processador = "";
  try {
    processador = (await nav.userAgentData?.getHighEntropyValues(["architecture"]))?.architecture || "";
  } catch {
    // o navegador não quis dizer: segue sem saber
  }
  const arm = processador === "arm" || /aarch64|arm/i.test(plataforma) || /aarch64|armv/i.test(ua);
  if (mac) {
    if (processador === "x86") return { quadro: "sem", sem: "mac" };
    return { quadro: processador === "arm" ? "mac" : "mac-sem-chip" };
  }
  if (/Windows NT/.test(ua)) return arm ? { quadro: "sem", sem: "windows" } : { quadro: "windows" };
  if (/Linux/.test(ua)) return arm ? { quadro: "sem", sem: "linux" } : { quadro: "linux" };
  return { quadro: null };
}

function modelo(nome) {
  return document.querySelector(`template[data-para="${nome}"]`)?.content.cloneNode(true) ?? null;
}

function preencherSem(raiz, sem) {
  const [nome, titulo = "Ainda não há instalador para este computador"] = SEM_INSTALADOR[sem];
  const por = {
    "[data-frase]": `Ainda não há instalador para ${nome}.`,
    "[data-titulo]": titulo,
    "[data-sub]": nome,
  };
  for (const [onde, texto] of Object.entries(por)) {
    const el = raiz.querySelector(onde);
    if (el) el.textContent = texto;
  }
}

function linkParaMandar() {
  return `${location.origin}/baixar`;
}

async function mandar(botao) {
  if (navigator.share) {
    try {
      await navigator.share({ title: "Baixar a Alice", url: linkParaMandar() });
      return;
    } catch (e) {
      if (e?.name === "AbortError") return; // a pessoa desistiu de mandar
    }
  }
  const caixa = botao.parentElement;
  try {
    await navigator.clipboard.writeText(linkParaMandar());
  } catch {
    // Sem copiar: deixa o endereço selecionado, para a pessoa copiar com o dedo.
    getSelection()?.selectAllChildren(caixa.querySelector("[data-endereco]"));
    return;
  }
  botao.style.background = "#E3F3EA";
  botao.style.color = "#14522F";
  botao.style.borderColor = "#E3F3EA";
  const tamanho = botao.querySelector("svg")?.getAttribute("width") ?? "18";
  botao.innerHTML = `<svg width="${tamanho}" height="${tamanho}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Link copiado`;
  caixa.querySelector("[data-mandar-nota]").textContent = "Cole numa mensagem para você mesmo e abra no computador.";
}

/** "O download começou", com o passo a passo do sistema (o mesmo da lista de instaladores). */
function mostrarComecou(sistema) {
  const painel = document.getElementById("painel");
  const novo = modelo(`comecou-${sistema}`);
  const passos = document.getElementById(`passos-${sistema}`);
  if (!painel || !novo || !passos) return false;
  novo.querySelector("[data-passos]").append(...[...passos.childNodes].map((n) => n.cloneNode(true)));
  painel.replaceChildren(novo);
  painel.classList.add("largo");
  mostrarOutro(true);
  painel.querySelector("h2").focus({ preventScroll: true });
  if (painel.getBoundingClientRect().top < 0) scrollTo(0, 0);
  return true;
}

function mostrarOutro(comPergunta) {
  const outro = document.getElementById("outro-computador");
  if (!outro) return;
  outro.hidden = false;
  outro.querySelector("[data-pergunta]").hidden = !comPergunta;
}

let ligados = false;

function ligarBotoes() {
  if (ligados) return;
  ligados = true;
  document.addEventListener("click", (e) => {
    const botao = e.target.closest?.("[data-mandar]");
    if (botao) {
      mandar(botao);
      return;
    }
    // O link baixa sozinho; aqui só troca o quadro. Com Ctrl ou o botão do meio, a pessoa quis outra coisa.
    const link = e.target.closest?.("a[data-baixar]");
    if (link && !e.ctrlKey && !e.metaKey && !e.shiftKey) setTimeout(() => mostrarComecou(link.dataset.baixar), 0);
  });
}

/** Quem clicou no botão da página inicial chega com #baixar-windows: começa o download e tira a marca do endereço,
    para recarregar a página não baixar de novo. */
function baixarPeloEndereco() {
  const sistema = /^#baixar-(windows|mac|linux)$/.exec(location.hash)?.[1];
  if (!sistema) return false;
  history.replaceState(null, "", location.pathname);
  if (!mostrarComecou(sistema)) return false;
  document.querySelector("#painel a[data-de-novo]").click();
  return true;
}

export async function iniciar(nav = navigator) {
  ligarBotoes();
  if (baixarPeloEndereco()) return;
  const { quadro, sem } = await reconhecer(nav);
  const lugar = document.getElementById("baixar-aqui") ?? document.getElementById("painel");
  const novo = quadro && modelo(quadro);
  // Se a pessoa já clicou num instalador da lista enquanto o navegador respondia, o quadro dela fica.
  if (!lugar || !novo || lugar.classList.contains("largo")) return;
  if (sem) preencherSem(novo, sem);
  lugar.replaceChildren(novo);
  if (quadro === "celular") document.documentElement.classList.add("celular");
  else mostrarOutro(quadro !== "sem");
}

if (document.querySelector("template[data-para]")) iniciar();
