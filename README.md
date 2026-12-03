# Heavenly Novel

**Un lector de novelas ligero, oscuro y hecho para leer sin interrupciones.**

Heavenly Novel es un fork personal de [LNReader](https://github.com/lnreader/lnreader)
pensado para Android. Conserva el motor de plugins y la biblioteca de LNReader,
pero cambia la identidad de la app, la estética y la experiencia de lectura:
tema AMOLED real, traducción con precarga, biblioteca local de ePub/PDF y un
sistema de cultivo que crece con cada capítulo leído.

> El contenido no viene incluido en la app. Los plugins son scrapers que se
> ejecutan en el dispositivo para consultar fuentes públicas de terceros.

---

## Identidad

|                 |                                                                       |
| --------------- | --------------------------------------------------------------------- |
| Nombre          | Heavenly Novel                                                        |
| Paquete Android | `com.heavenly.novel`                                                  |
| Plataforma      | Android (React Native + Expo)                                         |
| Versión actual  | `2.2.0`                                                               |
| Repositorio     | [darknappy/HeavenlyNovel](https://github.com/darknappy/HeavenlyNovel) |

---

## Lo que hace diferente a esta versión

### Interfaz AMOLED

- Fondo y superficies en negro puro (`#000000`) para pantallas OLED.
- Acento dorado con detalles jade y violeta.
- Tema claro de pergamino para quienes prefieren leer de día.
- Tema AMOLED activado por defecto; se puede desactivar o cambiar de tema en
  **Ajustes → Apariencia**.

### Lectura fluida con precarga

El lector no espera a que pidas el siguiente capítulo:

- Precarga el HTML del capítulo siguiente mientras terminas el actual.
- Precarga la traducción del siguiente capítulo cuando la traducción automática
  está activa, de modo que al avanzar aparece prácticamente al instante.
- Reutiliza la caché de traducciones por capítulo y proveedor.
- Mantiene el texto original en memoria para poder alternar entre original y
  traducción sin volver a descargarlo.
- Traduce por lotes y respeta el ritmo de las APIs para evitar bloqueos.

Proveedores disponibles: Google Translate, LibreTranslate y Gemini. Se
configuran en **Ajustes → Traducción**.

### Biblioteca local: ePub y PDF

- Importa uno o varios `.epub` o `.pdf` desde el dispositivo.
- Los ePub conservan portada, autor, sinopsis y capítulos.
- Los PDF extraen su texto y lo dividen en partes legibles cuando no tienen
  capítulos propios.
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
  **Alma Naciente → Fundamento del Qi → Núcleo Dorado → Alma Inmortal →
  Gran Ascensión**.
- Logros por capítulos, novelas completadas, minutos y rachas.
- La pantalla **Mi cultivo** muestra el nivel, la barra de progreso, los logros
  y las estadísticas de lectura.

Fórmula base:

```text
XP = capítulosLeídos × 250 + minutosLeídos × 8 + novelasCompletadas × 120
Nivel = min(93, max(1, floor(XP / 1000) + 1))
```

### Todo lo bueno de LNReader

- Repositorio de plugins instalable y actualizable.
- Biblioteca con categorías, filtros, orden y búsqueda.
- Descargas para leer sin conexión.
- Historial, estadísticas y actividad diaria.
- Lector con temas, tipografías, TTS y navegación por volumen.
- Copias de seguridad locales y en la nube.

---

## Instalación

### APK

Descarga el APK más reciente desde
[Actions](https://github.com/darknappy/HeavenlyNovel/actions) o desde
[Releases](https://github.com/darknappy/HeavenlyNovel/releases). El flujo
**Build Personal APK** genera artefactos con el nombre `HeavenlyNovel-personal-*`.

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
5. Abre **Más → Mi cultivo** para ver tu progreso.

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
  services/       Traducción, ePub/PDF, descargas, backups, TTS
  theme/          Temas Material 3, incluido Heavenly AMOLED
modules/          Módulos nativos (ePub, archivos, TTS, zip...)
```

---

## Créditos y licencia

- Proyecto original: [LNReader](https://github.com/lnreader/lnreader).
- Plugins: [lnreader-plugins](https://github.com/lnreader/lnreader-plugins).
- Inspiración de la capa de lectura y del sistema de cultivo: la app de
  referencia _Heavenly Novel 2.1.1_.
- Licencia: [MIT](LICENSE).

Heavenly Novel no está afiliado a las fuentes, editoriales ni sitios de
contenido que puedas consultar mediante los plugins.
