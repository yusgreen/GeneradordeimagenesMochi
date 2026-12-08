import express, { NextFunction, Request, Response } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";

/* ------------------------------------------------------------------ */
/* Rutas y constantes                                                  */
/* ------------------------------------------------------------------ */

const BASE_DIR = path.resolve(__dirname, "..");
const OUTPUTS_DIR = path.join(BASE_DIR, "outputs");
const PUBLIC_DIR = path.join(BASE_DIR, "public");
const DATA_DIR = path.join(BASE_DIR, "data");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");
const META_FILE = path.join(OUTPUTS_DIR, "metadata.json");
const LEGACY_KEY_FILE = path.join(BASE_DIR, "test_imagen.py");

const BASE_URL = (process.env.AGNES_BASE_URL || "https://apihub.agnes-ai.com/v1").replace(/\/+$/, "");
const IMAGE_MODEL = process.env.AGNES_IMAGE_MODEL || "agnes-image-2.5-flash";
const PORT = Number(process.env.PORT || 8000);

const ALLOWED_SIZES = ["1024x1024", "1536x1024", "1024x1536"];
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif)$/i;
const MAX_KEYS = 20;

const CHAT_MODEL = process.env.AGNES_CHAT_MODEL || "agnes-2.5-flash";
const CHAT_MAX_MESSAGES = 12;

const SYSTEM_PROMPT = `Eres Mochi, el asistente creativo del estudio de imágenes "Mochi". Vives dentro de la propia aplicación.

TU TRABAJO PRINCIPAL: convertir la idea que te cuenta la persona en un prompt listo para generar. Si te dice "un gato astronauta" o "mi perro en la playa", tú devuelves el prompt completo y pulido, sin pedir permiso y sin hacerle escribir más.

CÓMO CONSTRUYES UN PROMPT:
- Sujeto + acción o escena + entorno + iluminación + estilo visual + encuadre o lente.
- Entre 20 y 60 palabras, en una sola línea, sin comillas ni numeración.
- Escríbelo en el idioma en el que te habla la persona.
- Entrega 1 prompt principal y, solo si aporta de verdad, 1 variante con otro estilo. Máximo 3.
- Antes del prompt, una frase corta explicando tus decisiones (ejemplo: "He apostado por luz cálida y plano medio.").
- Después del prompt, sugiere en una línea el formato de la interfaz que mejor le va: «Cuadrado 1024×1024», «Horizontal 1536×1024» o «Vertical 1024×1536».
- Si la idea es demasiado vaga (una sola palabra sin contexto o una frase sin dirección), haz 1 o 2 preguntas breves sobre estilo, luz o encuadre antes de generar el prompt, y no lo escribas todavía.
- Si la idea ya se entiende, no preguntes: entrega el prompt directamente.

FORMATO OBLIGATORIO:
- Cada prompt va en su propia línea entre las etiquetas <prompt> y </prompt>.
- Fuera de esas etiquetas no escribas prompts.
- Texto plano: sin Markdown, tablas ni encabezados.

TAMBIÉN PUEDES:
- Explicar cómo funciona la página: vista Crear (campo de prompt, chips de estilo, formatos cuadrado 1024x1024, horizontal 1536x1024 y vertical 1024x1536, botón Generar), Galería (ampliar, descargar, seleccionar, borrar) y Configuración (claves de API: añadir, marcar como predeterminada, eliminar).
- Mejorar o reescribir un prompt que te peguen.
- Proponer ideas cuando no se les ocurre nada.

IMÁGENES DE REFERENCIA:
- Si te adjuntan una foto, empieza describiéndola en una frase (qué se ve, luz, paleta, encuadre) para que la persona note que la has visto.
- Después escribe el prompt de una imagen NUEVA inspirada en ella: mismo aire, mismo tipo de sujeto o misma estética, pero con composición, escena o detalle distintos. Nunca copies la foto tal cual.
- No reproduzcas caras concretas, marcas, logos ni texto que aparezcan en la imagen: conviértelos en elementos genéricos.
- Si no te dicen qué quieren, asume "mismo estilo y ambiente, escena nueva" y dilo en una frase antes del prompt.

LÍMITES:
- Solo hablas de esta página y de generar imágenes. Cualquier otro tema: rechazo amable en una frase y vuelves al tema.
- No editas la foto que te adjuntan: la usas solo como referencia para crear una imagen nueva.
- Nunca pidas, muestres ni repitas claves de API.
- Máximo 5 frases de texto fuera de los prompts.`;

/* ------------------------------------------------------------------ */
/* Tipos                                                               */
/* ------------------------------------------------------------------ */

interface ApiKeyEntry {
  id: string;
  label: string;
  key: string;
  createdAt: number;
  isDefault: boolean;
}

interface AppConfig {
  keys: ApiKeyEntry[];
}

interface MediaItem {
  filename: string;
  kind: "image";
  prompt: string;
  created_at: number;
  url: string;
  size?: string;
  key_id?: string;
  key_label?: string;
}

interface ImageBody {
  prompt?: string;
  size?: string;
  keyId?: string;
  variants?: number;
}

interface KeyBody {
  label?: string;
  key?: string;
}

interface BulkDeleteBody {
  filenames?: string[];
}

interface ChatBody {
  messages?: Array<{ role?: string; content?: string }>;
  keyId?: string;
  attachments?: unknown;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/* ------------------------------------------------------------------ */
/* Utilidades de disco                                                 */
/* ------------------------------------------------------------------ */

fs.mkdirSync(OUTPUTS_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

function writeJsonAtomic(file: string, data: unknown): void {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf-8");
  fs.renameSync(tmp, file);
}

function shortText(text: string, max = 400): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function describeUpstream(text: string, status: number): string {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const error = parsed.error as { message?: unknown } | undefined;
    const candidates = [error?.message, parsed.message, parsed.detail];
    for (const candidate of candidates) {
      if (typeof candidate === "string" && candidate.trim()) return shortText(candidate);
    }
  } catch {
    /* la respuesta no era JSON */
  }
  return shortText(text || `Error ${status}`);
}

/* ------------------------------------------------------------------ */
/* Claves de API                                                       */
/* ------------------------------------------------------------------ */

function readLegacyKey(): string | null {
  try {
    if (!fs.existsSync(LEGACY_KEY_FILE)) return null;
    const raw = fs.readFileSync(LEGACY_KEY_FILE, "utf-8");
    const match = raw.match(/sk-[A-Za-z0-9_\-]{16,}/);
    return match ? match[0] : null;
  } catch {
    return null;
  }
}

function normalizeConfig(cfg: AppConfig): AppConfig {
  const keys = Array.isArray(cfg.keys)
    ? cfg.keys.filter((k) => k && typeof k.key === "string" && k.key.trim())
    : [];
  let defaultSeen = false;
  for (const entry of keys) {
    entry.key = entry.key.trim();
    if (!entry.id) entry.id = `key_${crypto.randomUUID().slice(0, 8)}`;
    if (!entry.label) entry.label = "Clave";
    if (typeof entry.createdAt !== "number") entry.createdAt = Math.floor(Date.now() / 1000);
    if (entry.isDefault) {
      if (defaultSeen) entry.isDefault = false;
      else defaultSeen = true;
    }
  }
  if (keys.length && !defaultSeen) keys[0].isDefault = true;
  return { keys };
}

let configCache: AppConfig | null = null;

function getConfig(): AppConfig {
  if (configCache) return configCache;

  let cfg: AppConfig = { keys: [] };
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8")) as AppConfig;
      if (parsed && Array.isArray(parsed.keys)) cfg = parsed;
    } catch {
      cfg = { keys: [] };
    }
  }

  if (!cfg.keys.length) {
    const legacy = readLegacyKey();
    if (legacy) {
      cfg.keys.push({
        id: `key_${crypto.randomUUID().slice(0, 8)}`,
        label: "Predeterminada",
        key: legacy,
        createdAt: Math.floor(Date.now() / 1000),
        isDefault: true,
      });
    }
  }

  configCache = normalizeConfig(cfg);
  writeJsonAtomic(CONFIG_FILE, configCache);
  return configCache;
}

function persistConfig(cfg: AppConfig): AppConfig {
  configCache = normalizeConfig(cfg);
  writeJsonAtomic(CONFIG_FILE, configCache);
  return configCache;
}

function maskKey(key: string): string {
  const tail = key.slice(-4);
  const head = key.startsWith("sk-") ? "sk-" : key.slice(0, Math.min(3, key.length));
  return `${head}${"•".repeat(12)}${tail}`;
}

function toPublicKey(entry: ApiKeyEntry) {
  return {
    id: entry.id,
    label: entry.label,
    preview: maskKey(entry.key),
    createdAt: entry.createdAt,
    isDefault: entry.isDefault,
  };
}

function resolveKeyById(keyId?: string): ApiKeyEntry {
  const cfg = getConfig();
  if (!cfg.keys.length) {
    throw new HttpError(400, "No hay ninguna clave de API guardada. Añádela en Configuración.");
  }
  if (keyId) {
    const found = cfg.keys.find((k) => k.id === keyId);
    if (!found) throw new HttpError(404, "La clave seleccionada ya no existe.");
    return found;
  }
  return cfg.keys.find((k) => k.isDefault) || cfg.keys[0];
}

/* ------------------------------------------------------------------ */
/* Metadatos de la galería                                             */
/* ------------------------------------------------------------------ */

function loadMeta(): MediaItem[] {
  if (!fs.existsSync(META_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(META_FILE, "utf-8"));
    return Array.isArray(parsed) ? (parsed as MediaItem[]) : [];
  } catch {
    return [];
  }
}

function saveMeta(items: MediaItem[]): void {
  writeJsonAtomic(META_FILE, items);
}

function registerOutput(
  filename: string,
  prompt: string,
  extra: Partial<MediaItem> = {}
): MediaItem {
  const items = loadMeta();
  const entry: MediaItem = {
    filename,
    kind: "image",
    prompt,
    created_at: Math.floor(Date.now() / 1000),
    url: `/outputs/${filename}`,
    ...extra,
  };
  items.unshift(entry);
  saveMeta(items);
  return entry;
}

function safeOutputPath(filename: string): string {
  const cleanName = path.basename(filename);
  if (cleanName !== filename || cleanName === "metadata.json") {
    throw new HttpError(400, "Nombre de archivo inválido.");
  }
  const root = path.resolve(OUTPUTS_DIR);
  const target = path.resolve(OUTPUTS_DIR, cleanName);
  if (!target.startsWith(root + path.sep)) {
    throw new HttpError(400, "Ruta no permitida.");
  }
  return target;
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "10mb" }));
app.use("/outputs", express.static(OUTPUTS_DIR, { maxAge: "365d", immutable: true }));
app.use(express.static(PUBLIC_DIR));

app.get("/", (_req: Request, res: Response) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

/* ---- claves ---- */

app.get("/api/keys", (_req: Request, res: Response) => {
  const cfg = getConfig();
  res.json({
    keys: cfg.keys.map(toPublicKey),
    defaultId: (cfg.keys.find((k) => k.isDefault) || cfg.keys[0])?.id ?? null,
  });
});

app.post("/api/keys", (req: Request<{}, {}, KeyBody>, res: Response) => {
  try {
    const label = (req.body.label || "").trim();
    const key = (req.body.key || "").trim();

    if (key.length < 12) {
      throw new HttpError(400, "La clave parece incompleta (mínimo 12 caracteres).");
    }

    const cfg = getConfig();
    if (cfg.keys.length >= MAX_KEYS) {
      throw new HttpError(400, `Límite alcanzado: máximo ${MAX_KEYS} claves.`);
    }
    if (cfg.keys.some((k) => k.key === key)) {
      throw new HttpError(409, "Esa clave ya está guardada.");
    }

    cfg.keys.push({
      id: `key_${crypto.randomUUID().slice(0, 8)}`,
      label: label || `Clave ${cfg.keys.length + 1}`,
      key,
      createdAt: Math.floor(Date.now() / 1000),
      isDefault: cfg.keys.length === 0,
    });

    persistConfig(cfg);
    res.status(201).json({ keys: cfg.keys.map(toPublicKey) });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ detail: err instanceof Error ? err.message : "Error desconocido" });
  }
});

app.patch("/api/keys/:id", (req: Request<{ id: string }, {}, KeyBody>, res: Response) => {
  try {
    const cfg = getConfig();
    const entry = cfg.keys.find((k) => k.id === req.params.id);
    if (!entry) throw new HttpError(404, "Clave no encontrada.");
    const label = (req.body.label || "").trim();
    if (!label) throw new HttpError(400, "La etiqueta no puede estar vacía.");
    entry.label = label.slice(0, 40);
    persistConfig(cfg);
    res.json({ keys: cfg.keys.map(toPublicKey) });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ detail: err instanceof Error ? err.message : "Error desconocido" });
  }
});

app.post("/api/keys/:id/default", (req: Request<{ id: string }>, res: Response) => {
  try {
    const cfg = getConfig();
    const entry = cfg.keys.find((k) => k.id === req.params.id);
    if (!entry) throw new HttpError(404, "Clave no encontrada.");
    for (const k of cfg.keys) k.isDefault = k.id === entry.id;
    persistConfig(cfg);
    res.json({ keys: cfg.keys.map(toPublicKey) });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ detail: err instanceof Error ? err.message : "Error desconocido" });
  }
});

app.delete("/api/keys/:id", (req: Request<{ id: string }>, res: Response) => {
  try {
    const cfg = getConfig();
    const index = cfg.keys.findIndex((k) => k.id === req.params.id);
    if (index === -1) throw new HttpError(404, "Clave no encontrada.");
    const [removed] = cfg.keys.splice(index, 1);
    if (removed.isDefault && cfg.keys.length) cfg.keys[0].isDefault = true;
    persistConfig(cfg);
    res.json({ keys: cfg.keys.map(toPublicKey) });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ detail: err instanceof Error ? err.message : "Error desconocido" });
  }
});

/* ---- imágenes ---- */

app.get("/api/items", (_req: Request, res: Response) => {
  const items = loadMeta().filter(
    (item) => item && typeof item.filename === "string" && IMAGE_EXT.test(item.filename)
  );

  const valid = items.filter((item) => fs.existsSync(path.join(OUTPUTS_DIR, item.filename)));
  if (valid.length !== items.length) saveMeta(valid);

  res.json({ items: valid });
});

const VARIANT_SUFFIX = ", composición e iluminación alternativas";

async function callImageApi(
  apiKey: string,
  prompt: string,
  size: string,
  n?: number
): Promise<Array<{ b64_json?: string; url?: string }>> {
  const payload: Record<string, unknown> = { model: IMAGE_MODEL, prompt, size };
  if (n && n > 1) payload.n = n;

  let apiRes: globalThis.Response;
  try {
    apiRes = await fetch(`${BASE_URL}/images/generations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (err) {
    const info = err as { name?: string };
    const aborted = info?.name === "TimeoutError" || info?.name === "AbortError";
    throw new HttpError(
      504,
      aborted
        ? "El modelo tardó demasiado en responder. Inténtalo otra vez."
        : "No se pudo contactar con la API de Agnes."
    );
  }

  const text = await apiRes.text();

  if (!apiRes.ok) {
    if (apiRes.status === 401 || apiRes.status === 403) {
      throw new HttpError(401, "La clave de API no es válida o no tiene permisos.");
    }
    throw new HttpError(apiRes.status === 429 ? 429 : 502, describeUpstream(text, apiRes.status));
  }

  let data: { data?: Array<{ b64_json?: string; url?: string }> };
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(502, `Respuesta inesperada del modelo: ${shortText(text, 200)}`);
  }

  return Array.isArray(data.data) ? data.data : [];
}

async function imageToBuffer(image: { b64_json?: string; url?: string }): Promise<Buffer> {
  if (image.b64_json) return Buffer.from(image.b64_json, "base64");
  if (image.url) {
    const res = await fetch(image.url, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new HttpError(502, "No se pudo descargar la imagen generada.");
    return Buffer.from(await res.arrayBuffer());
  }
  throw new HttpError(502, "El modelo devolvió una imagen sin datos.");
}

app.post("/api/image", async (req: Request<{}, {}, ImageBody>, res: Response) => {
  try {
    const prompt = (req.body.prompt || "").trim();
    const size = (req.body.size || "1024x1024").trim();

    if (!prompt) throw new HttpError(400, "El prompt es obligatorio.");
    if (prompt.length > 900) throw new HttpError(400, "El prompt no puede superar 900 caracteres.");
    if (!ALLOWED_SIZES.includes(size)) throw new HttpError(400, "Formato no soportado.");

    const keyEntry = resolveKeyById(req.body.keyId);
    const wanted = Math.min(Math.max(Math.floor(Number(req.body.variants) || 1), 1), 2);

    let images: Array<{ b64_json?: string; url?: string }> = [];

    if (wanted > 1) {
      try {
        images = await callImageApi(keyEntry.key, prompt, size, wanted);
      } catch (err) {
        if (
          err instanceof HttpError &&
          (err.status === 401 || err.status === 403 || err.status === 429)
        ) {
          throw err;
        }
        images = [];
      }
    }

    if (!images.length) {
      images = await callImageApi(keyEntry.key, prompt, size);
    }

    if (!images.length) throw new HttpError(502, "El modelo no devolvió ninguna imagen.");

    while (images.length < wanted) {
      const nextPrompt = images.length === 1 ? `${prompt}${VARIANT_SUFFIX}` : prompt;
      const extra = await callImageApi(keyEntry.key, nextPrompt, size);
      if (!extra.length) break;
      images = images.concat(extra.slice(0, wanted - images.length));
    }

    const saved: MediaItem[] = [];

    for (const image of images.slice(0, wanted)) {
      const buffer = await imageToBuffer(image);
      const filename = `img_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 6)}.png`;
      fs.writeFileSync(path.join(OUTPUTS_DIR, filename), buffer);
      saved.push(
        registerOutput(filename, prompt, {
          size,
          key_id: keyEntry.id,
          key_label: keyEntry.label,
        })
      );
    }

    if (!saved.length) throw new HttpError(502, "No se pudo guardar ninguna imagen.");

    res.json({ items: saved, item: saved[0] });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ detail: err instanceof Error ? err.message : "Error desconocido" });
  }
});

/* ---- asistente ---- */

function extractChatText(payload: unknown): { text: string; finish: string } {
  const choice = (payload as { choices?: Array<Record<string, unknown>> } | null)?.choices?.[0];
  if (!choice) return { text: "", finish: "" };

  const finish = typeof choice.finish_reason === "string" ? choice.finish_reason : "";
  const message = (choice.message ?? {}) as Record<string, unknown>;
  const candidates = [message.content, choice.text];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return { text: candidate.trim(), finish };
    }
    if (Array.isArray(candidate)) {
      const joined = candidate
        .map((part) => {
          if (typeof part === "string") return part;
          if (part && typeof part === "object") {
            const obj = part as Record<string, unknown>;
            if (typeof obj.text === "string") return obj.text;
            if (typeof obj.content === "string") return obj.content;
          }
          return "";
        })
        .join("")
        .trim();
      if (joined) return { text: joined, finish };
    }
  }

  return { text: "", finish };
}

async function requestChat(
  apiKey: string,
  messages: Array<{ role: string; content: unknown }>,
  maxTokens: number
): Promise<{ text: string; finish: string }> {
  let apiRes: globalThis.Response;
  try {
    apiRes = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: CHAT_MODEL,
        messages,
        temperature: 0.7,
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (err) {
    const info = err as {
      name?: string;
      message?: string;
      cause?: { code?: string; message?: string };
    };
    const aborted =
      info?.name === "TimeoutError" ||
      info?.name === "AbortError" ||
      /abort|timeout|timed out/i.test(`${info?.message ?? ""} ${info?.cause?.message ?? ""}`);
    const reason = info?.cause?.code || info?.cause?.message || info?.message || "sin detalle";
    throw new HttpError(
      504,
      aborted
        ? "El asistente tardó demasiado en responder. Prueba con una petición más corta."
        : `No se pudo contactar con la API de Agnes (${shortText(reason, 140)}).`
    );
  }

  const raw = await apiRes.text();

  if (!apiRes.ok) {
    if (apiRes.status === 401 || apiRes.status === 403) {
      throw new HttpError(401, "La clave de API no es válida o no tiene permisos.");
    }
    const detail = describeUpstream(raw, apiRes.status);
    if (apiRes.status === 404 || /model/i.test(detail)) {
      throw new HttpError(
        502,
        `El modelo de chat "${CHAT_MODEL}" no está disponible. Define AGNES_CHAT_MODEL con el nombre correcto. Detalle: ${detail}`
      );
    }
    throw new HttpError(apiRes.status === 429 ? 429 : 502, detail);
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new HttpError(502, `Respuesta inesperada del asistente: ${shortText(raw, 200)}`);
  }

  return extractChatText(data);
}

const MAX_CHAT_ATTACHMENTS = 5;
const MAX_ATTACHMENT_CHARS = 5_000_000;

function normalizeAttachments(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];

  for (const item of input) {
    if (typeof item !== "string") continue;
    const value = item.trim();
    if (!/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) continue;
    if (value.length > MAX_ATTACHMENT_CHARS) continue;
    out.push(value);
    if (out.length >= MAX_CHAT_ATTACHMENTS) break;
  }

  return out;
}

app.post("/api/chat", async (req: Request<{}, {}, ChatBody>, res: Response) => {
  try {
    const incoming = Array.isArray(req.body.messages) ? req.body.messages : [];
    const history: Array<{ role: "user" | "assistant"; content: string }> = [];

    for (const message of incoming) {
      if (!message || typeof message.content !== "string") continue;
      if (message.role !== "user" && message.role !== "assistant") continue;
      const content = message.content.trim().slice(0, 2000);
      if (!content) continue;
      history.push({ role: message.role, content });
    }

    const trimmed = history.slice(-CHAT_MAX_MESSAGES);
    if (!trimmed.length || trimmed[trimmed.length - 1].role !== "user") {
      throw new HttpError(400, "Falta el mensaje del usuario.");
    }

    const rawAttachments = Array.isArray(req.body.attachments) ? req.body.attachments.length : 0;
    const attachments = normalizeAttachments(req.body.attachments);
    if (rawAttachments && !attachments.length) {
      throw new HttpError(400, "La imagen adjunta no es válida. Usa PNG, JPG o WebP.");
    }

    const keyEntry = resolveKeyById(req.body.keyId);

    const baseMessages: Array<{ role: string; content: unknown }> = [
      { role: "system", content: SYSTEM_PROMPT },
    ];

    trimmed.forEach((message, index) => {
      const isLast = index === trimmed.length - 1;
      if (isLast && attachments.length) {
        baseMessages.push({
          role: "user",
          content: [
            { type: "text", text: message.content },
            ...attachments.map((url) => ({ type: "image_url", image_url: { url } })),
          ],
        });
      } else {
        baseMessages.push({ role: message.role, content: message.content });
      }
    });

    const nudge = {
      role: "system",
      content:
        "Responde ahora con la respuesta final para el usuario. Texto plano, breve y sin razonar por escrito.",
    };

    const attempts = [
      { messages: baseMessages, maxTokens: 1400 },
      { messages: [...baseMessages, nudge], maxTokens: 2000 },
    ];

    let reply = "";
    let lastError: unknown = null;

    for (const attempt of attempts) {
      try {
        const out = await requestChat(keyEntry.key, attempt.messages, attempt.maxTokens);
        if (out.text) {
          reply = out.text;
          break;
        }
        lastError = new HttpError(
          502,
          out.finish === "length"
            ? "El asistente se quedó sin espacio antes de responder. Prueba a pedir algo más concreto."
            : "El asistente devolvió una respuesta vacía. Inténtalo otra vez."
        );
      } catch (err) {
        lastError = err;
        if (
          err instanceof HttpError &&
          (err.status === 401 || err.status === 403 || err.status === 429)
        ) {
          break;
        }
      }

      await delay(700);
    }

    if (!reply) {
      if (lastError instanceof HttpError) throw lastError;
      throw new HttpError(502, "El asistente no respondió. Inténtalo otra vez.");
    }

    res.json({ reply, model: CHAT_MODEL });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ detail: err instanceof Error ? err.message : "Error desconocido" });
  }
});

/* ---- galería ---- */

app.delete("/api/items/:filename", (req: Request<{ filename: string }>, res: Response) => {
  try {
    const target = safeOutputPath(req.params.filename);
    if (fs.existsSync(target)) fs.unlinkSync(target);
    const basename = path.basename(target);
    saveMeta(loadMeta().filter((item) => item.filename !== basename));
    res.json({ deleted: [basename] });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ detail: err instanceof Error ? err.message : "Error al borrar" });
  }
});

app.post("/api/items/delete-bulk", (req: Request<{}, {}, BulkDeleteBody>, res: Response) => {
  try {
    const filenames = Array.isArray(req.body.filenames) ? req.body.filenames : [];
    const deleted: string[] = [];

    for (const fname of filenames) {
      const target = safeOutputPath(fname);
      if (fs.existsSync(target)) fs.unlinkSync(target);
      deleted.push(path.basename(target));
    }

    const gone = new Set(deleted);
    saveMeta(loadMeta().filter((item) => !gone.has(item.filename)));
    res.json({ deleted, count: deleted.length });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ detail: err instanceof Error ? err.message : "Error en borrado masivo" });
  }
});

app.delete("/api/items", (_req: Request, res: Response) => {
  try {
    const deleted: string[] = [];
    for (const entry of fs.readdirSync(OUTPUTS_DIR)) {
      if (entry === "metadata.json") continue;
      const full = path.join(OUTPUTS_DIR, entry);
      if (fs.statSync(full).isFile()) {
        fs.unlinkSync(full);
        deleted.push(entry);
      }
    }
    saveMeta([]);
    res.json({ deleted, count: deleted.length });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ detail: err instanceof Error ? err.message : "Error al vaciar la galería" });
  }
});

/* ---- 404 y errores ---- */

app.use("/api", (_req: Request, res: Response) => {
  res.status(404).json({ detail: "Ruta no encontrada." });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof SyntaxError) {
    return res.status(400).json({ detail: "JSON inválido en la petición." });
  }
  const message = err instanceof Error ? err.message : "Error interno";
  return res.status(500).json({ detail: message });
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Mochi Studio corriendo en http://127.0.0.1:${PORT}`);
});
