// Entrada do PC (web). Usa o React DOM direto, com o mesmo HTML e CSS do frontend antigo:
// é isso que deixa a tela idêntica, pixel a pixel, e o download menor (sem react-native-web).
import { createRoot } from "react-dom/client";
import { ApiAlice, transporteDaConfiguracao } from "./src/nucleo";
import { AppPC } from "./src/pc/App";

const raiz = document.getElementById("app");
if (raiz) createRoot(raiz).render(<AppPC api={new ApiAlice(transporteDaConfiguracao())} />);
