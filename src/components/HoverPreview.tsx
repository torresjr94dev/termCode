import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Globe, Pin, TriangleAlert } from "lucide-react";
import { canPin, useUiStore, type PastedText } from "../store/uiStore";
import { hidePreview, keepPreview, leavePreview, loadImagePreview, type LoadedImage } from "../lib/hoverPreview";
import { checkLink } from "../lib/linkCheck";
import { IS_MAC } from "../lib/shortcuts";

/** Separación entre el ratón y la tarjeta, y entre la tarjeta y el borde de la ventana. */
const GAP = 14;
const MARGIN = 8;
const MODIFIERS = new Set(["Meta", "Control", "Shift", "Alt", "AltGraph"]);
const LINK_KEY = IS_MAC ? "⌘" : "Ctrl";

export const basename = (path: string) => path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

/** `5 líneas · 63 caracteres` (las líneas, no los saltos: `+4 lines` en Claude Code son 5). */
export function describeText(text: PastedText): string {
  const lines = text.lines + 1;
  return `${lines.toLocaleString("es-MX")} ${lines === 1 ? "línea" : "líneas"} · ${text.chars.toLocaleString("es-MX")} caracteres`;
}

/**
 * Lo que hay bajo el ratón en la terminal: una imagen (`[Image #N]` o su
 * ruta), un texto pegado aún sin enviar (`[Pasted text #N +X lines]`) o a
 * dónde lleva un enlace. No toma el foco: se sigue escribiendo. Se puede
 * llevar el ratón encima (para «Fijar»); cualquier tecla, la rueda, un clic
 * fuera o salir de ella la cierran.
 */
export const HoverPreview: React.FC = () => {
  const request = useUiStore((s) => s.hoverPreview);
  const pinPreview = useUiStore((s) => s.pinPreview);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const open = request !== null;
  useEffect(() => {
    if (!open) return;
    // Pulsar ⌘ (o Ctrl) para el ⌘-clic no la cierra; cualquier otra tecla, sí.
    const onKey = (e: KeyboardEvent) => {
      if (!MODIFIERS.has(e.key)) hidePreview();
    };
    const onDown = (e: MouseEvent) => {
      if (!(e.target instanceof Node && cardRef.current?.contains(e.target))) hidePreview();
    };
    const options = { capture: true, passive: true } as const;
    window.addEventListener("keydown", onKey, options);
    window.addEventListener("wheel", hidePreview, options);
    window.addEventListener("mousedown", onDown, options);
    window.addEventListener("blur", hidePreview);
    return () => {
      window.removeEventListener("keydown", onKey, options);
      window.removeEventListener("wheel", hidePreview, options);
      window.removeEventListener("mousedown", onDown, options);
      window.removeEventListener("blur", hidePreview);
    };
  }, [open]);

  // Al lado del ratón, hacia donde haya sitio; se recoloca si cambia de tamaño (la imagen llegó).
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || !request) return;
    const place = () => {
      const { width, height } = card.getBoundingClientRect();
      let left = request.x + GAP;
      if (left + width > window.innerWidth - MARGIN) left = request.x - GAP - width;
      let top = request.y + GAP;
      if (top + height > window.innerHeight - MARGIN) top = request.y - GAP - height;
      card.style.left = `${Math.max(MARGIN, left)}px`;
      card.style.top = `${Math.max(MARGIN, top)}px`;
      card.style.visibility = "visible";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(card);
    return () => observer.disconnect();
  }, [request]);

  if (!request) return null;
  const { target } = request;
  const pin = () => {
    const box = cardRef.current?.getBoundingClientRect();
    if (canPin(target)) pinPreview(target, box?.left ?? request.x, box?.top ?? request.y);
  };

  return (
    <div
      ref={cardRef}
      // Tiene un botón (Fijar): un tooltip no puede tener contenido interactivo.
      role="group"
      aria-label={target.kind === "link" ? "A dónde lleva el enlace" : "Vista previa"}
      data-hover-preview={target.kind}
      data-image-preview={target.kind === "image" ? target.path : undefined}
      onMouseEnter={keepPreview}
      onMouseLeave={leavePreview}
      style={{ visibility: "hidden", left: 0, top: 0 }}
      className="fixed z-[60] flex w-max max-w-[min(460px,calc(100vw-16px))] animate-fade-in flex-col overflow-hidden rounded-lg border border-[var(--glass-border)] glass"
    >
      {target.kind === "image" && <ImageBody key={target.path} path={target.path} onPin={pin} />}
      {target.kind === "text" && <TextBody text={target.text} onPin={pin} />}
      {target.kind === "link" && <LinkBody url={target.url} text={target.text} />}
    </div>
  );
};

/** Pie de la tarjeta: nombre, datos y lo que se puede hacer. */
const Footer: React.FC<{ title: string; facts?: string; hint?: string; onPin?: () => void }> = ({ title, facts, hint, onPin }) => (
  <div className="flex min-w-0 items-center gap-2 border-t border-line bg-chrome/70 py-1 pl-2.5 pr-1 font-mono text-[11px] text-ink-3">
    <span className="min-w-0 truncate text-ink-2" title={title}>
      {title}
    </span>
    {facts && <span className="shrink-0">{facts}</span>}
    <span className="ml-auto flex shrink-0 items-center gap-1 pl-2">
      {hint && <span className="pr-1">{hint}</span>}
      {onPin && (
        <button
          type="button"
          aria-label="Fijar la vista previa"
          title="Fijar: se queda mientras escribes"
          // Sin quitarle el foco a la terminal.
          onMouseDown={(e) => e.preventDefault()}
          onClick={onPin}
          className="grid size-6 place-items-center rounded text-ink-3 hover:bg-hover hover:text-ink"
        >
          <Pin size={12} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
    </span>
  </div>
);

type ImageResult = { path: string; image: LoadedImage | null; error: string | null };

const ImageBody: React.FC<{ path: string; onPin: () => void }> = ({ path, onPin }) => {
  const [result, setResult] = useState<ImageResult | null>(null);
  const [natural, setNatural] = useState<{ url: string; w: number; h: number } | null>(null);

  useEffect(() => {
    let alive = true;
    loadImagePreview(path).then(
      (image) => alive && setResult({ path, image, error: null }),
      (err: unknown) => alive && setResult({ path, image: null, error: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      alive = false;
    };
  }, [path]);

  const image = result?.image ?? null;
  const size = natural && image && natural.url === image.url ? natural : null;
  const facts = [size ? `${size.w}×${size.h}` : null, image ? formatSize(image.bytes) : null].filter(Boolean).join(" · ");

  return (
    <>
      {image ? (
        <div className="checkerboard grid place-items-center">
          <img
            src={image.url}
            alt={`Vista previa de ${basename(path)}`}
            draggable={false}
            decoding="async"
            onLoad={(e) => setNatural({ url: image.url, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            onError={() => setResult({ path, image: null, error: "El visor no pudo dibujar esta imagen." })}
            className="block max-h-[min(280px,50vh)] min-w-[48px] max-w-full object-contain"
          />
        </div>
      ) : result?.error ? (
        <p className="max-w-[280px] px-3 py-2.5 text-[12px] leading-relaxed text-ink-2">{result.error}</p>
      ) : (
        <div aria-label="Cargando la imagen" className="h-[120px] w-[200px] animate-pulse bg-hover" />
      )}
      <Footer title={basename(path)} facts={facts} hint={image ? `${LINK_KEY}-clic abre` : undefined} onPin={image ? onPin : undefined} />
    </>
  );
};

/** Líneas que caben en la tarjeta del ratón (fijado se ve entero). */
const TEXT_LINES = 14;
const TEXT_COLUMNS = 120;

const TextBody: React.FC<{ text: PastedText; onPin: () => void }> = ({ text, onPin }) => {
  const lines = text.text.split(/\r\n|\r|\n/, TEXT_LINES);
  const hidden = text.lines + 1 - lines.length;
  return (
    <>
      <pre style={{ tabSize: 4 }} className="max-w-[460px] overflow-hidden whitespace-pre px-3 py-2 font-mono text-[11px] leading-[1.5] text-ink">
        {lines.map((line) => (line.length > TEXT_COLUMNS ? `${line.slice(0, TEXT_COLUMNS)}…` : line)).join("\n")}
      </pre>
      {hidden > 0 && <p className="px-3 pb-2 text-[11px] text-ink-3">… y {hidden.toLocaleString("es-MX")} líneas más</p>}
      <Footer title="Texto pegado" facts={describeText(text)} hint={`${LINK_KEY}-clic fija`} onPin={onPin} />
    </>
  );
};

const LinkBody: React.FC<{ url: string; text: string }> = ({ url, text }) => {
  const facts = checkLink(url, text);
  if (!facts) return null;
  const warnings = [
    facts.claims && `El texto dice «${facts.claims}», pero lleva a ${facts.host}.`,
    facts.credentials && `La dirección lleva un usuario antes del dominio: el sitio de verdad es ${facts.host}.`,
    facts.idn && `Dominio con caracteres internacionales (${facts.host}): revisa que sea el que esperas.`,
    facts.insecure && "Sin cifrar (http): lo que envíes ahí se puede leer en el camino.",
  ].filter((w): w is string => Boolean(w));
  return (
    <>
      <div data-link-host={facts.host} className="flex max-w-[440px] flex-col gap-1.5 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Globe size={13} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-ink-3" />
          <span className="min-w-0 break-all text-[13px] font-medium text-ink">{facts.host}</span>
        </div>
        <p className="line-clamp-3 break-all font-mono text-[11px] leading-[1.5] text-ink-3">
          {facts.scheme}//<span className="text-ink-2">{facts.host}</span>
          {facts.rest}
        </p>
        {warnings.map((warning) => (
          <p key={warning} role="alert" className="flex items-start gap-1.5 text-[12px] leading-snug text-signal">
            <TriangleAlert size={13} strokeWidth={2} aria-hidden="true" className="mt-px shrink-0" />
            {warning}
          </p>
        ))}
      </div>
      <Footer title="Enlace" hint={`${LINK_KEY}-clic abre en el navegador`} />
    </>
  );
};
