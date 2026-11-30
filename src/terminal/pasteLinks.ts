import type { ILink, ILinkProvider, Terminal } from "@xterm/xterm";
import type { PastedText, PreviewTarget } from "../store/uiStore";
import { fileUrisToPaths } from "./clipboard";

/**
 * Vista previa de lo que se pega en un agente.
 *
 * Claude Code resume lo pegado como `[Image #N]` y `[Pasted text #N +X lines]`.
 * Una imagen ya enviada llega como hipervínculo (OSC 8) a su copia en disco
 * (gracias a `FORCE_HYPERLINK`, ver pty-core): eso lo resuelve el
 * `linkHandler` del panel, sin adivinar nada. En la caja de entrada, antes de
 * enviar, no hay enlace: el número es estado interno del agente. Ahí termCode
 * usa lo que sí sabe, qué acaba de pegar, y mira qué resúmenes nuevos
 * aparecen junto al cursor. Ante cualquier duda no asocia nada: mejor ninguna
 * vista previa que la equivocada. (El texto, una vez enviado, Claude Code lo
 * muestra entero: ahí ya no hace falta.)
 */

export type PasteKind = "image" | "text";

export interface PasteToken {
  kind: PasteKind;
  id: number;
  /** El `+X lines` de un texto: sus saltos de línea (0 si no lo dice). */
  lines: number;
  /** Columna (0-based) donde empieza en la línea, y su largo. */
  index: number;
  length: number;
}

const TOKEN = /\[(?:Image #(\d{1,6})|Pasted text #(\d{1,6})(?: \+(\d{1,7}) lines)?)\]/g;

export function findPasteTokens(text: string): PasteToken[] {
  const out: PasteToken[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const image = m[1] !== undefined;
    out.push({
      kind: image ? "image" : "text",
      id: Number(image ? m[1] : m[2]),
      lines: Number(m[3] ?? 0),
      index: m.index ?? 0,
      length: m[0].length,
    });
  }
  return out;
}

const mayHaveTokens = (text: string) => text.includes("[Image #") || text.includes("[Pasted text #");

/** Saltos de línea como los cuenta Claude Code (`\r\n` es uno): el `+X lines` de su resumen. */
export const lineBreaks = (text: string) => (text.match(/\r\n|\r|\n/g) ?? []).length;

/** Lo que Claude Code convierte en `[Image #N]` al pegar su ruta (y nada más). */
export const isPastableImage = (path: string) => /\.(png|jpe?g|gif|webp)$/i.test(path.trim());

/** Un texto pegado se guarda hasta aquí (la vista previa muestra el principio; fijado, hasta esto). */
const MAX_TEXT = 256 * 1024;

export function pastedText(text: string): PastedText {
  return {
    text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text,
    lines: lineBreaks(text),
    chars: text.length,
    truncated: text.length > MAX_TEXT,
  };
}

/** Ruta local de un hipervínculo `file://` (de otra máquina o de otro esquema: null). */
export function localFileFromUri(uri: string): string | null {
  if (!/^file:/i.test(uri)) return null;
  return fileUrisToPaths(uri)[0] ?? null;
}

/** Los resúmenes de la pantalla: los ids de cada tipo, y los de la caja de entrada (junto al cursor). */
export interface ScreenTokens {
  all: Record<PasteKind, Set<number>>;
  nearCursor: PasteToken[];
}

/** Filas sobre el cursor que cuentan como la caja de entrada (varias líneas, varios pegados). */
const NEAR_CURSOR_ROWS = 6;

/** La pantalla, no lo que se ve al subir por el historial: no depende de dónde esté el scroll. */
export function scanScreen(term: Terminal): ScreenTokens {
  const buffer = term.buffer.active;
  const cursor = buffer.baseY + buffer.cursorY;
  const screen: ScreenTokens = { all: { image: new Set(), text: new Set() }, nearCursor: [] };
  for (let y = buffer.baseY; y < buffer.baseY + term.rows; y++) {
    const text = buffer.getLine(y)?.translateToString(true);
    if (!text || !mayHaveTokens(text)) continue;
    for (const token of findPasteTokens(text)) {
      screen.all[token.kind].add(token.id);
      if (y <= cursor && y >= cursor - NEAR_CURSOR_ROWS) screen.nearCursor.push(token);
    }
  }
  return screen;
}

/** Cuánto se espera a que el agente lea lo pegado y pinte su resumen. */
const BIND_WINDOW_MS = 4000;

/**
 * Qué resúmenes de la caja de entrada (`[Image #N]` o `[Pasted text #N …]`)
 * son qué cosa pegada por termCode.
 *
 * Claude Code numera lo de un pegado en el orden en que viene y se salta lo
 * que no pudo leer. Así que si aparecen junto al cursor tantos números nuevos
 * como cosas se pegaron (y encajan: un texto, con su número de líneas), el
 * orden coincide. Si aparecen más (otra cosa cambió a la vez), menos (algo
 * falló) o no encajan, no se asocia nada. Cada asociación vive mientras su
 * resumen siga en pantalla: un `/clear`, enviar el texto (se muestra entero)
 * o una sesión nueva la borran, y un `#1` posterior no hereda lo de antes.
 */
export class PasteBinder<V> {
  private bound = new Map<number, V>();
  private pending: { values: V[]; before: Set<number>; until: number } | null = null;

  constructor(
    private readonly kind: PasteKind,
    private readonly fits: (value: V, token: PasteToken) => boolean = () => true,
  ) {}

  /** Hay algo que vigilar en la salida. */
  get active(): boolean {
    return this.pending !== null || this.bound.size > 0;
  }

  /** Se va a pegar esto; `screen`: lo que ya había en pantalla. */
  expect(values: V[], screen: ScreenTokens, now: number) {
    if (!values.length) return;
    const onScreen = screen.all[this.kind];
    this.prune(onScreen);
    // Un pegado nuevo antes de resolver el anterior: el anterior ya no se puede atribuir.
    this.pending = { values, before: new Set(onScreen), until: now + BIND_WINDOW_MS };
  }

  /** `true` si asoció algo nuevo. */
  observe(screen: ScreenTokens, now: number): boolean {
    this.prune(screen.all[this.kind]);
    const pending = this.pending;
    if (!pending) return false;
    if (now > pending.until) {
      this.pending = null;
      return false;
    }
    const fresh = screen.nearCursor.filter((t) => t.kind === this.kind && !pending.before.has(t.id)).sort((a, b) => a.id - b.id);
    if (fresh.length < pending.values.length) return false; // aún lo está leyendo
    this.pending = null;
    if (fresh.length > pending.values.length) return false; // no se sabe cuál es cuál
    if (!fresh.every((token, i) => this.fits(pending.values[i], token))) return false;
    fresh.forEach((token, i) => this.bound.set(token.id, pending.values[i]));
    return true;
  }

  valueFor(id: number): V | null {
    return this.bound.get(id) ?? null;
  }

  reset() {
    this.bound.clear();
    this.pending = null;
  }

  private prune(onScreen: Set<number>) {
    for (const id of this.bound.keys()) if (!onScreen.has(id)) this.bound.delete(id);
  }
}

/** Imágenes: la ruta de cada una, si Claude Code la adjunta. */
export const pastedImages = () => new PasteBinder<string>("image");

/** Textos: solo si el `+X lines` del resumen es el del texto pegado. */
export const pastedTexts = () => new PasteBinder<PastedText>("text", (text, token) => token.lines === text.lines);

export interface PreviewLinkHandlers {
  hover: (target: PreviewTarget, event: MouseEvent) => void;
  leave: () => void;
  /** Clic en el enlace (quien lo recibe decide si hace falta ⌘). */
  open: (target: PreviewTarget, event: MouseEvent) => void;
}

/**
 * Los resúmenes de la pantalla como enlaces. Cada uno se resuelve al pasar el
 * ratón, no al pedirlo xterm: xterm guarda los enlaces de la línea bajo el
 * ratón y no los vuelve a pedir mientras no cambie de línea, y la asociación
 * llega un instante después de que el agente pinta el resumen. Uno sin
 * asociar no parece enlace (xterm lee las decoraciones al pasar el ratón), y
 * si la asociación llega con el ratón ya encima, se muestra en ese momento.
 * Si el agente ya lo enlazó (OSC 8, tras enviar), gana su enlace: xterm le da
 * prioridad.
 */
export class PastedContentLinks implements ILinkProvider {
  private hovered: { token: PasteToken; link: ILink; event: MouseEvent } | null = null;

  constructor(
    private readonly term: Terminal,
    private readonly lookup: (token: PasteToken) => PreviewTarget | null,
    private readonly handlers: PreviewLinkHandlers,
  ) {}

  provideLinks(bufferLineNumber: number, callback: (links: ILink[] | undefined) => void) {
    const text = this.term.buffer.active.getLine(bufferLineNumber - 1)?.translateToString(true) ?? "";
    const links: ILink[] = [];
    for (const token of mayHaveTokens(text) ? findPasteTokens(text) : []) {
      const bound = () => this.lookup(token) !== null;
      const link: ILink = {
        text: text.slice(token.index, token.index + token.length),
        range: {
          start: { x: token.index + 1, y: bufferLineNumber },
          end: { x: token.index + token.length, y: bufferLineNumber },
        },
        decorations: {
          get pointerCursor() {
            return bound();
          },
          get underline() {
            return bound();
          },
        },
        activate: (event) => {
          const target = this.lookup(token);
          if (target) this.handlers.open(target, event);
        },
        hover: (event) => {
          this.hovered = { token, link, event };
          const target = this.lookup(token);
          if (target) this.handlers.hover(target, event);
        },
        leave: () => {
          if (this.hovered?.link === link) this.hovered = null;
          this.handlers.leave();
        },
      };
      links.push(link);
    }
    callback(links.length ? links : undefined);
  }

  /** Llegó una asociación: si el ratón ya estaba sobre ese resumen, se enciende y se muestra. */
  refresh() {
    const hovered = this.hovered;
    const target = hovered ? this.lookup(hovered.token) : null;
    if (!hovered || !target) return;
    // Tras el hover, xterm convierte las decoraciones en propiedades vivas: cambiarlas repinta.
    if (hovered.link.decorations) {
      hovered.link.decorations.pointerCursor = true;
      hovered.link.decorations.underline = true;
    }
    this.handlers.hover(target, hovered.event);
  }
}

/** El texto que muestra un enlace en pantalla (un OSC 8 puede decir una cosa y llevar a otra). */
export function rangeText(term: Terminal, range: { start: { x: number; y: number }; end: { x: number; y: number } }): string {
  const parts: string[] = [];
  for (let y = range.start.y; y <= range.end.y; y++) {
    const line = term.buffer.active.getLine(y - 1);
    if (!line) continue;
    const start = y === range.start.y ? range.start.x - 1 : 0;
    const end = y === range.end.y ? range.end.x : line.length;
    parts.push(line.translateToString(true, start, end));
  }
  return parts.join("").trim();
}
