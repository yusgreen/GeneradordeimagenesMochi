# Mochi — estudio de imágenes

Aplicación web local (un solo usuario) para **generar imágenes con IA** a partir de un prompt, **gestionar la galería** de resultados en disco y **pedir ayuda a un asistente de chat** que convierte ideas en prompts listos para usar.

- **Nombre interno:** `agnes-studio-ts` · versión `1.0.0`
- **Backend:** Node.js + Express 4 + TypeScript (ejecutado con `tsx`)
- **Frontend:** HTML + CSS + JavaScript vanilla (sin frameworks, sin build)
- **Almacenamiento:** archivos JSON y PNG en disco (sin base de datos)
- **Puerto:** `8000`, escucha solo en `127.0.0.1`

---

## 1. Puesta en marcha

```bash
npm install     # dependencias
npm run dev     # servidor con recarga automática (tsx watch)
npm start       # servidor sin recarga
npm run build   # comprobación de tipos con tsc
```

Abre <http://127.0.0.1:8000>.

**Requisito:** una clave de API de Agnes (`sk-…`). Se añade desde la vista **Configuración** o se importa automáticamente si existe en `test_imagen.py`.

---

## 2. Variables de entorno

| Variable | Por defecto | Uso |
| --- | --- | --- |
| `PORT` | `8000` | Puerto HTTP |
| `AGNES_BASE_URL` | `https://apihub.agnes-ai.com/v1` | Endpoint compatible con la API de OpenAI |
| `AGNES_IMAGE_MODEL` | `agnes-image-2.5-flash` | Modelo de generación de imágenes |
| `AGNES_CHAT_MODEL` | `agnes-2.5-flash` | Modelo del asistente |
| `APP_USER` | `mochi` | Usuario de la autenticación básica |
| `APP_PASSWORD` | — | Contraseña de la autenticación básica. **Obligatoria en Render** |
| `HOST` | `127.0.0.1` (local) / `0.0.0.0` (Render) | Interfaz de escucha |
| `ALLOWED_HOSTS` | — | Hosts extra permitidos, separados por coma (dominio propio) |
| `RENDER_EXTERNAL_HOSTNAME` | — | La define Render automáticamente; se acepta como host |

---

## 3. Estructura del proyecto

```
PRUEBASAGNES/
├─ src/
│  └─ server.ts          # API Express + estáticos + lógica de claves, galería y asistente
├─ public/
│  ├─ index.html         # SPA: vistas Crear / Galería / Configuración, chat, lightbox, modales
│  ├─ app.js             # toda la lógica de la interfaz (~1.250 líneas)
│  └─ styles.css         # tokens de diseño y estilos
├─ data/
│  └─ config.json        # claves de API (creado al arrancar)
├─ outputs/
│  ├─ img_*.png          # imágenes generadas
│  └─ metadata.json      # metadatos de la galería (creado al arrancar)
├─ test_imagen.py        # script antiguo; solo se lee para importar una clave `sk-…`
├─ resultado.png
├─ package.json
└─ tsconfig.json
```

`outputs/`, `public/` y `data/` se crean solos al iniciar el servidor.

---

## 4. Vistas de la interfaz

### Crear
- **Prompt** (textarea, máximo 900 caracteres, contador en vivo).
- **Chips de estilo** que añaden o quitan fragmentos del prompt: *Encuadre amplio*, *Asset limpio*, *Luz suave*, *Sin texto*.
- **Formato** (grupo de radios): Cuadrado `1024×1024`, Horizontal `1536×1024`, Vertical `1024×1536`.
- **Generar 2 variantes** (interruptor; avisa de que consume el doble).
- **Clave de API** a usar (selector con la predeterminada marcada) y atajo a *Gestionar*.
- **Resultado**: lienzo con proporción según el formato, barra de progreso animada con tiempo transcurrido, hasta dos slots (A y B), botón *Descargar* y el prompt usado.
- **Recientes**: las 8 últimas imágenes; al pulsar se abren en el lightbox.
- Botón **“Que Mochi escriba el prompt por mí”**: abre el asistente y le pasa el texto actual (o deja el foco en el campo).
- Atajo **Ctrl/Cmd + Enter** para generar.

### Galería
- Cuadrícula de todas las imágenes con prompt y fecha.
- **Selección múltiple** (checkbox por tarjeta o *Seleccionar todo*, con estado indeterminado).
- Acciones por imagen: **ampliar** (lightbox), **descargar**, **borrar**.
- **Borrar seleccionadas** y **Borrar todo**, siempre con diálogo de confirmación y miniaturas de lo que se va a borrar.
- Lightbox con navegación por flechas `←`/`→`, cierre con `Esc` o clic en el fondo.
- Contador en la navegación lateral (`navCount`).

### Configuración
- Añadir clave con **etiqueta** (máx. 40 caracteres) y **valor** (`sk-…`, mínimo 12 caracteres).
- Lista de claves con vista enmascarada (`sk-••••••••••••abcd`), marca de **Predeterminada**, botones *Usar por defecto* y *Eliminar*.
- Límite de **20 claves**; no se admiten duplicados.
- Si se borra la predeterminada, la primera restante pasa a serlo.
- Las claves se guardan en `data/config.json` y **el navegador nunca recibe la clave completa**.

### Asistente (Mochi)
Panel flotante con identidad propia y el mismo avatar SVG que el logo.

- Convierte ideas en prompts: entrega el prompt en etiquetas `<prompt>…</prompt>`, que la interfaz renderiza como tarjeta con el botón **“Usar este prompt”**.
- Puede dar hasta 3 opciones y explica brevemente sus decisiones.
- **Imágenes de referencia**: adjuntar con el botón, arrastrar y soltar sobre el panel o pegar desde el portapapeles. Máximo **5 imágenes**; se redimensionan en el navegador a 1024 px y se envían como JPEG en base64. El asistente describe la foto y propone una imagen **nueva** inspirada en ella (no la edita ni copia caras, marcas o logos).
- Sugerencias rápidas: *gato astronauta*, *cafetería bajo la lluvia*, *retrato con luz de ventana*; y accesos a *Usar una foto*, *¿Cómo funciona la página?*, *Mejorar mi prompt*.
- Botones de **nueva conversación** y **cerrar**; `Esc` cierra el panel; `Enter` envía, `Shift+Enter` hace salto de línea.
- Historial en memoria (se pierde al recargar) y límite de **12 mensajes** enviados al modelo.

---

## 5. API HTTP

Todas las rutas devuelven JSON. Los errores usan `{ "detail": "mensaje" }`.

### Claves
| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/keys` | Lista de claves enmascaradas + `defaultId` |
| `POST` | `/api/keys` | Añade clave (`label`, `key`) |
| `PATCH` | `/api/keys/:id` | Renombra (`label`) |
| `POST` | `/api/keys/:id/default` | Marca como predeterminada |
| `DELETE` | `/api/keys/:id` | Elimina |

### Imágenes y galería
| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/image` | Genera (`prompt`, `size`, `keyId`, `variants` 1–2) y guarda en `outputs/` |
| `GET` | `/api/items` | Lista la galería; descarta entradas cuyo archivo ya no existe |
| `DELETE` | `/api/items/:filename` | Borra una imagen y su metadato |
| `POST` | `/api/items/delete-bulk` | Borra varias (`filenames: []`) |
| `DELETE` | `/api/items` | Vacía la galería (conserva `metadata.json`) |
| `GET` | `/outputs/:archivo` | Sirve las imágenes con caché de 1 año |

### Asistente
| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/chat` | `messages`, `keyId`, `attachments` (data URLs) → `{ reply, model }` |

Cualquier otra ruta bajo `/api` responde `404`. JSON mal formado responde `400`.

---

## 6. Lógica de generación (resumen)

1. Valida prompt (obligatorio, ≤ 900 caracteres) y formato permitido.
2. Resuelve la clave (`keyId` o la predeterminada).
3. Si se piden 2 variantes, intenta `n: 2`; si el modelo lo rechaza, hace dos peticiones individuales (la segunda con el sufijo *“, composición e iluminación alternativas”*).
4. Convierte la respuesta (`b64_json` o `url`) en PNG, lo guarda como `img_<timestamp36>_<uuid6>.png` y registra el metadato al principio de `metadata.json`.
5. Devuelve `{ items, item }`.
6. Tiempo máximo de espera al modelo de imagen: **180 s**.

Errores traducidos: `401/403` → clave inválida o sin permisos; `429` → límite de peticiones; `504` → tiempo de espera agotado; `502` → respuesta inválida del modelo.

El asistente usa un *system prompt* con reglas de estilo (sujeto + acción + entorno + luz + estilo + encuadre, 20–60 palabras), reintenta una vez con un recordatorio de “responde ya” y espera máximo **90 s**.

---

## 7. Datos en disco

`data/config.json`
```json
{ "keys": [ { "id": "key_ab12cd34", "label": "Personal", "key": "sk-…", "createdAt": 1700000000, "isDefault": true } ] }
```

`outputs/metadata.json` — array ordenado del más reciente al más antiguo:
```json
[ { "filename": "img_xxx.png", "kind": "image", "prompt": "…", "created_at": 1700000000,
    "url": "/outputs/img_xxx.png", "size": "1024x1024", "key_id": "key_ab12cd34", "key_label": "Personal" } ]
```

Ambos se escriben de forma atómica (archivo temporal + `rename`).

---

## 8. Diseño

Tokens en `public/styles.css` (`:root`):

| Token | Valor | Uso |
| --- | --- | --- |
| `--paper` | `#F5F2ED` | Fondo |
| `--surface` | `#FFFFFF` | Paneles |
| `--ink` | `#1B1917` | Texto principal |
| `--muted` | `#8A8177` | Texto secundario |
| `--line` | `#E7E1D8` | Bordes |
| `--accent` | `#C4552F` | Acento (botón principal) |
| `--ok` / `--danger` | `#2E7D5B` / `#B93B30` | Estados |
| `--radius` | `20px` | Esquinas |
| `--font` | Inter / Segoe UI / system-ui | Tipografía |

**Logo y favicon:** el símbolo `#i-mochi` dentro de `<svg class="sprite">` en `public/index.html` es un SVG vectorial de un perro esponjoso con gafas negras (dibujo original). Se reutiliza en la barra lateral, el panel de resultado, la galería vacía, el botón flotante del chat y los mensajes del asistente. El favicon es una versión simplificada del mismo dibujo codificada como data URI en el `<head>`.

**Accesibilidad:** navegación por hash (`#create`, `#gallery`, `#settings`), `aria-live` en estados y avisos, roles `radiogroup`/`radio` en formatos, diálogos `role="alertdialog"` con foco gestionado, textos alternativos con el prompt de cada imagen.

---

## 9. Notas y límites

- Diseñada para **uso local de un solo usuario**: no hay autenticación ni multiusuario.
- Las claves se guardan **en texto plano** en `data/config.json`; no compartas esa carpeta.
- El servidor escucha solo en `127.0.0.1` (no accesible desde la red).
- **Endurecimiento HTTP:** cabeceras de seguridad (CSP, `nosniff`, `X-Frame-Options`), validación de `Host` (anti DNS-rebinding), comprobación de `Origin` en peticiones que modifican estado (anti CSRF), límite de 120 peticiones/min por IP en `/api` y permisos `0600` en `data/config.json` cuando el sistema lo permite.
- **Anti prompt-injection:** el contenido del usuario se envuelve en `<user_input>`, se eliminan tokens de rol falsos (`<system>`, `[INST]`, `<|...|>`), se detectan intentos de manipulación para reforzar las reglas y se redactan claves en las respuestas.
- El historial del chat vive en memoria del navegador; las imágenes y claves, en disco.
- No hay tests automatizados ni linting configurado.
- Si el modelo de chat no existe, el error indica definir `AGNES_CHAT_MODEL` con el nombre correcto.

### Problemas frecuentes
| Síntoma | Causa probable |
| --- | --- |
| “Añade una clave de API…” | No hay claves guardadas |
| “La clave de API no es válida…” | Clave incorrecta, caducada o sin permisos |
| “El modelo tardó demasiado…” | Timeout de 180 s (imagen) o 90 s (chat) |
| “El modelo no devolvió ninguna imagen.” | Respuesta vacía del proveedor |
| La galería aparece vacía tras mover archivos | `metadata.json` apunta a archivos inexistentes; se limpia solo al recargar |

---

## 10. Despliegue en Render

1. Crea un **Web Service** apuntando a este repositorio.
2. Build Command: `npm install` · Start Command: `npm start` (o `npm run build && npm start`).
3. Define la variable **`APP_PASSWORD`** (y opcionalmente `APP_USER`). Sin ella, el servidor **no arranca** cuando detecta Render. Configura el **Health Check Path** en `/healthz`.
4. El servidor escucha en `0.0.0.0` y usa el `PORT` que inyecta Render; `trust proxy` se activa automáticamente.
5. Si usas un dominio propio, añádelo en `ALLOWED_HOSTS` (separado por comas).
6. **Debes añadir la clave de Agnes** en Configuración tras cada despliegue, o crear un **disco persistente** para `data/` y `outputs/`: el sistema de archivos de Render es efímero y se borra en cada redeploy. Sin disco persistente se pierden claves e imágenes.

La app queda protegida con autenticación básica; el navegador pedirá usuario y contraseña al abrirla.
