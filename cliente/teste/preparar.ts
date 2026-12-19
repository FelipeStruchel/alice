import "@testing-library/jest-dom/vitest";
import { instalarDialogo } from "./dialogoJsdom";

if (typeof window !== "undefined") instalarDialogo(window);
