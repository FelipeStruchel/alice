import * as LocalAuthentication from "expo-local-authentication";

/**
 * Pede a digital (ou o rosto, ou o PIN do aparelho) antes de um passo que não dá para desfazer.
 * Sem biometria cadastrada, cai no bloqueio de tela do próprio aparelho.
 */
export async function confirmarComDigital(motivo: string): Promise<boolean> {
  const tem = await LocalAuthentication.hasHardwareAsync();
  if (!tem) return true; // aparelho sem nenhum bloqueio: o diálogo de confirmação da tela continua valendo
  const r = await LocalAuthentication.authenticateAsync({
    promptMessage: motivo,
    cancelLabel: "Cancelar",
    disableDeviceFallback: false,
  });
  return r.success;
}
