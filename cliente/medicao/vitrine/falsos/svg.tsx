// react-native-svg no navegador: os mesmos elementos, desenhados direto em SVG do DOM.
import { createElement } from "react";

type P = Record<string, unknown> & { children?: React.ReactNode };
const el =
  (tag: string) =>
  ({ style, ...p }: P) =>
    createElement(tag, { ...p, style: Object.assign({}, ...[style].flat(3)) });
const Svg = ({ width, height, viewBox, children, style, ...r }: P) =>
  createElement(
    "svg",
    {
      width,
      height,
      viewBox,
      xmlns: "http://www.w3.org/2000/svg",
      style: { display: "block", ...(style as object) },
      ...r,
    },
    children,
  );
export default Svg;
export { Svg };
export const Path = el("path");
export const Circle = el("circle");
export const Rect = el("rect");
export const Line = el("line");
export const G = el("g");
export const Text = el("text");
export const Defs = el("defs");
export const LinearGradient = el("linearGradient");
export const Stop = el("stop");
export const Polyline = el("polyline");
