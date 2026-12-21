// As páginas do próprio app (menu da bandeja, Perguntar à Alice, sair, Alice desligada).
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("paginaAlice", {
  acao: (acao: string) => ipcRenderer.invoke("pagina:acao", acao),
  sair: (desligar: boolean, naoPerguntar: boolean) => ipcRenderer.invoke("pagina:sair", desligar, naoPerguntar),
  tamanho: (altura: number) => ipcRenderer.invoke("pagina:tamanho", altura),
  perguntar: (texto: string) => ipcRenderer.invoke("pagina:perguntar", texto),
  continuarNaJanela: (id: string) => ipcRenderer.invoke("pagina:continuarNaJanela", id),
  ligarEPerguntar: () => ipcRenderer.invoke("pagina:ligarEPerguntar"),
  ligar: () => ipcRenderer.invoke("app:ligar"),
  info: () => ipcRenderer.invoke("app:info"),
  estado: () => ipcRenderer.invoke("app:estado"),
  naoConfere: () => ipcRenderer.invoke("app:naoConfere"),
  continuarConferida: () => ipcRenderer.invoke("app:continuarConferida"),
  baixarTelas: () => ipcRenderer.invoke("pagina:baixarTelas"),
  copiar: (t: string) => ipcRenderer.invoke("pagina:copiar", t),
  no: (canal: string, f: (dados: unknown) => void) => {
    if (!["menu", "perguntar:abrir", "perguntar:evento"].includes(canal)) return;
    ipcRenderer.on(canal, (_e, d) => f(d));
  },
});
