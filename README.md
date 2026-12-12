# Mochi — Estudio de imágenes con IA

![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![Frontend](https://img.shields.io/badge/Frontend-Vanilla%20JS-F7DF1E?logo=javascript&logoColor=black)
![Deploy](https://img.shields.io/badge/Deploy-Render-46E3B7?logo=render&logoColor=white)

> ### 🚀 Demo en vivo
> **[Abrir demo](https://generadordeimagenesmochi.onrender.com)**
>
> Acceso libre, **sin contraseña**. Para proteger los créditos de la API hay un cupo diario por persona: **5 imágenes** y **10 consultas** al asistente.
>
> El plan gratuito duerme el servicio tras unos minutos de inactividad: el primer acceso puede tardar ~30 s.

![Vista Crear de Mochi](docs/crear.jpg)

| Galería | Asistente Mochi |
| --- | --- |
| ![Galería con imágenes generadas](docs/galeria.jpg) | ![Asistente Mochi convirtiendo una idea en prompt](docs/asistente.jpg) |

| Configuración y claves | Texto legible generado por el modelo |
| --- | --- |
| ![Configuración de claves con verificación](docs/configuracion.jpg) | ![Cartel de madera con el texto Mochi Studio](docs/muestra-cartel.jpg) |

<p align="center">
  <img src="docs/muestra-cartel-2.jpg" width="440" alt="Segunda variante del cartel generado con el texto Mochi Studio" />
</p>

> Todas las capturas son de la aplicación real. Las dos últimas muestran una prueba de fidelidad tipográfica: el modelo escribió «Mochi Studio» sin errores en ambas.

Aplicación web para **generar imágenes con IA** a partir de un prompt, **organizar la galería** en disco y **convertir ideas en prompts** con la ayuda de un asistente conversacional.

Mochi es una SPA (aplicación de una sola página) que actúa como **proxy seguro** entre el navegador y la API de Agnes (compatible con OpenAI): las claves nunca llegan al cliente y todas las operaciones sensibles ocurren en el servidor.

---

## Tabla de contenidos

1. [Descripción general](#descripción-general)
2. [Características principales](#características-principales)
3. [Stack tecnológico](#stack-tecnológico)
4. [Arquitectura](#arquitectura)
5. [Estructura del proyecto](#estructura-del-proyecto)
6. [Puesta en marcha](#puesta-en-marcha)
7. [Variables de entorno](#variables-de-entorno)
8. [Uso de la aplicación](#uso-de-la-aplicación)
9. [API HTTP](#api-http)
10. [Seguridad](#seguridad)
11. [Datos y persistencia](#datos-y-persistencia)
12. [Diseño](#diseño)
13. [Calidad y limitaciones](#calidad-y-limitaciones)
14. [Despliegue en Render](#despliegue-en-render)
15. [Preguntas frecuentes](#preguntas-frecuentes)
16. [Autor](#autor)

---

## Descripción general

- **Nombre interno:** `agnes-studio-ts` · versión `1.0.0`
- **Tipo:** aplicación web de un solo usuario (portafolio).
- **Objetivo:** demostrar una arquitectura full-stack limpia, tipada y segura sin depender de frameworks de frontend ni de una base de datos.
- **Almacenamiento:** archivos JSON y PNG en disco.
- **Despliegue:** local en `127.0.0.1` y público en Render, en modo demo sin contraseña y con cupos diarios; el login con cookie sigue disponible si se define `APP_PASSWORD`.

---

## Características principales

- **Generación de imágenes** con tres formatos (`1024×1024`, `1536×1024`, `1024×1536`) y hasta dos variantes por petición.
- **Galería local** con selección múltiple, lightbox, descarga en PNG/JPG/WebP y borrado con confirmación.
- **Gestión de claves de API** con etiquetas, clave predeterminada, enmascarado y límite de 20 claves (solo en modo privado).
- **Modo público con cupos** para compartir una demo sin contraseña: límite diario global y por IP, con el cupo restante visible en la interfaz.
- **Asistente Mochi** que transforma ideas en prompts listos para usar, con soporte para hasta 5 imágenes de referencia.
- **Seguridad de extremo a extremo:** autenticación opcional, cabeceras HTTP, validación de origen/host, límites de peticiones, cupos diarios y protección anti prompt-injection.
- **Persistencia robusta:** escrituras atómicas, respaldo automático de archivos corruptos y limpieza de resultados huérfanos.
- **Accesibilidad:** navegación por hash, roles ARIA, foco gestionado en diálogos y `aria-live` en estados.

---

## Stack tecnológico

| Capa | Tecnología | Notas |
| --- | --- | --- |
| Backend | Node.js + Express 4 | API REST, estáticos y proxy hacia Agnes |
| Lenguaje | TypeScript 5 (modo `strict`) | Ejecutado con `tsx` en desarrollo; compilado a `dist/` en producción |
| Frontend | HTML5 + CSS3 + JavaScript vanilla | Sin frameworks ni paso de build |
| Datos | Sistema de archivos (JSON/PNG) | Escrituras atómicas, sin base de datos |
| Despliegue | Render | `0.0.0.0`, `PORT` dinámico, `trust proxy` y login opcional con cookie |

---

## Arquitectura

```
Navegador (SPA vanilla)
        │  fetch JSON (mismo origen)
        ▼
Express + TypeScript (src/server.ts)
        ├─ Login opcional con cookie + cabeceras de seguridad
        ├─ API de claves / imágenes / galería / chat
        ├─ Persistencia atómica en data/ y outputs/
        └─ Proxy a la API de Agnes (clave solo en servidor)
                    │
                    ▼
        API de Agnes (compatible OpenAI)
```

### Flujo de una generación

1. El frontend envía `prompt`, `size`, `keyId` y `variants` a `POST /api/image`.
2. El servidor valida la entrada y resuelve la clave (`AGNES_API_KEY` o `data/config.json`).
3. Llama al modelo de imagen; si se piden dos variantes intenta `n: 2` y recurre a peticiones individuales como *fallback*.
4. Convierte `b64_json` o descarga `url` con validación de protocolo, tamaño y formato.
5. Guarda el PNG y registra los metadatos al inicio de `outputs/metadata.json` (escritura atómica).
6. Devuelve `{ items, item }` y el frontend actualiza el lienzo y la galería.

---

## Estructura del proyecto

```
GeneradordeimagenesMochi/
├── src/
│   └── server.ts          # API Express, seguridad, persistencia y proxy a Agnes
├── public/
│   ├── index.html         # SPA: vistas, asistente, lightbox y modales
│   ├── login.html         # pantalla de acceso (HTML + CSS propios)
│   ├── app.js             # lógica de la interfaz
│   └── styles.css         # tokens de diseño y estilos
├── docs/                  # capturas usadas por este README
├── data/                  # gitignored · claves de API (config.json)
├── outputs/               # gitignored · imágenes y metadata.json
├── dist/                  # gitignored · salida de tsc
├── package.json
├── tsconfig.json
├── .gitignore
└── README.md
```

> `data/`, `outputs/` y `dist/` se generan automáticamente. El repositorio nunca versiona claves ni imágenes.

---

## Puesta en marcha

### Requisitos

- **Node.js 18+** y `npm`.
- Una **clave de API de Agnes** (`sk-…`).

### Instalación

```bash
git clone https://github.com/yusgreen/GeneradordeimagenesMochi.git
cd GeneradordeimagenesMochi
npm install
npm run dev
```

Abre <http://127.0.0.1:8000>. La primera vez, añade tu clave en **Configuración**. Si tienes el archivo local `test_imagen.py` con una clave `sk-…`, se importa automáticamente en el primer arranque.

### Scripts

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Servidor con recarga automática (`tsx watch`) |
| `npm start` | Servidor sin recarga automática (`tsx`) |
| `npm run build` | Compilación con `tsc` a `dist/` |
| `node dist/server.js` | Servidor compilado (producción) |

---

## Variables de entorno

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `8000` | Puerto HTTP (Render lo inyecta) |
| `HOST` | `127.0.0.1` (local) · `0.0.0.0` (Render) | Interfaz de escucha |
| `AGNES_BASE_URL` | `https://apihub.agnes-ai.com/v1` | Endpoint compatible con OpenAI |
| `AGNES_IMAGE_MODEL` | `agnes-image-2.5-flash` | Modelo de imágenes |
| `AGNES_CHAT_MODEL` | `agnes-2.5-flash` | Modelo del asistente |
| `AGNES_API_KEY` | — | Clave de Agnes por variable de entorno: no se guarda en disco y actúa como predeterminada |
| `APP_USER` | `mochi` | Usuario de Basic Auth (el login web solo pide contraseña) |
| `APP_PASSWORD` | — | Si está definida, activa el login y Basic Auth; si se deja vacía, la app abre en **modo público** |
| `SESSION_SECRET` | aleatorio por arranque | Opcional. Firma las cookies y hashea las IP de los cupos; sin ella, el cupo por IP se reinicia en cada arranque |
| `DAILY_IMAGE_LIMIT` | `30` | Imágenes por día en total (`0` desactiva el límite) |
| `IP_IMAGE_LIMIT` | `5` | Imágenes por día y por IP (`0` desactiva el límite) |
| `DAILY_CHAT_LIMIT` | `60` | Consultas al asistente por día en total (`0` desactiva el límite) |
| `IP_CHAT_LIMIT` | `10` | Consultas al asistente por día y por IP (`0` desactiva el límite) |
| `ALLOWED_HOSTS` | — | Hosts adicionales permitidos, separados por coma |
| `RENDER_EXTERNAL_HOSTNAME` | — | Definida por Render; se acepta automáticamente |

> Crea un archivo `.env` solo para desarrollo local. En Render configura las variables en el panel; **nunca** subas secretos al repositorio.

> Sin `APP_PASSWORD`, la aplicación abre en **modo público**: no hay login y las claves no se pueden añadir ni borrar desde la interfaz; deben definirse con `AGNES_API_KEY`.

### Compatibilidad con otros proveedores

Mochi habla el protocolo **compatible con OpenAI** (`/images/generations` y `/chat/completions` con `Authorization: Bearer`). Para usar otro proveedor, cambia `AGNES_BASE_URL` y los modelos; las respuestas de imagen pueden venir como `b64_json` o `url`. Los tamaños admitidos son `1024×1024`, `1536×1024` y `1024×1536`. Usa el botón **Probar** de Configuración para comprobarlo antes de generar.

---

## Uso de la aplicación

### Crear

- **Prompt** con contador en vivo (máximo 900 caracteres).
- **Chips de estilo** que añaden o quitan fragmentos: *Encuadre amplio*, *Asset limpio*, *Luz suave*, *Sin texto*.
- **Formato:** cuadrado `1024×1024`, horizontal `1536×1024` o vertical `1024×1536`.
- **Dos variantes** opcionales (avisa del doble consumo).
- **Selector de clave** con la predeterminada marcada.
- **Resultado** con proporción correcta, barra de progreso, hasta dos slots (A/B), descarga y prompt usado.
- **Recientes:** las 8 últimas imágenes.
- Atajo **Ctrl/Cmd + Enter** para generar.

### Cupos de uso

| Recurso | Límite diario global | Límite diario por IP |
| --- | --- | --- |
| Imágenes generadas | 30 | 5 |
| Consultas al asistente | 60 | 10 |

- El cupo restante se muestra bajo el botón **Generar** y se actualiza tras cada imagen.
- Los contadores viven en `data/usage.json` (últimos 14 días). La IP se guarda **hasheada**: sirve para contar, no para identificar.
- Al agotarse, la API responde `429` con un mensaje claro; el cupo se reinicia a medianoche UTC.
- Los cuatro límites se ajustan con variables de entorno y `0` desactiva el que no interese.
- `SESSION_SECRET` es opcional: sin ella, el cupo global se mantiene pero el recuento por IP se reinicia con cada arranque del servidor.

### Galería

- Cuadrícula con prompt y fecha.
- **Selección múltiple** con estado indeterminado en *Seleccionar todo*.
- Acciones por imagen: ampliar, descargar y borrar.
- **Borrar seleccionadas** y **Borrar todo** con confirmación y miniaturas.
- **Lightbox** con navegación `←`/`→`, cierre con `Esc` o clic en el fondo.
- Descarga en **PNG, JPG o WebP** (conversión en el navegador).

### Configuración

- Añadir clave con etiqueta (máx. 40 caracteres) y valor (`sk-…`, mínimo 12).
- Lista enmascarada (`••••••••abcd`), indicador de predeterminada y reasignación automática.
- Límite de **20 claves** y control de duplicados.
- Botón **Probar** en cada clave, en dos fases: primero verifica la validez y la compatibilidad con OpenAI (gratis, no genera nada); después ofrece una **prueba real** que genera una imagen de descarte para confirmar que funciona.
- La clave completa **nunca** se envía al navegador.

### Asistente Mochi

- Convierte ideas en prompts dentro de etiquetas `<prompt>…</prompt>`, renderizadas como tarjeta con **Usar este prompt**.
- Hasta 3 propuestas con una breve explicación de las decisiones.
- **Imágenes de referencia** por botón, arrastrar/soltar o portapapeles (máximo 5, redimensionadas a 1024 px y enviadas como JPEG).
- Sugerencias rápidas y accesos a *Usar una foto*, *¿Cómo funciona la página?* y *Mejorar mi prompt*.
- Nueva conversación, `Esc` para cerrar, `Enter` para enviar y `Shift+Enter` para salto de línea.
- Historial en memoria limitado a 12 mensajes por petición.

---

## API HTTP

Las rutas de la API devuelven JSON. Los errores usan `{ "detail": "mensaje" }`.

### Sesión

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/login` | Formulario de acceso (HTML) |
| `POST` | `/login` | `password` → cookie de sesión firmada (7 días) |
| `GET` | `/logout` | Borra la sesión y vuelve al login |

> Estas rutas solo se usan cuando `APP_PASSWORD` está definida. En modo público, `/login` y `/logout` redirigen a la aplicación.

### Estado y cupos

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/meta` | `authRequired`, límites, uso de hoy y cupo restante (`remaining.images` / `remaining.chats`) |

### Claves

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/keys` | Lista enmascarada + `defaultId` |
| `POST` | `/api/keys` | Añade clave (`label`, `key`) |
| `PATCH` | `/api/keys/:id` | Renombra (`label`) |
| `POST` | `/api/keys/:id/default` | Marca como predeterminada |
| `DELETE` | `/api/keys/:id` | Elimina |
| `POST` | `/api/keys/:id/test` | Verifica validez y compatibilidad (`{ generate: true }` hace una prueba real) |

> En modo público, cualquier `POST`, `PATCH` o `DELETE` sobre `/api/keys` responde `403`: las claves se gestionan solo con variables de entorno.

### Imágenes y galería

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/image` | Genera (`prompt`, `size`, `keyId`, `variants` 1–2) |
| `GET` | `/api/items` | Lista la galería (filtra archivos ausentes) |
| `DELETE` | `/api/items/:filename` | Borra una imagen y su metadato |
| `POST` | `/api/items/delete-bulk` | Borra varias (`filenames: []`) |
| `DELETE` | `/api/items` | Vacía la galería |
| `GET` | `/outputs/:archivo` | Sirve imágenes con caché de 1 año |

### Asistente y salud

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/chat` | `messages`, `keyId`, `attachments` → `{ reply, model }` |
| `GET` | `/healthz` | Comprobación de salud (sin autenticación) |

**Códigos de estado:** `302` redirección al login (navegación sin sesión) · `400` petición inválida · `401` autenticación requerida · `403` origen no permitido o claves bloqueadas en modo público · `404` no encontrado · `409` duplicado · `413` cuerpo demasiado grande · `429` límite de peticiones, intentos de login o cupo diario agotado · `502`/`504` fallo del proveedor · `503` cola del proveedor saturada.

---

## Seguridad

Mochi está diseñado para exponerse en internet sin filtrar credenciales:

- **Autenticación opcional:** si `APP_PASSWORD` está definida, activa un login propio (`/login`) con cookie de sesión firmada (HMAC-SHA256, `HttpOnly`, `SameSite=Lax`, 7 días) y Basic Auth para clientes de API, con un máximo de 10 intentos cada 10 minutos por IP. Sin contraseña, la app abre en modo público.
- **Modo público:** sin sesión no hay mutaciones de claves (`403`) y los cupos diarios protegen los créditos de la API si el enlace se difunde.
- **Claves fuera del cliente:** el navegador solo recibe una vista enmascarada; el servidor actúa como proxy.
- **Cabeceras de seguridad:** CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, COOP/CORP y HSTS.
- **Anti DNS-rebinding:** validación de `Host` contra una lista de hosts permitidos.
- **Anti CSRF:** comprobación de `Origin` en peticiones que modifican estado.
- **Límites:** 120 peticiones/min por IP, concurrencia máxima en `/api/image` y `/api/chat` y cupos diarios globales y por IP.
- **Anti prompt-injection:** envoltura del texto en `<user_input>`, eliminación de tokens de rol falsos y detección de intentos de manipulación.
- **SSRF e imágenes:** solo `http(s)`, bloqueo de hosts privados y validación de tamaño y *magic bytes*.
- **Rutas:** `path.basename`, validación de nombre y contención dentro de `outputs/`.
- **Errores:** mensajes genéricos en 5xx y redacción de secretos en textos del proveedor.
- **Persistencia:** escrituras atómicas y respaldo `.corrupt.<timestamp>.bak` si un JSON no parsea.
- **Secretos en disco:** `data/` está en `.gitignore` y `config.json` recibe permisos `0600` cuando el sistema lo permite.

> Limitación conocida: las claves se guardan en texto plano en `data/config.json`. Para producción se recomienda cifrado de disco o un gestor de secretos.

---

## Datos y persistencia

### `data/config.json`

```json
{
  "keys": [
    {
      "id": "key_ab12cd34",
      "label": "Personal",
      "key": "sk-…",
      "createdAt": 1700000000,
      "isDefault": true
    }
  ]
}
```

### `outputs/metadata.json`

Array ordenado del más reciente al más antiguo:

```json
[
  {
    "filename": "img_xxx.png",
    "kind": "image",
    "prompt": "…",
    "created_at": 1700000000,
    "url": "/outputs/img_xxx.png",
    "size": "1024x1024",
    "key_id": "key_ab12cd34",
    "key_label": "Personal"
  }
]
```

### `data/usage.json`

Contadores de los cupos diarios. Se conservan los últimos 14 días y las IP aparecen hasheadas con HMAC-SHA256:

```json
{
  "days": {
    "2026-12-11": {
      "images": 3,
      "chats": 5,
      "ips": { "f3a9…": { "images": 1, "chats": 2 } }
    }
  }
}
```

Los tres archivos se escriben de forma **atómica** (temporal + `rename`). Si se corrompen, se conserva una copia de seguridad antes de recrearlos.

---

## Diseño

Tokens definidos en `public/styles.css` (`:root`):

| Token | Valor | Uso |
| --- | --- | --- |
| `--paper` | `#F5F2ED` | Fondo |
| `--surface` | `#FFFFFF` | Paneles |
| `--ink` | `#1B1917` | Texto principal |
| `--muted` | `#8A8177` | Texto secundario |
| `--line` | `#E7E1D8` | Bordes |
| `--accent` | `#C4552F` | Acento y botón principal |
| `--ok` / `--danger` | `#2E7D5B` / `#B93B30` | Estados |
| `--radius` | `20px` | Esquinas |
| `--font` | Inter / Segoe UI / system-ui | Tipografía |

- **Identidad:** el símbolo `#i-mochi` es un SVG original (perro esponjoso con gafas) reutilizado en la barra lateral, el resultado, la galería vacía, el chat y el favicon.
- **Accesibilidad:** navegación por hash, `aria-live`, `radiogroup`/`radio`, `alertdialog` con foco gestionado y textos alternativos por imagen.

---

## Calidad y limitaciones

- TypeScript con `strict: true`; la compilación (`tsc`) y la sintaxis del frontend se verifican en cada cambio.
- Sin dependencias de frontend ni base de datos: superficie mínima y fácil de auditar.
- **Sin tests automatizados ni linting todavía** (ver hoja de ruta).
- Diseñada para **uso de un solo usuario**; el modo público protege los créditos con cupos, no con cuentas.
- El historial del chat vive en memoria del navegador.
- En el plan gratuito de Render el disco es efímero.

### Hoja de ruta

- [ ] Tests de integración para la API (Vitest/Supertest).
- [ ] ESLint + Prettier y CI en GitHub Actions.
- [ ] Persistencia opcional en base de datos o almacenamiento de objetos.
- [ ] Cuentas de usuario y cuotas persistentes por cuenta.

---

## Despliegue en Render

1. Sube el proyecto a GitHub.
2. En Render: **New + → Web Service** y conecta el repositorio.
3. Configura:
   - **Runtime:** Node.
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `node dist/server.js`
   - **Health Check Path:** `/healthz`
4. Añade las variables de entorno:
   - `AGNES_API_KEY` (**obligatoria** en modo público: tu clave `sk-…`; así sobrevive a los redespliegues sin disco persistente).
   - `SESSION_SECRET` (**opcional**): si la defines, el cupo por IP se mantiene entre reinicios; el límite global no depende de ella.
   - `APP_PASSWORD` (**opcional**): si la defines, la demo pide contraseña; si la dejas vacía o la eliminas, abre al público.
   - `DAILY_IMAGE_LIMIT` / `IP_IMAGE_LIMIT` / `DAILY_CHAT_LIMIT` / `IP_CHAT_LIMIT` para ajustar los cupos.
   - `ALLOWED_HOSTS` si usas un dominio propio.
5. Crea el servicio y espera a **Live**. Abre la URL: en modo público entras directamente y verás el cupo restante bajo el botón **Generar**.
6. Entra en **Configuración**: `AGNES_API_KEY` aparece como *Variable de entorno* (no editable desde la app). En modo público no se pueden añadir más claves.

> **Persistencia:** en el plan gratuito el sistema de archivos es efímero. Para conservar claves e imágenes entre despliegues, usa un plan con disco persistente y móntalo en `/opt/render/project/src/data` y `/opt/render/project/src/outputs`.

Alternativa de desarrollo en Render: **Build** `npm install` · **Start** `npm start` (usa `tsx`, incluido en `devDependencies`).

---

## Preguntas frecuentes

| Síntoma | Causa probable |
| --- | --- |
| “Añade una clave de API…” | No hay claves guardadas |
| “La clave de API no es válida…” | Clave incorrecta, caducada o sin permisos |
| “El modelo tardó demasiado…” | Timeout de 180 s (imagen) o 90 s (chat) |
| “El modelo no devolvió ninguna imagen.” | Respuesta vacía del proveedor |
| La galería aparece vacía tras mover archivos | `metadata.json` apunta a archivos que ya no existen |
| La demo pide contraseña y no debería | `APP_PASSWORD` sigue definida en Render: bórrala y redespliega |
| Error por `tsx` en Render | Usa el build con `--include=dev` o el comando `node dist/server.js` |
| `{"detail":"Límite diario…"}` o `429` al generar | Cupo agotado: se reinicia a medianoche UTC o se amplía con las variables de límites |
| `{"detail":"Modo demo: las claves…"}` | En modo público las claves solo se definen con `AGNES_API_KEY` |
| El navegador muestra `{"detail":"Autenticación requerida."}` | `APP_PASSWORD` activa el login: abre `/login` o inicia sesión de nuevo |
| La galería se vacía sola | Plan Free: el disco es efímero y se borra en cada redespliegue |

---

## Autor

Desarrollado por **Angel Pereda** ([@yusgreen](https://github.com/yusgreen)).

Proyecto personal con fines de portafolio. No se incluye una licencia de código abierto; consulta al autor antes de reutilizarlo.
