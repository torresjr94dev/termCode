/**
 * Tauri manda cada `invoke` por su protocolo propio (`ipc://`, o
 * `http://ipc.localhost` en Windows). Si una sola petición falla, pasa a
 * `postMessage` el resto de la sesión: todo sigue funcionando, pero más lento
 * (la salida de las terminales y los bytes viajan como arreglos JSON). Solo lo
 * avisa con un `console.warn`, que en la app publicada nadie ve. Esto lleva ese
 * aviso al log, con el motivo y cuándo pasó, una vez por ventana.
 */

const TAURI_WARNING = "IPC custom protocol failed";
/** El motivo viene del webview: se acota para que no llene el log. */
const MAX_REASON = 300;

function describe(reason: unknown): string {
  const text = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
  return text.length > MAX_REASON ? `${text.slice(0, MAX_REASON)}…` : text;
}

export function reportIpcFallback(
  target: Pick<Console, "warn">,
  report: (message: string) => void,
  now: () => number = () => performance.now(),
): void {
  const original = target.warn;
  let reported = false;
  target.warn = (...args: unknown[]) => {
    original.apply(target, args);
    if (reported || typeof args[0] !== "string" || !args[0].startsWith(TAURI_WARNING)) return;
    reported = true;
    const message = `IPC: el protocolo propio de Tauri falló a los ${Math.round(now() / 1000)} s de abrir la ventana (${describe(args[1])}); sigue por postMessage, más lento.`;
    // Justo después de este aviso Tauri cambia de modo: así el log ya no prueba el protocolo roto.
    setTimeout(() => {
      try {
        report(message);
      } catch {
        // Sin log no hay a dónde avisar; la app sigue igual.
      }
    }, 0);
  };
}
