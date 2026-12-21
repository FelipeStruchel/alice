// As páginas do próprio app (menu da bandeja, Perguntar à Alice, sair, Alice desligada).
import { contextBridge } from "electron";
import { paginaAlice } from "./ponte-paginas";

contextBridge.exposeInMainWorld("paginaAlice", paginaAlice);
