/**
 * O app do celular no Chromium, pelo react-native-web, para fotografar e mostrar as telas da etapa 5 em cada
 * estado. Os dados vêm da alice-api de mentira dos testes (teste/servidorAprovacoes.ts), com os exemplos do
 * design; ?estado= escolhe o estado do WhatsApp (falsos/servidor.ts) e ?passos= abre uma tela (falsos/passos.ts).
 */
import { createRoot } from "react-dom/client";
import { falso } from "../../src/celular/arquivos/aparelho.web";
import { definirServidor } from "./falsos/conexao";
import { seguirPassos } from "./falsos/passos";
import { servidorDaUrl } from "./falsos/servidor";

// ?real: o núcleo que serve esta página (medicao/servidor.py), para as telas de arquivos
if (!new URLSearchParams(location.search).has("real")) definirServidor(servidorDaUrl());
// a medição põe aqui o que a câmera e as fotos devolvem
(globalThis as { aparelhoFalso?: unknown }).aparelhoFalso = falso;
const { AppCelular } = await import("../../src/celular/App");
const raiz = document.getElementById("raiz");
if (raiz) createRoot(raiz).render(<AppCelular />);
seguirPassos();
