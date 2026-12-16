# Petalwave · reglas de colaboración

Este archivo lo lee Codex (el asistente de Carlos). Las **reglas generales** son las mismas que
las de `CLAUDE.md` (el asistente de Nahux1, Claude); si se cambian, se cambian en los dos archivos a la vez.

## Reglas generales (iguales en CLAUDE.md y AGENTS.md)

### Equipo y responsabilidades
- **Nahux1** (propietario): desarrollo de **Android y Linux** (app de Android en `android/`, ventana
  Electron en `desktop/` y sus paquetes). Rama `dev/nahux1`. Asistente: Claude.
- **Carlos** (`carclopez-dev`): desarrollo de **Windows** (ventana WebView2, instalador, actualizador
  y paquetes de Windows) y **optimizaciones coordinadas**. Rama `dev/carlos`. Asistente: Codex.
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

### Pruebas (proporcionales al alcance)
No se exige una prueba completa ni un benchmark en cada cambio: se prueba lo que el cambio puede
romper.
- **Textos, documentación o comentarios:** releer; no hace falta correr nada.
- **Cambio acotado en un módulo:** `node tools/tests/run.js` y probar a mano la función tocada.
- **Cambio visual:** revisar en el tamaño afectado (celular, ventana mediana o compu) y, si toca
  algo compartido, en los otros también.
- **Plataforma, actualizador, instalador o empaquetado:** probar en un entorno controlado y
  aislado (copia aparte, perfil nuevo, sin tocar la instalación ni los datos del usuario) y, antes
  de publicar, en el equipo real de esa plataforma (Windows: Carlos; Android y Linux: Nahux1).
- **Mediciones de rendimiento y benchmarks intensivos:** solo cuando la tarea es de rendimiento
  o hay una sospecha concreta; cortos, en copias aisladas y frenando si el equipo se satura.
- **Errores urgentes en producción:** se informan primero; la corrección se acuerda entre los dos
  antes de publicarla.
- Siempre se dice con claridad **qué se probó y qué no**.

### Operaciones remotas y publicaciones
- Subir a GitHub, abrir o fusionar pull requests y tocar la configuración del repositorio
  requiere **autorización explícita** de la persona a cargo del asistente.
- **Releases, versiones oficiales, permisos y configuración del repositorio son exclusivos del
  propietario** (Nahux1).

## Instrucciones particulares de Codex
- Trabajar en `dev/carlos` (o en una rama de tarea creada desde ahí o desde `develop`).
- Enfoque en Windows (ventana WebView2, instalador, actualizador y paquetes de Windows) y en las
  optimizaciones que se hayan coordinado.
- La rama `test` es de Carlos para pruebas de seguridad y resistencia.
- Las mediciones y laboratorios se hacen sobre copias aisladas, sin tocar la instalación habitual
  ni los datos del usuario.
