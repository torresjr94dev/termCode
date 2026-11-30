import { describe, expect, it } from "vitest";
import { findPasteTokens, isPastableImage, lineBreaks, localFileFromUri, pastedImages, pastedText, pastedTexts, type PasteToken, type ScreenTokens } from "./pasteLinks";
import { isRemoteCommand } from "./commands";
import { imageMime, sniffImageMime } from "../lib/images";
import { checkLink } from "../lib/linkCheck";

const img = (id: number): PasteToken => ({ kind: "image", id, lines: 0, index: 0, length: 0 });
const txt = (id: number, lines: number): PasteToken => ({ kind: "text", id, lines, index: 0, length: 0 });

/** Pantalla con estos resúmenes; `away`: los que están lejos del cursor (el historial). */
function screen(near: PasteToken[], away: PasteToken[] = []): ScreenTokens {
  const all: ScreenTokens["all"] = { image: new Set(), text: new Set() };
  for (const t of [...near, ...away]) all[t.kind].add(t.id);
  return { all, nearCursor: near };
}

describe("findPasteTokens", () => {
  it("finds Claude Code's placeholders with their column and line count", () => {
    expect(findPasteTokens("❯ [Image #1] [Pasted text #2 +41 lines] [Pasted text #3] mira")).toEqual([
      { kind: "image", id: 1, lines: 0, index: 2, length: 10 },
      { kind: "text", id: 2, lines: 41, index: 13, length: 26 },
      { kind: "text", id: 3, lines: 0, index: 40, length: 16 },
    ]);
  });

  it("ignores look-alikes", () => {
    expect(findPasteTokens("[Image] [Image #] [image #1] [Pasted text] [...Truncated text #1 +3 lines...]")).toEqual([]);
  });
});

describe("lineBreaks / pastedText", () => {
  it("counts line breaks as Claude Code does (its +X lines)", () => {
    expect(lineBreaks("uno\ndos\r\ntres\rcuatro\ncinco")).toBe(4);
    expect(lineBreaks("una sola")).toBe(0);
  });

  it("keeps at most 256 KB but remembers the real size", () => {
    const big = "x\n".repeat(200_000);
    const t = pastedText(big);
    expect(t.truncated).toBe(true);
    expect(t.text.length).toBe(256 * 1024);
    expect([t.chars, t.lines]).toEqual([400_000, 200_000]);
  });
});

describe("isPastableImage", () => {
  it("matches only what Claude Code turns into [Image #N]", () => {
    expect(isPastableImage("/cache/pegados/captura-1.png")).toBe(true);
    expect(isPastableImage("C:\\x\\FOTO.JPEG")).toBe(true);
    // termCode guarda TIFF/BMP con su extensión real; Claude Code no los adjunta.
    expect(isPastableImage("/cache/pegados/captura-2.tiff")).toBe(false);
    expect(isPastableImage("/a/informe.pdf")).toBe(false);
  });
});

describe("localFileFromUri", () => {
  it("takes local file links and nothing else", () => {
    expect(localFileFromUri("file:///private/tmp/claude-501/s/images/1.png")).toBe("/private/tmp/claude-501/s/images/1.png");
    expect(localFileFromUri("file://localhost/Users/a/Mi%20captura.png")).toBe("/Users/a/Mi captura.png");
    expect(localFileFromUri("file:///C:/Users/a/x.png")).toBe("C:\\Users\\a\\x.png");
    // De otra máquina (ls --hyperlink en un servidor), web u otros esquemas: no.
    expect(localFileFromUri("file://servidor/home/a/x.png")).toBeNull();
    expect(localFileFromUri("https://example.com/x.png")).toBeNull();
    expect(localFileFromUri("vscode://file/x.png")).toBeNull();
  });
});

describe("pasted images", () => {
  const capture = "/cache/pegados/captura-1.png";

  it("binds the new placeholder next to the cursor to the pasted image", () => {
    const images = pastedImages();
    images.expect([capture], screen([]), 0);
    images.observe(screen([]), 50); // el agente aún lee el archivo
    expect(images.valueFor(1)).toBeNull();
    images.observe(screen([img(1)]), 120);
    expect(images.valueFor(1)).toBe(capture);
  });

  it("binds several images of one paste in paste order (Claude Code numbers them so)", () => {
    const images = pastedImages();
    images.expect(["/a/1.png", "/a/2.jpg"], screen([img(3)]), 0);
    images.observe(screen([img(3), img(4)]), 100); // solo una pintada todavía
    expect(images.valueFor(4)).toBeNull();
    images.observe(screen([img(3), img(4), img(5)]), 200);
    expect([images.valueFor(4), images.valueFor(5), images.valueFor(3)]).toEqual(["/a/1.png", "/a/2.jpg", null]);
  });

  it("binds nothing when more placeholders appear than images were pasted", () => {
    const images = pastedImages();
    images.expect([capture], screen([]), 0);
    images.observe(screen([img(1), img(2)]), 100);
    expect(images.valueFor(1)).toBeNull();
    expect(images.valueFor(2)).toBeNull();
    expect(images.active).toBe(false);
  });

  it("ignores placeholders away from the input box (the transcript scrolling)", () => {
    const images = pastedImages();
    images.expect([capture], screen([]), 0);
    images.observe(screen([], [img(7)]), 100);
    expect(images.valueFor(7)).toBeNull();
    images.observe(screen([img(8)], [img(7)]), 200);
    expect(images.valueFor(8)).toBe(capture);
  });

  it("gives up when the agent never shows the image (it could not read it)", () => {
    const images = pastedImages();
    images.expect([capture], screen([]), 0);
    images.observe(screen([]), 5000);
    images.observe(screen([img(1)]), 5100);
    expect(images.valueFor(1)).toBeNull();
  });

  it("forgets a binding once its placeholder leaves the screen (/clear, new session)", () => {
    const images = pastedImages();
    images.expect([capture], screen([]), 0);
    images.observe(screen([img(1)]), 100);
    images.observe(screen([]), 5000);
    expect(images.active).toBe(false);
    // Un #1 nuevo pegado con el Ctrl+V del propio agente no hereda la imagen vieja.
    images.observe(screen([img(1)]), 6000);
    expect(images.valueFor(1)).toBeNull();
  });

  it("a second paste before the first resolves only binds what is unambiguous", () => {
    const images = pastedImages();
    images.expect(["/a/1.png"], screen([]), 0);
    images.expect(["/a/2.png"], screen([]), 10); // el #1 aún no se veía
    images.observe(screen([img(1), img(2)]), 200);
    expect(images.valueFor(1)).toBeNull();
    expect(images.valueFor(2)).toBeNull();
  });

  it("does not care about pasted text placeholders (and vice versa)", () => {
    const images = pastedImages();
    images.expect([capture], screen([]), 0);
    images.observe(screen([txt(1, 4), img(2)]), 100);
    expect(images.valueFor(2)).toBe(capture);
  });

  it("reset forgets everything (the shell prompt came back)", () => {
    const images = pastedImages();
    images.expect([capture], screen([]), 0);
    images.observe(screen([img(1)]), 100);
    images.reset();
    expect(images.valueFor(1)).toBeNull();
    expect(images.active).toBe(false);
  });
});

describe("pasted texts", () => {
  const five = pastedText("uno\ndos\ntres\ncuatro\ncinco");

  it("binds [Pasted text #N +X lines] when X is the pasted text's line breaks", () => {
    const texts = pastedTexts();
    texts.expect([five], screen([]), 0);
    texts.observe(screen([txt(1, 4)]), 100);
    expect(texts.valueFor(1)).toBe(five);
  });

  it("binds nothing when the line count does not match (it is another paste)", () => {
    const texts = pastedTexts();
    texts.expect([five], screen([]), 0);
    texts.observe(screen([txt(1, 9)]), 100);
    expect(texts.valueFor(1)).toBeNull();
    expect(texts.active).toBe(false);
  });

  it("forgets it once sent (Claude Code then shows the whole text)", () => {
    const texts = pastedTexts();
    texts.expect([five], screen([]), 0);
    texts.observe(screen([txt(1, 4)]), 100);
    texts.observe(screen([]), 2000);
    expect(texts.valueFor(1)).toBeNull();
  });

  it("a short paste that stays as text binds nothing and stops watching", () => {
    const texts = pastedTexts();
    texts.expect([pastedText("ls -la")], screen([]), 0);
    texts.observe(screen([]), 4100);
    expect(texts.active).toBe(false);
  });
});

describe("checkLink", () => {
  it("shows the real host and flags text that names another domain", () => {
    const facts = checkLink("https://evil.example/login?next=/", "github.com");
    expect(facts).toMatchObject({ host: "evil.example", rest: "/login?next=/", claims: "github.com", insecure: false });
  });

  it("accepts the same domain, its subdomains and www", () => {
    expect(checkLink("https://docs.github.com/es", "github.com")?.claims).toBeNull();
    expect(checkLink("https://www.github.com/", "https://github.com/x")?.claims).toBeNull();
    expect(checkLink("https://github.com/a/b", "[docs]")?.claims).toBeNull();
  });

  it("does not take file names for domains (README.md, main.rs)", () => {
    expect(checkLink("https://github.com/a/b/blob/main/README.md", "README.md")?.claims).toBeNull();
    expect(checkLink("https://github.com/a/b/blob/main/src/main.rs", "src/main.rs")?.claims).toBeNull();
  });

  it("sees through user@host and look-alike Unicode domains", () => {
    const at = checkLink("https://github.com@evil.example/", "https://github.com@evil.example/");
    expect(at).toMatchObject({ host: "evil.example", credentials: true });
    const lookalike = checkLink("https://аpple.com/", "apple.com"); // «а» cirílica
    expect(lookalike?.host.startsWith("xn--")).toBe(true);
    expect(lookalike).toMatchObject({ idn: true, claims: "apple.com" });
  });

  it("flags plain http and ignores what is not web", () => {
    expect(checkLink("http://example.com", "example.com")?.insecure).toBe(true);
    expect(checkLink("javascript:alert(1)", "x")).toBeNull();
    expect(checkLink("file:///etc/passwd", "x")).toBeNull();
    expect(checkLink("no es una url", "x")).toBeNull();
  });
});

describe("isRemoteCommand", () => {
  it("spots connections to another machine", () => {
    expect(isRemoteCommand("ssh -p 2222 deploy@servidor")).toBe(true);
    expect(isRemoteCommand("TERM=xterm-256color /usr/bin/ssh host")).toBe(true);
    expect(isRemoteCommand("C:\\Windows\\System32\\OpenSSH\\ssh.exe host")).toBe(true);
    expect(isRemoteCommand("mosh host")).toBe(true);
  });

  it("leaves local commands alone", () => {
    expect(isRemoteCommand("claude")).toBe(false);
    expect(isRemoteCommand("ssh-keygen -t ed25519")).toBe(false);
    expect(isRemoteCommand("git push")).toBe(false);
    expect(isRemoteCommand(null)).toBe(false);
  });
});

describe("images", () => {
  it("recognises the formats by their first bytes", () => {
    const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
    const text = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
    expect(sniffImageMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a))).toBe("image/png");
    expect(sniffImageMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffImageMime(text("GIF89a......"))).toBe("image/gif");
    expect(sniffImageMime(text("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImageMime(text("\0\0\0\x1cftypavif"))).toBe("image/avif");
    expect(sniffImageMime(text("<svg xmlns='…'/>"))).toBeNull();
  });

  it("maps extensions to MIME types", () => {
    expect(imageMime("/a/B.PNG")).toBe("image/png");
    expect(imageMime("/a/icono.svg")).toBe("image/svg+xml");
    expect(imageMime("/a/notas.txt")).toBeNull();
  });
});
