# Pestaña Huérfanas

## Descripción general

En la pestaña **Huérfanas** revisas las entradas que se quedaron fuera de tu última importación. Suelen aparecer tras una nueva importación en la que se quitó una fila o cambió su texto de origen: el texto cambiado llega como una entrada nueva, y la antigua espera aquí con sus traducciones, así no pierdes trabajo.

Cada huérfana se empareja con la entrada en la que probablemente se convirtió, y la cola de la izquierda agrupa las huérfanas según lo que cambió:

* **Solo números**: solo cambiaron números, y la fila muestra el cambio, por ejemplo **25 → 30**. También aparecen aquí los textos que solo difieren en puntuación, espacios o mayúsculas.
* **Texto cambiado**: cambió la redacción. La huérfana se empareja con la entrada más parecida, y la fila muestra cuánto se parece.
* **Sin coincidencia**: ninguna entrada se parece lo suficiente.
* **Aún sin emparejar**: solo aparece cuando algunas huérfanas no se pudieron emparejar, porque eran demasiadas para una sola pasada o la similitud de texto no está disponible en esta base de datos. Elige su entrada a mano o vuelve cuando hayas resuelto las demás.

El texto de script de cliente se empareja primero por su Text Mapping ID, y esas filas llevan la etiqueta **misma clave**.

La importación en sí no cambia nada aquí: cada emparejamiento y cada traducción propuesta esperan a que los aceptes.

## Qué puedes hacer

Selecciona una huérfana para ver su pareja: el cambio en el texto de origen, la entrada destino (con **cambiar** eliges otra) y una fila por idioma. Cada fila muestra el texto que tendrá el idioma al aceptar, marcado frente a la traducción de la huérfana igual que el cambio en el texto de origen. El color de la etiqueta del idioma indica qué pasará con la traducción; pasa el puntero sobre ella para leerlo, con el motivo cuando lo hay:

* **ajustada** (verde): el número nuevo se escribe en la traducción existente, con el mismo formato que esa traducción ya usa.
* **necesita IA** (azul): la traducción necesita la IA, porque cambió la redacción o un simple cambio de número podría salir mal, por ejemplo porque el número está escrito con letras o el número nuevo necesita otra forma de plural. **Generar con IA** redacta un borrador; sin borrador, al aceptar se traslada la traducción antigua marcada como necesita revisión. Mientras se crea un borrador la fila muestra un indicador de carga, y si falla, el icono de información dice por qué.
* **borrador de IA** (azul): la IA redactó la traducción actualizada, marcada frente a la antigua como las demás filas. Pasa el puntero sobre la insignia para ver qué módulo y modelo la escribió. Al aceptar se guarda como traducción de IA y, salvo que **Enviar los borradores de IA aceptados a revisión manual** esté desactivado, pasa a **Revisión manual**; un borrador que reescribió mucho más de lo que requería la edición del origen lleva una advertencia y pasa a revisión manual incluso con ese ajuste desactivado. Si lo cambias con el lápiz, se guarda como tu traducción manual. Una fila que marcaste muestra su borrador sea cual sea su color; el botón de flecha junto al lápiz deja el borrador de lado y vuelve a la propuesta de la fila.
* **trasladada** (gris): la traducción pasa sin cambios.
* **conservada de la importación** (con borde): la entrada destino ya tiene su propia traducción, distinta, y esa se queda. Pasa el puntero sobre el texto para ver que viene de la importación. El botón del reloj junto al lápiz cambia la fila a la traducción de la huérfana, actualizada con los números nuevos igual que las demás filas, o pendiente de un borrador de IA cuando eso podría salir mal.
* **necesita revisión** (ámbar): la IA no puede ejecutarse para este idioma (no hay ningún módulo de IA habilitado, o la entrada está marcada como que no necesita traducción), así que la traducción de la huérfana se traslada y se marca para revisión. Cuando solo la forma plural está en duda, el número nuevo ya está escrito y solo tienes que corregir las palabras de alrededor. El icono de información junto a la etiqueta indica por qué una fila necesita revisión.
* **ya actualizada en la importación** (con borde): la entrada destino ya tiene la traducción actualizada.
* **editada**: cambiaste el texto tú.

Con el lápiz de cualquier fila puedes cambiar su texto antes de aceptar, incluso una traducción conservada de la importación; `Escape` cancela la edición, y tu edición cuenta como traducción manual. El texto ajustado o trasladado conserva la etiqueta de quien lo escribió: una traducción manual sigue siendo manual, una de IA sigue siendo de IA y una revisada sigue estando revisada. El selector junto a **Traducciones** muestra cada cambio en línea o pone la traducción antigua en su propia línea encima de la nueva; este navegador recuerda tu elección. Si no hay ningún módulo de IA habilitado, una nota encima de las traducciones lo indica y enlaza a la **Configuración global**.

* **Aceptar** (`Intro`) aplica las propuestas y quita la huérfana. Las categorías, el tono y otros datos de la huérfana se copian a la entrada destino allí donde esta no tenga los suyos, y el texto antiguo queda en el historial de esa entrada, desde donde puedes restaurarlo.
* **Generar con IA** (`R`) convierte las filas en una lista de selección, con las filas que necesitan IA ya marcadas. Marca cualquier otra fila que tenga una traducción antigua para que la IA también la rehaga, aunque esté ajustada o editada, y pulsa **Generar** (`R`) para redactar las filas marcadas, o **Cancelar** (`Escape`). **Aceptar** espera hasta entonces. No se guarda nada hasta que aceptas, y un borrador se descarta cuando cambian la huérfana o los textos con los que se hizo.
* **Saltar** (`S`) deja la huérfana para más tarde. `J` y `K`, o las flechas, te mueven por la cola.
* **Eliminar huérfana** (`Supr`) borra la huérfana y sus traducciones para siempre, tras una confirmación.
* **Aceptar todos los cambios numéricos** acepta de una vez todo el grupo «Solo números». Su información emergente indica cuántas traducciones se ajustarán, cuántos borradores de IA se guardarán y cuántos idiomas se trasladarán para revisión.
* **Generar borradores de IA** redacta las filas que necesitan IA y aún no tienen borrador, en todas las huérfanas o solo en las marcadas.
* **Eliminar todas sin coincidencia** borra el grupo «Sin coincidencia» tras una confirmación. Las huérfanas aún sin emparejar nunca se incluyen.
* Marca huérfanas para usar **Eliminar seleccionadas**, o **Actualizar** la cola. Los botones de la cabecera solo muestran iconos: pasa el puntero sobre uno para ver su nombre.
* **Opciones de IA** fija el módulo, el modelo y el esfuerzo de razonamiento de los borradores y las revisiones de IA que se inicien aquí. El botón indica el módulo y el modelo en uso, y tu elección se guarda para el proyecto. Mientras no elijas uno, se usa el módulo de IA más barato; NARN Freeway se ofrece cuando hay un modelo gratuito listo y, entonces, elige uno para cada ejecución. El botón del engranaje tiene tres ajustes: **Revisión IA de las traducciones ajustadas** hace que la IA revise las traducciones ajustadas cada vez que aceptas, **El texto de la huérfana prevalece por defecto** hace que cada fila conservada de la importación empiece con la traducción de la huérfana, y **Enviar los borradores de IA aceptados a revisión manual** envía a **Revisión manual** los borradores de IA que aceptas. Viene activado por defecto y se guarda por proyecto en este navegador.

La IA conserva la redacción y el tono de la traducción existente y cambia solo lo que exige el nuevo texto de origen. Los borradores se ejecutan en segundo plano, aparecen en la pestaña **Actividad** y se muestran en sus filas cuando están listos. Se guardan con la huérfana, así que sobreviven a una recarga, y nada llega a la entrada hasta que aceptas. **Detener borradores** termina los borradores de la huérfana en la que estás y de las que se generan junto con ella (el botón indica entonces cuántas), y devuelve sus filas a como estaban; si los borradores fallan, un mensaje dice por qué.

## Flujo de trabajo

1. Vuelve a importar tu CSV de origen desde la pestaña **Datos**. El resultado de la importación indica cuántas entradas quedaron huérfanas, con un breve desglose, y **Revisar huérfanas** abre esta pestaña. Mientras haya huérfanas esperando, la pestaña Huérfanas muestra cuántas son en la barra lateral.
2. Empieza por **Solo números**: revisa una o dos parejas y luego usa **Aceptar todos los cambios numéricos**.
3. Recorre **Texto cambiado**: comprueba que cada huérfana está emparejada con la entrada correcta, usa **cambiar** si no lo está y luego **Generar con IA**, revisa los borradores y **Aceptar**.
4. En **Sin coincidencia**, elige una entrada con **cambiar** cuando el texto siga existiendo de otra forma, y quita el resto con **Eliminar todas sin coincidencia**.
5. Comprueba los borradores de IA aceptados y las traducciones trasladadas en estado necesita revisión, en **Revisión manual**, en **De huérfanas**.

Cuando la cola está vacía, todas las entradas importadas coinciden con el proyecto actual — no hay ninguna huérfana.
