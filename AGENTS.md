# Petalwave · reglas de colaboración

Este archivo lo lee Codex (el asistente de Carlos). Las **reglas generales** son las mismas que
las de `CLAUDE.md` (el asistente de Nahux1, Claude); si se cambian, se cambian en los dos archivos a la vez.

## Reglas generales (iguales en CLAUDE.md y AGENTS.md)

### Equipo y responsabilidades
- **Nahux1** (propietario): desarrollo de **Windows y Android**. Rama `dev/nahux1`. Asistente: Claude.
- **Carlos** (`carclopez-dev`): desarrollo de **Linux** (ventana Electron en `desktop/`) y
  **optimizaciones coordinadas**. Rama `dev/carlos`. Asistente: Codex.
- La rama **`test`** es de Carlos, según lo acordado entre los dos.
- Los módulos **compartidos entre plataformas** (`ui/`, `server.js`, `src/`, `index.html`) se
  coordinan cuando las tareas de los dos coinciden.

### Ramas y flujo
- Cada uno trabaja **solo en su rama personal**. Nunca se modifica la rama del otro ni `test`
  sin acuerdo.
- `develop` es la rama de **integración**; `main` es **producción** (lo que bajan los usuarios y
  la página web).
- Los cambios entran a `develop` y a `main` **solo por pull request**. `main` necesita la
  aprobación del propietario.
- Un cambio que no forma parte de una versión candidata ya comprobada se prepara en una **rama
  aparte** y se integra después.

### Antes de empezar
1. Decir **qué funcionalidad** se va a hacer y **qué componentes y archivos** se van a tocar.
2. Revisar las **tareas activas**, los **últimos commits** de `develop` y los **pull requests
   abiertos**.
3. Si el otro está trabajando en el mismo módulo, **avisar antes** de tocarlo.
4. Que GitHub no muestre cambios **no significa** que el otro no esté trabajando en su
   computadora. Ante una posible coincidencia, **se pide coordinación a las personas**.

### Sin duplicar esfuerzos
- No se hace una solución alternativa a algo que el otro ya está desarrollando u optimizando
  sin hablarlo antes.
- Los cambios se mantienen **acotados a la tarea**: nada de arreglos "de paso" en módulos ajenos.

### Cambios ajenos y conflictos
- **Nunca se sobrescribe** ni se descarta trabajo del otro (ni con `reset`, `checkout --`,
  `stash` ni fuerza al subir).
- Si dos cambios chocan, se **analizan las dos implementaciones** y se propone una **solución
  compatible**; la decisión final es de las personas.
- Antes de integrar en `develop`, se **lista qué módulos cambiaron** para que los dos conozcan el
  impacto.

### Calidad, seguridad y plataformas
- Código claro, comentado donde el porqué no es obvio, y con el estilo del proyecto (textos de la
  interfaz en español rioplatense).
- **Seguridad:** nada de credenciales, tokens ni claves en el repo (`android/keystore/` y
  `keystore.properties` son privados); el texto de usuarios siempre se escapa antes de mostrarlo
  en HTML; las conexiones nuevas a servicios externos se agregan explícitamente a la política de
  seguridad (CSP) de `server.js` **y** de `android/app/src/main/python/petalwave/server.py`.
- **Multiplataforma:** lo que se toca en `ui/` corre en Windows (WebView2), Android (WebView y
  motor nativo) y Linux (Electron). Un cambio para una plataforma no puede romper las otras.

### Pruebas
- Proporcionales al alcance: siempre `node tools/tests/run.js`; para cambios visuales, revisar
  en tamaño celular y de compu; para cambios en Android o Windows, probar en el equipo real antes
  de pedir que se publique.
- Decir con claridad **qué se probó y qué no**.

### Operaciones remotas y publicaciones
- Subir a GitHub, abrir o fusionar pull requests y tocar la configuración del repositorio
  requiere **autorización explícita** de la persona a cargo del asistente.
- **Releases, versiones oficiales, permisos y configuración del repositorio son exclusivos del
  propietario** (Nahux1).

## Instrucciones particulares de Codex
- Trabajar en `dev/carlos` (o en una rama de tarea creada desde ahí o desde `develop`).
- Enfoque en Linux (`desktop/`, empaquetado y ventana Electron) y en las optimizaciones que se
  hayan coordinado.
- La rama `test` es de Carlos para pruebas de seguridad y resistencia.
- Las mediciones y laboratorios se hacen sobre copias aisladas, sin tocar la instalación habitual
  ni los datos del usuario.
