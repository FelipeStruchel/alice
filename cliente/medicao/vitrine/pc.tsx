/**
 * O app do PC com a mesma alice-api de mentira do celular (falsos/servidor.ts), para mostrar as telas da
 * etapa 5 em cada estado sem subir a alice-api. ?estado= escolhe o estado do WhatsApp.
 */
import { createRoot } from "react-dom/client";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { seguirPassos } from "./falsos/passos";
import { servidorDaUrl } from "./falsos/servidor";

const raiz = document.getElementById("app");
if (raiz) createRoot(raiz).render(<AppPC api={new ApiAlice(transporteLocal("", servidorDaUrl()))} />);
seguirPassos();
