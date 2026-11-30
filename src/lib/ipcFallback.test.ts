import { afterEach, describe, expect, it, vi } from "vitest";
import { reportIpcFallback } from "./ipcFallback";

describe("reportIpcFallback", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("logs Tauri's fallback once, with its reason and when it happened, after Tauri switches", () => {
    vi.useFakeTimers();
    const shown: unknown[][] = [];
    const target = { warn: (...args: unknown[]) => void shown.push(args) };
    const report = vi.fn();
    reportIpcFallback(target, report, () => 12_400);

    target.warn("IPC custom protocol failed, Tauri will now use the postMessage interface instead", new TypeError("Failed to fetch"));
    target.warn("IPC custom protocol failed, Tauri will now use the postMessage interface instead", new TypeError("otra"));
    target.warn("[termCode] otra cosa");
    expect(shown).toHaveLength(3);
    expect(report).not.toHaveBeenCalled();

    vi.runAllTimers();
    expect(report).toHaveBeenCalledOnce();
    expect(report.mock.calls[0][0]).toBe(
      "IPC: el protocolo propio de Tauri falló a los 12 s de abrir la ventana (TypeError: Failed to fetch); sigue por postMessage, más lento.",
    );
  });

  it("keeps a hostile reason short and survives a broken log", () => {
    vi.useFakeTimers();
    const target = { warn: (...args: unknown[]) => void args };
    const report = vi.fn((message: string): void => {
      throw new Error(`sin log: ${message.length}`);
    });
    reportIpcFallback(target, report, () => 0);
    target.warn("IPC custom protocol failed", "x".repeat(10_000));
    expect(() => vi.runAllTimers()).not.toThrow();
    expect(report.mock.calls[0][0].length).toBeLessThan(500);
  });
});
