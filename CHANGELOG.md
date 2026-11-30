# Changelog

Todos los cambios importantes de termCode. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones, [SemVer](https://semver.org/lang/es/).

## [Sin publicar]

## [0.9.0] - 2026-11-30

### Añadido

- Varias terminales debajo del agente, en pestañas: el `+` de su barra o `⌘T` con el foco en ella abre otra en la carpeta donde estás (si hiciste `cd`, ahí). Cada pestaña dice lo que corre (`▸ pnpm test`) o su carpeta, y lleva un número para distinguirlas; `⌘W` cierra la del frente, `exit` cierra la suya y cerrar la última se lleva la terminal acoplada. Hasta 6 por agente. Las de atrás siguen vivas y no gastan WebGL.
- Vista previa de las imágenes pegadas en Claude Code: pasa el ratón por un `[Image #N]` y aparece la imagen junto al cursor, con su nombre, medidas y peso (⌘-clic la abre). Funciona en los mensajes ya enviados, donde Claude Code dice exactamente qué archivo es, y en la caja de entrada antes de enviar, donde termCode reconoce la captura que acaba de pegar o el archivo que soltaste en el panel. Si no puede saber con certeza cuál es (la pegaste con el atajo del propio Claude Code, Ctrl+V en macOS o Alt+V en Windows, o aparecieron más imágenes de las que pegó), no muestra ninguna: nunca una equivocada. También al pasar por la ruta de una imagen en la salida (`captura.png`, `/tmp/x.jpg`). No se activa en paneles SSH: esa ruta sería de otra máquina.
- Vista previa del texto pegado: pasa el ratón por un `[Pasted text #N +X lines]` de la caja de entrada de Claude Code y ves lo que pegaste antes de enviarlo (las primeras líneas, cuántas son y cuántos caracteres). termCode solo lo asocia si el número de líneas coincide con lo que pegó. Una vez enviado, Claude Code ya muestra el texto entero.
- Fijar una vista previa: el botón con la chincheta de la tarjeta (o ⌘-clic en un texto pegado) la deja flotando mientras escribes, para tener la captura o el texto a la vista. Se arrastra por su cabecera, se agranda por la esquina, abre la imagen o copia el texto, y se cierra con su ×. Hasta cuatro a la vez; no le quitan el foco a la terminal.
- A dónde lleva un enlace: al pasar el ratón por un hipervínculo (OSC 8) se ve el dominio real y la dirección completa, con un aviso si el texto del enlace nombra otro dominio (un «github.com» que lleva a otro sitio), si lleva un usuario antes del dominio, si el dominio trae caracteres internacionales (en punycode, para que `аpple.com` con «а» cirílica no pase por `apple.com`) o si va sin cifrar.
- termCode anuncia que entiende hipervínculos (`FORCE_HYPERLINK=1`): las herramientas que lo consultan enlazan sus archivos y direcciones, que se abren con ⌘-clic como el resto de enlaces. Para apagarlo, `export FORCE_HYPERLINK=0` en tu `.zshrc`.

### Corregido

- Windows: pegar una captura con Ctrl+V fallaba con «Se esperaban los bytes de la imagen.» y había que usar el Alt+V de Claude Code. Ahora termCode lee la imagen del portapapeles de Windows él mismo, como ya hacía en macOS: el PNG que ponen Recortes y los navegadores o, si no hay, el mapa de bits de Impr Pant, Paint u Office convertido a PNG. Así los megas de la captura no cruzan el canal interno de la ventana, que era lo que fallaba. Y si ese canal ya estaba degradado, la imagen llega igual.
- Cuando el canal interno entre la ventana y termCode falla y pasa a su modo lento (más lento para todo, también para la salida de las terminales), el motivo queda en `termcode.log` y no solo en la consola del webview, que en la app nadie ve.

## [0.8.0] - 2026-11-27

### Añadido

- Grupos de pestañas: arrastra una pestaña encima de otra (al centro) y quedan agrupadas; a sus bordes, se pone al lado y entra o sale del grupo de su vecina. Cada grupo lleva nombre y color (nueve, legibles en todos los temas) y una línea de su color une sus pestañas. Clic en la cápsula pliega el grupo a una sola cápsula con el número de pestañas (y un aviso si alguna te espera); clic derecho o F2 la edita: nombre, color, pestaña nueva en el grupo, desagrupar o cerrarlo entero (siempre pregunta). Arrastrar la cápsula mueve el grupo completo. También desde el clic derecho de la pestaña y desde la paleta. Ir a una pestaña de un grupo plegado (⌘3, la barra lateral, un aviso) lo despliega, y plegar el grupo de la pestaña en la que estás te pasa a la de al lado. Los grupos se guardan con la sesión.
- La rama de la barra de título es un selector: despliega las ramas ahí mismo (⌘⇧B también lo abre ahí) y cambiar es un `git switch`. Con cambios sin commit pregunta qué hacer con ellos, como GitHub Desktop: dejarlos guardados en la rama que dejas (en el stash, archivos nuevos incluidos; al volver a esa rama te ofrece restaurarlos) o llevarlos a la nueva, avisando que si esa rama cambió los mismos archivos quedarán conflictos por resolver (con una copia en el stash por si acaso). Si el cambio de rama falla, tus cambios vuelven a su sitio.
- Dos temas nuevos, con su etiqueta «Nuevo» en Ajustes hasta que los pruebas:
  - **Navidad**: noche de pino con adornos 8-bit: guirnalda de foquitos que se encienden por turnos, nieve de pixeles cayendo, nieve acumulada sobre cada panel, gorro de Santa en la pestaña activa, Santa con su árbol y sus regalos en la barra de título (si hay espacio), árbol, regalos, bastón y muñeco de nieve en la barra de estado, y de vez en cuando Santa cruzando el cielo en su trineo. La nieve y el trineo se apagan en Ajustes; con «reducir movimiento» del sistema nada se mueve.
  - **Vidrio líquido**: paneles de vidrio ahumado y esmerilado con canto de luz sobre una aurora oscura o sobre tu propia imagen (PNG, JPG, WebP, GIF o AVIF, hasta 25 MB; termCode guarda su copia). Opacidad y desenfoque ajustables. termCode mide qué tan clara es tu imagen y no deja que el vidrio baje de lo necesario para que el texto se lea (contraste ≥ 4.5:1).
- «Acerca de termCode» propio (menú termCode en macOS, la paleta o Ajustes → Más información): versión, commit y fecha de compilación, sistema, motor, enlaces a novedades, código, reportar un problema y licencia, un botón para copiar todo eso a un reporte y la búsqueda de actualizaciones. «Buscar actualizaciones…» en el menú de la app abre esa ventana y busca de una vez.

### Corregido

- Los puertos junto a un panel incluían los que el sistema reparte al azar (rango efímero, 49152–65535 en macOS), como el servidor interno que abre Claude Code: aparecía un `:52263` que parecía un PID y no abría nada. Ahora solo se muestran los puertos que alguien eligió (3000, 5173, 8080…).

## [0.7.1] - 2026-11-10

### Añadido

- Capturas en el README: la vista principal, Mission Control, la bandeja de aprobaciones, revisar cambios y consumo. Son de datos de demostración y `pnpm capturas` las regenera (a 2x, en WebP) cuando cambia la interfaz.

### Modificado

- Claude Code y Codex se muestran con su logo en lugar del asterisco y el hexágono: en las pestañas, la barra lateral, la barra de cada panel, Mission Control, el consumo, la paleta y los botones para abrirlos. Van en el color del texto, así que en las pestañas siguen tomando el tono de su proyecto.

### Corregido

- En Windows, al cambiar a una pestaña con un agente (Claude Code o Codex) que abrió termCode, el panel de proyecto se quedaba en la carpeta de la pestaña anterior. Windows no le dice a termCode en qué carpeta está un proceso y el agente no la anuncia como la shell; ahora se usa la carpeta donde se abrió el agente, que no cambia.
- La bandeja de aprobaciones repetía el nombre de la herramienta («Quiere editar Edit», «Quiere ejecutar Bash»). Ahora dice qué quiere hacer el agente y sobre qué: «Quiere editar src/cart/coupons.ts», «Quiere ejecutar un comando». La ruta va relativa solo si está dentro de la carpeta del agente; fuera de ella se ve completa, para que un cambio a `~/.zshrc` no pase por un archivo del proyecto. Las herramientas MCP siguen mostrando su nombre, que es lo que dice qué hacen.
- En el diff, un fragmento sin la función que git reconoce (p. ej. el que empieza en la primera línea) se titulaba «@@ @@ -1,14 +1,20 @@». Ahora, «@@ -1,14 +1,20».
- Con más sesiones de las que caben en la barra lateral, la última quedaba cortada justo antes de Carpetas y parecía la última de la lista. Ahora el borde por donde sigue la lista se difumina, y al cambiar a una sesión que quedó fuera de la vista (con ⌘3, por ejemplo) la lista se desplaza hasta ella.
- Los divisores (entre paneles, del visor acoplado y de la terminal acoplada) saltaban al agarrarlos, hasta 4 px: lo justo para que el doble clic del visor («a la mitad») a veces no hiciera nada. Ahora se mueven lo mismo que el cursor desde donde los agarras.
- La prueba e2e del visor acoplado fallaba a veces en CI: en el runner, la caja de un elemento va unos milisegundos detrás de su estilo y el doble clic se medía antes. Las pruebas esperan a que la caja deje de moverse antes de usar el ratón.

## [0.7.0] - 2026-11-09

### Añadido

- Buscar texto dentro de los archivos: ⇧⌘F (Ctrl+Shift+Alt+F en Windows y Linux), la caja «Buscar en archivos…» de Archivos o la lupa del panel de proyecto. Busca en todo el proyecto, en la carpeta donde está la terminal o en la que elijas desde el clic derecho del árbol, con distinguir mayúsculas, palabra completa y expresión regular (de tiempo lineal: ningún patrón la cuelga). Los resultados van por archivo con la coincidencia resaltada, y Enter abre el archivo con esa coincidencia seleccionada. Respeta `.gitignore`, se salta binarios y archivos de más de 2 MB, y no lee los que solo están en iCloud u OneDrive (los descargaría); dice cuántos se saltó. Recuerda la última búsqueda y, si tenías texto seleccionado en la terminal, empieza con él.
- ⌘P encuentra también carpetas (Enter busca dentro, ⌘Enter va ahí con `cd`), se limita a la carpeta de la terminal o a la que elijas, muestra primero lo último que abriste y entiende `archivo:línea` (`App.tsx:120`, como lo imprimen tsc y los linters). Trae la lista al día cada vez que lo abres: un archivo que un agente acaba de crear ya aparece. Tab cambia entre archivos y texto sin cerrar el buscador.
- Pestañas en el visor: cada archivo abre la suya y cambiar de pestaña conserva lo no guardado, el cursor y el deshacer. ⌃Tab y ⌃⇧Tab las recorren, ⌘W cierra la que ves (con cambios, pregunta) y el clic central también. Esc vuelve a las terminales sin cerrarlas: siguen en «Abiertos», arriba de Archivos, con las que tienen cambios marcadas. Al reabrir termCode vuelven las pestañas (sin lo que no guardaste: al salir se pregunta).
- El visor se acopla junto a las terminales (botón en su barra o «Visor junto a las terminales» en la paleta): ves el archivo, el diff o la salida de un comando y al agente que trabaja en él a la vez, y la terminal sigue a mano sin cerrarlo. El divisor se arrastra (← y → con el teclado, doble clic lo deja a la mitad) y se recuerda.
- Vista previa de Markdown: README, notas y planes de los agentes se abren renderizados (títulos, tablas, listas de tareas, bloques de código con color e imágenes del proyecto), con «Texto» para editarlos (⇧⌘V alterna) y «Ambos» para editar con la vista previa al lado, que se actualiza mientras escribes. Los enlaces a otros archivos los abren en el visor (`#L12` incluido), los externos van al navegador y el HTML del archivo se muestra como texto, nunca se ejecuta.
- Pegar capturas e imágenes con ⌘V (Ctrl+V en Windows y Linux): se guardan en un archivo y se pega su ruta, así Claude Code y Codex las adjuntan. Un archivo copiado en Finder o el Explorador pega su ruta, como en Terminal.app.
- Clic derecho en el árbol de archivos: abrir, abrir en tu editor, buscar texto o archivos en esa carpeta, ir ahí con `cd`, pegar o copiar la ruta (absoluta o relativa) y mostrar en Finder. En las pestañas: cerrar, cerrar las demás o todas.

### Corregido

- El clic derecho fuera de la terminal y de los campos de texto mostraba el menú del webview, cuyo «Recargar» cerraba todas las terminales y agentes. Ya no aparece; donde hay algo útil que hacer, hay un menú propio. Además, la vista de la app ya no puede navegar a una página externa o a un archivo (un «Abrir enlace», un enlace arrastrado), que también las cerraba.
- En la barra de cada terminal, con una ruta larga (p. ej. dentro de «Documentos - …’s MacBook Air»), los botones de dividir y cerrar aparecían encima de Claude Code, Codex y «terminal» al pasar el cursor, justo cuando ibas a hacer clic. Ahora tienen su propio sitio; en un panel angosto se juntan en «⋯», y el clic derecho en la barra trae las mismas acciones. La ruta se recorta por el principio (se ve dónde estás, `…/Personal/termCode`), cede antes que el nombre del panel y la rama ya no queda en una letra.
- Guardar desde el visor un archivo con fin de línea CRLF lo convertía entero a LF.
- Cambiar a una pestaña de terminal de otro repo con un archivo a medio editar en el visor descartaba los cambios sin preguntar. Y fuera de un repo, si la terminal se iba a otra carpeta con un archivo del mismo nombre, el visor podía guardar sobre ese otro archivo.
- Recargar desde el disco un archivo CRLF con el cursor cerca del final fallaba en silencio y el visor se quedaba con el texto viejo.

## [0.6.0] - 2026-10-29

### Añadido

- Shift+Enter en el prompt de zsh es un salto de línea: escribes un comando de varias líneas sin la `\` al final y Enter lo ejecuta entero, igual que Shift+Enter en Claude Code y Codex. Funciona también en modo vi y, si ya tenías Shift+Enter ligado a algo en tu `.zshrc`, manda lo tuyo. Necesita la integración con zsh; con un programa corriendo (nano, vim, ssh) y en otras shells, Shift+Enter sigue siendo Enter.

## [0.5.0] - 2026-10-27

### Añadido

- Mover paneles divididos: arrastra un panel por su barra hasta otro. En un borde lo pega de ese lado (arriba, abajo, a la izquierda o a la derecha) y al centro los intercambia; mientras arrastras se ve dónde va a caer, y Esc lo cancela. Es la misma terminal en otro sitio: no se reinicia, no pierde su historial y lo que corre sigue corriendo. Con el teclado, «Mover panel arriba / abajo / a la izquierda / a la derecha» en la paleta lo cambia por su vecino.
- Un `claude` o `codex` que escribes a mano en una shell tiene la misma barra que uno lanzado desde termCode (modelo, contexto libre, terminal acoplada), igual que la pestaña, la barra de estado, la barra lateral y Mission Control. Se reconoce en cuanto la shell lo ejecuta, sin esperar a que el agente se anuncie por OSC 7501 (Codex y los Claude Code viejos no lo hacen). `claude -p`, `codex exec` y los subcomandos (`claude mcp`, `codex login`…) no cuentan.
- En zsh con la integración, un `claude` escrito a mano recibe el `--settings` de termCode (statusLine y hooks) y, si está activado, el MCP de lectura de paneles. Así reporta su modelo y contexto y sus permisos llegan a la bandeja. Tus alias siguen funcionando, si ya tienes una función `claude` se respeta la tuya, y `-p`, los subcomandos y un `--settings` propio pasan tal cual.

### Modificado

- La tarjeta de bienvenida se convierte en una barra fija arriba de cada terminal: el logo, la carpeta y la rama, y Claude Code y Codex para abrirlos ahí mismo. Ya no se va con el scroll ni con `clear`, ocupa 32 px en vez de ~160 y no repite la cuota ni ⌘K, que ya están en la cabecera. Cuando corre un agente, la misma barra muestra su modelo y su contexto. Se apaga en Ajustes → Terminal → «Barra en cada terminal»; si tenías apagada la bienvenida, la barra empieza apagada.
- Claude Code y Codex en la barra de una shell se abren en ese mismo panel (se teclea `claude` o `codex` en la shell, y al salir vuelves a ella con tu carpeta, tu entorno y tu historial), ya no en una división. Si algo está corriendo, se abren junto al panel y se avisa por qué. «Junto al panel» sigue en la paleta y en la barra lateral.

## [0.4.0] - 2026-10-27

### Añadido

- Estado de los agentes por OSC 7501 (Program Status Protocol): termCode contesta la consulta con la que Claude Code (2.1.295 o posterior) pregunta si la terminal lo soporta, y desde ahí el agente dice él mismo si trabaja, te necesita (permiso, pregunta, login) o terminó. Llega por el PTY de su propio panel, así que no puede caer en otro, y manda sobre los hooks, que quedan para Windows y versiones anteriores.
- Un `claude` o `codex` escrito a mano en una shell cuenta como agente en Mission Control, la barra lateral y la barra de estado en cuanto se anuncia por OSC 7501.
- Shift+Enter en un agente es un salto de línea (se envía Ctrl+J, que Claude Code y Codex leen así en cualquier terminal). En una shell sigue siendo Enter.
- Mission Control dice en la cabecera cuántos agentes te necesitan y cuántos trabajan, y en la tarjeta de uno que espera permiso, que está en la bandeja.

### Corregido

- «Te necesita» se quedaba pegado en agentes que ya habían terminado: Claude Code avisa (`Notification` tipo `idle_prompt`) unos 60 s después de cada turno, y termCode lo tomaba como una petición. Ahora ese aviso solo confirma que el agente está quieto, y únicamente los permisos y diálogos cuentan como "te necesita".
- Al ir al panel de un agente bloqueado la campana se apagaba y al salir volvía a encenderse, y Mission Control mostraba "te necesita" aunque el agente ya trabajaba: una marca de atención vieja ganaba al estado real. Ahora manda lo que el agente reporta y la marca se retira en cuanto deja de necesitarte.
- Un permiso aprobado en el propio panel dejaba al agente en "te necesita" hasta la siguiente herramienta (hook `PostToolUse`); una pregunta (`AskUserQuestion`) o un plan por aprobar ahora sí cuentan como "te necesita"; al cerrar la sesión (`SessionEnd`) el agente deja de verse trabajando.
- Si un ssh se cortaba (`Broken pipe`) con Claude Code o vim del otro lado, el ratón quedaba activado y cada movimiento escribía `35;88;22M35;87;22M…` en el prompt. Cuando la shell vuelve a su prompt, termCode apaga el ratón y el foco que dejó encendidos un programa que ya no está, y vuelve a mostrar el cursor.
- A pantalla completa en macOS quedaba el hueco de los semáforos a la izquierda del header (y de Mission Control y la vista general).
- Las imágenes sixel no se veían en la app: la política de seguridad bloqueaba el WebAssembly de su decodificador (`'wasm-unsafe-eval'`, que no permite `eval` de JavaScript).
- Con broadcast activo, las respuestas automáticas de una terminal (posición del cursor, `CSI c`, foco) se escribían en todos los paneles: ahora solo se difunde lo que tecleas en el panel con el foco.
- Las escrituras al PTY van en orden: dos envíos seguidos podían ejecutarse en paralelo en el backend y cruzarse.

## [0.3.0] - 2026-10-23

### Añadido

- Versión para Linux (x86_64 y ARM64): cada release trae AppImage, `.deb` y `.rpm`, compilados en Ubuntu 22.04 para que corran desde glibc 2.35 (Ubuntu 22.04, Debian 12, Fedora 36). La ventana lleva el marco de tu escritorio y se pinta opaca; con el driver propietario de NVIDIA, WebKitGTK usa su renderizador sin DMA-BUF para no dejar la ventana en blanco. CI compila, pasa clippy y corre los tests de Rust en Linux.
- La salida completa de un comando en el visor (clic en el comando de la barra de estado, en su marca del margen o desde la paleta): se lee entera y se busca con ⌘F.
- «Explicar este error»: en un comando que falló, manda el comando, su carpeta y el final de su salida al agente (o abre Claude junto al panel con ese mensaje).
- Terminal acoplada al agente (`⌘L` o el botón «terminal» de su cabecera): una shell en la carpeta del agente, abajo, sin dividir el panel; se pliega sin perder la shell.
- Elegir shell: menú junto al `+` de las pestañas con las shells instaladas (zsh, bash, fish, nu, PowerShell…), la predeterminada en Ajustes, y las divisiones heredan la de su panel.
- Servidores SSH en la barra lateral: los `Host` de tu `~/.ssh/config` y los que agregues (nombre, host, puerto, usuario, llave). Un clic abre una pestaña conectada. Nunca se guardan contraseñas.
- Puertos en escucha de cada panel (`:3000 ↗`), que abren su página en el navegador (macOS y Linux).
- Al reabrir termCode, cada terminal vuelve con sus últimas 1000 líneas (desactivable en Ajustes).
- Workspaces por repo (`.termcode.json`): los paneles del proyecto (servidor, tests, agente) en una pestaña. La primera vez, y cada vez que el archivo cambia, muestra los comandos exactos y pide confianza.
- Detalle del sistema al hacer clic en CPU/GPU/RAM de la barra de estado: uso por núcleo, carga, memoria disponible y swap, y los procesos que más usan (por memoria o CPU), con la opción de terminar uno tuyo.
- El panel de proyecto avisa cuando `git status` no responde y, si el repo está en iCloud Drive (u otra nube), dice por qué.
- Monitor del sistema en la barra lateral: CPU y GPU con su tendencia de 2 minutos, RAM con la presión de memoria de macOS y swap, y los procesos que más memoria usan. Con la barra lateral oculta, CPU, GPU y RAM van en la barra de estado. Solo mide mientras se ve.
- Carpetas recientes y fijadas en la barra lateral: un clic hace `cd` en la terminal activa; al pasar el cursor, abren una shell, Claude Code o Codex ahí.
- Contexto de Codex por panel (modelo y cuánto queda), leído del rollout que el propio proceso de Codex tiene abierto, con la misma cuenta que muestra Codex.
- La barra de estado dice cuánto contexto le queda al agente del panel activo.
- Explorador de archivos: doble clic en una carpeta hace `cd` en la terminal activa, migas de pan clicables, botón para subir y la carpeta actual marcada; el árbol se despliega hasta donde está la terminal.

### Modificado

- Cada sesión de la barra lateral muestra su carpeta (y la rama del repo), el último comando con su resultado y, en los agentes, una barra con el contexto libre. Las pestañas y la cabecera de cada panel también dicen en qué carpeta están.
- El panel de proyecto empieza abierto en Archivos; plegado queda como un riel con sus vistas, y su estado se guarda con la sesión.
- El lanzador de la barra lateral ocupa una sola fila; las secciones Carpetas y Sistema se pliegan y lo recuerdan.
- Rust 1.90 o superior: lo piden Tauri y sus plugins.

### Corregido

- La tarjeta de bienvenida tapaba las primeras líneas de la salida: el `clear` de macOS manda `ESC[3J` antes de borrar la pantalla y la tarjeta se ponía antes del borrado; además aparecía cuando un programa (Vite, `tsc -w`, jest) limpiaba la pantalla. Ahora va solo tras un `clear` que escribiste, después del borrado.
- El panel de proyecto no cambiaba de carpeta al pasar a un panel de agente mientras un `git status` lento seguía en curso: cambiar de carpeta ya no espera a git, y un repo que no responde se reintenta con espera creciente en vez de cada 2,5 s.
- La tarjeta de bienvenida de un panel que se angosta (al dividir) pasa a la compacta, igual que la del panel nuevo, en vez de apretar logo y botones.
- Las acciones de las carpetas de la barra lateral se encimaban con la ruta.
- Con el visor abierto, cambiar de pestaña devolvía el teclado a la terminal de abajo (Esc dejaba de cerrar el visor).
- Limpiar la pantalla con `Ctrl+L` (o cualquier `ESC[2J` sin `ESC[3J`) borraba la última pantalla de salida en vez de subirla al historial: un traceback largo quedaba con un hueco al hacer scroll. Ahora se conserva, como en Terminal.app e iTerm2 (`clear` sigue borrando todo).

## [0.2.0] - 2026-10-22

### Añadido

- Windows: la barra de pestañas es la barra de título (sin el marco del sistema), con los botones de ventana de Windows y Mica en Windows 11.
- Campana en el header con cuántos paneles te esperan; lleva al primero, como `⌘J`.
- Engrane de Ajustes en el header.
- Prueba de Rust que corre Windows PowerShell de verdad a través de ConPTY y comprueba las marcas de prompt, comando, salida y carpeta.
- Las pruebas e2e encuentran Chrome o Edge en Windows.

### Modificado

- Las pestañas muestran el ícono de lo que corre (shell, Claude Code, Codex) en el color de su proyecto, en vez del número y el punto, y se encogen antes de desbordarse.
- La tarjeta de bienvenida usa la variante compacta en paneles de menos de 560 px y, si se angosta después de abrirse, se queda con lo esencial.
- Fuera de macOS, los atajos con puntuación o dígitos (`Ajustes`, tamaño de letra) se reconocen por la tecla física: con Shift pulsado, el carácter depende del teclado.
- Los paneles y pestañas de Windows muestran `powershell` o el proyecto en vez de `Administrador: C:\Windows\…\powershell.exe`.
- La tarjeta de bienvenida en un panel angosto muestra un solo atajo fuera de macOS, para que los atajos largos de Windows no la recorten.

### Corregido

- Windows: una terminal podía quedarse en blanco al abrirse. ConPTY pregunta la posición del cursor y no muestra nada hasta recibir la respuesta, y esa respuesta se perdía si xterm contestaba antes de conocer el id de la sesión.
- Windows: `Ctrl+C` copia si hay selección, `Ctrl+V` pega y `Ctrl+Shift+C/V` también, como en Windows Terminal; antes `Ctrl+V` mandaba `^V`.
- Windows: xterm sabe que la PTY es ConPTY y en qué build de Windows corre, para no duplicar líneas al agrandar un panel ni reacomodarlas donde ConPTY no lo hace.
- Windows: `Ctrl+C` volvía a no interrumpir nada si termCode se abría desde un proceso que ignora Ctrl+C (ese atributo se hereda).
- Recargar la vista dejaba vivas las shells y los agentes anteriores sin nadie que los leyera; ahora se cierran. En Windows se bloquean además `F5`, `Ctrl+R`, `Ctrl+Shift+R` y `Ctrl+P` fuera de la terminal.
- Windows: `Ctrl`-clic en una ruta del proyecto abre el visor, y *Enviar revisión* encuentra al agente aunque su carpeta use otras mayúsculas o `\`.
