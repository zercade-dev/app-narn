# Revisión con IA

## Descripción general

Además de las comprobaciones automáticas de LQA, la aplicación puede usar un modelo de IA para revisar tu contenido. Hay dos pestañas de revisión IA más una cola de revisión manual. Toda revisión IA necesita la bóveda de credenciales desbloqueada y un proveedor de IA que pueda revisar (DeepL no puede). En el **modo Simple**, el proveedor se habilita al configurarlo; en el **modo Avanzado**, en **Configuración global**.

## Revisión IA de la traducción

La pestaña **Revisión IA de la traducción** hace que una IA evaluadora puntúe las traducciones completadas por **precisión, fluidez, terminología y tono**.

* Haz clic en **Revisar la última ejecución** para evaluar la última ejecución de traducción completada (o inicia una revisión desde una ejecución concreta en la pestaña **Actividad**).
* Recorre los resultados marcados; cada veredicto muestra el original, la traducción, una **puntuación** y, a menudo, una **sugerencia**.
* **Aplicar** una sugerencia para reemplazar la traducción, o **Aplicar todas las sugerencias** para aplicarlas todas de una vez. Aparece una advertencia si una sugerencia eliminaría etiquetas, marcadores o saltos de línea.

## Comprobar advertencias con IA

Una traducción correcta también puede recibir una advertencia, por ejemplo cuando escribe un número con letras. Con **Comprobar con IA**, debajo de las advertencias de una traducción, una IA te dice si son correctas.

* **Solo este texto** comprueba un texto. **Toda la traducción** revisa todas las traducciones y comprueba también todas sus advertencias.
* Elige el módulo y, si usas tu propio proveedor de IA, también el modelo. Después haz clic en **Comprobar**. Antes de eso no se envía nada. La comprobación usa tu propio proveedor de IA o NARN Freeway y cuenta para sus límites, como cualquier revisión IA.
* La respuesta aparece en la pestaña **Revisión IA de la traducción**: **Falsa alarma** o **Advertencia correcta**, con el motivo. Si la IA encuentra un error, sugiere una corrección. Aunque no haya ningún error, puede ofrecer una versión sin advertencia.
* La IA solo da su opinión. Nunca ignora una advertencia ni cambia un texto por su cuenta: eso lo haces tú con **Ignorar** o **Aplicar sugerencia**.
* Una respuesta solo vale para el texto que vio la IA. Si cambias el texto, todavía puedes leer la respuesta anterior.

Solo el propietario del proyecto ve el botón, y no en el móvil. No aparece en los errores que bloquean una traducción ni en Pseudo Test. Si el texto tiene cambios sin guardar, guárdalo primero.

## Revisión IA del original

La pestaña **Revisión IA del original** comprueba el **propio texto de origen** — es solo informativa y nunca cambia las traducciones.

1. Elige las comprobaciones que se ejecutarán: **errata**, **gramática**, **terminología**, **claridad** y contenido **inseguro**.
2. Elige el **módulo** y el **modelo**, y opcionalmente el **idioma de respuesta** de los hallazgos.
3. Haz clic en **Iniciar revisión**. Se ejecuta en segundo plano — sigue el progreso en la pestaña **Actividad**.
4. Revisa cada hallazgo y **Apruébalo** o **Ignóralo**; una reescritura sugerida del original se puede copiar.

## Revisión manual

La pestaña **Revisión manual** es una cola de revisión humana. Las traducciones marcadas como **Por revisar** (o **Marcadas**) aparecen aquí, donde puedes **Aprobar**, **Editar**, **Marcar**, **Retraducir** o pedir una **traducción inversa** al original como referencia. Los atajos de teclado lo agilizan: `↑`/`↓` para moverte, `a` para aprobar, `e` para editar. Tres vistas cambian la cola: **Por revisar**, **De huérfanas** (traducciones que vienen de la pestaña **Huérfanas**; también aparecen en **Por revisar**) y **Marcadas**.
