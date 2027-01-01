# Asesor · FG Agro

App para el móvil, la tablet y el ordenador que une **Visitas**, el **Generador de tratamientos** y **Clientes**.

Pestañas (desde la 2.0.0, en este orden): Resumen · Clientes · Visitas · Tratamientos · Tiempo · Organización.

- **Resumen** (desde la 2.0.0, la app se abre aquí): lo que toca (tareas de la semana, fincas por visitar, seguimientos, planes sin enviar), dinero y planes (pendiente de cobro, cobrado, planes enviados) y la evolución mes a mes de este año frente al anterior (ingresos, planes, clientes y fincas). Botón **Informes**.
- **Visitas**: fincas que toca visitar, seguimientos pendientes, nueva visita con plagas por nivel, estado fenológico, acción pendiente y fotos.
- **Tratamientos**: recomendación con orden de mezcla, plantillas, imagen para WhatsApp, historial y Excel.
- **Organización** (desde la 1.4.0): tareas de clientes por semana (visitas, seguimientos, tratamientos, planes y otras), con prioridad, filtros y calendario «Asesor» de Google.
- **Tiempo** (desde la 1.6.0): semáforo hora a hora para tratar en Mula y Yéchar (un solo lugar desde la 1.6.1), con la previsión de AEMET y el dato medido en la estación más cercana.
- **Clientes**: ficha de cada cliente (última visita, fincas que tocan, visitas, tratamientos, trabajos puntuales, planes y cobros), planes de abonado enviados por mes, cobros y **trabajos puntuales** (desde la 1.5.0).

Clientes, fincas y cultivos salen de los **maestros** (Drive › Apps › Maestros). Cada aparato guarda sus datos y funciona sin conexión. Desde la **1.2.0** la hoja **«Asesor»** (Drive › Apps › Asesor) es la copia común de todos tus aparatos: cada cambio se envía solo, cada 3 minutos (y al abrir la app) se recogen los cambios de los otros aparatos, y si un mismo dato se cambia en dos sitios se queda el cambio más reciente. Los borrados también pasan de un aparato a otro. Las fotos se suben a la carpeta «Fotos de visitas» junto a esa hoja.

Pantalla: en el móvil, pestañas abajo; desde 760 px de ancho (tablet y ordenador), pestañas en una columna a la izquierda, listas a lo ancho (a dos columnas desde 1024 px) y la ficha y los formularios en un panel a la derecha (se cierra con Esc). En el ordenador (ratón y ventana desde 1100 px), en Clientes › Fichas, Planes y Cobros la lista queda fija a la izquierda y la ficha abierta al lado (2.3.0).

El repositorio es público: **no lleva ningún dato de clientes**. Los datos se traen desde las copias de las apps antiguas (⚙ Ajustes → «Traer datos de las apps antiguas»).

## Sanidad y vigilancia de plagas (2.1.0 y 2.2.0)

- **Pestaña Sanidad** (2.2.0) junta tres apartados: **Plagas**, **Tratamientos** y **Tiempo**. La app queda con 5 pestañas: Resumen · Clientes · Visitas · Sanidad · Organización.
- **Sanidad › Plagas**, con filtro por cultivo:
  - **Activas este mes**: las que empiezan, las que siguen y las que hay que preparar para el mes que viene, con sus fincas y antecedentes (visitas de los últimos 15 meses).
  - **Protocolo**: todas las plagas con cómo vigilar, umbral, «Mi criterio» y fuente; se corrigen, añaden o desactivan aquí. Se sincroniza entre aparatos.
  - **Calendario**: cada plaga como una barra de enero a diciembre.
- **En la visita**: por cultivo, qué mirar, cómo y con qué umbral; «Anotar» lo marca como leve.
- Desde 2.2.0 ya no salen en Resumen ni en la ficha del cliente.

Para que la hoja «Asesor» tenga la pestaña **Vigilancia**, hay que pegar de nuevo `google-sheets/Codigo.gs` en el script (conservando tus dos líneas `const CLAVE` y `const AEMET_API_KEY`) y publicar una **Nueva versión**.

Los meses de inicio son una propuesta; los umbrales llevan su fuente y en olivo están pendientes de contrastar.

## Nº de registro y revisión con el Registro del MAPA (2.5.0)

- Al elegir un producto en una receta, la app pone su **nº de registro** y su materia activa. Si el nombre es una materia activa o hay varios, se elige una vez y se recuerda en el catálogo (en todos los aparatos). Los que no son fitosanitarios se marcan una vez.
- Se elige el **uso autorizado** (cultivo y plaga) y se comparan dosis, plazo de seguridad y nº de recetas del año en esa finca y cultivo. Como la dosis va por 1000 L, con los topes por hectárea se dice hasta cuántos L de caldo/ha se puede llegar.
- Si algo no cuadra, avisa y pide el **motivo** para guardar. El plazo de seguridad se rellena solo (ver 2.8.2).
- El nº de registro sale en la **imagen**, en el texto para WhatsApp, en los informes y en el Excel. La revisión y el motivo no salen en la imagen: están en el detalle de la receta.
- En la hoja «Asesor» › Tratamientos hay 5 columnas nuevas **después** de «ID tratamiento» (Nº registro, Materia activa, Uso autorizado, Revisión con el Registro, Motivo si no cuadra). No hay que tocar el script.
- Las recetas anteriores a la 2.5.0 no cambian mientras no se editen.
- Datos: carpeta `gaia/` (públicos, del Registro de Productos Fitosanitarios). `actual.json` dice qué fichero vale; cada aparato lo baja una vez (unos 1,4 MB) y funciona sin conexión. Los renueva la tarea de los lunes con `python3 -I gaia/empaquetar.py CARPETA_DATOS`; no hace falta subir la versión de la app.

La app no recomienda productos: compara lo escrito con el Registro. Comprueba siempre la ficha y la etiqueta.

## Archivos

| Archivo | Para qué |
|---|---|
| `index.html`, `style.css`, `app.js` | La app |
| `logic.js` | Cálculos (visitas, planes y cobros, importación, tablas de la hoja, fusión entre aparatos) |
| `gaia.js`, `registro-ui.js` | Registro del MAPA (2.5.0): motor de consulta y revisión, y su parte en las recetas |
| `informes.js` | Informes en PDF y Excel (2.0.0): clientes por cultivo, visitas, tratamientos, deudas, extracto de deuda y resumen anual de un cliente |
| `tiempo.js` | Tiempo para tratamientos (1.6.0): lee la previsión de AEMET y aplica los umbrales de la guía |
| `cuaderno.js`, `cuaderno-ui.js` | Cuaderno de campo (2.7.0): «Por confirmar» y la casilla de cada cliente |
| `nomenclatura.js` | Nombres oficiales de cultivos y plagas (el mismo que en Gestión fincas y en el panel «Cuadernos de campo») |
| `vigilancia.js`, `vigilancia-ui.js` | Protocolo de vigilancia de plagas y sus pantallas |
| `maestros.js` | Enlace con los maestros (el mismo que en Ventas, Gestión fincas y AgroServicios) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Instalación y funcionamiento sin conexión |
| `vendor/` | Letras de la tarjeta, html2canvas (imagen), xlsx (Excel) y jsPDF con autotable (PDF de los informes, licencia MIT) |
| `google-sheets/Codigo.gs` | Script de la hoja «Asesor» |
| `google-sheets/Maestros-Codigo.gs` | Script de los maestros, versión que añade cultivos nuevos a una finca |

## Puesta en marcha

### 1. Script de la hoja «Asesor»
1. Abre la hoja **Asesor** (Drive › Apps › Asesor) → **Extensiones → Apps Script**.
2. Borra lo que haya, pega `google-sheets/Codigo.gs` y cambia `CAMBIA-ESTA-CLAVE` por una clave tuya.
3. Guarda. En el desplegable de funciones elige **autorizar** → **Ejecutar** → acepta los permisos (hoja y Drive, para las fotos).
4. **Implementar → Nueva implementación** → tipo **Aplicación web** → Ejecutar como **Yo** → Quién tiene acceso **Cualquier usuario** → **Implementar**. Copia la dirección que termina en `/exec`.

### 2. Script de los maestros (opcional, recomendado)
Para que los cultivos que añadas en una visita lleguen al Maestro de fincas:
1. Abre **Maestro de clientes** → Extensiones → Apps Script.
2. Copia tu línea `const CLAVE = '…'`, borra todo, pega `google-sheets/Maestros-Codigo.gs` y vuelve a poner tu línea de la clave.
3. Guarda → **Implementar → Gestionar implementaciones** → lápiz ✏ → Versión: **Nueva versión** → **Implementar**. La dirección no cambia.

Sin este paso todo funciona igual; los cultivos nuevos se quedan solo en Asesor.

### 3. En la app
1. ⚙ → **Maestros**: la misma dirección y clave que en Ventas → «Probar y conectar».
2. ⚙ → **Tus aparatos (hoja «Asesor»)**: la dirección del paso 1 y su clave → «Probar y conectar».
3. En cada app antigua descarga su copia (Visitas: Ajustes → «Descargar copia»; Generador: «Copia de seguridad» → «Descargar copia»; Clientes: ⚙ → «Exportar copia (.json)»).
4. En Asesor: ⚙ → «Traer datos de las apps antiguas» → elige los tres archivos.
5. ⚙ → «Revisar enlaces»: enlaza o da de alta los clientes y fincas que no se reconozcan.

### 4. Otro aparato (tablet u ordenador)
1. Abre https://fgagro-cmd.github.io/asesor/ en Edge o Chrome e instálala (menú ⋯ → Aplicaciones → Instalar).
2. ⚙ → **Tus aparatos (hoja «Asesor»)**: la misma dirección y clave → «Probar y conectar» → «Cargar y conectar».
3. Se carga todo lo de la hoja y se conectan solos los maestros y Planes de abonado (sus direcciones viajan en la copia de la hoja).

Las fotos que aún no se han subido solo están en el aparato donde se hicieron; en los demás salen como «en otro aparato, por subir» hasta que se suben.

## Actualizar la app
Al cambiar cualquier archivo, sube `VERSION` en `sw.js` (y `APP_VERSION` en `app.js`) para que los aparatos recojan la versión nueva. Los datos están en cada aparato y en la hoja, y no se pierden. Cada versión se guarda entera en su propia caché: hasta que no ha bajado completa, sigue abriéndose la anterior.

## Pruebas (antes de cada subida)
`node --test --test-reporter=spec test/*.test.js` (hacen falta Node 22 y Playwright con Chromium). Si algo falla, no se sube. Comprueban que abre con y sin conexión, que conserva los datos y que se actualiza entera. Los datos de `test/` son inventados y `test/comun.js` es el mismo fichero en todas las apps.

### Paso a la 1.2.0 (varios aparatos)
1. Sube los archivos nuevos a GitHub.
2. Pega el `google-sheets/Codigo.gs` nuevo en el Apps Script de la hoja «Asesor» (conservando tu línea `const CLAVE = '…'`) → Guardar → **Implementar → Gestionar implementaciones** → lápiz ✏ → **Nueva versión** → Implementar. La dirección no cambia.
3. **Primero el móvil**: abre Asesor con conexión, ciérrala y vuélvela a abrir hasta ver «Asesor 1.2.0» al final de ⚙ Ajustes. Comprueba que pone «☁ Al día con tus aparatos».
4. Después la tablet y el ordenador (apartado 4).

Si un aparato se queda con la versión antigua, la hoja ya no le deja subir nada («Actualiza Asesor a la versión 1.2.0»), para que no pise lo de los demás.


## Organización (1.4.0)
Tareas de clientes para organizar la semana. La fecha límite es el **domingo** de la semana (semanas de lunes a domingo): botones «Esta semana», «La que viene», «En 2 semanas» u «Otra fecha».

- **Tipos**: 📍 Visita · 🔁 Seguimiento · 🧪 Tratamiento · 📄 Plan · 📝 Otra. Prioridad Alta, Media o Baja.
- **Cómo se crean**: en Visitas › Toca visitar, cada finca tiene «Esta semana» / «La que viene» (un toque); en Seguimientos, botón «Planificar»; y con «Nueva tarea» en la pestaña Organización.
- **Lista** agrupada en Vencidas, Esta semana, La semana que viene, Dentro de 2 semanas, Más adelante y Sin fecha; dentro, por prioridad. Filtros por cliente, tipo, semana y prioridad.
- **Cómo se cierran**:
  - Visita: sola, al guardar una visita a esa finca (entres por donde entres).
  - Seguimiento: «✓ Hecho» (marca hecha la acción pendiente de la visita; si la marcas en Seguimientos también se cierra).
  - Tratamiento: «Hacer tratamiento» abre el formulario con cliente y finca; se cierra al guardarlo.
  - Plan: «✓ Plan enviado» marca el plan del mes como enviado (si lo marcas en Clientes › Planes, o llega de Planes de abonado, también se cierra).
  - Otra: «✓ Hecha».
- Las terminadas desaparecen de la lista y quedan en la pestaña **«Tareas hechas»** de la hoja (semana prevista, día real y si fue en plazo), para la Vista única. Las pendientes están en la pestaña **«Tareas»**.

### Calendario
Las tareas con semana se copian al calendario de Google **«Asesor»**: un evento de todo el día en su domingo, con aviso la víspera a las 8:00. Título: prioridad (🔴 🟠 🟢) + tipo + tarea + cliente. Manda la app: lo que cambies a mano en Calendar se rehace en el siguiente envío; al terminar o borrar la tarea, el evento desaparece.

Para activarlo (una vez, en el script de la hoja «Asesor»):
1. Extensiones → Apps Script → copia tu línea `const CLAVE = '…'`, borra todo, pega el nuevo `google-sheets/Codigo.gs` y vuelve a poner tu clave → Guardar.
2. En el desplegable de funciones elige **autorizarCalendario** → Ejecutar → acepta los permisos (crea el calendario «Asesor»).
3. Implementar → Gestionar implementaciones → lápiz ✏ → Versión: **Nueva versión** → Implementar.
4. En la app: ⚙ → Tus aparatos → «Juntar ahora». Debe poner «📅 Calendario «Asesor» al día».

Desde este script, los aparatos con Asesor anterior a la 1.4.0 no pueden subir la copia (no conocen las tareas): basta con cerrarlos y abrirlos con conexión para que se actualicen.


## Trabajos puntuales (1.5.0)
Trabajos sueltos con precio cerrado, aparte de la cuota mensual: Clientes › **Puntuales** (y en la ficha de cada cliente, «+ Trabajo»).

- **Datos**: fecha, cliente, finca (opcional; de la lista o escrita), tipo (📋 Visita e informe · 🧪 Tratamientos · 🔬 Analíticas · 📝 Otro), descripción, importe sin IVA y cobrado (con fecha de cobro).
- **Clientes**: los de Asesor, los del maestro o uno nuevo. Un cliente que no estaba en Asesor entra como **solo puntual**: sin cuota, sus fincas no salen en «Toca visitar» y no va a la pestaña Clientes de la hoja. Uno nuevo se da de alta en el maestro con el servicio «Asesoría puntual» (ese servicio no lo hace entrar como cliente de asesoramiento mensual). En su ficha, «Asesoramiento mensual» lo pasa a cliente normal.
- **Finca puntual**: en la ficha de un cliente con cuota, el botón «Puntual» de cada finca la quita de «Toca visitar» (y de «Fincas por visitar» de la Vista única).
- **Cobros**: cuentan como asesoría en el mes del trabajo y quedan pendientes hasta marcarlos cobrados. En la hoja, una fila más en **Cobros** (columna «Concepto»: «Cuota» o «Puntual · tipo · finca · descripción») y la pestaña nueva **Trabajos puntuales**. La pestaña Clientes añade «Fincas puntuales (ID)» y «Fincas puntuales». Finanzas (1.3.2) suma los puntuales sin cobrar en «Asesoramiento».
- **Varios aparatos**: los trabajos y las fincas puntuales viajan entre aparatos como el resto. El script de la hoja (versión mínima 1.5.0) no deja subir a los aparatos que sigan en la 1.4.

### Paso a la 1.5.0
1. Pega el `google-sheets/Codigo.gs` nuevo en el Apps Script de la hoja «Asesor» (conservando tu línea `const CLAVE = '…'`) → Guardar → **Implementar → Gestionar implementaciones** → lápiz ✏ → **Nueva versión** → Implementar.
2. Abre Asesor con conexión en cada aparato (primero el móvil) hasta ver «Asesor 1.5.0» al final de ⚙ Ajustes.

## Planes enviados al día (1.5.1)
- Asesor mira los informes generados en Planes de abonado al abrir la app, al volver a ella y cada 3 minutos con la app a la vista (antes, como mucho cada 30 minutos), y lo hace **antes** de juntar con la hoja «Asesor», para que las marcas «Enviado» lleguen a la hoja (y a la Vista única) en el mismo envío.
- Un mes pasa a «Enviado» si están generados tantos planes como tiene contratados el cliente en Asesor **o** todos los planes que tiene en Planes de abonado en esa campaña (por si los dos números no coinciden).
- ⚙ Ajustes › Planes de abonado lista los clientes «a medias» (p. ej. «Chencho · Dic 2026: 2 de 3»), que no cuentan como enviados hasta tener todos.
- Solo guarda y sube a la hoja si hay algo nuevo que marcar. No hace falta tocar ningún script.
- 1.5.2: la regla «todos sus planes de Planes de abonado» no cuenta los planes dados de baja desde ese mes (el script de Planes de abonado manda la baja desde el 02/12/2026; con el script anterior funciona como en la 1.5.1).

## Tiempo para tratamientos (1.6.0)
Pestaña **Tiempo** (Mula · Yéchar, un solo lugar): elige la franja (Ahora, Esta tarde, Esta noche, Madrugada, Mañana, Mañana noche o Todo). Cada hora sale como **Buena**, **Con precaución** o **No tratar**, con el motivo, y arriba la **mejor ventana** (las horas buenas seguidas más largas).

- **Datos**: previsión hora a hora de AEMET para el municipio (Yéchar es pedanía de Mula: AEMET da la misma previsión, por eso hay un solo lugar) y, en «Ahora», el último dato medido en la estación de AEMET más cercana. AEMET da hora a hora solo los primeros días; más allá la app avisa de hasta dónde llega.
- **Reglas** (las de tu guía, como la skill de ventana de tratamiento): viento ideal 3–12 km/h, precaución 12–16 o calma, no tratar >16 · temperatura ideal 12–25 °C, precaución <12 o 25–30, no tratar >30 · humedad ideal 60–85 %, precaución 50–60 o >85, no tratar <50 · Delta T ideal 2–8, precaución 8–10, no tratar <2 o >10 · lluvia: no tratar si llueve o se prevé lluvia en las horas siguientes (6 por defecto, se cambia en ⚙ Ajustes) o la probabilidad pasa del 50 %; precaución entre 20 y 50 % o con «Ip». Cada hora se queda con lo peor. Las ráfagas se muestran pero no cuentan.
- **Cuándo se actualiza**: al abrir la pestaña si los datos tienen más de 30 minutos, cada 30 minutos con la pestaña a la vista y con «↻ Actualizar». Sin conexión se ve la última previsión traída.
- La previsión es del municipio, no de la parcela: mira el viento en la finca y respeta la etiqueta de cada producto.

### Puesta en marcha (una vez)
1. Pide tu clave en https://opendata.aemet.es → «Obtención de API Key» → escribe tu correo → confirma el correo que te llega → te llega otro con la clave.
2. Abre la hoja **Asesor** → Extensiones → **Apps Script**. Copia tu línea `const CLAVE = '…'`, borra todo, pega el `google-sheets/Codigo.gs` nuevo y vuelve a poner tu línea de la clave.
3. En la línea `const AEMET_API_KEY = 'PON-AQUI-TU-CLAVE-DE-AEMET';` pon tu clave de AEMET (solo en el script de tu Drive: **nunca en GitHub**, el repositorio es público).
4. Guarda. En el desplegable de funciones elige **probarAemet** → **Ejecutar** → acepta el permiso nuevo («Conectarse a un servicio externo»). En el registro de ejecución debe salir «Previsión de Mula…» y «Estación más cercana…».
5. **Implementar → Gestionar implementaciones** → lápiz ✏ → Versión: **Nueva versión** → **Implementar**. La dirección no cambia.
6. En el móvil, abre Asesor con conexión hasta ver «Asesor 1.6.0» al final de ⚙ Ajustes y entra en **Tiempo**.

## Asesor 2.0.0: Resumen, filtro por cultivo e informes

- **Resumen**: primera pestaña. Las tarjetas llevan a su sitio (Organización, Toca visitar, Seguimientos, Planes, Cobros; «Pendiente de cobro» abre el informe de deudas). Los ingresos de cada mes son la cuota de ese mes (cobrada o no) más los trabajos puntuales del mes; los meses que faltan del año salen como «previsto». El pendiente de cobro se calcula igual que en Finanzas (cuotas vencidas de todos los años, el mes en curso incluido, y puntuales sin cobrar).
- **Fincas en la evolución**: no hay histórico; desde la 2.0.0 se guarda una foto de cada mes (clientes, fincas y planes) en los ajustes, que viaja a los otros aparatos.
- **Filtro por cultivo** en Clientes › Fichas y en Visitas › Toca visitar. En Clientes, al elegir un cultivo salen sus fincas agrupadas por cliente, con la última visita y las plagas anotadas en ese cultivo. **Planificar visitas** pasa a Organización las fincas marcadas (salen marcadas todas menos las visitadas en los últimos 7 días; las ya planificadas no se repiten), con semana, prioridad y un motivo opcional.
- **Informes** (botón en Resumen y, para un cliente, en su ficha): PDF con la cabecera de la marca y los datos del pie de ⚙ Ajustes › Informes, y el mismo contenido en Excel. Se crean en el aparato, sin conexión, y se comparten (WhatsApp, correo, Drive) o se guardan.
- **Tablet**: vertical y horizontal. En horizontal con poca altura las pestañas de la columna se hacen más bajas para que quepan las seis.
- Sin cambio en el script de la hoja «Asesor» ni en los datos guardados.

## Año nuevo en planes y cobros (2.0.4)
- **Crear el año**: Clientes › Planes (o Cobros) › selector de año › «+ Año nuevo…». Pasan los clientes que siguen de alta, con sus planes y precio.
- **Ficha del cliente**: «Planes y cobros» tiene selector de año cuando hay más de uno; «Editar» cambia los planes y el precio de ese año (en un año futuro, el precio nuevo va a todos sus meses). Al abrir la ficha desde la lista de Planes o Cobros de un año, se abre en ese año.
- **Altas**: un cliente que se añade a un año pasa también a los años siguientes que ya tengan tabla (con los mismos planes y precio), salvo que tenga la baja antes. Los cambios de precio no pasan de un año a otro.

## Fichas repetidas al conectar un aparato (2.3.1)
- Al conectar con la hoja un aparato que ya tenía clientes del maestro, las fichas repetidas se unen al momento (antes salían dobles hasta la siguiente lectura de los maestros). Nada de lo anotado se pierde; dos fichas con planes y cobros en el mismo año no se unen solas.

## Planes del mes siguiente desde el día 20 (2.4.0)
- Hasta el día 19, los planes de abonado son los del mes en curso; **desde el día 20, los del mes siguiente** (en diciembre, enero del año nuevo). Es la misma regla que la Vista única (`AL.mesPlanes`).
- Se aplica en Resumen («Planes», «Planes sin enviar» y «Planes enviados»), en Clientes › Planes (mes con el que se abre) y en el mes propuesto al crear una tarea de tipo Plan. Los cobros y la asesoría siguen en el mes en curso.
- El mes siguiente no sale en ámbar hasta que empieza. Un cliente a medias en Planes de abonado suma los planes que lleva hechos, como en la Vista única.
- Si aún no existe la tabla del año nuevo, sale el aviso para crearla.

## Buscador GAIA en Sanidad (2.6.0)
- **Sanidad › GAIA**: busca en el Registro de Productos Fitosanitarios (MAPA) por nombre, denominación, nº de registro o materia activa, con filtros de cultivo y plaga del mismo uso. La ficha trae dosis, plazo, condiciones, denominaciones, ficha oficial y PDF del Ministerio.
- **Usar en receta** (en la ficha o en un uso concreto): abre un tratamiento nuevo con el producto, el nº de registro y el uso puestos. La dosis la pone el asesor. Los cancelados no tienen ese botón.
- Usa los mismos datos que ya guardaba la revisión de recetas (`gaia/`): funciona sin conexión y se actualiza con la tarea de los lunes. Código en `buscador-ui.js`.
- No cambia los datos guardados ni el script de la hoja.
- 2.6.1: cuando el Registro trae la dosis en la casilla de mínima y un 0 en la de máxima, la ficha dice «El Registro solo da esta cifra».
- 2.6.2: la revisión de recetas mira los 365 días anteriores y no solo el año natural. En enero ya cuenta lo recetado en diciembre (días desde la anterior, nº de aplicaciones y misma materia activa). Si el máximo se pasa solo contando 365 días, avisa para mirar la etiqueta, sin pedir motivo.

## Cuaderno de campo: «Por confirmar» (2.7.0)
- **Casilla «Le llevamos el cuaderno de campo»** en la ficha de cada cliente, y todos juntos en Sanidad › Tratamientos › **Clientes**. Es la misma lista que la del panel «Cuadernos de campo» (hoja «Cuadernos de clientes 2027»). Al quitarla no se borra nada.
- **Sanidad › Tratamientos › Por confirmar**: las recetas de esos clientes que aún no están en su cuaderno. Se pone la fecha en que se hizo, la superficie y el caldo; las cantidades salen solas y se pueden corregir. Si una receta se hizo en varias fincas, marca que queda otra y sigue en la lista.
- Se guarda en la hoja «Cuadernos de clientes 2027», la que lee el panel. Sin conexión queda en el aparato y se envía al volver, una sola vez.
- Si la misma receta ya se confirmó en el panel o en otro aparato, no se repite: avisa y se elige.
- Abonado, riego, cierre del mes, PDF, eficacia y correcciones siguen en el panel. Los tratamientos de las fincas propias se confirman en Gestión fincas.
- Los datos guardados no cambian. Con el script antiguo la app funciona igual y avisa de que falta el paso siguiente.

### Paso a la 2.7.0 (una vez)
1. Abre la hoja **Asesor** → Extensiones → **Apps Script**. Copia aparte tus dos líneas `const CLAVE = '…'` y `const AEMET_API_KEY = '…'`.
2. Borra todo, pega el `google-sheets/Codigo.gs` nuevo y vuelve a poner tus dos líneas. Guarda.
3. En el desplegable de funciones elige **probarCuaderno** → **Ejecutar**. Debe terminar en «Todo bien».
4. **Implementar → Gestionar implementaciones** → lápiz ✏ → Versión: **Nueva versión** → **Implementar**. La dirección no cambia.

## Imagen de la recomendación (2.8.0)
- Diseño nuevo, a juego con el PDF de los planes de abonado: datos arriba, plazo de seguridad destacado y dosis en grande. Ya no salen las siglas de formulación; el orden de mezcla es el mismo.
- **Ajustes › Recomendaciones de tratamiento › Elegir logo**: sale en la cabecera en lugar del nombre. Se guarda reducido en los ajustes y llega solo a los otros aparatos. Nunca va en este repositorio.
- Los tratamientos guardados no cambian y el script de la hoja es el mismo.

## Materia activa con concentración (2.8.1)
- La materia activa sale con la concentración del Registro: «Oxicloruro de cobre 38%». En difusores y similares, con su unidad (g, mg). Con varias, cada una lleva la suya.
- Lo guardado sin ella (catálogo y recetas) se completa solo una vez en cada aparato, después de juntarse con la hoja. Lo que no coincide con el nombre del Registro no se toca.
- El script de la hoja es el mismo. Gestión fincas lo recibe con la receta.

## Plazo de seguridad automático (2.8.2)
- El plazo sale del Registro con solo elegir producto y cultivo, sin esperar a elegir el uso autorizado. Con varios productos se pone el más largo; si en todos «no procede», se escribe eso.
- Si un producto tiene plazos distintos según la plaga, se pone el más largo y se avisa: al elegir el uso se afina.
- Si el de algún producto no está claro (texto con condiciones, producto sin identificar o sin uso para ese cultivo), se deja vacío y se dice cuál es. No se adivina.
- Lo que escribes a mano no se cambia; si es más corto que el del Registro, avisa y ofrece ponerlo.
- Las recetas guardadas no cambian y el script de la hoja es el mismo.

## Mapa de recintos (`recintos/`)

Página aparte: https://fgagro-cmd.github.io/asesor/recintos/. Saca los recintos SIGPAC de un cliente para el panel «Cuadernos de campo»: con el nº de expediente de su PAC, o buscando la parcela y pinchando en el mapa. También completa los recintos de un fichero del visor SIGPAC (XML) o de una lista pegada. Da recinto, cultivo, superficie, riego, zona vulnerable y uso; se copia o se guarda en un fichero. «Borrar todos» vacía la lista y el mapa para seguir con otro cliente en la misma pestaña, con «Deshacer».

Consulta los servicios públicos del FEGA (sigpac-hubcloud.es, CC BY 4.0) y la ortofoto del IGN, así que necesita conexión. No guarda datos ni los envía a ningún sitio. Usa Leaflet 1.9.4 (BSD-2).
