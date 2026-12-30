// O que o Expo dá no celular de verdade, trocado pelo mínimo para rodar no navegador.
export const useFonts = () => [true];
export const StatusBar = () => null;
export const getItemAsync = async () => null;
export const setItemAsync = async () => {};
export const deleteItemAsync = async () => {};
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 0;
export const hasHardwareAsync = async () => true;
export const isEnrolledAsync = async () => true;
export const SecurityLevel = { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 };
export const getEnrolledLevelAsync = async () => SecurityLevel.BIOMETRIC_STRONG;
// a folha fica esperando o sensor; com ?digital=sim ele reconhece, e com ?digital=nao, não
export const authenticateAsync = () => {
  const d = new URLSearchParams(location.search).get("digital");
  return d
    ? Promise.resolve(d === "sim" ? { success: true } : { success: false, error: "lockout" })
    : new Promise(() => {});
};
export const setStringAsync = async () => true;
export const CameraView = () => null;
export const useCameraPermissions = () => [{ granted: false }, async () => {}];
export const SafeAreaProvider = ({ children }: { children: React.ReactNode }) => children;
export const useSafeAreaInsets = () => ({ top: 44, bottom: 34, left: 0, right: 0 });
