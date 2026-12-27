// Zero-dependency Netlify Function (v2) to fetch and parse recipe URLs
// Automatically served at /api/parse-recipe

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json; charset=utf-8"
};

const HEADER_PROFILES = [
  {
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    "Sec-Ch-Ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
    "Sec-Ch-Ua-Mobile": "?0",
    "Sec-Ch-Ua-Platform": '"macOS"',
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
    "Upgrade-Insecure-Requests": "1"
  },
  {
    "User-Agent":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: "https://www.google.com/"
  }
];

function decodeEntities(str) {
  if (!str) return "";
  return String(str)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatDuration(raw) {
  if (!raw) return "";
  if (Array.isArray(raw)) return formatDuration(raw[0]);
  if (typeof raw === "object") return formatDuration(raw["@value"] || raw.value || raw.text || "");
  const iso = String(raw).trim();
  if (!iso) return "";

  // 1. ISO-8601 durations (PT15M, PT1H30M, P0Y0M0DT0H20M0S)
  const isoMatch = iso.match(
    /^P(?:\d+Y)?(?:\d+M)?(?:\d+W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i
  );
  if (isoMatch) {
    const d = parseInt(isoMatch[1] || "0", 10);
    const h = parseInt(isoMatch[2] || "0", 10);
    const m = parseInt(isoMatch[3] || "0", 10);
    const parts = [];
    if (d > 0) parts.push(`${d}d`);
    if (h > 0) parts.push(`${h} hr`);
    if (m > 0) parts.push(`${m} min`);
    return parts.join(" ");
  }

  // 2. Clock format (e.g. "0:45" or "1:30")
  const clockMatch = iso.match(/^(\d{1,2}):(\d{2})$/);
  if (clockMatch) {
    const h = parseInt(clockMatch[1], 10);
    const m = parseInt(clockMatch[2], 10);
    const parts = [];
    if (h > 0) parts.push(`${h} hr`);
    if (m > 0) parts.push(`${m} min`);
    return parts.join(" ");
  }

  // 3. Bare number (minutes)
  if (/^\d+$/.test(iso)) {
    const mins = parseInt(iso, 10);
    return mins > 0 ? `${mins} min` : "";
  }

  // 4. Plain text — reject anything without digits (such as ":" or "-")
  const cleaned = decodeEntities(iso);
  return /\d/.test(cleaned) ? cleaned : "";
}

function extractWprmTime(html, type) {
  const getUnit = (unit) => {
    const re = new RegExp(`wprm-recipe-${type}_time-${unit}[^>]*>\\s*(\\d+)`, "i");
    const m = html.match(re);
    return m ? parseInt(m[1], 10) : 0;
  };
  const d = getUnit("days");
  const h = getUnit("hours");
  const m = getUnit("minutes");
  const parts = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h} hr`);
  if (m > 0) parts.push(`${m} min`);
  return parts.join(" ");
}

function extractTimeFromHtml(html, type) {
  // 1. WP Recipe Maker (used by The Defined Dish and many WordPress food blogs)
  const wprm = extractWprmTime(html, type);
  if (wprm) return wprm;

  // 2. HTML microdata attribute in either order
  const microAttr = new RegExp(
    `<[^>]+(?:itemprop=["']${type}Time["'][^>]*(?:content|datetime)=["']([^"']+)["']|(?:content|datetime)=["']([^"']+)["'][^>]*itemprop=["']${type}Time["'])`,
    "i"
  );
  const attrMatch = html.match(microAttr);
  if (attrMatch) {
    const formatted = formatDuration(attrMatch[1] || attrMatch[2]);
    if (formatted) return formatted;
  }

  // 3. HTML microdata inner text
  const microInner = new RegExp(`itemprop=["']${type}Time["'][^>]*>([^<]{1,40})<`, "i");
  const innerMatch = html.match(microInner);
  if (innerMatch) {
    const formatted = formatDuration(innerMatch[1]);
    if (formatted) return formatted;
  }

  // 4. Visible text scan (decode entities like &nbsp; first)
  const text = decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
  );

  const labelMap = {
    prep: ["prep\\s*time", "active\\s*time", "prep"],
    cook: ["cook\\s*time", "bake\\s*time", "cook"],
    total: ["total\\s*time", "total"]
  };
  const timePattern =
    "(\\d+(?:\\s*[-–]\\s*\\d+)?\\s*(?:hrs?|hours?|h)\\b\\.?(?:\\s*(?:,|and)?\\s*\\d+(?:\\s*[-–]\\s*\\d+)?\\s*(?:mins?|minutes?|m)\\b\\.?)?|\\d+(?:\\s*[-–]\\s*\\d+)?\\s*(?:mins?|minutes?|m)\\b\\.?)";

  for (const label of labelMap[type] || [`${type}\\s*time`]) {
    const regex = new RegExp(`\\b${label}\\s*:?\\s*${timePattern}`, "i");
    const m = text.match(regex);
    if (m) return m[1].replace(/\s+/g, " ").trim();
  }

  return "";
}

function extractImage(img) {
  if (!img) return "";
  if (typeof img === "string") return img;
  if (Array.isArray(img)) return extractImage(img[0]);
  if (typeof img === "object") return img.url || img.contentUrl || "";
  return "";
}

function extractInstructions(raw) {
  if (!raw) return [];
  if (typeof raw === "string") {
    return raw
      .split(/\r?\n+/)
      .map((s) => decodeEntities(s))
      .filter(Boolean);
  }
  const steps = [];
  const walk = (node) => {
    if (!node) return;
    if (typeof node === "string") {
      const clean = decodeEntities(node);
      if (clean) steps.push(clean);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node === "object") {
      if (node.itemListElement) {
        walk(node.itemListElement);
      } else if (node.text) {
        const clean = decodeEntities(node.text);
        if (clean) steps.push(clean);
      } else if (node.name && !node.itemListElement) {
        const clean = decodeEntities(node.name);
        if (clean) steps.push(clean);
      }
    }
  };
  walk(raw);
  return steps;
}

function findRecipeNode(data) {
  if (!data) return null;
  if (Array.isArray(data)) {
    for (const item of data) {
      const found = findRecipeNode(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof data === "object") {
    const type = data["@type"];
    const isRecipe =
      type === "Recipe" ||
      (Array.isArray(type) && type.some((t) => String(t).toLowerCase() === "recipe"));
    if (isRecipe) return data;

    if (Array.isArray(data["@graph"])) {
      const found = findRecipeNode(data["@graph"]);
      if (found) return found;
    }
  }
  return null;
}

function getMeta(html, key) {
  const regex = new RegExp(
    `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
    "i"
  );
  const m = html.match(regex);
  return m ? decodeEntities(m[1] || m[2]) : "";
}

function parseServings(raw) {
  if (!raw) return 4;
  const text = Array.isArray(raw) ? String(raw[0]) : String(raw);
  const num = text.match(/\d+/);
  return num ? Number(num[0]) : 4;
}

async function fetchWithFallback(url) {
  let lastStatus = 502;
  for (const headers of HEADER_PROFILES) {
    const res = await fetch(url, { redirect: "follow", headers });
    if (res.ok) return { ok: true, html: await res.text() };
    lastStatus = res.status;
    if (res.status !== 403 && res.status !== 429) break;
  }

  // Fallback to Scrape.do when direct AWS IP is blocked (403/429)
  const scrapeToken =
    (typeof Netlify !== "undefined" && Netlify.env?.get("SCRAPE_DO_TOKEN")) ||
    process.env.SCRAPE_DO_TOKEN;

  if (scrapeToken && (lastStatus === 403 || lastStatus === 429)) {
    const base = `https://api.scrape.do/?token=${encodeURIComponent(scrapeToken)}&url=${encodeURIComponent(url)}`;
    let proxyRes = await fetch(base);
    if (proxyRes.ok) return { ok: true, html: await proxyRes.text() };

    // Retry with residential proxy for strict bot protection
    if (proxyRes.status === 403 || proxyRes.status === 429) {
      proxyRes = await fetch(`${base}&super=true`);
      if (proxyRes.ok) return { ok: true, html: await proxyRes.text() };
    }
    lastStatus = proxyRes.status;
  }

  return { ok: false, status: lastStatus };
}

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(req.url);
  const target = reqUrl.searchParams.get("url");

  if (!target) {
    return new Response(JSON.stringify({ error: "Missing ?url= parameter" }), {
      status: 400,
      headers: CORS_HEADERS
    });
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(target);
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      throw new Error("Only http and https URLs are supported.");
    }
  } catch {
    return new Response(JSON.stringify({ error: "Invalid URL provided." }), {
      status: 400,
      headers: CORS_HEADERS
    });
  }

  try {
    const fetched = await fetchWithFallback(parsedUrl.toString());

    if (!fetched.ok) {
      return new Response(
        JSON.stringify({
          error:
            fetched.status === 403
              ? "This website blocks automated imports (HTTP 403). Copy the recipe text and use the Paste Text tab instead."
              : `Target site returned HTTP ${fetched.status}`
        }),
        { status: 502, headers: CORS_HEADERS }
      );
    }

    const html = fetched.html;
    const jsonLdMatches = [
      ...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
    ];

    let recipeNode = null;
    for (const match of jsonLdMatches) {
      try {
        const parsed = JSON.parse(match[1].trim());
        recipeNode = findRecipeNode(parsed);
        if (recipeNode) break;
      } catch {
        // Ignore malformed JSON-LD blocks on the page
      }
    }

    const titleFallback =
      getMeta(html, "og:title") ||
      decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
    const imageFallback = getMeta(html, "og:image");
    const descFallback = getMeta(html, "og:description") || getMeta(html, "description");

    if (!recipeNode) {
      return new Response(
        JSON.stringify({
          parserVersion: "v3",
          parsedFrom: "opengraph",
          title: titleFallback,
          description: descFallback,
          image: imageFallback,
          prepTime: extractTimeFromHtml(html, "prep"),
          cookTime: extractTimeFromHtml(html, "cook"),
          totalTime: extractTimeFromHtml(html, "total"),
          servings: 4,
          category: "Dinner",
          ingredients: [],
          instructions: [],
          steps: [],
          sourceUrl: parsedUrl.toString(),
          warning: "No structured Recipe schema found; extracted basic page info."
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const rawIngredients = Array.isArray(recipeNode.recipeIngredient)
      ? recipeNode.recipeIngredient
      : typeof recipeNode.recipeIngredient === "string"
      ? [recipeNode.recipeIngredient]
      : [];

    const ingredients = rawIngredients.map((i) => decodeEntities(i)).filter(Boolean);
    const instructions = extractInstructions(recipeNode.recipeInstructions);

    const rawCat = Array.isArray(recipeNode.recipeCategory)
      ? recipeNode.recipeCategory[0]
      : recipeNode.recipeCategory || "";

    return new Response(
      JSON.stringify({
        parserVersion: "v3",
        parsedFrom: "json-ld",
        title: decodeEntities(recipeNode.name) || titleFallback,
        description: decodeEntities(recipeNode.description) || descFallback,
        image: extractImage(recipeNode.image) || imageFallback,
        prepTime: formatDuration(recipeNode.prepTime) || extractTimeFromHtml(html, "prep"),
        cookTime: formatDuration(recipeNode.cookTime || recipeNode.performTime) || extractTimeFromHtml(html, "cook"),
        totalTime: formatDuration(recipeNode.totalTime) || extractTimeFromHtml(html, "total"),
        _rawTimes: {
          prep: recipeNode.prepTime || null,
          cook: recipeNode.cookTime || null,
          total: recipeNode.totalTime || null
        },
        servings: parseServings(recipeNode.recipeYield),
        category: decodeEntities(rawCat) || "Dinner",
        ingredients,
        instructions,
        steps: instructions,
        sourceUrl: parsedUrl.toString()
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: `Failed to fetch or parse URL: ${err.message}` }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const config = {
  path: "/api/parse-recipe"
};