# Heavenly Novel — fork personal

Heavenly Novel es un fork personal de
[LNReader](https://github.com/LNReader/lnreader) pensado para leer novelas
ligeras en español. Conserva el motor de plugins, la biblioteca y las descargas
del proyecto original, y añade una identidad propia, una interfaz AMOLED,
importación local de ePub/PDF, traducción con precarga y un sistema de cultivo
basado en la lectura.

|                 |                                 |
| --------------- | ------------------------------- |
| Nombre          | Heavenly Novel                  |
| Paquete Android | `com.heavenly.novel`            |
| Build personal  | `com.heavenly.novel.preRelease` |
| Versión         | `2.2.0`                         |
| Repositorio     | `darknappy/HeavenlyNovel`       |

## Qué añade

### Identidad y estética

- Nombre, icono de arranque y paquete Android propios.
- Tema **Heavenly AMOLED**: negro puro, acento dorado y detalles jade/violeta.
- Tema claro **Heavenly Parchment** para leer de día.
- Tema oscuro AMOLED activado por defecto en instalaciones nuevas.
- Enlace profundo propio: `heavenlynovel://`.

### Traducción integrada

- Traduce capítulos completos desde el lector, sin salir de la app.
- Proveedores:
  - **Google Translate**: gratis y sin configuración.
  - **LibreTranslate**: URL de la instancia y clave opcional.
  - **Google Gemini**: clave de API y modelo (por defecto `gemini-2.5-flash`).
- Traducción automática al abrir cada capítulo, o manual con el botón
  **Traducir** de la barra superior.
- El texto original se muestra primero; cuando la traducción termina, el
  capítulo se sustituye conservando la posición de lectura.
- La caché de traducción es persistente (MMKV) y se puede borrar desde
  **Ajustes → Traducción**.
- **Precarga de traducción**: al terminar el capítulo actual, el siguiente se
  traduce en segundo plano y queda listo en caché. Avanzar de capítulo no
  vuelve a esperar a la API.

### Lectura local: ePub y PDF

- Importa uno o varios `.epub` o `.pdf` desde **Biblioteca → Importar**.
- Los ePub conservan portada, autor, sinopsis, CSS e imágenes.
- Los PDF extraen su texto en el dispositivo y lo dividen en partes de unos
  6000 caracteres (`Parte 1`, `Parte 2`, ...).
- Los libros se guardan en el almacenamiento privado de la app y se leen sin
  conexión.
- Título, autor, sinopsis, portada, géneros y estado se pueden editar desde la
  pantalla del libro.
- Si un PDF es solo imágenes (escaneado), se avisa de que no hay texto
  legible en lugar de crear un libro vacío.
- La extracción de PDF usa un decodificador DEFLATE propio, sin dependencias
  nativas adicionales.

### Cultivo del lector

- Pantalla **Más → Mi cultivo**.
- Todo el progreso se calcula y se guarda localmente; no hay cuentas ni
  servidores.
- Fórmula:

  ```text
  XP = capítulos leídos × 250 + minutos leídos × 8 + novelas completadas × 120
  Nivel = min(93, max(1, floor(XP / 1000) + 1))
  ```

- Reinos: Alma Naciente, Fundamento del Qi, Condensación del Núcleo,
  Formación del Alma, Núcleo Dorado, Mar de la Conciencia, Cuerpo Inmortal,
  Semi-Inmortal, Inmortal Verdadero y Gran Ascensión.
- Logros por capítulos (1/25/100), novelas completadas (1/5), 600 minutos y
  rachas de 7/30 días.

### Ajustes de lectura

- **Ancho de lectura** (`0` = pantalla completa) para líneas más cómodas.
- **Sangría de párrafo** en `em`.
- Ambos ajustes están en el panel rápido del lector y en
  **Ajustes → Lector → Pantalla**.

### Estadísticas de actividad

- Pestaña **Actividad** en Estadísticas.
- Racha actual, mejor racha, tiempo de hoy y de los últimos 7 días.
- Mapa de calor de las últimas 12 semanas.
- El tiempo se guarda por día en la tabla `ReadingSession`, en milisegundos,
  para no perder los fragmentos pequeños que se registran al tocar o hacer
  scroll.

### Fuentes listas para usar

- En la primera ejecución se añade automáticamente el repositorio oficial de
  plugins:
  `https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/v3.0.0/.dist/plugins.min.json`
- Si borras ese repositorio, no vuelve a aparecer.
- Puedes añadir tus propios repositorios en **Ajustes → Repositorios**.

## Compilar el APK con GitHub Actions

1. Crea o renombra el repositorio en GitHub a `HeavenlyNovel`.
2. Sube este proyecto:

   ```bash
   git remote set-url origin https://github.com/TU_USUARIO/HeavenlyNovel.git
   git push -u origin master
   ```

3. En GitHub ve a **Actions → Build Personal APK → Run workflow**.
4. Cuando termine, descarga el APK desde **Artifacts**. Se llamará
   `HeavenlyNovel-personal-*`.

El APK usa el build type `preRelease`, por lo que:

- Se instala como **Heavenly Novel**.
- Tiene el paquete `com.heavenly.novel.preRelease` y puede convivir con la app
  oficial de LNReader.

### Firma estable (recomendado)

Sin firma propia, cada build usa la clave de debug del runner y Android no
dejará actualizar la app sin desinstalarla. Para tener actualizaciones estables,
crea un keystore y guárdalo como secretos del repositorio:

```bash
keytool -genkeypair -v \
  -keystore personal.keystore \
  -alias personal \
  -keyalg RSA -keysize 2048 -validity 10000
```

Convierte el keystore a base64:

```bash
base64 -w 0 personal.keystore > personal.keystore.b64
```

Añade estos **Actions secrets**:

| Secreto                      | Valor                                |
| ---------------------------- | ------------------------------------ |
| `PERSONAL_KEYSTORE_BASE64`   | contenido de `personal.keystore.b64` |
| `PERSONAL_KEYSTORE_PASSWORD` | contraseña del keystore              |
| `PERSONAL_KEY_ALIAS`         | alias (por ejemplo `personal`)       |
| `PERSONAL_KEY_PASSWORD`      | contraseña de la clave               |

El workflow firma el APK con `apksigner` después de compilarlo. Si los secretos
no existen, el APK se queda con la firma de debug y el build sigue funcionando.

### Variables opcionales

Para los trackers (AniList / MyAnimeList), añade en **Settings → Secrets and
variables → Actions → Variables**:

- `ANILIST_CLIENT_ID`
- `MYANIMELIST_CLIENT_ID`

## Limitaciones conocidas

- **Google Drive**: la copia de seguridad local funciona sin configuración. La
  copia en Google Drive necesita un `google-services.json` y un cliente OAuth
  de Android configurado para el paquete `com.heavenly.novel`; no se incluye en
  este fork. Las copias existentes en la carpeta `LNReader` de Drive se siguen
  leyendo para no perderlas.
- **Google Translate** usa endpoints no oficiales y puede limitar peticiones
  desde algunas redes. Si ocurre, configura LibreTranslate o Gemini.
- **PDF**: la extracción funciona con texto incrustado. Los PDF escaneados o
  con fuentes que usan mapas personalizados pueden no producir texto legible.
- **Estadísticas**: la actividad diaria se guarda en la base de datos local y
  todavía no se incluye en los backups.
- El proyecto no incluye Android SDK ni JDK; usa GitHub Actions para compilar.

## Desarrollo

```bash
pnpm install --frozen-lockfile
pnpm run generate:env:debug
pnpm run type-check
pnpm run lint
pnpm test
```

La app usa Expo + React Native. Los cambios de este fork están pensados para
mantenerse pequeños y fáciles de rebasar sobre el repositorio original.

## Créditos

- Proyecto original: [LNReader](https://github.com/LNReader/lnreader).
- Plugins: [lnreader-plugins](https://github.com/LNReader/lnreader-plugins).
- Capa de lectura y sistema de cultivo inspirados en la app de referencia
  _Heavenly Novel 2.1.1_.
