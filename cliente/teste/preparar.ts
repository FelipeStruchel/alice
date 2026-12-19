import "@testing-library/jest-dom/vitest";
import { instalarDialogo } from "./dialogoJsdom";

if (typeof window !== "undefined") instalarDialogo(window);

// Pacotes do Expo esperam a variável global do Metro.
(globalThis as { __DEV__?: boolean }).__DEV__ = false;
