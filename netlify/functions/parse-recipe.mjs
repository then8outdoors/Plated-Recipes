// Zero-dependency Netlify Function (v2) to fetch and parse recipe URLs
// Automatically served at /api/parse-recipe

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json; charset=utf-8"
};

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

function formatDuration(iso) {
  if (!iso || typeof iso !== "string") return "";
  const match = iso.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return decodeEntities(iso);
  const [, d, h, m] = match;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h} hr`);
  if (m) parts.push(`${m} min`);
  return parts.join(" ");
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
  } catch (err) {
    return new Response(JSON.stringify({ error: "Invalid URL provided." }), {
      status: 400,
      headers: CORS_HEADERS
    });
  }

  try {
    const response = await fetch(parsedUrl.toString(), {
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9"
      }
    });

    if (!response.ok) {
      return new Response(
        JSON.stringify({ error: `Target site returned HTTP ${response.status}` }),
        { status: 502, headers: CORS_HEADERS }
      );
    }

    const html = await response.text();
    const jsonLdMatches = [
      ...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
    ];

    let recipeNode = null;
    for (const match of jsonLdMatches) {
      try {
        const cleaned = match[1].trim();
        const parsed = JSON.parse(cleaned);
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
          parsedFrom: "opengraph",
          title: titleFallback,
          description: descFallback,
          image: imageFallback,
          prepTime: "",
          cookTime: "",
          totalTime: "",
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

    const result = {
      parsedFrom: "json-ld",
      title: decodeEntities(recipeNode.name) || titleFallback,
      description: decodeEntities(recipeNode.description) || descFallback,
      image: extractImage(recipeNode.image) || imageFallback,
      prepTime: formatDuration(recipeNode.prepTime),
      cookTime: formatDuration(recipeNode.cookTime),
      totalTime: formatDuration(recipeNode.totalTime),
      servings: parseServings(recipeNode.recipeYield),
      category: decodeEntities(rawCat) || "Dinner",
      ingredients,
      instructions,
      steps: instructions,
      sourceUrl: parsedUrl.toString()
    };

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: CORS_HEADERS
    });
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
