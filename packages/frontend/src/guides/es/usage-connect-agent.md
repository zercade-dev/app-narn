# Conectar un agente

## Descripción general

Si trabajas con un agente de IA, como Claude Code o Codex, puedes conectarlo a NARN. Así traduce textos, se ocupa de tu glosario y crea proyectos por ti, y tú revisas su trabajo aquí como siempre.

El agente trabaja con su propio modelo de IA. No usa las claves de proveedor de tu [bóveda](guide:usage-vault), así que la bóveda puede seguir bloqueada.

## Conectar tu agente

1. Abre **Conectar un agente** en la barra lateral y haz clic en **Crear clave**.
2. Ponle un nombre a la clave y elige qué puede hacer el agente, en qué proyectos y durante cuánto tiempo es válida la clave.
3. Haz clic en **Crear clave**. NARN muestra la clave solo esta vez.
4. Elige tu programa y sigue sus pasos. La clave ya está incluida.
5. Pídele a tu agente que te muestre tus proyectos de NARN. La ventana indica **Conectado** en cuanto llega la primera solicitud.

Crea una clave para cada programa; así podrás eliminarlas por separado.

## Qué puedes pedirle

Usa tus propias palabras, por ejemplo:

* «Muéstrame mis proyectos de NARN y lo que falta por traducir».
* «Traduce al francés los textos que faltan en mi proyecto Island Quest».
* «Revisa las traducciones al alemán de Island Quest y corrige los errores».
* «Añade los nombres de mis personajes al glosario de Island Quest».

Con cada texto, tu agente recibe el contexto que anotaste y los términos que coinciden de los [glosarios](guide:usage-glossary) habilitados. Cuanto más hayas rellenado ahí, mejores serán sus traducciones.

## Qué puede hacer el agente

Siempre puede leer. Lo demás lo decides tú al crear la clave:

* **Traducir textos** — escribir y corregir traducciones.
* **Editar glosario y contexto** — añadir términos y anotar lo que conviene saber sobre un texto.
* **Crear proyectos e importar textos** — también permite cambiar la configuración de un proyecto.
* **Aprobar traducciones** — marcar como revisadas las traducciones de otras personas. Los textos que escribe un agente siempre esperan a que los revise una persona.

En un proyecto que alguien comparte contigo, tu agente no puede hacer más que tú.

## Revisar su trabajo

* **Actividad** muestra lo que guardó cada agente, con el nombre de su clave. **Revertir** recupera los textos de antes, salvo los que alguien haya cambiado o aprobado después.
* Todo lo que escribió te espera en **Revisión manual**.
* La pestaña [Copia de seguridad](guide:usage-backup) tiene una copia del proyecto de antes de que el agente importara textos o cambiara el glosario, el contexto o la configuración.

## Ampliar el plazo de una clave o eliminarla

Una clave deja de funcionar cuando se acaba su plazo. **Ampliar plazo** le da más tiempo, y tu agente sigue con la misma clave. **Eliminar** hace que deje de funcionar al instante.

## Qué ve tu agente

Tu agente lee los textos de todos los proyectos a los que su clave da acceso y los envía a la empresa que opera su modelo. Eso incluye los textos que otras personas escriben en proyectos compartidos.

<!-- local-only -->

## En tu propio equipo

Solo los programas del mismo equipo pueden acceder a la versión local, así que tu agente también tiene que ejecutarse ahí. Aquí la clave no protege nada, porque cualquier programa de este equipo puede usar NARN sin ella.

<!-- /local-only -->
