import { StatusBar } from "expo-status-bar";
import { Text, View } from "react-native";

/** Provisório: as telas do celular entram depois da migração do PC. */
export function AppCelular() {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F4F4FA" }}>
      <Text style={{ color: "#1B1F3B" }}>Alice</Text>
      <StatusBar style="dark" />
    </View>
  );
}
