import { onda } from "./icones";
import { pagina } from "./pagina";

document.getElementById("faixa")?.insertAdjacentHTML("afterbegin", onda("#FFFFFF", "#FBE38E", 30, 19, 2.4));
const marcado = () => (document.getElementById("nao-perguntar") as HTMLInputElement).checked;
document.getElementById("desligar")?.addEventListener("click", () => void pagina.sair(true, marcado()));
document.getElementById("fechar")?.addEventListener("click", () => void pagina.sair(false, marcado()));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") window.close();
});
(document.getElementById("desligar") as HTMLButtonElement).focus();
