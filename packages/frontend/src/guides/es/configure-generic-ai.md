# Módulo Generic AI

## Descripción general

El módulo **Generic AI** se conecta a cualquier API compatible con OpenAI: un proveedor alojado o un servidor local (por ejemplo, Ollama, LM Studio, vLLM). Su clave se almacena en la bóveda de credenciales.

**La clave de API es opcional.** Solo importa para extremos que exigen autenticación (la mayoría de los proveedores de pago en la nube). Un servidor local como Ollama o LM Studio no necesita clave.

## Añade tu clave a la bóveda de credenciales

Las credenciales de los proveedores viven en una **bóveda de credenciales** cifrada, no en la configuración en texto plano. Desbloqueas la bóveda una vez por sesión con una contraseña.

1. Abre **Configuración global** desde la barra lateral.
2. Si aún no has configurado la bóveda, créala: elige una contraseña de la bóveda (la reutilizarás en cada sesión) y desbloquéala.
3. En **Habilitar un módulo**, selecciona **Generic AI**. Cuando falta una clave necesaria, el editor de la bóveda se abre directamente en la clave correspondiente — si no, haz clic en **Administrar** junto a tu bóveda. Si no necesitas ninguna clave, ciérralo sin más.
4. Si tu extremo necesita una clave, añádela en la bóveda: elige **Avanzado**, haz clic en **Añadir clave** si no hay ningún campo abierto, pega tu clave, haz clic en **Añadir**, introduce tu **contraseña de la bóveda** y haz clic en **Guardar**.

## Ejecuta más de un extremo con instancias

Generic AI admite **instancias con nombre**, así que puedes registrar varios extremos (por ejemplo, un proveedor en la nube y un servidor local) uno junto a otro. Cuando Generic AI ya esté configurado, elígelo de nuevo en la lista **Habilitar un módulo** de Configuración global (marcado con *añadir otra*), o haz clic en **Añadir instancia** (+) en su tarjeta. En el campo **Clave** eliges qué clave usa una instancia. Si un extremo necesita otra clave que el primero, elige allí **Añadir una clave nueva**. Si no, la instancia usa tu clave **Default**.

## Elige extremo y modelo

Define la URL base y el modelo del módulo (o de cada instancia) en sus ajustes de Configuración global, y luego elige el modelo por proyecto en la pestaña **Configuración**. Las **reglas de enrutamiento** de la pestaña Enrutamiento deciden qué módulo o instancia gestiona cada idioma.

## Consigue las credenciales

Para un **servidor local** (Ollama, LM Studio, vLLM) no hace falta cuenta ni clave — solo la URL base (por ejemplo, `http://localhost:11434/v1`).

Si NARN se ejecuta en **Docker**, `localhost` es el contenedor y no tu ordenador. Usa `http://host.docker.internal:11434/v1` en su lugar y activa **Allow insecure HTTP**. Consulta [Uso de Docker](guide:usage-docker) para ver los detalles, también para Linux.

Para un **proveedor de pago**, los pasos dependen del proveedor: crea una cuenta, obtén la URL base y la clave de API, y confirma que el extremo habla el formato de finalización de chat de OpenAI antes de introducir la clave en la bóveda.
