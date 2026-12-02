# LNReader ES — fork personal

Este repositorio es un fork personal de [LNReader](https://github.com/LNReader/lnreader)
pensado para leer novelas ligeras en español. La app base ya incluye temas,
lector, estadísticas, backup y repositorios de plugins; este fork añade lo que
faltaba para el uso diario.

## Qué añade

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

### Ajustes de lectura

- **Ancho de lectura** (`0` = pantalla completa) para líneas más cómodas.
- **Sangría de párrafo** en `em`.
- Ambos ajustes están en el panel rápido del lector y en
  **Ajustes → Lector → Pantalla**.

### Estadísticas de actividad

- Nueva pestaña **Actividad** en Estadísticas.
- Racha actual, mejor racha, tiempo de hoy y de los últimos 7 días.
- Mapa de calor de los últimos 30 días.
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

1. Crea un repositorio vacío en GitHub (puede ser privado).
2. Sube este proyecto:

   ```bash
   git remote rename origin upstream
   git remote add origin https://github.com/TU_USUARIO/TU_REPO.git
   git push -u origin master
   ```

3. En GitHub ve a **Actions → Build Personal APK → Run workflow**.
4. Cuando termine, descarga el APK desde **Artifacts**.

El APK usa el build type `preRelease`, por lo que:

- Se instala como **LNReader ES**.
- Tiene el paquete `com.rajarsheechatterjee.LNReader.preRelease`, así que puede
  convivir con la app oficial.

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
  de Android configurado para el paquete
  `com.rajarsheechatterjee.LNReader.preRelease`; no se incluye en este fork.
- **Google Translate** usa endpoints no oficiales y puede limitar peticiones
  desde algunas redes. Si ocurre, configura LibreTranslate o Gemini.
- **Estadísticas**: la actividad diaria se guarda en la base de datos local y
  todavía no se incluye en los backups.
- El proyecto no incluye Android SDK ni JDK; usa GitHub Actions para compilar.

## Desarrollo

```bash
pnpm install --frozen-lockfile
pnpm run generate:env:debug
pnpm run type-check
pnpm run lint
pnpm exec jest --runInBand
```

La app usa Expo + React Native. Los cambios de este fork están pensados para
mantenerse pequeños y fáciles de rebasar sobre el repositorio original.
