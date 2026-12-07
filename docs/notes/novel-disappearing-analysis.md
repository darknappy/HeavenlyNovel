# Novelas que desaparecen y dejan espacios en blanco

Estado: **pausado** para retomarlo en otra consulta. No se ha cambiado código
por esta investigación todavía.

## Síntoma reportado

Tras el parche de NOVA (v2.4.6), en algunas fuentes y en NOVA algunas novelas
"se borran" y quedan espacios en blanco en la cuadrícula, como si
desaparecieran. El usuario pidió dejar este análisis para después y centrarse
en TTS.

## Hipótesis principal: claves duplicadas en LegendList

`LegendList` avisa de que una clave repetida "causes missing items and gaps"
(`node_modules/@legendapp/list/react-native.js`, comprobación
`Detected overlapping key`). El listado de fuentes usa como clave
`pluginId:path` (base de datos) o `path` (plugin) en
`src/components/NovelList.tsx` (`novelListKeyExtractor`).

Si una página de resultados repite una novela que ya estaba cargada, al
concatenar páginas en `src/screens/BrowseSourceScreen/useBrowseSource.ts`
(`novels: [...request.novels, ...novels]`) aparecen dos entradas con la misma
clave y LegendList puede dejar celdas vacías o eliminar elementos.

### Por qué NOVA puede duplicar

- El plugin NOVA (`plugins/spanish/NOVA.ts` del repo lnreader-plugins) usa
  `searchNovels('', 1)` para `popularNovels(1)`. Esa búsqueda va por
  `admin-ajax.php` y nuestro fallback la resuelve cargando la página pública de
  búsqueda (`tryFetchNovaSearchViaWebview`).
- Para `pageNo > 1`, `popularNovels` usa la página normal de popularidad.
  Esas dos listas pueden solaparse, así que al hacer scroll se añaden novelas
  ya presentes.
- Además, el fallback de búsqueda siempre construye `/index.php/page/1/`
  (`buildNovaSearchUrl`), sin usar el número de página del cuerpo. Para
  `searchNovels` paginado el plugin usa GET, pero conviene revisarlo si se
  reutiliza el fallback.

### Por qué otras fuentes pueden duplicar

- `fetchWithChallengeFallback` en `src/plugins/pluginManager.ts` ahora
  reintenta **cualquier** fuente con 403/503 en el WebView oculto. Si el
  WebView devuelve una página distinta (home, redirect, challenge superado a
  medias), el plugin puede parsear elementos repetidos de la página 1 y
  `useSourcePages` los concatena sin deduplicar.
- Algunos plugins repiten el último elemento de una página al principio de la
  siguiente (off-by-one de paginación).

## Otras vías descartadas o pendientes

- `NovelCover` devuelve un fragmento vacío para los rellenos
  (`completeRow`) cuando `addSkeletonLoading` es falso
  (`src/components/NovelCover.tsx:136`). En `BrowseSourceScreen` ambos valores
  salen de `page.isLoading`, así que en teoría no debería quedar un relleno
  vacío; revisar si LegendList conserva una celda de relleno al cambiar el
  número de columnas o al fallar una página.
- Las portadas que fallan muestran el icono de libro
  (`NovelCoverImage`), no un hueco transparente, así que un fallo de portada
  no explica por sí solo un espacio en blanco.
- `repairInterruptedNovelSnapshot` en `src/database/db.ts` solo poda filas de
  los snapshots `__migration_Chapter`/`__migration_NovelCategory`, no borra
  novelas de la biblioteca. No se encontró ningún `DELETE FROM Novel` en
  `src/`.
- `updateNovelMetadata` pone `cover: null` si falla la descarga de la portada,
  pero eso deja el placeholder, no elimina la novela.

## Arreglo propuesto (sin implementar)

1. Deduplicar por clave al concatenar páginas en `useSourcePages` (y quizá en
   `extendNovelList`), conservando la primera aparición.
2. Hacer que el fallback de búsqueda de NOVA respete el número de página si se
   llega a usar para páginas > 1.
3. Revisar el fallback de challenge para fuentes que no son NOVA: no devolver
   HTML de una URL redirigida si no coincide con la solicitada, o al menos
   validar que la página contiene resultados.
4. Añadir una prueba de `useSourcePages`/`useBrowseSource` con páginas
   solapadas que verifique que no hay claves duplicadas.

## Archivos relevantes

- `src/components/NovelList.tsx`
- `src/components/NovelCover.tsx`
- `src/screens/BrowseSourceScreen/useBrowseSource.ts`
- `src/screens/BrowseSourceScreen/BrowseSourceScreen.tsx`
- `src/plugins/pluginManager.ts`
- `src/plugins/helpers/challengeFallback.ts`
- `src/plugins/helpers/hiddenWebview.ts`
- `src/components/HiddenWebViewHost.tsx`
- `node_modules/@legendapp/list/react-native.js` (aviso de claves solapadas)
