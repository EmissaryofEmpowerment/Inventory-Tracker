import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

const DATA_KEY = "inventory.json";
const MAX_IMAGE_DATA_URL_LENGTH = 3_000_000;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function emptyData() { return { items: [], entries: [] }; }

async function readData() {
  const store = getStore("inventory-shared-data");
  const saved = await store.get(DATA_KEY, { type: "json" });
  if (!saved || !Array.isArray(saved.items) || !Array.isArray(saved.entries)) return emptyData();
  return saved;
}

async function writeData(data) {
  const store = getStore("inventory-shared-data");
  await store.setJSON(DATA_KEY, data);
}

function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

function secret(name) {
  const value = Netlify.env.get(name);
  if (!value) throw new Error(`Missing required Netlify environment variable: ${name}`);
  return value;
}

function createToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 8 * 60 * 60 * 1000 })).toString("base64url");
  const signature = crypto.createHmac("sha256", secret("SESSION_SECRET")).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifyToken(request) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  const expected = crypto.createHmac("sha256", secret("SESSION_SECRET")).update(payload).digest("base64url");
  if (!safeEqual(signature, expected)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Number(decoded.exp) > Date.now();
  } catch { return false; }
}

function requireAdmin(request) {
  try { return verifyToken(request); } catch { return false; }
}

function normalizeItem(item) {
  if (!item || typeof item !== "object") throw new Error("Invalid item.");
  const brand = String(item.brand || "").trim();
  const description = String(item.description || "").trim();
  const image = typeof item.image === "string" ? item.image : "";
  if (!brand || !description) throw new Error("Each item needs a brand and item name.");
  if (image.length > MAX_IMAGE_DATA_URL_LENGTH) throw new Error("An item picture is too large.");
  if (image && !/^data:image\/(png|jpeg|jpg|gif|webp);base64,/i.test(image)) throw new Error("Invalid image format.");
  return { id: String(item.id || crypto.randomUUID()), brand, description, image };
}

function normalizeEntry(entry, itemIds) {
  const itemId = String(entry?.itemId || "");
  const quantity = Number(entry?.quantity);
  const person = String(entry?.person || "").trim();
  const date = String(entry?.date || "");
  if (!itemIds.has(itemId)) throw new Error("The selected inventory item no longer exists. Refresh and try again.");
  if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 100_000_000) throw new Error("Quantity must be a valid nonnegative whole number.");
  if (!person || person.length > 120) throw new Error("Enter your name (maximum 120 characters).");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Invalid entry date.");
  return { itemId, quantity, person, date, updatedAt: new Date().toISOString() };
}

export default async (request) => {
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/?/, "").replace(/^\.netlify\/functions\/api\/?/, "");
    const method = request.method.toUpperCase();

    if (method === "GET" && path === "inventory") {
      return json({ data: await readData() });
    }

    if (method === "POST" && path === "admin/login") {
      const body = await request.json();
      const configuredPassword = secret("ADMIN_PASSWORD");
      if (!safeEqual(body.password || "", configuredPassword)) return json({ error: "Incorrect administrator password." }, 401);
      return json({ token: createToken() });
    }

    if (method === "POST" && path === "entry") {
      const body = await request.json();
      const data = await readData();
      const entry = normalizeEntry(body, new Set(data.items.map(x => String(x.id))));
      const index = data.entries.findIndex(e => e.itemId === entry.itemId && e.date === entry.date);
      if (index >= 0) data.entries[index] = entry;
      else data.entries.push(entry);
      await writeData(data);
      return json({ data });
    }

    if (method === "POST" && path === "admin/items") {
      if (!requireAdmin(request)) return json({ error: "Administrator sign-in required. Please sign in again." }, 401);
      const body = await request.json();
      const data = await readData();
      const item = normalizeItem(body);
      if (data.items.some(x => x.brand.toLocaleLowerCase() === item.brand.toLocaleLowerCase() &&
                               x.description.toLocaleLowerCase() === item.description.toLocaleLowerCase())) {
        return json({ error: "That inventory item already exists." }, 409);
      }
      data.items.push(item);
      await writeData(data);
      return json({ data });
    }

    if (method === "DELETE" && path.startsWith("admin/items/")) {
      if (!requireAdmin(request)) return json({ error: "Administrator sign-in required. Please sign in again." }, 401);
      const id = decodeURIComponent(path.slice("admin/items/".length));
      const data = await readData();
      data.items = data.items.filter(x => String(x.id) !== id);
      data.entries = data.entries.filter(x => String(x.itemId) !== id);
      await writeData(data);
      return json({ data });
    }

    if (method === "POST" && path === "admin/import") {
      if (!requireAdmin(request)) return json({ error: "Administrator sign-in required. Please sign in again." }, 401);
      const body = await request.json();
      if (!Array.isArray(body.items) || !Array.isArray(body.entries)) return json({ error: "JSON must contain items and entries arrays." }, 400);
      const items = body.items.map(normalizeItem);
      const ids = new Set(items.map(x => x.id));
      if (ids.size !== items.length) return json({ error: "Each imported item must have a unique ID." }, 400);
      const entries = body.entries.map(e => normalizeEntry(e, ids));
      await writeData({ items, entries });
      return json({ data: { items, entries } });
    }

    return json({ error: "Not found." }, 404);
  } catch (error) {
    console.error("Inventory API error:", error);
    return json({ error: error.message || "Unexpected server error." }, 500);
  }
};
