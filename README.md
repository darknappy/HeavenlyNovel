<div align="center">

# 📖 Heavenly Novel

**Un lector de novelas ligero, oscuro y hecho para leer sin interrupciones.**

Biblioteca, lector con traducción automática, lectura en voz alta en el
dispositivo, importación de documentos y estadísticas de lectura —
todo en tu móvil y sin cuentas.

[![Versión](https://img.shields.io/github/v/release/darknappy/HeavenlyNovel?label=versi%C3%B3n)](https://github.com/darknappy/HeavenlyNovel/releases)
[![Android](https://img.shields.io/badge/Android-7.0%2B-3DDC84?logo=android&logoColor=white)](https://github.com/darknappy/HeavenlyNovel/releases)
[![Licencia](https://img.shields.io/badge/licencia-MIT-blue)](LICENSE)

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/F1F3LFSBN)

</div>

> El contenido no viene incluido en la app: las fuentes se consultan en
> tiempo real desde el dispositivo mediante complementos instalables.

---

## ✨ Novedades

- **Biblioteca compacta**: «Seguir leyendo» es ahora una pastilla desplegable
  que apenas ocupa espacio; se despliega al tocarla. Sus elementos (y los de
  toda la app) se pueden desactivar en Ajustes.
- **Datos bajo control**: gestor de almacenamiento por tipo, modo ahorro
  (sin imágenes remotas) y medidor mensual con presupuesto.
- **Documentos**: importación de EPUB, PDF, TXT, DOCX, ODT, RTF, FB2, MOBI/AZW
  y HTML, con capítulos, imágenes en línea y portada automática.
- **Lector**: marcadores con nota y posición, tiempo restante estimado,
  salto a un capítulo por número, y fuente/velocidad TTS por novela.
- **Sincronización**: progreso y valoración con tu servidor Kavita (incluso
  abriéndolo en vista web a pantalla completa) y progreso entre dispositivos
  mediante servidor kosync.
- **Purga opcional**: al eliminar una novela eliges qué borrar (capítulos y
  archivos, traducciones, audiolibros incorporados) o solo quitarla de la
  biblioteca conservándolo todo en caché.

---

## 📚 Biblioteca

- Categorías con pestañas, búsqueda (con recientes), ordenación, filtros y
  modo de visualización (lista o cuadrícula ajustable).
- **Filtros inteligentes**: en curso, sin leer en 30 días, en pausa…
  además de descargados, no leídos, iniciados y completados.
- **Presets con nombre**: guarda el conjunto de filtros + orden + géneros y
  aplícalo cuando quieras.
- **Detección de duplicados**: si la misma obra está en dos fuentes, puedes
  conservar la copia más avanzada y purgar el resto.
- Continuar leyendo siempre a mano con el botón desplegable; acciones
  rápidas de importar, actualizar, aleatorio y catálogo OPDS en la misma fila.
- Puesta al día automática de capítulos nuevos (con Wi-Fi si lo configuras).

## 📖 Lector

- Tema **AMOLED** (negro puro) con acentos personalizables y tema claro.
- Precarga del siguiente capítulo y de su traducción.
- Marcadores de posición con nota (capítulo + %), tiempo restante estimado
  según tu ritmo real y salto directo a un capítulo por número.
- Marcador de capítulo, búsqueda en el texto, zoom de imágenes y
  navegación por gestos o volumen.
- Fuente, tema y velocidad/tono de voz **por novela**, recordados siempre.
- Barra de estado (batería, %, hora) que se oculta junto al resto de
  controles al tocar la página.

### Traducción automática

- Proveedores: Google Translate (sin clave), LibreTranslate, Gemini y
  Microsoft/Edge (con tu propia clave, guardada solo en tu dispositivo).
- Caché duradera por capítulo y proveedor, con precarga del siguiente.
- Glosario por novela aplicado en los proveedores compatibles y
  regeneración completa desde el menú de la novela.

### Lectura en voz alta (TTS)

- Dos motores neuronales **en el dispositivo** (sin enviar texto a ningún
  servidor) más la voz del sistema si no tienes modelo descargado.
- Modelos descargables con progreso, o importados desde carpeta propia.
- Caché de audio por párrafo para repetir capítulos al instante, control
  por auriculares, temporizador de sueño y reproducción en segundo plano
  con pantalla apagada.

### Diccionarios

- Importa diccionarios StarDict (incluidas carpetas completas con varias
  carpetas hijas) y formato dictzip (`.dict.dz`).

## 📥 Importación de documentos

| Formato    | Capítulos                           | Imágenes                         |
| ---------- | ----------------------------------- | -------------------------------- |
| EPUB       | Espina del libro                    | Tal cual, con su CSS             |
| PDF        | Outline del documento o encabezados | Ilustraciones en línea + portada |
| TXT / RTF  | Encabezados o por partes            | —                                |
| DOCX / ODT | Estilos de título                   | Imágenes del documento           |
| FB2        | Secciones                           | Portada si la hay                |
| MOBI / AZW | HTML descomprimido                  | Portada si la hay                |
| HTML       | Encabezados del documento           | —                                |

- En PDF se eliminan las cabeceras/pies repetidos (traductor, título
  corriente, números de página) y se respetan los párrafos y diálogos.
- Si faltan metadatos, se deduce título, autor y serie del nombre de
  archivo con el patrón `(Serie #3) Título - Autor.ext`.
- Los libros importados quedan en tu biblioteca local, con portada,
  capítulos y lectura sin conexión.

## 🗄️ Tu catálogo OPDS

- Conecta tu servidor OPDS (p. ej. Kavita) sin escribir la IP a mano:
  escaneo de tu red local en el puerto habitual.
- Fichas con serie, idioma, valoración, año, editorial y categorías antes
  de descargar.
- Progreso y valoración sincronizados con Kavita, y apertura de su
  interfaz en vista web a pantalla completa dentro de la app.
- Progreso entre dispositivos compatible con kosync: el mismo archivo de
  libro en el móvil y en el otro dispositivo comparte posición (hash del
  primer megabyte, como el estándar).

## 📊 Resumen de lectura

Tu actividad, solo en tu dispositivo (sin cuentas ni servidores):

- Últimos 7 días, comparativa semanal y meta diaria ajustable.
- Rachas diarias/semanales, calendario de 84 días y totales por año/mes.
- Récords y logros por tiempo, capítulos, novelas y constancia.

## 💾 Datos y almacenamiento

- **Gestor de almacenamiento**: cuánto ocupa cada cosa (capítulos
  descargados, libros locales, plugins, caché TTS, traducciones,
  audiolibros) y limpieza de cachés cuando quieras.
- **Modo ahorro**: omite imágenes remotas (portadas e ilustraciones).
- **Medidor mensual**: estimación de MB gastados por descargas,
  traducciones, actualizaciones y listados, con presupuesto y avisos.
- Copias de seguridad locales y en la nube (automáticas o manuales),
  contenido seleccionable y vista previa antes de restaurar un backup local.

---

## 🚀 Instalación

### APK (recomendado)

Descarga la última versión desde
[Releases](https://github.com/darknappy/HeavenlyNovel/releases) y elige el
APK de tu arquitectura (`arm64-v8a` en la mayoría de móviles). El universal
funciona en cualquiera pero pesa el doble.

### Desde el código

Requisitos: Node.js ≥ 22.13, pnpm 11 y Android SDK.

```bash
pnpm install
pnpm run generate:env:debug
pnpm run dev:android
```

Antes de enviar cambios:

```bash
pnpm run check
pnpm test
```

## 🧭 Primeros pasos

1. En el primer arranque: tema, idiomas de lectura, una fuente de prueba
   e importar un libro si quieres.
2. Abre **Navegar** e instala el repositorio de plugins.
3. Busca una novela y añádela a tu biblioteca.
4. Si lees en otro idioma, activa la traducción en **Ajustes → Traducción**.
5. Para tus archivos: **Biblioteca → Importar**.
6. Para escuchar: abre un capítulo y usa **TTS** (descarga el modelo con
   Wi-Fi: son cientos de MB).

---

## ☕ Apoyar el proyecto

Heavenly Novel es un proyecto personal y gratuito. Si te ayuda a leer,
puedes invitarme a un café en Ko-fi: cualquier apoyo ayuda a mantener el
desarrollo y las releases.

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/F1F3LFSBN)

---

## 🗂️ Estructura

```text
src/
  screens/      Biblioteca, lector, ajustes, resumen, catálogo…
  services/     Traducción, TTS, importación, OPDS/sync, copias…
  database/     SQLite (Drizzle), consultas y migraciones
  hooks/        Estado compartido y persistido (MMKV)
  plugins/      Motor de complementos de fuentes
  theme/        Material 3, incluido el tema AMOLED
  i18n/         Traducciones
modules/        Módulos nativos (archivos, zip, TTS, epub…)
assets/reader/  Lector WebView (HTML, CSS y JS)
```

## 🙏 Agradecimientos

- A **[LNReader](https://github.com/lnreader/lnreader)**, la base sobre la
  que se construye este lector y su ecosistema de biblioteca y plugins.
- A **[Calibre](https://calibre-ebook.com/)**, referencia para importar y
  convertir documentos de todo tipo a libros legibles.

Licencia [MIT](LICENSE) · Autor y mantenedor únicos: [darknappy](https://github.com/darknappy) ·
Heavenly Novel no está afiliado a las fuentes, editoriales ni sitios de
contenido que puedas consultar desde la app.
