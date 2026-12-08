# Heavenly Novel

**Un lector de novelas ligero, oscuro y hecho para leer sin interrupciones.**

Heavenly Novel es un fork personal de [LNReader](https://github.com/lnreader/lnreader)
pensado para Android. Conserva el motor de plugins y la biblioteca de LNReader,
pero cambia la identidad de la app, la estética y la experiencia de lectura:
tema AMOLED real, traducción con precarga, biblioteca local de ePub/PDF, TTS
neuronal en el dispositivo y un sistema de cultivo que crece con cada capítulo
leído.

> El contenido no viene incluido en la app. Los plugins son scrapers que se
> ejecutan en el dispositivo para consultar fuentes públicas de terceros.

---

## Identidad

|                 |                                                                       |
| --------------- | --------------------------------------------------------------------- |
| Nombre          | Heavenly Novel                                                        |
| Paquete Android | `com.heavenly.novel`                                                  |
| Plataforma      | Android (React Native + Expo)                                         |
| Versión actual  | `2.4.7`                                                               |
| Repositorio     | [darknappy/HeavenlyNovel](https://github.com/darknappy/HeavenlyNovel) |

---

## Lo que hace diferente a esta versión

### Interfaz AMOLED

- Fondo y superficies en negro puro (`#000000`) para pantallas OLED.
- Acento dorado con detalles jade y violeta.
- Tema claro de pergamino para quienes prefieren leer de día.
- Tema AMOLED activado por defecto; se puede desactivar o cambiar de tema en
  **Ajustes → Apariencia**.
- Barra inferior solo con iconos, sin etiquetas: más espacio para leer.
- El cultivo tiene pestaña propia en la barra inferior.

### Lectura fluida con precarga

El lector no espera a que pidas el siguiente capítulo:

- Precarga el HTML del capítulo siguiente mientras terminas el actual.
- Precarga la traducción del siguiente capítulo cuando la traducción automática
  está activa, de modo que al avanzar aparece prácticamente al instante.
- Reutiliza la caché de traducciones por capítulo y proveedor.
- Mantiene el texto original en memoria para poder alternar entre original y
  traducción sin volver a descargarlo.
- Traduce por lotes y respeta el ritmo de las APIs para evitar bloqueos.
- Limpia las entidades HTML (`&quot;`, `&amp;`, `&#39;`…) que algunos
  proveedores devuelven, para que el diálogo llegue con comillas normales.
- El glosario de la novela se aplica a los capítulos nuevos y a una
  regeneración completa desde el menú de la novela
  (**Regenerar traducción**). Solo Gemini usa el glosario; Google,
  LibreTranslate y Microsoft lo ignoran.

Proveedores disponibles: Google Translate, LibreTranslate, Google Gemini y
Microsoft / Edge. Se configuran en **Ajustes → Traducción**. Google Translate
funciona sin clave mediante endpoints públicos; Gemini, LibreTranslate y
Microsoft permiten añadir credenciales propias, que se guardan solo en el
dispositivo. La app no incluye ninguna clave de API.

### Claves y privacidad

- La app no incluye claves de API ni credenciales de terceros.
- Google Translate usa endpoints públicos que no requieren clave.
- Las claves opcionales de Gemini, LibreTranslate o Microsoft las introduces tú
  y quedan en el almacenamiento local del dispositivo.
- Los motores TTS locales no envían el texto a ningún servidor.

### TTS local: Kokoro, Supertonic y Kitten

La app puede leerte los capítulos con voces neuronales que se ejecutan en el
dispositivo, sin enviar el texto a ningún servidor:

- **Kokoro 82M** (~325 MB, ExecuTorch): voces en español `ef_dora` y `em_alex`.
- **Supertonic 3** (~200 MB, ExecuTorch): voces `F1`-`F5` y `M1`-`M5`, 31
  idiomas, incluido el español.
- **KittenTTS** (~30 MB, ONNX): voces inglesas, la opción más ligera.
- Se activan en **Lector → TTS**. Cada motor muestra el tamaño del modelo, el
  estado de la descarga y un botón para bajarlo con progreso; también puedes
  importar una carpeta con los archivos que hayas descargado por tu cuenta.
- La reproducción sigue con la pantalla apagada y en segundo plano: una
  notificación multimedia mantiene el servicio en primer plano y permite
  pausar, reanudar, parar y saltar párrafos.
- Kokoro empieza en modo streaming para no esperar a que se genere el capítulo
  completo. Si el móvil sintetiza más despacio que la lectura, activa
  **Precarga del capítulo** en su tarjeta para evitar cortes.
- Supertonic siempre precarga el capítulo antes de empezar. En los motores que
  precargan, el audio se guarda como PCM en la caché de la app: al volver a
  escuchar un capítulo suena al instante. La caché se limita a ~256 MB y
  Android puede vaciarla si le falta espacio.
- Supertonic normaliza números, fechas, horas, abreviaturas y signos `¿`/`¡`
  para leer en español sin tartamudeos ni acento extranjero.
- Si otro lector toma el control del habla, la sesión local anterior se detiene.
- Sin ningún modelo descargado la app sigue funcionando con el TTS de Android.

### Biblioteca local: ePub y PDF

- Importa uno o varios `.epub` o `.pdf` desde el dispositivo.
- Los ePub conservan portada, autor, sinopsis y capítulos.
- Los PDF extraen su texto con un extractor nativo (rápido y compatible con PDF
  comprimidos) y lo dividen en partes legibles cuando no tienen capítulos
  propios; si el nativo falla, se usa el lector en JavaScript como respaldo.
- Los libros quedan en el almacenamiento privado de la app y se abren sin
  conexión.
- Puedes editar título, autor, sinopsis, portada, géneros y estado desde la
  pantalla del libro.
- Si un PDF es solo imágenes (escaneado), la app avisa de que no hay texto
  legible.

### Cultivo del lector

Todo el progreso se calcula y se guarda localmente, sin cuentas ni servidores:

- Cada capítulo leído otorga Qi de cultivo.
- El tiempo de lectura y los libros completados también suman.
- La energía acumulada se convierte en niveles y reinos:
  **Alma Naciente → Fundamento del Qi → Condensación del Núcleo → Formación del
  Alma → Núcleo Dorado → Mar de la Conciencia → Cuerpo Inmortal → Semi-Inmortal
  → Inmortal Verdadero → Gran Ascensión**.
- Más de 500 logros de cultivo por capítulos, novelas completadas, minutos,
  rachas y niveles.
- Misiones diarias de cultivación que otorgan Qi permanente al reclamarlas.
- La pantalla **Mi cultivo** muestra el nivel, la barra de progreso, los logros
  y las estadísticas de lectura.

Fórmula base:

```text
Qi = capítulosLeídos × 120 + minutosLeídos × 4 + novelasCompletadas × 600
Coste del nivel n = 1.000 + 36 × n² + 45 × n de Qi
```

La curva está pensada para quien mezcla seriales de 3.000 capítulos con novelas
de 50-200: una novela larga ronda el nivel 31, cien novelas cortas el 54, y el
nivel máximo (93) pide unos 9,78 millones de Qi, alrededor de tres años leyendo
100-200 capítulos al día y reclamando las misiones diarias.

### Todo lo bueno de LNReader

- Repositorio de plugins instalable y actualizable.
- Biblioteca con categorías, filtros, orden y búsqueda.
- Descargas para leer sin conexión.
- Historial, estadísticas y actividad diaria.
- Lector con temas, tipografías, TTS y navegación por volumen.
- Compatibilidad con fuentes que piden verificación de navegador (NOVA)
  mediante un WebView oculto.
- Copias de seguridad locales y en la nube.

---

## Instalación

### APK

Descarga el APK más reciente desde
[Releases](https://github.com/darknappy/HeavenlyNovel/releases) o desde
[Actions](https://github.com/darknappy/HeavenlyNovel/actions). El flujo
**Release Android** genera un draft con APKs por ABI
(`HeavenlyNovel-v2.4.7-arm64-v8a.apk`, etc.) y el sourcemap; el flujo
**Build Personal APK** produce artefactos `HeavenlyNovel-personal-*` para
pruebas.

### Desde el código

Requisitos:

- Node.js >= 22.13.0
- pnpm 11
- Android SDK y un dispositivo o emulador

```bash
pnpm install
pnpm run generate:env:debug
pnpm run dev:android
```

Para compilar un APK de release local:

```bash
pnpm run build:release:android
```

Antes de enviar cambios:

```bash
pnpm run check
pnpm test
```

---

## Primeros pasos

1. Abre **Fuentes** e instala el repositorio de plugins.
2. Busca una novela y añádela a la biblioteca.
3. Si lees en otro idioma, activa la traducción automática en
   **Ajustes → Traducción**.
4. Para tus propios archivos, usa **Biblioteca → Importar ePub/PDF**.
5. Para lectura en voz alta, abre **Lector → TTS** y elige Kokoro, Supertonic,
   Kitten o el TTS del sistema.
6. Abre la pestaña **Cultivo** (o **Más → Mi cultivo**) para ver tu progreso.

---

## Estructura del proyecto

```text
src/
  api/            Clientes de backup y servicios externos
  components/     Componentes reutilizables
  database/       Esquema SQLite, consultas y migraciones (Drizzle)
  hooks/          Hooks compartidos y persistidos (MMKV)
  i18n/           Traducciones
  navigators/     Navegación principal
  plugins/        Gestor y tipos de plugins
  screens/        Pantallas: biblioteca, lector, ajustes, cultivo...
  services/       Traducción, TTS local, ePub/PDF, descargas, backups
  theme/          Temas Material 3, incluido Heavenly AMOLED
modules/          Módulos nativos (ePub, TTS, archivos, zip...)
assets/reader/    Lector WebView (HTML, CSS y JS)
```

---

## Créditos y licencia

- Proyecto original: [LNReader](https://github.com/lnreader/lnreader).
- Plugins: [lnreader-plugins](https://github.com/lnreader/lnreader-plugins).
- TTS local: [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M),
  Supertonic 3 y [KittenTTS](https://github.com/KittenML/KittenTTS), sobre
  [React Native ExecuTorch](https://github.com/software-mansion/react-native-executorch)
  y ONNX Runtime.
- Inspiración de la capa de lectura y del sistema de cultivo: la app de
  referencia _Heavenly Novel 2.1.1_.
- Licencia: [MIT](LICENSE).

Heavenly Novel no está afiliado a las fuentes, editoriales ni sitios de
contenido que puedas consultar mediante los plugins.
