# NARN Freeway

## Descripción general

**NARN Freeway** es un conjunto compartido de modelos de IA de tier gratuita al que la aplicación envía trabajo automáticamente — sin necesidad de tarjeta de crédito. Las claves de proveedor las sigues poniendo tú; lo que añade Freeway es la contabilidad. Lleva la cuenta de cuánta cuota gratuita le queda a cada proveedor, elige un modelo para cada lote y pasa a otro cuando uno está limitado por frecuencia o agotado por hoy.

Si apuntas el enrutamiento a Freeway, no vuelves a elegir modelo: el trabajo de Freeway no tiene ajuste de modelo ni de esfuerzo de razonamiento, porque la elección se hace en cada lote, para cada idioma, entre lo que el conjunto pueda servir en ese momento.

## Cómo activarlo

Un proyecto recién creado que aún no tiene reglas de enrutamiento ofrece un botón **Deja que NARN Freeway se encargue de todo** en la pestaña [Enrutamiento](guide:usage-routing) — un clic crea una regla general que apunta al conjunto gratuito. Incluso sin ese clic, un proyecto sin ninguna regla se traduce con Freeway hasta que elijas un proveedor.

Si no, elige **NARN Freeway** como cualquier otro proveedor: en el selector simple de la pestaña Enrutamiento para mandarle todo el proyecto, o como módulo de una regla concreta en **Avanzado** para usarlo en algunos idiomas y un proveedor de pago en otros.

Antes hacen falta dos cosas: al menos un proveedor gratuito necesita en la [bóveda de credenciales](guide:usage-vault) una clave que Freeway pueda usar, y la bóveda tiene que estar desbloqueada — mientras está bloqueada, todos los proveedores de Freeway aparecen como si no tuvieran clave.

## Qué proveedores usa

Freeway se apoya en las tiers gratuitas de proveedores que ya hayas configurado como módulos. Hoy sabe usar:

* **Gemini** — la mayor asignación gratuita, y el origen de la mayoría de los modelos más potentes del conjunto.
* **Groq** — rápido, con un recuento diario de peticiones generoso.
* **OpenRouter** — los modelos gratuitos que aloja.
* **DeepL** — la asignación mensual de caracteres de su tier gratuita, para traducción automática clásica.

<!-- local-only -->

* **GitHub Copilot** — si tienes una suscripción a Copilot.

<!-- /local-only -->

Un proveedor al que no le hayas dado clave simplemente se omite. Añadir una clave más amplía el conjunto y hace menos probable que una ejecución tenga que esperar.

## Cómo evitar cargos

Freeway usa las tiers gratuitas de los proveedores, pero es tu clave la que decide si pagas. Una clave de Gemini de un proyecto de Google Cloud con la facturación activada genera cargos, igual que una clave de Groq de una cuenta con un plan de pago. En DeepL solo son gratuitas las claves que terminan en «:fx».

Lo más seguro es una clave gratuita que solo use Freeway. Puedes añadir una para Gemini y otra para Groq:

1. Abre la [bóveda de credenciales](guide:usage-vault) y elige **Simple**.
2. En **Clave para NARN Freeway**, haz clic en **Añadir clave gratuita**.
3. Pega la clave y haz clic en **Añadir**. Después introduce tu **contraseña de la bóveda** y haz clic en **Guardar**.

Freeway usa entonces solo esa clave para el proveedor. Asegúrate de que de verdad sea gratuita: NARN siempre la marca como **Tier gratuita** y no puede comprobarlo.

* Si elegiste una instancia para el proveedor en el panel **NARN Freeway**, Freeway sigue usando esa. Elige allí **Automático** antes de añadir la clave. Hasta que la clave nueva esté guardada, Freeway puede usar tu clave **Default**. Si esa clave es de pago, márcala antes como **De pago**; si no, pagas por ella.
* Si NARN dice que Freeway todavía no usa la clave, haz clic en **Reintentar**. Si el mensaje ya no está, elige la instancia **NARN Freeway** para el proveedor en el panel **NARN Freeway**. Si no aparece, añade la clave otra vez. Hasta que funcione, Freeway puede usar otra de tus claves, y si esa es de pago pero no está marcada, pagas por ella.
* Marca también tus otras claves como **Tier gratuita** o **De pago**. Freeway no toca las claves de pago, pero puede usar una clave sin marcar. OpenRouter es la excepción, porque Freeway solo usa sus modelos gratuitos, que no cuestan nada, sea cual sea la clave.

En **Avanzado** también puedes elegir una instancia para Freeway. Haz clic en **Añadir instancia** en el proveedor, en **Configuración global**, elige la clave gratuita en el campo **Clave** y selecciona esa instancia en el desplegable del proveedor, en el panel **NARN Freeway**. Freeway usa entonces solo esa instancia. Si su clave falta o se rechaza, Freeway excluye al proveedor y el panel te dice por qué.

Si quitas la clave de NARN Freeway, el proveedor vuelve a **Automático** en todos tus dispositivos. Freeway puede usar entonces otra de tus claves que no esté marcada como **De pago**, normalmente **Default**. Si esa clave no está marcada pero es de pago, pagas por ella, así que marca antes tus claves. Si Freeway no debe usar el proveedor en absoluto, elige **Desactivado** en el panel.

## Cómo vigilar el conjunto

El panel **NARN Freeway** de la pantalla de configuración muestra todo el conjunto de un vistazo: la clave de cada proveedor y, por modelo, su **Estado**, la cuota **Restante**, el **Próximo reinicio** y tres puntuaciones de 0 a 100 — calidad de **Traducción**, **Velocidad** y **Global** —, seguidas de la **Tasa de aprobación** reciente por idioma. Un modelo demasiado lento para el trabajo por lotes muestra **Demasiado lento** en lugar de una puntuación de velocidad, y **Sin medir** significa que NARN todavía no tiene datos de él.

Dos ajustes están encima de la lista de proveedores. **Priorizar** elige cómo el conjunto equilibra calidad y velocidad: **Calidad** favorece la calidad de traducción y usa la velocidad solo para desempatar, **Equilibrado** (el predeterminado) evita los modelos lentos cuando hay uno bueno más rápido, y **Velocidad** favorece los modelos más rápidos sin dejar de proteger la calidad de traducción. **Continuar siempre con modelos de menor calidad** controla lo que ocurre cuando solo quedan modelos más débiles — véase más abajo.

La fila de cada proveedor muestra el nombre de la clave que usa Freeway, y al lado **Tier gratuita** o **De pago**. **Default** es la clave de todas las instancias que no tienen otra. Freeway también usa las claves sin marcar, así que la fila te pregunta de qué tipo es la clave. **Abrir bóveda** te lleva a esa clave.

Cada proveedor tiene además un desplegable al lado que controla cómo lo usa Freeway. Si eliges una instancia, Freeway usa esa y ninguna otra. **Automático** toma primero la instancia predeterminada del proveedor, luego las que usan la clave **Default**, y nunca otra con clave propia. Si elegiste una clave para la instancia predeterminada y esa clave falta, Freeway excluye al proveedor hasta que la añadas. Si añadiste una clave solo para Freeway, aquí está seleccionada la instancia **NARN Freeway**. **Desactivado** saca al proveedor del conjunto por completo — sin apagar el módulo en ningún otro sitio. El desplegable solo orienta las elecciones automáticas del conjunto y es un ajuste de tu propia cuenta: una regla de enrutamiento que apunta directamente a ese proveedor lo sigue usando, y cualquier otra persona que trabaje en tus proyectos con su propio enrutamiento sigue sus propios ajustes de Freeway. Una traducción o revisión con IA ya en curso deja de usar un proveedor recién desactivado a partir de su siguiente lote; otras ejecuciones ya iniciadas pueden terminar con el modelo con el que empezaron. Si vuelves a poner un proveedor desactivado en Automático (o en una instancia con nombre), retoma justo donde lo dejó.

En el **modo Simple** no hay panel. Allí, la tarjeta **Proveedor de traducción** de la pestaña **Configuración** muestra qué proveedores usa Freeway y por qué no puede usar una clave.

El estado de un modelo es uno de estos:

* **Listo** — utilizable ahora.
* **En enfriamiento** — limitado por frecuencia un momento; vuelve solo.
* **Agotado por hoy** — la asignación diaria está gastada, y el panel indica cuándo se reinicia.
* **Módulo desactivado** — la clave está guardada pero el módulo está apagado. El panel te ofrece activarlo.
* **Desactivado para Freeway** — desactivaste este proveedor para el conjunto desde su desplegable; todo lo demás del módulo sigue igual.
* **Sin clave** — aquí no hay ninguna clave que Freeway pueda usar.
* **Credenciales inválidas** — la clave fue rechazada. Reemplázala o haz clic en **Reintentar**.
* **Excluido** — Freeway no puede usar la clave de este proveedor. La fila del proveedor dice por qué.

## Cuando se acaba la cuota gratuita

Una ejecución que agota el conjunto no falla. Pasa a **Esperando cuota gratuita**, conserva los pares que le faltan y se reanuda sola en cuanto se reinicia la asignación de algún proveedor — puedes dejarla y volver más tarde.

Si prefieres no esperar, abre la ejecución en la pestaña [Actividad](guide:usage-activity) y usa **Reanudar ahora con…** para terminar los pares restantes con un proveedor de pago, o **Reintentar con la cuota gratuita** para volver a intentarlo al momento.

## Cuando solo quedan modelos más débiles

Algunos textos necesitan un modelo más potente que los que siguen siendo gratuitos. Cuando los modelos restantes están por debajo de la calidad que necesita una ejecución, la ejecución se **pausa** y su tarjeta en la pestaña [Actividad](guide:usage-activity) lo indica, nombrando el mejor modelo que queda y, cuando puede saberlo, aproximadamente cuándo se liberarán otros mejores. Puedes seguir esperando, **Cancelar ejecución**, o elegir **Continuar…** para terminar con los modelos de menor calidad; la elección se aplica al resto de esa ejecución, y las cadenas que produce quedan marcadas para que puedas encontrarlas y revisarlas después. Activa **Continuar siempre con modelos de menor calidad** en el panel de Freeway para saltarte la pausa — las ejecuciones terminan entonces sin preguntar, y esas cadenas siguen marcadas.

## Niveles de calidad, y mejorar solo lo que hace falta

Los modelos gratuitos no son igual de buenos, así que cada uno lleva un **nivel de calidad** del 1 al 4, siendo el 4 el más potente. Cada traducción guarda el nivel del modelo que la produjo, lo que convierte el "traducirlo todo gratis" en un primer paso aprovechable:

1. Inicia una traducción con Freeway y claves gratuitas seleccionadas.
2. En la pestaña **Traducciones**, filtra por **Por debajo del nivel** para ver qué resolvió un modelo más flojo.
3. Selecciona esas entradas y usa **Retraducir por debajo del nivel** para rehacer solo esas con un proveedor mejor.

Así limitas la retraducción de pago a las entradas que la necesitan.

## Dónde más funciona Freeway

Freeway no es solo para traducir. También está disponible como módulo para la **revisión con IA**, la **revisión de origen** y la **generación de glosarios** y **categorías** — en cada caso elige el mejor modelo gratuito para la tarea y oculta los ajustes de modelo y esfuerzo de razonamiento, porque no hay nada que elegir. Si Freeway excluye la clave que necesitaría, el diálogo te dice por qué. Consulta [Revisión con IA](guide:usage-ai-review), [Glosario](guide:usage-glossary) y [Categoría](guide:usage-category).
