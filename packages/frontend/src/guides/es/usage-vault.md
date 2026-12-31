# Bóveda de credenciales

## Descripción general

Las claves de API de los proveedores nunca se guardan en archivos de configuración en texto plano ni en variables de entorno. Viven en la **bóveda de credenciales** — un almacén cifrado que debe desbloquearse antes de que cualquier traducción o revisión IA pueda usar una credencial. Desbloqueas una vez por sesión de navegador; las credenciales se descifran solo en memoria.

<!-- local-only -->
## Bóveda con contraseña (autoalojado)

En una instalación autoalojada, la bóveda es un archivo local cifrado. El primer desbloqueo la crea: la contraseña que elijas se convierte en la contraseña de la bóveda, y cada credencial que guardes vuelve a cifrar el archivo. La contraseña debe tener al menos 12 caracteres e incluir una letra mayúscula, una minúscula, un número y un carácter especial. La contraseña en sí nunca se almacena — sin ella, el archivo no se puede descifrar. Desbloquéala desde **Configuración global**, o desde cualquier tarjeta que muestre *Bóveda bloqueada*.
<!-- /local-only -->

## Bóveda vinculada al dispositivo (nube)

En la versión en la nube, la bóveda se guarda **cifrada en el servidor**, y descifrarla requiere dos factores:

- Tu **contraseña** — nunca se almacena en ningún sitio, ni en el servidor ni en el dispositivo.
- Una **segunda clave** — generada en tu navegador cuando configuras allí la bóveda, y que se guarda solo en ese navegador.

Cuando desbloqueas, ambos factores viajan por la conexión cifrada y se combinan en el servidor para derivar la clave de descifrado **en memoria, solo para tu sesión**. Ni los factores ni la clave derivada se escriben nunca en el almacenamiento del servidor — lo único que se guarda es la bóveda cifrada en sí. Así que los datos guardados en el servidor por sí solos no pueden revelar tus credenciales, y una contraseña filtrada tampoco basta por sí sola: desbloquearla también requiere el navegador que tiene la segunda clave.

Si NARN muestra un botón **Ir a la página de credenciales** en lugar de un aviso de contraseña, estás en la bóveda vinculada al dispositivo. En la página de la bóveda la configuras y la desbloqueas, añades, cambias y quitas claves, y cambias la contraseña de la bóveda.

## Simple y Avanzado

Hay dos vistas de tus claves. La bóveda se abre en el modo que usas en NARN. En la bóveda puedes cambiar entre **Simple** y **Avanzado** en cualquier momento.

- **Simple** muestra una clave por proveedor. Para Gemini y Groq también puedes añadir una clave gratuita que solo usa [NARN Freeway](guide:usage-freeway). Esto basta para la mayoría.
- **Avanzado** muestra todas las claves de cada proveedor, con su nombre y su tipo, y qué instancias las usan. Lo necesitas si quieres varias claves de un proveedor, por ejemplo una por cuenta.

<!-- local-only -->

GitHub Copilot y Generic AI solo aparecen en **Avanzado**.

<!-- /local-only -->

Añade, cambia o quita todas las claves que quieras. Después introduce tu **contraseña de la bóveda** y haz clic en **Guardar**. Antes de eso no se guarda nada.

## Qué clave usa una instancia

**Default** es la clave que usan todas las instancias de un proveedor, salvo que elijas otra para ellas. Se llama **Default** hasta que le pongas otro nombre. Si solo tienes una clave de un proveedor, no tienes que elegir nada.

La clave de una instancia se elige en **Configuración global**, en el campo **Clave**. Lo encuentras en el formulario que se abre al hacer clic en **Añadir instancia** y, más tarde, en los ajustes de la instancia. Si la clave aún no está en tu bóveda, elige **Añadir una clave nueva**. Para eso, la bóveda tiene que estar desbloqueada.

Si quitas una clave que usa una instancia, esa instancia no tiene clave hasta que vuelvas a añadir la suya o elijas otra. Nunca pasa a **Default** por sí sola.

Las instancias de versiones anteriores conservan la clave que tenían. Si una instancia tenía una clave propia, elige esa clave una vez en el campo **Clave**, aunque ya esté seleccionada. Desde entonces la instancia usa solo esa clave. Si no lo haces, puede usar **Default** donde su propia clave no esté guardada, por ejemplo en otro dispositivo. Si **Default** es de pago, pagas por ello.

## Nombres y tipo de clave

Puedes poner un nombre a cada clave, por ejemplo, para distinguir dos claves del mismo proveedor. También indicas el tipo: **Tier gratuita** o **De pago**. Lo eliges cuando añades una clave. Si un proveedor no tiene tier gratuita, **De pago** ya está seleccionado. Más adelante puedes cambiar el nombre y el tipo sin volver a introducir la clave. Las claves de DeepL no necesitan esa indicación: las gratuitas terminan en «:fx», y NARN se guía por eso.

[NARN Freeway](guide:usage-freeway) no toca las claves marcadas como **De pago**. OpenRouter es la excepción, porque Freeway solo usa sus modelos gratuitos, que no cuestan nada, sea cual sea la clave. La indicación **De pago** solo detiene a Freeway: si eliges el propio proveedor, se usa su clave y, si es de pago, pagas por ello.

Las claves de versiones anteriores pueden no tener el tipo indicado. Freeway también puede usarlas y, si una de ellas es de pago, pagas por ello. Así que indica el tipo de todas tus claves.

## Varios dispositivos (nube)

En la versión en la nube, cada navegador y cada dispositivo tiene su propia bóveda, con su propia contraseña. Una clave solo se guarda en el dispositivo donde la añadiste. En un dispositivo nuevo empiezas con una bóveda vacía y vuelves a añadir allí tus claves. Tus instancias y lo que elegiste para NARN Freeway son iguales en todos los dispositivos.

Por eso, la clave de una instancia puede estar en un dispositivo y no en otro. En el campo **Clave** ves entonces **Falta en este dispositivo** o **Sin añadir**. En **Avanzado**, la página de la bóveda nombra las instancias cuya propia clave falta. Haz clic en **Añadir clave** e introduce la clave allí.

Si quitas la clave propia de una instancia en un dispositivo, la instancia tampoco tiene clave en tus otros dispositivos, salvo que esté guardada allí. Ya no usa allí **Default**, aunque antes lo hiciera.

Si falta la clave de NARN Freeway, Freeway excluye al proveedor en ese dispositivo. La página de la bóveda te lo dice y muestra **Añadir clave gratuita**. En **Automático**, Freeway también excluye al proveedor si elegiste una clave para la instancia predeterminada y esa clave falta en ese dispositivo.

Si olvidaste la contraseña de un dispositivo, o su navegador perdió la segunda clave, puedes empezar de cero en ese dispositivo:

- Se eliminan todas las claves guardadas para ese dispositivo, y eliges una nueva contraseña de la bóveda.
- Tus otros dispositivos conservan sus claves y sus contraseñas.
- Tus proyectos y tus instancias se quedan.
- Las instancias de versiones anteriores que tenían una clave propia quizá usen **Default** a partir de entonces. Revisa su campo **Clave** antes de traducir. Si **Default** es de pago, pagas por ello.

El botón **Eliminar todas las claves** de la página de la bóveda es otra cosa: elimina tus claves de todos tus dispositivos.

## Bueno saberlo

- Nadie puede recuperar una contraseña de la bóveda perdida. Tienes que configurar la bóveda de nuevo y volver a añadir tus claves. En la versión en la nube, esto solo afecta al dispositivo cuya contraseña perdiste.
- Todo lo que registra la aplicación pasa por un proceso de redacción, así que los valores de las credenciales nunca aparecen en los registros.
