import React, { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, GripHorizontal, X, type LucideIcon } from "lucide-react";
import { useUiStore, type PastedText, type PinnedPreview } from "../store/uiStore";
import { readImage, type LoadedImage } from "../lib/hoverPreview";
import { openPath } from "../lib/bridge";
import { basename, describeText, formatSize } from "./HoverPreview";

/** Lo que queda visible de una tarjeta arrastrada fuera de la ventana (para poder traerla de vuelta). */
const VISIBLE = 96;

function clampToWindow(x: number, y: number) {
  return {
    x: Math.min(Math.max(x, VISIBLE - 400), window.innerWidth - VISIBLE),
    y: Math.min(Math.max(y, 0), window.innerHeight - 32),
  };
}

/**
 * Vistas previas fijadas: se quedan mientras escribes el prompt (una captura
 * de referencia, el texto que pegaste). Se arrastran por la cabecera, se
 * agrandan por la esquina y se cierran con su ×. Sus botones no le quitan el
 * foco a la terminal.
 */
export const PinnedPreviews: React.FC = () => {
  const pinned = useUiStore((s) => s.pinnedPreviews);
  return (
    <>
      {pinned.map((pin) => (
        <PinnedCard key={pin.id} pin={pin} />
      ))}
    </>
  );
};

const CardButton: React.FC<{ icon: LucideIcon; label: string; onClick: () => void }> = ({ icon: Icon, label, onClick }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
    className="grid size-6 shrink-0 place-items-center rounded text-ink-3 hover:bg-hover hover:text-ink"
  >
    <Icon size={12} strokeWidth={2} aria-hidden="true" />
  </button>
);

const PinnedCard: React.FC<{ pin: PinnedPreview }> = ({ pin }) => {
  const move = useUiStore((s) => s.movePinnedPreview);
  const unpin = useUiStore((s) => s.unpinPreview);
  const toast = useUiStore((s) => s.showToast);
  const cardRef = useRef<HTMLElement | null>(null);
  const { target } = pin;
  const title = target.kind === "image" ? basename(target.path) : `Texto pegado · ${describeText(target.text)}`;

  // Arrastrar por la cabecera: se mueve el elemento y al soltar se guarda (sin re-render por píxel).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest("button"))) return;
    e.preventDefault();
    const card = cardRef.current;
    if (!card) return;
    // Al frente (fijarla otra vez la pone la última).
    useUiStore.getState().pinPreview(target, pin.x, pin.y);
    const start = { x: e.clientX, y: e.clientY };
    const at = (ev: PointerEvent) => clampToWindow(pin.x + ev.clientX - start.x, pin.y + ev.clientY - start.y);
    const onMove = (ev: PointerEvent) => {
      const { x, y } = at(ev);
      card.style.left = `${x}px`;
      card.style.top = `${y}px`;
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const { x, y } = at(ev);
      move(pin.id, x, y);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const copy = (text: PastedText) => {
    navigator.clipboard.writeText(text.text).then(
      () => toast(text.truncated ? "Copiado (solo los primeros 256 KB del texto)." : "Texto copiado."),
      () => toast("No se pudo copiar el texto.", "error"),
    );
  };

  const { x, y } = clampToWindow(pin.x, pin.y);
  return (
    <section
      ref={cardRef}
      aria-label={`Vista fijada: ${title}`}
      data-pinned-preview={target.kind}
      style={{ left: x, top: y }}
      className="fixed z-[55] flex animate-pop-in flex-col overflow-hidden rounded-lg border border-[var(--glass-border)] shadow-2xl glass"
    >
      <header
        onPointerDown={onPointerDown}
        className="flex cursor-grab select-none items-center gap-1.5 border-b border-line bg-chrome/80 py-0.5 pl-2 pr-0.5 text-[11px] active:cursor-grabbing"
      >
        <GripHorizontal size={12} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ink-3" />
        <span className="min-w-0 flex-1 truncate font-mono text-ink-2" title={title}>
          {title}
        </span>
        {target.kind === "image" ? (
          <CardButton icon={ExternalLink} label="Abrir la imagen" onClick={() => void openPath({ absolute: target.path })} />
        ) : (
          <CardButton icon={Copy} label="Copiar el texto" onClick={() => copy(target.text)} />
        )}
        <CardButton icon={X} label="Quitar la vista fijada" onClick={() => unpin(pin.id)} />
      </header>
      {target.kind === "image" ? <PinnedImage path={target.path} /> : <PinnedText text={target.text} />}
    </section>
  );
};

/** Su propia copia de la imagen: la caché de la tarjeta del ratón puede soltarla en cualquier momento. */
const PinnedImage: React.FC<{ path: string }> = ({ path }) => {
  const [state, setState] = useState<{ image: LoadedImage | null; error: string | null }>({ image: null, error: null });

  useEffect(() => {
    let alive = true;
    let url: string | null = null;
    readImage(path).then(
      (image) => {
        url = image.url;
        if (alive) setState({ image, error: null });
        else URL.revokeObjectURL(image.url);
      },
      (err: unknown) => alive && setState({ image: null, error: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);

  if (state.error) return <p className="max-w-[280px] px-3 py-2.5 text-[12px] text-ink-2">{state.error}</p>;
  return (
    <div className="checkerboard grid h-[240px] min-h-[64px] w-[360px] min-w-[160px] resize place-items-center overflow-hidden">
      {state.image ? (
        <img
          src={state.image.url}
          alt={`Vista fijada de ${basename(path)}`}
          title={formatSize(state.image.bytes)}
          draggable={false}
          className="block max-h-full max-w-full object-contain"
        />
      ) : (
        <div aria-label="Cargando la imagen" className="size-full animate-pulse bg-hover" />
      )}
    </div>
  );
};

const PinnedText: React.FC<{ text: PastedText }> = ({ text }) => (
  <pre
    style={{ tabSize: 4 }}
    className="h-[240px] min-h-[64px] w-[420px] min-w-[200px] resize overflow-auto whitespace-pre px-3 py-2 font-mono text-[11px] leading-[1.5] text-ink select-text"
  >
    {text.text}
    {text.truncated && "\n… (se guardaron solo los primeros 256 KB)"}
  </pre>
);
