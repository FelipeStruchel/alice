// A janela da Alice: as telas conferidas (alice://app) ganham window.aliceApp, uma lista fechada de comandos do
// app de PC. Sem ela (no navegador ou no celular), as telas mostram Este computador só para leitura.
import { contextBridge, ipcRenderer, webUtils } from "electron";
import { paginaAlice } from "./ponte-paginas";

const chamar =
  (canal: string) =>
  (...a: unknown[]) =>
    ipcRenderer.invoke(canal, ...a);

contextBridge.exposeInMainWorld("aliceApp", {
  info: chamar("app:info"),
  estado: chamar("app:estado"),
  ligar: chamar("app:ligar"),
  desligar: chamar("app:desligar"),
  reiniciar: chamar("app:reiniciar"),
  parte: chamar("app:parte"),
  registros: chamar("app:registros"),
  sobre: chamar("app:sobre"),
  pecas: chamar("app:pecas"),
  peca: chamar("app:peca"),
  memoria: chamar("app:memoria"),
  memoriaGrafo: chamar("app:memoriaGrafo"),
  memoriaBusca: chamar("app:memoriaBusca"),
  memoriaChave: chamar("app:memoriaChave"),
  testarBanco: chamar("app:testarBanco"),
  usarBanco: chamar("app:usarBanco"),
  voltarParaPecaDoGrafo: chamar("app:voltarParaPecaDoGrafo"),
  abrirDocker: chamar("app:abrirDocker"),
  baixarDocker: chamar("app:baixarDocker"),
  memoriaMedir: chamar("app:memoriaMedir"),
  instalarPeca: chamar("app:instalarPeca"),
  config: chamar("app:config"),
  conferirConfig: chamar("app:conferirConfig"),
  salvarConfig: chamar("app:salvarConfig"),
  ajustes: chamar("app:ajustes"),
  mudarAjustes: chamar("app:mudarAjustes"),
  copiar: chamar("app:copiar"),
  abrirPasta: chamar("app:abrirPasta"),
  arquivoAbrir: chamar("app:arquivoAbrir"),
  arquivoSalvar: chamar("app:arquivoSalvar"),
  arquivoMostrar: chamar("app:arquivoMostrar"),
  arquivoCopiar: chamar("app:arquivoCopiar"),
  mostrarSalvo: chamar("app:mostrarSalvo"),
  conteudoSalvar: chamar("app:conteudoSalvar"),
  conteudoCopiarImagem: chamar("app:conteudoCopiarImagem"),
  escolherPasta: chamar("app:escolherPasta"),
  escolherPastas: chamar("app:escolherPastas"),
  abrirDoMexer: chamar("app:abrirDoMexer"),
  verOEspaco: chamar("app:verOEspaco"),
  abrirPastaLiberada: chamar("app:abrirPastaLiberada"),
  abrirPrivacidade: chamar("app:abrirPrivacidade"),
  caminhoSolto: (f: File) => webUtils.getPathForFile(f),
  aoAbrirArquivo: (f: (id: string) => void) => {
    const h = (_e: unknown, id: string) => f(id);
    ipcRenderer.on("alice:abrirArquivo", h);
    void ipcRenderer.invoke("app:arquivoPendente").then((id: string | null) => id && f(id));
    return () => ipcRenderer.removeListener("alice:abrirArquivo", h);
  },
  abrirTerminal: chamar("app:abrirTerminal"),
  procurarAtualizacao: chamar("app:procurarAtualizacao"),
  reiniciarParaAtualizar: chamar("app:reiniciarParaAtualizar"),
  naoConfere: chamar("app:naoConfere"),
  continuarConferida: chamar("app:continuarConferida"),
  aoAtualizacao: (f: (a: unknown) => void) => {
    const h = (_e: unknown, a: unknown) => f(a);
    ipcRenderer.on("alice:atualizacao", h);
    return () => ipcRenderer.removeListener("alice:atualizacao", h);
  },
  clienteOauth: chamar("app:clienteOauth"),
  importarClienteOauth: chamar("app:importarClienteOauth"),
  escolherExportacao: chamar("app:escolherExportacao"),
  voltarClienteOauth: chamar("app:voltarClienteOauth"),
  reconstrucao: chamar("app:reconstrucao"),
  estimativaGrafo: chamar("app:estimativaGrafo"),
  reconstruir: chamar("app:reconstruir"),
  nucleo: chamar("app:nucleo"),
  nucleoProcurar: chamar("app:nucleoProcurar"),
  nucleoAtualizar: chamar("app:nucleoAtualizar"),
  nucleoFicar: chamar("app:nucleoFicar"),
  versoesSozinha: chamar("app:versoesSozinha"),
  aoNucleo: (f: (e: unknown) => void) => {
    const h = (_: unknown, e: unknown) => f(e);
    ipcRenderer.on("alice:nucleo", h);
    return () => ipcRenderer.removeListener("alice:nucleo", h);
  },
  voce: chamar("app:voce"),
  mudarVoce: chamar("app:mudarVoce"),
  conta: chamar("conta:dados"),
  contaGoogle: chamar("conta:google"),
  contaAbrirGoogle: chamar("conta:abrirGoogle"),
  contaEmail: chamar("conta:email"),
  contaReenviar: chamar("conta:reenviar"),
  contaCodigo: chamar("conta:codigo"),
  contaCancelar: chamar("conta:cancelar"),
  contaSair: chamar("conta:sair"),
  contaTentar: chamar("conta:tentar"),
  pedidos: chamar("conta:pedidos"),
  responderPedido: chamar("conta:responder"),
  instEstado: chamar("inst:estado"),
  instComecar: chamar("inst:comecar"),
  instTentarBase: chamar("inst:tentarBase"),
  instMedir: chamar("inst:medir"),
  instInstalarClaude: chamar("inst:instalarClaude"),
  instEscolher: chamar("inst:escolher"),
  instEntrarClaude: chamar("inst:entrarClaude"),
  instAbrirLogin: chamar("inst:abrirLogin"),
  instCodigoClaude: chamar("inst:codigoClaude"),
  instCancelarLogin: chamar("inst:cancelarLogin"),
  instTestarModelo: chamar("inst:testarModelo"),
  instLigar: chamar("inst:ligar"),
  instConcluir: chamar("inst:concluir"),
  instEscolherPasta: chamar("inst:escolherPasta"),
  instVerRegistros: chamar("inst:verRegistros"),
  aoInstalacao: (f: (estado: unknown) => void) => {
    const h = (_e: unknown, estado: unknown) => f(estado);
    ipcRenderer.on("alice:instalacao", h);
    return () => ipcRenderer.removeListener("alice:instalacao", h);
  },
  aoMudar: (f: (estado: unknown) => void) => {
    const h = (_e: unknown, estado: unknown) => f(estado);
    ipcRenderer.on("alice:estado", h);
    return () => ipcRenderer.removeListener("alice:estado", h);
  },
});

// Alice desligada e telas que não conferem abrem nesta mesma janela como páginas do app (file://): elas
// precisam dos comandos das páginas (Ligar a Alice, Baixar de novo). As telas (alice://app) não os recebem.
if (location.protocol === "file:") contextBridge.exposeInMainWorld("paginaAlice", paginaAlice);
