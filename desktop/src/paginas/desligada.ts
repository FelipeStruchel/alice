import { frase } from "./frases";
import { ic, onda } from "./icones";
import { pagina } from "./pagina";

document.getElementById("logo")?.insertAdjacentHTML("afterbegin", onda("#8E92B8", "#FBE38E", 68, 44, 2));
const ligar = document.getElementById("ligar") as HTMLButtonElement;
ligar.innerHTML = `${ic("desligar", 18, 2)}Ligar a Alice`;
ligar.addEventListener("click", async () => {
  ligar.disabled = true;
  await pagina.ligar().catch(() => {});
  await pagina.acao("abrir");
});

void pagina
  .estado()
  .then((e) => {
    (document.getElementById("desde") as HTMLParagraphElement).textContent = frase(e.alice.desde, e.alice.como);
  })
  .catch(() => {});
