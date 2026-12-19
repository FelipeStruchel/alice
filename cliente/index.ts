// Entrada do celular (Expo nativo).

import { registerRootComponent } from "expo";
import { getRandomValues } from "expo-crypto";
import nacl from "tweetnacl";
import { AppCelular } from "./src/celular/App";

// As chaves do pareamento precisam de números aleatórios do sistema (o tweetnacl não acha sozinho no celular).
nacl.setPRNG((x, n) => {
  const v = getRandomValues(new Uint8Array(n));
  for (let i = 0; i < n; i++) x[i] = v[i];
  v.fill(0);
});

registerRootComponent(AppCelular);
