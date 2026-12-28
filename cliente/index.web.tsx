// Entrada do PC (web). Usa o React DOM direto, com o mesmo HTML e CSS do frontend antigo:
// é isso que deixa a tela idêntica, pixel a pixel, e o download menor (sem react-native-web).
// #/instalar é a primeira instalação, que só existe dentro do app de PC e não pede nada à alice-api para abrir.
import { createRoot } from "react-dom/client";
import { ApiAlice, transporteDaConfiguracao } from "./src/nucleo";
import { AppPC } from "./src/pc/App";
import { AppInstalar } from "./src/pc/instalar/TelaInstalar";

const raiz = document.getElementById("app");
const api = new ApiAlice(transporteDaConfiguracao());
if (raiz)
  createRoot(raiz).render(location.hash.startsWith("#/instalar") ? <AppInstalar api={api} /> : <AppPC api={api} />);
