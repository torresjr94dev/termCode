import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore, type PreviewTarget } from "../store/uiStore";
import { enterCard, hidePreview, hoverPreview, leaveCard, leavePreview } from "./hoverPreview";

const link: PreviewTarget = { kind: "link", url: "https://evil.example/login", text: "github.com" };
const other: PreviewTarget = { kind: "link", url: "https://ejemplo.com", text: "ejemplo.com" };
const at = { clientX: 60, clientY: 280 } as MouseEvent;
const shown = () => useUiStore.getState().hoverPreview?.target ?? null;

/** El ratón se queda sobre el enlace lo bastante para que abra la tarjeta. */
function open(target: PreviewTarget) {
  hoverPreview(target, at);
  vi.advanceTimersByTime(250);
  expect(shown()).toBe(target);
}

describe("la tarjeta del ratón", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hidePreview();
  });
  afterEach(() => {
    hidePreview();
    vi.useRealTimers();
  });

  it("closes when the pointer leaves the link for anywhere else", () => {
    open(link);
    leavePreview();
    vi.advanceTimersByTime(219);
    expect(shown()).toBe(link);
    vi.advanceTimersByTime(1);
    expect(shown()).toBeNull();
  });

  it("stays open when the pointer moves from the link onto it", () => {
    open(link);
    leavePreview();
    enterCard();
    vi.advanceTimersByTime(2000);
    expect(shown()).toBe(link);
  });

  it("stays open when the pointer jumps onto it and the terminal says it left the link afterwards", () => {
    // React avisa la entrada con el mouseout de la terminal; xterm, la salida con su mouseleave, después.
    open(link);
    enterCard();
    leavePreview();
    vi.advanceTimersByTime(2000);
    expect(shown()).toBe(link);
    leaveCard();
    vi.advanceTimersByTime(220);
    expect(shown()).toBeNull();
  });

  it("does not let an old card's mark keep a new one open", () => {
    open(link);
    enterCard();
    // Fijarla la quita sin pasar por aquí (y React no avisa la salida de lo que desmonta).
    useUiStore.getState().setHoverPreview(null);
    open(other);
    leavePreview();
    vi.advanceTimersByTime(220);
    expect(shown()).toBeNull();
  });
});
