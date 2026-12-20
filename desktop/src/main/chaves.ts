// Chaves públicas (Ed25519, base64) que assinam as telas oficiais: as mesmas de alice.telas.CHAVES. A privada fica
// no segredo ALICE_TELAS_CHAVE_PRIVADA do GitHub Actions, gravado pelo alice-assinaturas em 20/12/2026.
// ALICE_TELAS_CHAVES (separadas por vírgula) acrescenta chaves, para desenvolver e para os testes.
export const CHAVES_TELAS: readonly string[] = ["HUcMkeKVvU1orBbgsmQbX4/4Hc8+ozejTW+UmjapgjM="];

export function chavesConfiaveis(env: NodeJS.ProcessEnv = process.env): string[] {
  const extras = (env.ALICE_TELAS_CHAVES ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  return [...CHAVES_TELAS, ...extras];
}

/** O servidor de onde vêm as telas e as atualizações do app. */
export const SERVIDOR_PADRAO = "https://alice.afrescodigital.com.br";
