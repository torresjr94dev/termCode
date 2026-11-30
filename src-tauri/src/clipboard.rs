//! Pegar en la terminal lo que no es texto.
//!
//! - Archivos copiados en Finder o el Explorador (⌘C / Ctrl+C): se pega su
//!   ruta, como hace Terminal.app. El webview no da rutas (solo el contenido),
//!   así que se leen del portapapeles del sistema.
//! - Una captura o una imagen copiada: se guarda en un archivo propio y se
//!   pega su ruta. Claude Code y Codex adjuntan la imagen al ver la ruta.
//!   En macOS y Windows se lee aquí, del portapapeles del sistema: así los
//!   megas de una captura no cruzan el IPC (en Windows, mandarlos por ahí
//!   fallaba). Solo si aquí no hay nada se usan los bytes que dio el webview.
//!
//! Las imágenes van a la caché de la app (por usuario, nunca a un `/tmp`
//! compartido), con nombre nuevo y sin seguir enlaces; las de más de una
//! semana se borran al guardar la siguiente.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

/// Lo mismo que el visor acepta para previsualizar.
const MAX_IMAGE: usize = 30 * 1024 * 1024;
/// Lo que se copia del portapapeles de Windows antes de convertirlo (un mapa de
/// bits sin comprimir pesa mucho más que su PNG: 4K a 32 bits son 33 MB).
#[cfg(windows)]
const MAX_CLIPBOARD: usize = 256 * 1024 * 1024;
/// Píxeles de un mapa de bits que se convierte (tres monitores 4K son 25 millones).
#[cfg(any(windows, test))]
const MAX_PIXELS: u64 = 50_000_000;
/// Archivos pegados de una vez como máximo (un ⌘A + ⌘C de una carpeta enorme).
/// En Linux los da el webview (`text/uri-list`): no hay lectura nativa.
#[cfg(any(target_os = "macos", windows))]
const MAX_FILES: usize = 256;
const KEEP: Duration = Duration::from_secs(7 * 24 * 60 * 60);

/// Rutas de los archivos copiados en el gestor de archivos (vacío si no hay).
#[tauri::command]
pub async fn clipboard_files() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(native_files)
        .await
        .map_err(|e| e.to_string())
}

/// Guarda los bytes de una imagen pegada y devuelve su ruta absoluta.
#[tauri::command]
pub async fn clipboard_save_image(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        // El protocolo propio del IPC falló en esta ventana y Tauri pasó a postMessage, que
        // manda los bytes como un arreglo JSON de números: más lento, pero son los mismos.
        tauri::ipc::InvokeBody::Json(serde_json::Value::Array(items)) => {
            log::warn!(
                "clipboard_save_image: la imagen llegó como JSON (el IPC de esta ventana va por postMessage)"
            );
            bytes_from_json(items, MAX_IMAGE)?
        }
        tauri::ipc::InvokeBody::Json(_) => {
            return Err("Se esperaban los bytes de la imagen.".into());
        }
    };
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("No hay carpeta de caché: {e}"))?
        .join("pegados");
    tauri::async_runtime::spawn_blocking(move || save_image(&dir, &bytes, SystemTime::now()))
        .await
        .map_err(|e| e.to_string())?
        .map(|path| path.to_string_lossy().into_owned())
}

/// Los bytes de un arreglo JSON (`[137, 80, …]`): cada número, de 0 a 255.
fn bytes_from_json(items: &[serde_json::Value], max: usize) -> Result<Vec<u8>, String> {
    if items.len() > max {
        return Err(format!(
            "La imagen pesa {} MB: demasiado para pegarla.",
            items.len() >> 20
        ));
    }
    items
        .iter()
        .map(|v| v.as_u64().and_then(|n| u8::try_from(n).ok()))
        .collect::<Option<Vec<u8>>>()
        .ok_or_else(|| "Se esperaban los bytes de la imagen.".into())
}

/// La imagen del portapapeles del sistema (macOS y Windows), ya guardada. Va
/// antes que los bytes del webview: así no cruzan el IPC. `None` si no hay
/// imagen (o en Linux).
#[tauri::command]
pub async fn clipboard_image(app: AppHandle) -> Result<Option<String>, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("No hay carpeta de caché: {e}"))?
        .join("pegados");
    tauri::async_runtime::spawn_blocking(move || match native_image() {
        Some(bytes) => save_image(&dir, &bytes, SystemTime::now())
            .map(|path| Some(path.to_string_lossy().into_owned())),
        None => Ok(None),
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Extensión según los primeros bytes (la que diga el portapapeles podría mentir).
fn image_extension(bytes: &[u8]) -> Option<&'static str> {
    let starts = |magic: &[u8]| bytes.starts_with(magic);
    if starts(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if starts(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else if starts(b"GIF87a") || starts(b"GIF89a") {
        Some("gif")
    } else if starts(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("webp")
    } else if starts(b"II*\0") || starts(b"MM\0*") {
        Some("tiff")
    } else if starts(b"BM") {
        Some("bmp")
    } else {
        None
    }
}

fn save_image(dir: &Path, bytes: &[u8], now: SystemTime) -> Result<PathBuf, String> {
    if bytes.len() > MAX_IMAGE {
        return Err(format!(
            "La imagen pesa {} MB: demasiado para pegarla.",
            bytes.len() >> 20
        ));
    }
    let ext = image_extension(bytes)
        .ok_or("Lo que hay en el portapapeles no es una imagen que se pueda pegar.")?;
    std::fs::create_dir_all(dir).map_err(|e| format!("No se pudo crear {}: {e}", dir.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
    }
    prune(dir, now);

    let stamp = now.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
    for attempt in 0..100u32 {
        let name = if attempt == 0 {
            format!("captura-{stamp}.{ext}")
        } else {
            format!("captura-{stamp}-{attempt}.{ext}")
        };
        let path = dir.join(name);
        let mut options = std::fs::OpenOptions::new();
        // create_new: nunca se sigue un enlace ni se pisa nada que ya exista.
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        match options.open(&path) {
            Ok(mut file) => {
                if let Err(e) = file.write_all(bytes).and_then(|()| file.sync_all()) {
                    let _ = std::fs::remove_file(&path);
                    return Err(format!("No se pudo guardar la imagen: {e}"));
                }
                return Ok(path);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("No se pudo guardar la imagen: {e}")),
        }
    }
    Err("No se pudo elegir un nombre para la imagen.".into())
}

/// Borra las capturas pegadas hace más de una semana (solo las nuestras).
fn prune(dir: &Path, now: SystemTime) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if !name.to_string_lossy().starts_with("captura-") {
            continue;
        }
        let old = entry
            .metadata()
            .ok()
            .filter(|m| m.is_file())
            .and_then(|m| m.modified().ok())
            .and_then(|t| now.duration_since(t).ok())
            .is_some_and(|age| age > KEEP);
        if old {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[cfg(target_os = "macos")]
fn native_files() -> Vec<String> {
    objc2::rc::autoreleasepool(|_| file_paths(&objc2_app_kit::NSPasteboard::generalPasteboard()))
}

#[cfg(target_os = "macos")]
fn file_paths(board: &objc2_app_kit::NSPasteboard) -> Vec<String> {
    use objc2_app_kit::NSPasteboardTypeFileURL;
    use objc2_foundation::NSURL;

    let Some(items) = board.pasteboardItems() else {
        return Vec::new();
    };
    // SAFETY: constante de AppKit, inmutable y siempre presente.
    let file_url = unsafe { NSPasteboardTypeFileURL };
    let mut out = Vec::new();
    for i in 0..items.count().min(MAX_FILES) {
        let item = items.objectAtIndex(i);
        let Some(url) = item.stringForType(file_url) else {
            continue;
        };
        // Finder copia URLs de referencia (file:///.file/id=…): filePathURL las vuelve ruta.
        let path = NSURL::URLWithString(&url)
            .and_then(|u| u.filePathURL())
            .and_then(|u| u.path());
        if let Some(path) = path {
            out.push(path.to_string());
        }
    }
    out
}

#[cfg(target_os = "macos")]
fn native_image() -> Option<Vec<u8>> {
    objc2::rc::autoreleasepool(|_| image_png(&objc2_app_kit::NSPasteboard::generalPasteboard()))
}

/// PNG tal cual; si solo hay TIFF (lo que ponen muchas apps de macOS), se convierte a PNG.
#[cfg(target_os = "macos")]
fn image_png(board: &objc2_app_kit::NSPasteboard) -> Option<Vec<u8>> {
    use objc2::runtime::AnyObject;
    use objc2_app_kit::{
        NSBitmapImageFileType, NSBitmapImageRep, NSPasteboardTypePNG, NSPasteboardTypeTIFF,
    };
    use objc2_foundation::{NSDictionary, NSString};

    // SAFETY: constantes de AppKit, inmutables y siempre presentes.
    let (png, tiff) = unsafe { (NSPasteboardTypePNG, NSPasteboardTypeTIFF) };
    if let Some(data) = board.dataForType(png) {
        return Some(data.to_vec());
    }
    let data = board.dataForType(tiff)?;
    let rep = NSBitmapImageRep::imageRepWithData(&data)?;
    let none = NSDictionary::<NSString, AnyObject>::new();
    // SAFETY: diccionario vacío del tipo que pide el método.
    let png = unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &none) }?;
    Some(png.to_vec())
}

/// Linux: el webview entrega la imagen en el evento de pegar.
#[cfg(not(any(target_os = "macos", windows)))]
fn native_image() -> Option<Vec<u8>> {
    None
}

/// El portapapeles de Windows abierto. Se cierra al soltarlo, pase lo que pase:
/// mientras está abierto, ningún otro programa puede copiar ni pegar.
#[cfg(windows)]
struct OpenedClipboard(());

#[cfg(windows)]
impl OpenedClipboard {
    fn open() -> Option<Self> {
        use windows_sys::Win32::System::DataExchange::OpenClipboard;
        // Otro programa puede tenerlo abierto un instante.
        for _ in 0..5 {
            // SAFETY: sin ventana dueña; `Drop` lo cierra.
            if unsafe { OpenClipboard(std::ptr::null_mut()) } != 0 {
                return Some(Self(()));
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        None
    }

    /// Una copia de los bytes de un formato (`None` si no está o no se puede leer).
    fn bytes(&self, format: u32) -> Option<Vec<u8>> {
        use windows_sys::Win32::System::DataExchange::GetClipboardData;
        use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
        // SAFETY: el portapapeles está abierto (`self`). El bloque es de Windows: se
        // bloquea, se copian como mucho los `GlobalSize` bytes que mide y se suelta.
        unsafe {
            let handle = GetClipboardData(format);
            if handle.is_null() {
                return None;
            }
            let size = GlobalSize(handle);
            if size == 0 {
                return None;
            }
            if size > MAX_CLIPBOARD {
                log::warn!(
                    "portapapeles: imagen de {} MB, demasiado grande para convertirla",
                    size >> 20
                );
                return None;
            }
            let data = GlobalLock(handle);
            if data.is_null() {
                return None;
            }
            let bytes = std::slice::from_raw_parts(data.cast::<u8>(), size).to_vec();
            GlobalUnlock(handle);
            Some(bytes)
        }
    }
}

#[cfg(windows)]
impl Drop for OpenedClipboard {
    fn drop(&mut self) {
        // SAFETY: solo existe si `OpenClipboard` tuvo éxito.
        unsafe { windows_sys::Win32::System::DataExchange::CloseClipboard() };
    }
}

/// La imagen del portapapeles de Windows, como PNG: el formato «PNG» tal cual (lo
/// ponen Recortes, Chrome, Edge y Firefox) o, si no, el mapa de bits convertido
/// (Impr Pant, Paint, Office). El portapapeles se suelta antes de convertir nada.
#[cfg(windows)]
fn native_image() -> Option<Vec<u8>> {
    use windows_sys::Win32::System::DataExchange::{
        IsClipboardFormatAvailable, RegisterClipboardFormatW,
    };
    use windows_sys::Win32::System::Ole::CF_DIB;

    static PNG_NAME: [u16; 4] = [b'P' as u16, b'N' as u16, b'G' as u16, 0];
    // SAFETY: cadena UTF-16 terminada en NUL que vive todo el programa.
    let png = unsafe { RegisterClipboardFormatW(PNG_NAME.as_ptr()) };
    let dib = u32::from(CF_DIB);
    // SAFETY: consulta sin efectos (no hace falta abrir el portapapeles). Con una
    // captura de Impr Pant (CF_BITMAP), Windows también ofrece CF_DIB.
    let available = |format: u32| format != 0 && unsafe { IsClipboardFormatAvailable(format) } != 0;
    let (has_png, has_dib) = (available(png), available(dib));
    if !has_png && !has_dib {
        return None;
    }

    let bitmap = {
        let clipboard = OpenedClipboard::open()?;
        if let Some(mut bytes) = has_png.then(|| clipboard.bytes(png)).flatten() {
            match png_extent(&bytes) {
                Some(end) => {
                    bytes.truncate(end);
                    return Some(bytes);
                }
                None => log::warn!(
                    "portapapeles: el formato PNG no trae un PNG entero; se usa el mapa de bits"
                ),
            }
        }
        has_dib.then(|| clipboard.bytes(dib)).flatten()?
    };
    match dib_to_png(&bitmap) {
        Ok(png) => Some(png),
        Err(e) => {
            log::warn!("portapapeles: mapa de bits sin convertir: {e}");
            None
        }
    }
}

/// Dónde acaba un PNG (tras su `IEND`): el bloque del portapapeles puede medir más
/// que lo que se copió en él. `None` si no es un PNG entero.
#[cfg(any(windows, test))]
fn png_extent(bytes: &[u8]) -> Option<usize> {
    const SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
    if !bytes.starts_with(SIGNATURE) {
        return None;
    }
    let mut at = SIGNATURE.len();
    loop {
        let len = u32::from_be_bytes(bytes.get(at..at + 4)?.try_into().ok()?);
        let end = at
            .checked_add(12)?
            .checked_add(usize::try_from(len).ok()?)?;
        if end > bytes.len() {
            return None;
        }
        if bytes.get(at + 4..at + 8)? == b"IEND" {
            return Some(end);
        }
        at = end;
    }
}

#[cfg(any(windows, test))]
const BI_RGB: u32 = 0;
#[cfg(any(windows, test))]
const BI_BITFIELDS: u32 = 3;
#[cfg(any(windows, test))]
const BI_ALPHABITFIELDS: u32 = 6;

/// Un mapa de bits del portapapeles (`CF_DIB`) en PNG, lo que adjuntan Claude Code
/// y Codex. Nada de la cabecera se cree: cada medida se comprueba contra los bytes
/// que hay. Admite 16, 24 y 32 bits por píxel (los de una captura); con paleta, no.
#[cfg(any(windows, test))]
fn dib_to_png(dib: &[u8]) -> Result<Vec<u8>, String> {
    let damaged = || "La imagen del portapapeles está dañada.".to_string();
    let word = |at: usize| -> Result<[u8; 4], String> {
        dib.get(at..at + 4)
            .and_then(|b| b.try_into().ok())
            .ok_or_else(damaged)
    };
    let header = usize::try_from(u32::from_le_bytes(word(0)?)).map_err(|_| damaged())?;
    if header < 40 {
        return Err(damaged());
    }
    let width = i32::from_le_bytes(word(4)?);
    let height = i32::from_le_bytes(word(8)?);
    // Bytes 12-13: planos (muchos programas los dejan mal; no se usan). 14-15: bits por píxel.
    let [_, _, low, high] = word(12)?;
    let bits = u16::from_le_bytes([low, high]);
    let compression = u32::from_le_bytes(word(16)?);
    let colors_used = usize::try_from(u32::from_le_bytes(word(32)?)).map_err(|_| damaged())?;

    if width <= 0 || height == 0 || height == i32::MIN {
        return Err(damaged());
    }
    let (w, h) = (width.unsigned_abs(), height.unsigned_abs());
    if u64::from(w) * u64::from(h) > MAX_PIXELS {
        return Err(format!(
            "La imagen del portapapeles es demasiado grande ({w}×{h}) para pegarla."
        ));
    }

    // Máscaras de cada canal (rojo, verde, azul, alfa). Empiezan en el byte 40: dentro
    // de la cabecera si es V2 o posterior, o justo detrás de la de 40 bytes.
    let (masks, after_header) = match (compression, bits) {
        (BI_RGB, 16) => ([0x7c00, 0x03e0, 0x001f, 0], 0),
        (BI_RGB, 24) => ([0x00ff_0000, 0x0000_ff00, 0x0000_00ff, 0], 0),
        (BI_RGB, 32) => ([0x00ff_0000, 0x0000_ff00, 0x0000_00ff, 0xff00_0000], 0),
        (BI_BITFIELDS | BI_ALPHABITFIELDS, 16 | 32) => {
            let count = if compression == BI_ALPHABITFIELDS {
                4
            } else {
                3
            };
            let mut masks = [0u32; 4];
            for (i, mask) in masks.iter_mut().enumerate().take(count) {
                *mask = u32::from_le_bytes(word(40 + 4 * i)?);
            }
            if header >= 56 {
                masks[3] = u32::from_le_bytes(word(52)?);
            }
            let inside = header >= 40 + 4 * count;
            (masks, if inside { 0 } else { 4 * count })
        }
        (BI_RGB | BI_BITFIELDS | BI_ALPHABITFIELDS, _) => {
            return Err(format!(
                "Las imágenes de {bits} bits por píxel no se pueden pegar todavía."
            ));
        }
        _ => return Err("Formato de imagen del portapapeles no admitido.".into()),
    };
    let contiguous = |mask: u32| {
        let shifted = mask >> mask.trailing_zeros();
        shifted & shifted.wrapping_add(1) == 0
    };
    let fits = |mask: u32| bits != 16 || mask >> 16 == 0;
    if !masks[..3]
        .iter()
        .all(|&m| m != 0 && contiguous(m) && fits(m))
        || (masks[3] != 0 && !(contiguous(masks[3]) && fits(masks[3])))
    {
        return Err(damaged());
    }

    let offset = colors_used
        .checked_mul(4)
        .and_then(|palette| header.checked_add(after_header)?.checked_add(palette))
        .ok_or_else(damaged)?;
    let stride = usize::try_from((u64::from(w) * u64::from(bits)).div_ceil(32) * 4)
        .map_err(|_| damaged())?;
    let (w, h) = (
        usize::try_from(w).map_err(|_| damaged())?,
        usize::try_from(h).map_err(|_| damaged())?,
    );
    let end = stride
        .checked_mul(h)
        .and_then(|size| size.checked_add(offset))
        .ok_or_else(damaged)?;
    let pixels = dib.get(offset..end).ok_or_else(damaged)?;

    let unpack = |pixel: u32| {
        let alpha = if masks[3] == 0 {
            255
        } else {
            channel(pixel, masks[3])
        };
        [
            channel(pixel, masks[0]),
            channel(pixel, masks[1]),
            channel(pixel, masks[2]),
            alpha,
        ]
    };
    let mut rgba = Vec::with_capacity(w * h * 4);
    for row in 0..h {
        // Positiva: la primera fila guardada es la de abajo.
        let source = if height > 0 { h - 1 - row } else { row };
        let line = &pixels[source * stride..(source + 1) * stride];
        match bits {
            24 => {
                for &[b, g, r] in line.as_chunks::<3>().0.iter().take(w) {
                    rgba.extend_from_slice(&[r, g, b, 255]);
                }
            }
            16 => {
                for &pixel in line.as_chunks::<2>().0.iter().take(w) {
                    rgba.extend_from_slice(&unpack(u32::from(u16::from_le_bytes(pixel))));
                }
            }
            _ => {
                for &pixel in line.as_chunks::<4>().0.iter().take(w) {
                    rgba.extend_from_slice(&unpack(u32::from_le_bytes(pixel)));
                }
            }
        }
    }

    let (w, h) = (
        u32::try_from(w).map_err(|_| damaged())?,
        u32::try_from(h).map_err(|_| damaged())?,
    );
    // Muchos programas dejan a 0 el cuarto byte de un mapa de 32 bits: «todo
    // transparente» ahí quiere decir «sin transparencia».
    let alpha = || rgba.as_chunks::<4>().0.iter().map(|p| p[3]);
    if alpha().any(|a| a != 0) && alpha().any(|a| a != 255) {
        return encode_png(w, h, png::ColorType::Rgba, &rgba);
    }
    let mut rgb_len = 0;
    for read in (0..rgba.len()).step_by(4) {
        rgba.copy_within(read..read + 3, rgb_len);
        rgb_len += 3;
    }
    rgba.truncate(rgb_len);
    encode_png(w, h, png::ColorType::Rgb, &rgba)
}

/// Un canal del píxel (`mask`: sus bits, contiguos) llevado a 8 bits.
#[cfg(any(windows, test))]
fn channel(pixel: u32, mask: u32) -> u8 {
    if mask == 0 {
        return 0;
    }
    let width = mask.count_ones();
    let value = (pixel & mask) >> mask.trailing_zeros();
    if width >= 8 {
        (value >> (width - 8)) as u8
    } else {
        let max = (1u32 << width) - 1;
        ((value * 255 + max / 2) / max) as u8
    }
}

#[cfg(any(windows, test))]
fn encode_png(
    width: u32,
    height: u32,
    color: png::ColorType,
    data: &[u8],
) -> Result<Vec<u8>, String> {
    let fail = |e: png::EncodingError| format!("No se pudo convertir la imagen a PNG: {e}");
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_color(color);
    encoder.set_depth(png::BitDepth::Eight);
    // Una captura 4K en milisegundos, no en segundos; la diferencia de tamaño es poca.
    encoder.set_compression(png::Compression::Fast);
    let mut writer = encoder.write_header().map_err(fail)?;
    writer.write_image_data(data).map_err(fail)?;
    writer.finish().map_err(fail)?;
    Ok(out)
}

#[cfg(windows)]
fn native_files() -> Vec<String> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::System::DataExchange::{GetClipboardData, IsClipboardFormatAvailable};
    use windows_sys::Win32::System::Ole::CF_HDROP;
    use windows_sys::Win32::UI::Shell::DragQueryFileW;

    // SAFETY: llamadas Win32 documentadas; el portapapeles está abierto mientras se
    // lee (`_clipboard`) y los búferes miden lo que DragQueryFileW pidió.
    unsafe {
        if IsClipboardFormatAvailable(u32::from(CF_HDROP)) == 0 {
            return Vec::new();
        }
        let Some(_clipboard) = OpenedClipboard::open() else {
            return Vec::new();
        };
        let mut out = Vec::new();
        let drop = GetClipboardData(u32::from(CF_HDROP));
        if !drop.is_null() {
            let count = DragQueryFileW(drop, u32::MAX, std::ptr::null_mut(), 0);
            for i in 0..count.min(MAX_FILES as u32) {
                let len = DragQueryFileW(drop, i, std::ptr::null_mut(), 0);
                if len == 0 {
                    continue;
                }
                let mut buf = vec![0u16; len as usize + 1];
                let got = DragQueryFileW(drop, i, buf.as_mut_ptr(), buf.len() as u32) as usize;
                if got > 0 && got < buf.len() {
                    out.push(
                        OsString::from_wide(&buf[..got])
                            .to_string_lossy()
                            .into_owned(),
                    );
                }
            }
        }
        out
    }
}

/// Linux: WebKitGTK ya entrega `text/uri-list` en el evento de pegar.
#[cfg(not(any(target_os = "macos", windows)))]
fn native_files() -> Vec<String> {
    Vec::new()
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("termcode-clip-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";

    /// Los tests que tocan el servidor de portapapeles de macOS, de uno en uno: en paralelo
    /// (cada uno en su portapapeles «único») a veces una escritura que dice que salió bien
    /// deja el portapapeles vacío.
    #[cfg(target_os = "macos")]
    static PASTEBOARD: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn saves_images_with_their_real_extension_and_private_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir = dir("saves");
        let now = SystemTime::now();
        let a = save_image(&dir, PNG, now).unwrap();
        let b = save_image(&dir, PNG, now).unwrap();
        assert_ne!(a, b, "misma hora: otro nombre, nunca se pisa");
        assert_eq!(a.extension().unwrap(), "png");
        assert_eq!(std::fs::read(&a).unwrap(), PNG);
        let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&a), 0o600);
        assert_eq!(mode(&dir), 0o700);
        let jpg = save_image(&dir, &[0xff, 0xd8, 0xff, 0xe0], now).unwrap();
        assert_eq!(jpg.extension().unwrap(), "jpg");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn refuses_what_is_not_an_image() {
        let dir = dir("refuses");
        assert!(save_image(&dir, b"<script>alert(1)</script>", SystemTime::now()).is_err());
        assert!(save_image(&dir, &[], SystemTime::now()).is_err());
        let big = [PNG, &vec![0u8; MAX_IMAGE]].concat();
        assert!(save_image(&dir, &big, SystemTime::now()).is_err());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn prunes_only_old_captures() {
        let dir = dir("prunes");
        let now = SystemTime::now();
        let old = save_image(&dir, PNG, now - KEEP - Duration::from_secs(60)).unwrap();
        std::fs::File::options()
            .write(true)
            .open(&old)
            .unwrap()
            .set_modified(now - KEEP - Duration::from_secs(60))
            .unwrap();
        let other = dir.join("notas.txt");
        std::fs::write(&other, "mío").unwrap();
        std::fs::File::options()
            .write(true)
            .open(&other)
            .unwrap()
            .set_modified(now - KEEP - Duration::from_secs(60))
            .unwrap();
        let fresh = save_image(&dir, PNG, now).unwrap();
        assert!(!old.exists(), "la captura vieja se borra");
        assert!(fresh.exists());
        assert!(other.exists(), "lo que no es nuestro no se toca");
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// Lo que deja Finder al copiar: una URL de referencia (`file:///.file/id=…`),
    /// no la ruta. En un portapapeles propio: el del sistema es del usuario.
    #[cfg(target_os = "macos")]
    #[test]
    fn reads_finder_file_references_as_paths() {
        let _serial = PASTEBOARD.lock().unwrap_or_else(|e| e.into_inner());
        use objc2_app_kit::{NSPasteboard, NSPasteboardTypeFileURL};
        use objc2_foundation::{NSString, NSURL};
        let dir = dir("finder");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("captura con espacios.png");
        std::fs::write(&file, PNG).unwrap();
        let file = file.canonicalize().unwrap();
        objc2::rc::autoreleasepool(|_| {
            let url = NSURL::fileURLWithPath(&NSString::from_str(&file.to_string_lossy()));
            let reference = url
                .fileReferenceURL()
                .and_then(|u| u.absoluteString())
                .unwrap();
            assert!(reference.to_string().starts_with("file:///.file/id="));
            let board = NSPasteboard::pasteboardWithUniqueName();
            board.clearContents();
            // SAFETY: constante de AppKit.
            let wrote = board.setString_forType(&reference, unsafe { NSPasteboardTypeFileURL });
            if wrote {
                assert_eq!(
                    file_paths(&board),
                    vec![file.to_string_lossy().into_owned()]
                );
            }
            board.clearContents();
        });
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// Un PNG válido de 1×1 (el de arriba es solo la cabecera).
    #[cfg(target_os = "macos")]
    const PIXEL: &[u8] = &[
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x04, 0x00, 0x00, 0x00, 0xb5,
        0x1c, 0x0c, 0x02, 0x00, 0x00, 0x00, 0x0b, 0x49, 0x44, 0x41, 0x54, 0x78, 0xda, 0x63, 0x64,
        0x60, 0x00, 0x00, 0x00, 0x06, 0x00, 0x02, 0x30, 0x81, 0xd0, 0x2f, 0x00, 0x00, 0x00, 0x00,
        0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ];

    /// Captura con ⌘⌃⇧4 (PNG) o una app que solo copia TIFF: siempre sale un PNG.
    #[cfg(target_os = "macos")]
    #[test]
    fn reads_png_or_converts_tiff_from_the_system_clipboard() {
        let _serial = PASTEBOARD.lock().unwrap_or_else(|e| e.into_inner());
        use objc2_app_kit::{
            NSBitmapImageRep, NSPasteboard, NSPasteboardTypePNG, NSPasteboardTypeTIFF,
        };
        use objc2_foundation::NSData;
        objc2::rc::autoreleasepool(|_| {
            let board = NSPasteboard::pasteboardWithUniqueName();
            // SAFETY: constantes de AppKit.
            let (png, tiff) = unsafe { (NSPasteboardTypePNG, NSPasteboardTypeTIFF) };
            assert_eq!(image_png(&board), None, "vacío: nada que pegar");

            board.clearContents();
            if board.setData_forType(Some(&NSData::with_bytes(PIXEL)), png) {
                assert_eq!(image_png(&board).as_deref(), Some(PIXEL));
            }

            let tiff_bytes = NSBitmapImageRep::imageRepWithData(&NSData::with_bytes(PIXEL))
                .and_then(|rep| rep.TIFFRepresentation())
                .unwrap();
            board.clearContents();
            if board.setData_forType(Some(&tiff_bytes), tiff) {
                let out = image_png(&board).unwrap();
                assert_eq!(image_extension(&out), Some("png"), "TIFF → PNG");
            }
            board.clearContents();
        });
    }
}

/// La conversión del portapapeles de Windows, en los tres sistemas: es aritmética
/// sobre bytes, y así se prueba también desde macOS y Linux.
#[cfg(test)]
mod image_tests {
    use super::*;

    /// Un `CF_DIB`: cabecera de `header` bytes, lo que vaya detrás (máscaras) y los píxeles.
    fn dib(
        header: usize,
        size: (i32, i32),
        bits: u16,
        compression: u32,
        extra: &[u8],
        pixels: &[u8],
    ) -> Vec<u8> {
        let mut out = vec![0u8; header];
        out[0..4].copy_from_slice(&u32::try_from(header).unwrap().to_le_bytes());
        out[4..8].copy_from_slice(&size.0.to_le_bytes());
        out[8..12].copy_from_slice(&size.1.to_le_bytes());
        out[12..14].copy_from_slice(&1u16.to_le_bytes());
        out[14..16].copy_from_slice(&bits.to_le_bytes());
        out[16..20].copy_from_slice(&compression.to_le_bytes());
        out.extend_from_slice(extra);
        out.extend_from_slice(pixels);
        out
    }

    fn masks(values: &[u32]) -> Vec<u8> {
        values.iter().flat_map(|m| m.to_le_bytes()).collect()
    }

    fn decode(png: &[u8]) -> (png::ColorType, (u32, u32), Vec<u8>) {
        let mut reader = png::Decoder::new(std::io::Cursor::new(png))
            .read_info()
            .unwrap();
        let mut buf = vec![0; reader.output_buffer_size().unwrap()];
        let info = reader.next_frame(&mut buf).unwrap();
        buf.truncate(info.buffer_size());
        (info.color_type, (info.width, info.height), buf)
    }

    #[test]
    fn converts_a_bottom_up_24_bit_bitmap_with_row_padding() {
        // 2×2: arriba rojo y verde, abajo azul y blanco. Filas de 6 bytes + 2 de relleno,
        // la de abajo primero; y basura detrás (GlobalSize redondea hacia arriba).
        let pixels = [
            255, 0, 0, 255, 255, 255, 0, 0, // abajo: azul, blanco (BGR)
            0, 0, 255, 0, 255, 0, 0, 0, // arriba: rojo, verde
        ];
        let mut bitmap = dib(40, (2, 2), 24, BI_RGB, &[], &pixels);
        bitmap.extend_from_slice(&[0xAA; 13]);
        let (color, size, rgb) = decode(&dib_to_png(&bitmap).unwrap());
        assert_eq!((color, size), (png::ColorType::Rgb, (2, 2)));
        assert_eq!(rgb, [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
    }

    #[test]
    fn reads_an_empty_fourth_byte_as_no_transparency() {
        // Top-down (alto negativo), 32 bits con el cuarto byte a 0: lo normal en Impr Pant.
        let bitmap = dib(40, (1, -2), 32, BI_RGB, &[], &[3, 2, 1, 0, 6, 5, 4, 0]);
        let (color, _, rgb) = decode(&dib_to_png(&bitmap).unwrap());
        assert_eq!(color, png::ColorType::Rgb, "opaca, sin canal alfa");
        assert_eq!(rgb, [1, 2, 3, 4, 5, 6]);
    }

    #[test]
    fn keeps_real_transparency_from_a_v5_header() {
        let mut bitmap = dib(
            124,
            (2, -1),
            32,
            BI_BITFIELDS,
            &[],
            &[10, 20, 30, 128, 0, 0, 0, 0],
        );
        bitmap[40..56].copy_from_slice(&masks(&[
            0x00ff_0000,
            0x0000_ff00,
            0x0000_00ff,
            0xff00_0000,
        ]));
        let (color, _, rgba) = decode(&dib_to_png(&bitmap).unwrap());
        assert_eq!(color, png::ColorType::Rgba);
        assert_eq!(rgba, [30, 20, 10, 128, 0, 0, 0, 0]);
    }

    #[test]
    fn converts_16_bit_bitfields_behind_the_header() {
        // 5-6-5 con las máscaras detrás de la cabecera de 40; dos píxeles + relleno a 4 bytes.
        let red = 0xf800u16.to_le_bytes();
        let blue = 0x001fu16.to_le_bytes();
        let bitmap = dib(
            40,
            (2, -1),
            16,
            BI_BITFIELDS,
            &masks(&[0xf800, 0x07e0, 0x001f]),
            &[red[0], red[1], blue[0], blue[1]],
        );
        let (_, _, rgb) = decode(&dib_to_png(&bitmap).unwrap());
        assert_eq!(rgb, [255, 0, 0, 0, 0, 255]);
    }

    #[test]
    fn refuses_bitmaps_that_lie_about_themselves() {
        let ok = dib(40, (1, 1), 24, BI_RGB, &[], &[0, 0, 0, 0]);
        assert!(dib_to_png(&ok).is_ok());
        // Dice 1000×1000 y trae 4 bytes.
        assert!(dib_to_png(&dib(40, (1000, 1000), 24, BI_RGB, &[], &[0; 4])).is_err());
        // Cabecera de OS/2 (12 bytes), ancho 0, alto imposible, nada de nada.
        let core = [
            &12u32.to_le_bytes()[..],
            &[1, 0, 1, 0, 1, 0, 24, 0],
            &[0; 4],
        ]
        .concat();
        assert!(dib_to_png(&core).is_err());
        assert!(dib_to_png(&dib(40, (0, 1), 24, BI_RGB, &[], &[0; 4])).is_err());
        assert!(dib_to_png(&dib(40, (1, i32::MIN), 24, BI_RGB, &[], &[0; 4])).is_err());
        assert!(dib_to_png(&[]).is_err());
        // Más píxeles de los que se convierten, antes de mirar si están.
        let huge = dib_to_png(&dib(40, (100_000, 100_000), 24, BI_RGB, &[], &[])).unwrap_err();
        assert!(huge.contains("demasiado grande"), "{huge}");
        // Paleta (8 bits), JPEG dentro del DIB, máscaras que no son contiguas o que se salen.
        assert!(
            dib_to_png(&dib(40, (1, 1), 8, BI_RGB, &[], &[0; 4]))
                .unwrap_err()
                .contains("8 bits")
        );
        assert!(dib_to_png(&dib(40, (1, 1), 24, 4, &[], &[0; 4])).is_err());
        let gappy = dib(
            40,
            (1, 1),
            32,
            BI_BITFIELDS,
            &masks(&[0x00ff_00ff, 0xff00, 0xff]),
            &[0; 4],
        );
        assert!(dib_to_png(&gappy).is_err());
        let wide = dib(
            40,
            (1, 1),
            16,
            BI_BITFIELDS,
            &masks(&[0xff_0000, 0xff00, 0xff]),
            &[0; 4],
        );
        assert!(dib_to_png(&wide).is_err());
        // Una paleta enorme anunciada desplaza los píxeles fuera de los bytes que hay.
        let mut palette = ok.clone();
        palette[32..36].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(dib_to_png(&palette).is_err());
    }

    #[test]
    fn finds_where_a_png_ends() {
        let png = encode_png(1, 1, png::ColorType::Rgb, &[1, 2, 3]).unwrap();
        let mut padded = png.clone();
        padded.extend_from_slice(&[0; 64]);
        assert_eq!(
            png_extent(&padded),
            Some(png.len()),
            "sin la basura de detrás"
        );
        assert_eq!(png_extent(&png[..png.len() - 1]), None, "cortado");
        assert_eq!(png_extent(b"GIF89a"), None);
        // Un trozo que dice medir 4 GB no hace leer fuera.
        let mut lying = png[..8].to_vec();
        lying.extend_from_slice(&[0xff, 0xff, 0xff, 0xff, b'I', b'D', b'A', b'T']);
        assert_eq!(png_extent(&lying), None);
    }

    #[test]
    fn takes_the_bytes_that_postmessage_sends_as_json() {
        let json = |v: serde_json::Value| v.as_array().unwrap().clone();
        assert_eq!(
            bytes_from_json(&json(serde_json::json!([137, 80, 0, 255])), 10),
            Ok(vec![137, 80, 0, 255])
        );
        for bad in [
            serde_json::json!([256]),
            serde_json::json!([-1]),
            serde_json::json!(["a"]),
            serde_json::json!([1.5]),
        ] {
            assert!(bytes_from_json(&json(bad), 10).is_err());
        }
        let big = bytes_from_json(&json(serde_json::json!([1, 2, 3, 4])), 3).unwrap_err();
        assert!(big.contains("demasiado"), "{big}");
    }
}
