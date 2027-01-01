# Conectar un agente

## Descripción general

Si trabajas con un agente de IA, como Claude Code o Codex, puedes conectarlo a NARN. Así importa y traduce textos, se ocupa de tu glosario y crea proyectos por ti, y tú revisas su trabajo como siempre.

El agente trabaja con su propio modelo de IA. No usa las claves de proveedor de tu [bóveda](guide:usage-vault), así que la bóveda puede seguir bloqueada.

Tú decides quién traduce. Puede hacerlo tu agente, o lo haces tú en NARN y tu agente solo mantiene al día los textos de origen. Las dos formas son correctas: consulta más abajo **Dos formas de traducir**.

Tu agente trabaja en la versión local de NARN, en tu propio equipo. Si tus proyectos están en la versión web, todo el mundo puede seguir trabajando allí: la versión local guarda una copia de cada proyecto y la mantiene sincronizada.

## Conectar tu agente

Tu agente puede hacer la mayor parte por ti. Dile:

«Lee https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md y configúrame NARN paso a paso».

Instalará NARN, se conectará y te dirá lo que tienes que hacer tú. Si prefieres hacerlo por tu cuenta:

1. Instala NARN en el equipo donde se ejecuta tu agente. La guía [Uso de Docker](guide:usage-docker) explica cómo hacerlo.
2. Ábrelo y elige **Conectar un agente** en la barra lateral.
3. En **Configurar tu agente**, elige tu programa y sigue los pasos indicados. Para esto no hace falta ninguna clave.
4. Pídele a tu agente que te muestre tus proyectos de NARN.

## Proyectos de la versión web

1. En la versión web, abre **Conectar un agente** y haz clic en **Crear clave**.
2. Ponle un nombre a la clave y elige qué permite, en qué proyectos y durante cuánto tiempo es válida.
3. Haz clic en **Crear clave** y copia el enlace. NARN lo muestra solo esta vez.
4. En el NARN instalado en tu equipo, abre **Conectar un agente**, pega el enlace en **Proyectos de la versión web** y haz clic en **Conectar**.

Ahora tu agente también encuentra estos proyectos y obtiene una copia de cada uno en cuanto empieza a trabajar en él. Con **Obtener copia** también puedes hacerlo tú.

Crea una clave para cada equipo donde tengas NARN instalado; así podrás eliminarlas por separado.

## Qué permite una clave

Siempre permite leer. Lo demás lo decides tú al crearla:

* **Traducir textos**: escribir y corregir traducciones.
* **Editar glosario y contexto**: añadir términos y anotar lo que conviene saber sobre un texto.
* **Crear proyectos e importar textos**: también permite cambiar la configuración de un proyecto.
* **Aprobar traducciones**: para los textos que revisas en la versión local. Las herramientas de NARN nunca permiten que un agente apruebe lo que escribió un agente.

En un proyecto que alguien comparte contigo, una clave no permite hacer más de lo que puedes hacer tú.

Una clave deja de funcionar cuando se acaba su plazo. **Ampliar plazo** le da más tiempo, y en la versión local no cambia nada. **Eliminar** hace que deje de funcionar al instante.

## Cómo funciona la sincronización

* Lo que se traduce en la versión local llega a la versión web en unos segundos. NARN también trae lo que otras personas cambiaron allí.
* En una copia puedes cambiar las traducciones. El glosario, el contexto y la configuración solo se pueden cambiar en la versión web. Tu agente puede hacerlo por ti si la clave lo permite.
* Puedes seguir trabajando sin conexión. NARN lo enviará todo en cuanto pueda.
* **Dejar de sincronizar** te permite eliminar la copia o conservarla como proyecto independiente.

## Cuando otra persona cambia la misma traducción

Puede pasar que alguien cambie una traducción en la versión web mientras tú (o tu agente) cambias la misma en la versión local. Ninguna de las dos se pierde: por ahora vale la de la versión web, y la tuya queda guardada aparte como conflicto.

* La línea que está encima del proyecto indica cuántos conflictos hay. Haz clic en el número para ver las dos traducciones, quién cambió la de la versión web y cuándo. Después, elige cuál se queda.
* También puedes resolver los conflictos con ayuda de tu agente. Te los muestra y hace lo que tú decidas.

## Dos formas de traducir

Las dos formas son correctas. Elige la que más te convenga o usa las dos, por ejemplo, para idiomas distintos.

### Tu agente traduce

Pídele las traducciones. Tu agente usa su propio modelo de IA, el contexto que anotaste y tus glosarios, y tú revisas el resultado.

### Tú traduces en NARN

Tu agente solo mantiene al día los textos de origen. Pídele que importe tus textos nuevos y modificados, y luego tradúcelos tú:

* **Con un proveedor que configuraste**: abre **Traducciones**, selecciona los textos y haz clic en **Traducir seleccionadas**. En un proyecto nuevo, NARN Freeway traduce con tus claves gratuitas. Para usar otro proveedor, haz clic en **Cambiar** en la ventana que se abre. En el modo **Avanzado** lo eliges en la pestaña [Enrutamiento](guide:usage-routing). Tu agente no puede usar estos proveedores, así que la traducción la inicias tú.
* **Con otras personas**: [comparte el proyecto](guide:usage-share-project) en la versión web y elige qué idiomas puede editar cada una.
* **A mano**: abre **Traducciones**, haz clic en una celda, escribe el texto y guárdalo.

Cuando termines, díselo a tu agente. Recogerá las traducciones, las revisará si quieres y las guardará en un archivo para el juego.

Si el proyecto está en la versión web, también puedes traducir allí. Para importar, la clave del agente tiene que permitir **Crear proyectos e importar textos**.

## Qué puedes pedirle

Usa tus propias palabras, por ejemplo:

* «Muéstrame mis proyectos de NARN y lo que falta por traducir».
* «Traduce al francés los textos que faltan en mi proyecto Island Quest».
* «Importa texts.csv en Island Quest. Los textos nuevos los traduzco yo».
* «Revisa las traducciones al alemán de Island Quest y corrige los errores».
* «Añade los nombres de mis personajes al glosario de Island Quest».
* «¿Hay conflictos en Island Quest? Muéstrame las dos traducciones».

Con cada texto, tu agente recibe el contexto que anotaste y los términos que coinciden de los [glosarios](guide:usage-glossary) habilitados. Cuanto más hayas rellenado ahí, mejores serán sus traducciones.

## Revisar su trabajo

* **Actividad** muestra lo que hizo cada agente. **Revertir** recupera los textos de antes y anula sus aprobaciones, salvo en los textos que alguien haya cambiado o aprobado después.
* Todo lo que escribió te espera en **Revisión manual**, tanto en la versión local como en la versión web. Si no ves esa pestaña, cambia antes a **Avanzado**.
* En la versión web, la campana te avisa cuando tu agente sincroniza un proyecto y cuando alguien usa tu clave para obtener una copia de un proyecto.
* Antes de que un agente importe textos o cambie el glosario, el contexto o la configuración, NARN crea una [copia de seguridad](guide:usage-backup). Las copias de seguridad de un proyecto de la versión web están en la versión web.

## Compartir un proyecto que solo está en la versión local

Otras personas solo pueden abrir proyectos de la versión web. Por eso, primero tienes que llevar tu proyecto allí:

1. En la versión local, abre la pestaña **Copia de seguridad** del proyecto, haz clic en **Crear copia de seguridad** y descárgala. NARN te pide la contraseña de tu [bóveda](guide:usage-vault). Si aún no tienes una contraseña, elige una.
2. En la versión web, abre la pestaña **Copia de seguridad**, elige el archivo en **Restaurar desde copia** y haz clic en **Restaurar**. Si no ves esa sección, cambia antes a **Avanzado**. Allí puedes [compartir el proyecto](guide:usage-share-project).
3. En la versión local, haz clic en **Obtener copia**, en **Conectar un agente**, para tener una copia sincronizada del proyecto.

A partir de ese momento, trabaja en la copia sincronizada. Junto a su nombre aparece una pequeña nube. Tu proyecto antiguo sigue ahí con el mismo nombre. Elimínalo si ya no lo necesitas.

## Qué ve tu agente

Tu agente puede leer los textos de todos los proyectos del NARN instalado en tu equipo y de los proyectos de la versión web a los que tu clave da acceso. Envía lo que lee a la empresa que opera su modelo. Eso incluye los textos que otras personas escriben en proyectos compartidos. Si un texto está en conflicto, también sabe quién lo cambió en la versión web y cuándo.
