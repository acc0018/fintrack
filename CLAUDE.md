# FinTrack

PWA personal (iPhone) para seguir gastos, ingresos e inversiones. Idioma de la app y del usuario: español. Respuestas directas y concisas.

## Stack
- React + Vite, sin librerías de UI ni de gráficos (gráficos en SVG/CSS a mano).
- `src/App.jsx`: toda la app (componentes, gestos, temas). `src/extracto.js`: lector de Trade Republic. `src/formatos.js`: lector universal de CSV de otros bancos. `src/index.css`: estilos (temas con variables CSS).
- Sin backend ni IA: todo corre en el móvil y los datos viven en localStorage (hook `useLocal`).
  Claves: gastos, inversiones, efectivoBase, reglas, vistos, borrador, etiquetas, catsExtra, catsBorradas, perfilesBanco, tema, pin, ultimaCopia.
  Si añades una clave que deba conservarse, súmala a la copia de seguridad (`CLAVES_COPIA`, `datosCopia`, `mezclar`).

## Publicar y probar
- GitHub (acc0018/fintrack, privado) → Vercel despliega solo al subir a `main` (1-2 min).
- Antes de subir: `npm run build`. Probar con Playwright en móvil (390x844), con gestos táctiles simulados por CDP con esperas de ~16 ms.
- Subir con `git push origin HEAD:main` y avisar a Alex de lo que cambió.
- NUNCA subir sus CSV de bancos (llevan IBAN y nombre).

## Modelo de datos
- Movimiento: `{id, fecha "YYYY-MM-DD", importe (positivo), tipo "gasto"|"ingreso", categoria, titulo, nota, comercio?, compensa?, inversionId?}`.
- `titulo` = nombre que viene del banco (editable). `nota` = descripción libre. Son cosas distintas.
- Ids: importados "tr-"+id de transacción; aportaciones a inversión "inv-"+id; otros bancos hash estable (`g…`/`b…`).
- Categorías: clave interna estable `n`, nombre visible editable `nombre`; hay que usar `catValida`, `nCat`, `catOf`. Las categorías base se pueden renombrar y borrar.
- Bizum recibido = ingreso con categoría Bizum y `compensa` = categoría de gasto de la que resta. No cuenta como ingreso (ni en Cartera aparte): ver `paraAnalitica`.
- Inversión: categoría Inversión (no es gasto); Cartera = efectivoBase + ingresos − gastos − aportado + valor de inversiones.
- Extractos: items `{estado: importar|inversion|duplicado|ignorar|duda, ...}`; la deduplicación usa `vistos` y movimientos manuales con misma fecha, importe y tipo.
- Trade Republic: los gastos se apuntan un día antes de la fecha del CSV (el banco los adelanta).

## Estilo y UX (iOS)
- Estética Apple: muelles críticamente amortiguados, objetivos táctiles ≥44 pt, feedback al pulsar (clase `pulsado`), hojas que se cierran arrastrando hacia abajo, deslizar entre pestañas y para volver atrás.
- Respetar "Reducir movimiento", "Aumentar contraste" y "Reducir transparencia". Cuatro temas: oscuro, claro, medianoche y arena cálida (`[data-tema="arena"]`, acento #C2410C, fuente Bricolage Grotesque); todo color debe usar variables CSS.
- No poner `will-change`/`transform` en `.page` (rompe `position: fixed` de las hojas).
- Selectores de 2 opciones (`.seg`) y la barra inferior usan una píldora deslizante por CSS.

## Privacidad
- El PIN (por defecto 0000) es solo una pantalla de privacidad en el cliente, no seguridad real. No enviar datos a ningún servidor.
