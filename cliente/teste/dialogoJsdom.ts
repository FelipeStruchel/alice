/** O jsdom não implementa <dialog>.showModal/close; este é o comportamento mínimo que os apps usam. */
export function instalarDialogo(w: Window & typeof globalThis) {
  const proto = w.HTMLDialogElement.prototype as HTMLDialogElement & { __alice?: boolean };
  if (proto.__alice) return;
  proto.__alice = true;
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement, valor?: string) {
    if (!this.hasAttribute("open")) return;
    Object.defineProperty(this, "returnValue", { value: valor ?? "", configurable: true, writable: true });
    this.removeAttribute("open");
    this.dispatchEvent(new w.Event("close"));
  };
  const css = (w as unknown as { CSS?: { escape?: (s: string) => string } }).CSS;
  if (!css?.escape) {
    (w as unknown as { CSS: { escape: (s: string) => string } }).CSS = {
      ...(css ?? {}),
      escape: (s: string) => s.replace(/["\\]/g, "\\$&"),
    };
  }
}
