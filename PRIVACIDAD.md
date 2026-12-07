# Política de privacidad de Petalwave

*Última actualización: 6 de diciembre de 2026*

Petalwave es un reproductor de música gratuito y de código abierto para Windows y Android. Este documento explica qué datos usa y adónde van.

## Lo más importante

- **No hay un servidor de Petalwave.** Petalwave corre entero en tu computadora o tu teléfono. Nadie que desarrolla Petalwave recibe tus datos: ni tu música, ni tus playlists, ni tu cuenta.
- **No hay publicidad ni rastreo.** Petalwave no usa analíticas, cookies de seguimiento ni vende datos.
- Lo que Petalwave guarda (biblioteca, playlists, ajustes, historial) queda en una carpeta de tu equipo.

## Cuenta de Petalwave (inicio de sesión con Google)

Es opcional. Si iniciás sesión con Google en Petalwave:

- **Qué datos de Google usa:**
  - tu **dirección de mail**, solo para mostrarte con qué cuenta estás conectado;
  - permiso **`drive.appdata`**: una carpeta oculta de tu Google Drive que solo puede usar Petalwave. Petalwave **no puede ver ni tocar ningún otro archivo de tu Drive**.
- **Para qué:** guardar en esa carpeta un archivo (`petalwave-sync.json`) con tus playlists, tus ♥ y los datos de esas canciones (título, artista, álbum, duración e id de YouTube), para que queden iguales en todos tus Petalwave.
- **Dónde quedan:** en tu Google Drive y en tus equipos. El permiso para seguir conectado queda en tu equipo, en una carpeta que solo puede leer tu usuario. Nada pasa por un servidor de Petalwave.
- **No se comparte** con nadie, no se usa para publicidad y no se usa para entrenar modelos de inteligencia artificial.
- **Cómo borrarlo:**
  - en Petalwave: ajustes → ☁ cuenta de Petalwave → **cerrar sesión**, que también le pide a Google que anule el permiso;
  - en tu cuenta de Google: [myaccount.google.com/permissions](https://myaccount.google.com/permissions) → Petalwave → quitar acceso;
  - en Google Drive: Configuración → **Administrar aplicaciones** → Petalwave → **Borrar datos ocultos de la app**.

El uso que hace Petalwave de la información recibida de las API de Google cumple con la [Política de datos del usuario de los servicios de API de Google](https://developers.google.com/terms/api-services-user-data-policy), incluidos los requisitos de **uso limitado**.

## Otros servicios que podés usar desde Petalwave

Petalwave se conecta directamente desde tu equipo a estos servicios cuando usás la función que los necesita. Cada uno tiene su propia política de privacidad.

- **YouTube / YouTube Music:** para buscar y escuchar canciones online y, si iniciás sesión, para ver tus me gusta y playlists. Tu sesión queda en tu equipo.
- **Letras:** LRCLIB y otros servicios de letras reciben el título y el artista de la canción.
- **«¿Qué suena?»:** se manda una huella del audio, nunca la grabación, al servicio de reconocimiento. Si cargaste una clave de AudD, la grabación va a AudD.
- **Spotify, Last.fm, Discord y TikTok:** solo si los conectás vos.
- **GitHub:** para buscar actualizaciones de Petalwave y de yt-dlp.

## Vincular PC y celular

Si vinculás tu celular con tu PC, los dos se comunican **directamente por la WiFi de tu casa**, con una clave secreta que solo tienen esos dos equipos. Nada sale a internet.

## Chicos

Petalwave no está dirigido a menores de 13 años y no junta datos a sabiendas de ellos.

## Cambios y contacto

Si esta política cambia, se actualiza este archivo y su historial queda en GitHub. Para preguntas o pedidos sobre tus datos, abrí un aviso en [github.com/nahux1/PETALWAVE/issues](https://github.com/nahux1/PETALWAVE/issues).
