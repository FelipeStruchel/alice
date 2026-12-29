// Confere a aprovação assinada que a Alice manda junto de cada envio (contrato em docs/whatsapp.md da Alice).
//
// A Alice assina, no PC, {pedido, tipo, para, texto_sha256, aprovado_em, expira_em, onde} com Ed25519, e
// também {arquivo_sha256, arquivo_nome} quando um arquivo vai junto. Aqui
// só existe a chave pública: o worker confere de novo, por conta própria, antes de mandar qualquer coisa em
// nome do Felipe. Sem a chave pública o worker não envia nada.

import { createHash, createPublicKey, verify } from "node:crypto";

// O mesmo JSON estável da Alice (json.dumps com sort_keys, sem espaços e sem escapar acentos).
export function canonico(valor) {
  if (valor === null || typeof valor !== "object") return JSON.stringify(valor);
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  const chaves = Object.keys(valor).sort();
  return `{${chaves.map((k) => `${JSON.stringify(k)}:${canonico(valor[k])}`).join(",")}}`;
}

export const resumoTexto = (texto) => createHash("sha256").update(texto, "utf8").digest("hex");

const deB64 = (s) => Buffer.from(s, "base64url");

// Chave pública Ed25519 crua (32 bytes, base64url, como a Alice mostra) para KeyObject.
export function chavePublica(b64) {
  const crua = deB64(b64.trim());
  if (crua.length !== 32) throw new Error("a chave pública da Alice deve ter 32 bytes");
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), crua]);
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

export class AprovacaoInvalida extends Error {}

// Levanta AprovacaoInvalida se a aprovação não vale para enviar exatamente este texto, com este arquivo (`arquivo` é
// {sha256, nome}, ou null quando não vai nenhum), para esta conversa.
export function conferir(chave, aprovacao, { para, texto, arquivo = null, agora = new Date() }) {
  const dados = aprovacao?.dados;
  const assinatura = aprovacao?.assinatura;
  if (!dados || typeof dados !== "object" || typeof assinatura !== "string")
    throw new AprovacaoInvalida("sem aprovação assinada");
  let ok = false;
  try {
    ok = verify(null, Buffer.from(canonico(dados), "utf8"), chave, deB64(assinatura));
  } catch {
    ok = false;
  }
  if (!ok) throw new AprovacaoInvalida("assinatura não confere");
  if (dados.tipo !== "mensagem") throw new AprovacaoInvalida("a aprovação não é de mensagem");
  if (dados.para !== para) throw new AprovacaoInvalida("a aprovação é para outra conversa");
  if (dados.texto_sha256 !== resumoTexto(texto)) throw new AprovacaoInvalida("o texto mudou depois da aprovação");
  if ((dados.arquivo_sha256 ?? null) !== (arquivo?.sha256 ?? null) || (dados.arquivo_nome ?? null) !== (arquivo?.nome ?? null))
    throw new AprovacaoInvalida("o arquivo mudou depois da aprovação");
  const expira = Date.parse(dados.expira_em ?? "");
  if (Number.isNaN(expira)) throw new AprovacaoInvalida("aprovação sem validade");
  if (agora.getTime() >= expira) throw new AprovacaoInvalida("a aprovação venceu");
  return dados;
}

// Cada aprovação sai uma vez só: guarda o id do pedido até a validade dele passar.
export class Usadas {
  #ate = new Map();

  marcar(pedido, expiraEm, agora = Date.now()) {
    for (const [p, ate] of this.#ate) if (ate <= agora) this.#ate.delete(p);
    if (this.#ate.has(pedido)) return false;
    this.#ate.set(pedido, Date.parse(expiraEm));
    return true;
  }

  soltar(pedido) {
    this.#ate.delete(pedido);
  }
}
