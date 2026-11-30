/**
 * Tipos de imagen que el webview sabe dibujar: el visor de archivos y la
 * vista previa de la terminal usan la misma lista.
 */

const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
  avif: "image/avif",
  tif: "image/tiff",
  tiff: "image/tiff",
};

/** Por la extensión (`null` si no es una imagen que se pueda mostrar). */
export function imageMime(path: string): string | null {
  const dot = path.lastIndexOf(".");
  return dot >= 0 ? (IMAGE_MIME[path.slice(dot + 1).toLowerCase()] ?? null) : null;
}

export const isImagePath = (path: string) => imageMime(path) !== null;

/**
 * Por los primeros bytes: la extensión de un archivo cualquiera puede mentir.
 * `null` si no se reconoce (el backend ya rechazó lo que no es imagen).
 */
export function sniffImageMime(bytes: Uint8Array): string | null {
  const starts = (...magic: number[]) => magic.every((b, i) => bytes[i] === b);
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 12) === "ftypavif" || ascii(4, 12) === "ftypavis") return "image/avif";
  if (starts(0x42, 0x4d)) return "image/bmp";
  if (starts(0, 0, 1, 0)) return "image/x-icon";
  if (starts(0x49, 0x49, 0x2a, 0) || starts(0x4d, 0x4d, 0, 0x2a)) return "image/tiff";
  return null;
}
