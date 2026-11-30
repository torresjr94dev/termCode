import { sameTarget, useUiStore, type HoverPreviewRequest, type PreviewTarget } from "../store/uiStore";
import { ipc } from "./ipc";
import { imageMime, sniffImageMime } from "./images";

/**
 * Cuándo se abre y se cierra la tarjeta de lo que hay bajo el ratón en la
 * terminal (una imagen, un texto pegado, a dónde lleva un enlace), y los
 * bytes de las imágenes ya cargadas. Las tarjetas (components/HoverPreview)
 * solo dibujan.
 */

/** Pasar de largo por un enlace no abre nada. */
const SHOW_DELAY_MS = 250;
/**
 * Lo justo para llevar el ratón del enlace a la tarjeta (tiene botones), y
 * para que no parpadee cuando xterm repinta la línea del enlace (avisa
 * «salió» y «entró» otra vez).
 */
const HIDE_GRACE_MS = 220;

let showTimer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
/**
 * La tarjeta que tiene el ratón encima. Hace falta porque el orden de los avisos
 * no está garantizado: si el ratón salta del enlace directo a la tarjeta, React
 * avisa «entró en la tarjeta» (con el `mouseout` de la terminal) antes de que
 * xterm avise «salió del enlace» (con su `mouseleave`), y ese aviso tardío la
 * cerraba con el ratón encima. Es la petición, no un sí o no: si la tarjeta se
 * reemplaza o se cierra (al fijarla, por ejemplo), deja de valer sola.
 */
let pointerOn: HoverPreviewRequest | null = null;

const ui = () => useUiStore.getState();
const pointerOnCard = () => pointerOn !== null && pointerOn === ui().hoverPreview;

export function hoverPreview(target: PreviewTarget, event: MouseEvent) {
  clearTimeout(hideTimer);
  const shown = ui().hoverPreview;
  if (shown && sameTarget(shown.target, target)) return;
  clearTimeout(showTimer);
  const request = { target, x: event.clientX, y: event.clientY };
  // Con una ya abierta, la siguiente entra sin pausa: se está recorriendo una lista.
  showTimer = setTimeout(() => ui().setHoverPreview(request), shown ? 0 : SHOW_DELAY_MS);
}

/** El ratón salió de lo que la abrió (en la terminal). Con el ratón sobre la tarjeta, no la cierra. */
export function leavePreview() {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  if (ui().hoverPreview && !pointerOnCard()) hideTimer = setTimeout(hidePreview, HIDE_GRACE_MS);
}

/** El ratón llegó a la tarjeta: se queda abierta mientras esté encima. */
export function enterCard() {
  clearTimeout(hideTimer);
  pointerOn = ui().hoverPreview;
}

/** Y se fue de ella: se cierra, con el mismo margen para volver al enlace. */
export function leaveCard() {
  pointerOn = null;
  leavePreview();
}

/** Ya: una tecla, la rueda, un clic fuera o la ventana que pierde el foco. */
export function hidePreview() {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  pointerOn = null;
  ui().setHoverPreview(null);
}

export interface LoadedImage {
  url: string;
  bytes: number;
}

/** Imágenes recientes en blob URLs (recorrer varias `[Image #N]` no vuelve a leerlas). */
const MAX_CACHED = 6;
/** Y como mucho esto en memoria (cada una puede pesar hasta 30 MB); la última siempre se queda. */
const MAX_CACHED_BYTES = 64 * 1024 * 1024;
/** Una ruta cualquiera puede cambiar de contenido: pasado esto se vuelve a leer. */
const FRESH_MS = 30_000;

const loaded = new Map<string, LoadedImage & { at: number }>();
const loading = new Map<string, Promise<LoadedImage>>();

/** Lee la imagen y la deja en un blob URL nuevo (quien lo pide lo libera, salvo la caché). */
export async function readImage(path: string): Promise<LoadedImage> {
  const bytes = new Uint8Array(await ipc.imagePreview(path));
  const type = sniffImageMime(bytes) ?? imageMime(path) ?? "application/octet-stream";
  return { url: URL.createObjectURL(new Blob([bytes], { type })), bytes: bytes.byteLength };
}

function remember(path: string, entry: LoadedImage & { at: number }) {
  const previous = loaded.get(path);
  if (previous) URL.revokeObjectURL(previous.url);
  loaded.delete(path);
  loaded.set(path, entry);
  let total = 0;
  for (const cached of loaded.values()) total += cached.bytes;
  for (const [oldest, old] of loaded) {
    if (oldest === path || (loaded.size <= MAX_CACHED && total <= MAX_CACHED_BYTES)) break;
    loaded.delete(oldest);
    total -= old.bytes;
    URL.revokeObjectURL(old.url);
  }
}

/**
 * Para la tarjeta del ratón, con caché. Los errores (ya no existe, no es
 * imagen) no se guardan: la próxima vez se vuelve a mirar.
 */
export function loadImagePreview(path: string): Promise<LoadedImage> {
  const hit = loaded.get(path);
  if (hit && Date.now() - hit.at < FRESH_MS) {
    loaded.delete(path);
    loaded.set(path, hit);
    return Promise.resolve(hit);
  }
  const inFlight = loading.get(path);
  if (inFlight) return inFlight;
  const promise = readImage(path)
    .then((image) => {
      remember(path, { ...image, at: Date.now() });
      return image;
    })
    .finally(() => loading.delete(path));
  loading.set(path, promise);
  return promise;
}
