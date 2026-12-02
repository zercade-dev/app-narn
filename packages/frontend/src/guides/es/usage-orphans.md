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
* **paso de IA** (azul): la IA actualiza la traducción cuando aceptas. Ocurre cuando cambió la redacción, y cuando un simple cambio de número podría salir mal, por ejemplo porque el número está escrito con letras o el número nuevo necesita otra forma de plural.
* **trasladada** (gris): la traducción pasa sin cambios.
* **conservada de la importación** (con borde): la entrada destino ya tiene su propia traducción, distinta, y esa se queda. Pasa el puntero sobre el texto para ver que viene de la importación. El botón del reloj junto al lápiz cambia la fila a la traducción de la huérfana, actualizada con los números nuevos igual que las demás filas, o enviada a la IA cuando eso podría salir mal.
* **necesita revisión** (ámbar): la IA no puede ejecutarse para este idioma (no hay ningún módulo de IA habilitado, o la entrada está marcada como que no necesita traducción), así que la traducción de la huérfana se traslada y se marca para revisión. Cuando solo la forma plural está en duda, el número nuevo ya está escrito y solo tienes que corregir las palabras de alrededor. El icono de información junto a la etiqueta indica por qué una fila necesita revisión.
* **ya actualizada en la importación** (con borde): la entrada destino ya tiene la traducción actualizada.
* **editada**: cambiaste el texto tú.

Con el lápiz de cualquier fila puedes cambiar su texto antes de aceptar, incluso una traducción conservada de la importación; `Escape` cancela la edición, y tu edición cuenta como traducción manual. El texto ajustado o trasladado conserva la etiqueta de quien lo escribió: una traducción manual sigue siendo manual, una de IA sigue siendo de IA y una revisada sigue estando revisada. El selector junto a **Traducciones** muestra cada cambio en línea o pone la traducción antigua en su propia línea encima de la nueva; este navegador recuerda tu elección. Si no hay ningún módulo de IA habilitado, una nota encima de las traducciones lo indica y enlaza a la **Configuración global**.

* **Aceptar** (`Intro`) aplica las propuestas y quita la huérfana. Las categorías, el tono y otros datos de la huérfana se copian a la entrada destino allí donde esta no tenga los suyos, y el texto antiguo queda en el historial de esa entrada, desde donde puedes restaurarlo.
* **Retraducir todo con IA** (`R`) envía en su lugar todos los idiomas a la IA.
* **Saltar** (`S`) deja la huérfana para más tarde. `J` y `K`, o las flechas, te mueven por la cola.
* **Eliminar huérfana** (`Supr`) borra la huérfana y sus traducciones para siempre, tras una confirmación.
* **Aceptar todos los cambios numéricos** acepta de una vez todo el grupo «Solo números». Su información emergente indica cuántas traducciones se ajustarán y cuántas van a la IA.
* **Eliminar todas sin coincidencia** borra el grupo «Sin coincidencia» tras una confirmación. Las huérfanas aún sin emparejar nunca se incluyen.
* Marca huérfanas para usar **Eliminar seleccionadas**, o **Actualizar** la cola. Los botones de la cabecera solo muestran iconos: pasa el puntero sobre uno para ver su nombre.
* **Opciones de IA** fija el módulo, el modelo y el esfuerzo de razonamiento de cada paso de IA que se inicie aquí. El botón del engranaje tiene dos ajustes: **Revisión IA de las traducciones ajustadas** hace que la IA revise las traducciones ajustadas cada vez que aceptas, y **El texto de la huérfana prevalece por defecto** hace que cada fila conservada de la importación empiece con la traducción de la huérfana.

La IA conserva la redacción y el tono de la traducción existente y cambia solo lo que exige el nuevo texto de origen. Se ejecuta en segundo plano y aparece en la pestaña **Actividad**. Sus resultados quedan marcados para revisión, y un resultado que reescribió mucho más de lo necesario lleva además una advertencia.

## Flujo de trabajo

1. Vuelve a importar tu CSV de origen desde la pestaña **Datos**. El resultado de la importación indica cuántas entradas quedaron huérfanas, con un breve desglose, y **Revisar huérfanas** abre esta pestaña. Mientras haya huérfanas esperando, la pestaña Huérfanas muestra cuántas son en la barra lateral.
2. Empieza por **Solo números**: revisa una o dos parejas y luego usa **Aceptar todos los cambios numéricos**.
3. Recorre **Texto cambiado**: comprueba que cada huérfana está emparejada con la entrada correcta, usa **cambiar** si no lo está y luego **Aceptar**.
4. En **Sin coincidencia**, elige una entrada con **cambiar** cuando el texto siga existiendo de otra forma, y quita el resto con **Eliminar todas sin coincidencia**.
5. Cuando termine el paso de IA, filtra la pestaña **Traducciones** por **Necesita revisión** para comprobar lo que cambió.

Cuando la cola está vacía, todas las entradas importadas coinciden con el proyecto actual — no hay ninguna huérfana.
