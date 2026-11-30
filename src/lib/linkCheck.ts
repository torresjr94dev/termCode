/**
 * A dónde lleva de verdad un hipervínculo de la terminal.
 *
 * Un OSC 8 muestra un texto y apunta a otra cosa: «github.com» puede llevar a
 * `evil.com`, y `https://github.com@evil.com/` también lleva a `evil.com`. Al
 * pasar el ratón se muestra el dominio real (en punycode si trae caracteres
 * internacionales: `аpple.com` con «а» cirílica no es `apple.com`) y se avisa
 * cuando el texto nombra otro dominio.
 */

export interface LinkFacts {
  url: string;
  /** `https:` o `http:`. */
  scheme: string;
  /** Dominio real, en ASCII (punycode). */
  host: string;
  /** Lo que va después del dominio (ruta, consulta, fragmento). */
  rest: string;
  /** `http:`: sin cifrar. */
  insecure: boolean;
  /** Algún tramo del dominio es punycode (`xn--`): caracteres internacionales. */
  idn: boolean;
  /** Lleva usuario o contraseña antes del dominio (`github.com@evil.com`). */
  credentials: boolean;
  /** El texto del enlace nombra otro dominio: cuál dice (tal cual). */
  claims: string | null;
}

/**
 * Terminaciones que en un texto de enlace casi siempre son un archivo
 * (`README.md`, `main.rs`), aunque algunas existan como dominios.
 */
const FILE_ENDINGS = new Set(
  "md markdown mdx txt ts tsx js jsx mjs cjs json rs py sh zsh bash fish rb go java kt swift c h cc cpp hpp cs php pl lua sql yml yaml toml lock ini cfg conf env log csv xml html htm css scss sass vue svelte dart ex exs png jpg jpeg gif svg webp pdf zip gz tar diff patch".split(" "),
);

const bareHost = (host: string) => host.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");

/** El dominio que el texto dice ser: con su esquema, o si todo el texto es `dominio[/ruta]`. */
function claimedHost(text: string): { written: string; host: string } | null {
  const trimmed = text.trim();
  let written = /\bhttps?:\/\/([^\s/?#]+)/i.exec(trimmed)?.[1];
  if (!written) {
    const bare = /^((?:[\p{L}\p{N}-]+\.)+([\p{L}\p{N}-]{2,}))(?:[/?#]\S*)?$/u.exec(trimmed);
    if (!bare || FILE_ENDINGS.has(bare[2].toLowerCase())) return null;
    written = bare[1];
  }
  try {
    return { written, host: new URL(`http://${written}`).hostname };
  } catch {
    return null;
  }
}

/** `null` si no es una dirección web que se pueda abrir. */
export function checkLink(url: string, text: string): LinkFacts | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const host = parsed.hostname;
  const claim = claimedHost(text);
  const real = bareHost(host);
  const said = claim ? bareHost(claim.host) : null;
  const matches = said === null || real === said || real.endsWith(`.${said}`);
  return {
    url,
    scheme: parsed.protocol,
    host,
    // De la URL ya interpretada: el texto original puede traer el dominio en Unicode.
    rest: `${parsed.port ? `:${parsed.port}` : ""}${parsed.pathname}${parsed.search}${parsed.hash}`,
    insecure: parsed.protocol === "http:",
    idn: host.split(".").some((label) => label.startsWith("xn--")),
    credentials: Boolean(parsed.username || parsed.password),
    claims: matches ? null : (claim?.written ?? null),
  };
}
