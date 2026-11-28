const FEEDS = {
  hindu: {
    name: "The Hindu",
    url: "https://www.thehindu.com/news/national/andhra-pradesh/feeder/default.rss"
  },
  deccan: {
    name: "Deccan Chronicle",
    url: "https://www.deccanchronicle.com/rss_feed/andhra-pradesh.xml"
  }
};
const FRESH_FOR_MS = 5 * 60 * 1000;
const STALE_FOR_MS = 24 * 60 * 60 * 1000;
const CACHE_KEY_PREFIX = "latest-updates:";
const INSTAGRAM_GRAPH_VERSION = "v27.0";
const INSTAGRAM_MEDIA_LIMIT = 25;

function responseWithHeaders(body, status, headers) {
  return new Response(body, {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Accept",
      "Access-Control-Expose-Headers":
        "X-Data-Stale, X-Fetched-At, X-Feed-Source",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

function instagramResponse(body, status, headers) {
  return responseWithHeaders(JSON.stringify(body), status, {
    "Content-Type": "application/json; charset=utf-8",
    ...headers
  });
}

function normalizeInstagramPermalink(value) {
  if (typeof value !== "string") return "";

  try {
    const permalink = new URL(value);
    if (
      permalink.protocol === "https:" &&
      (permalink.hostname === "instagram.com" ||
        permalink.hostname === "www.instagram.com")
    ) {
      return permalink.href;
    }
  } catch (error) {
    return "";
  }

  return "";
}

async function fetchInstagramUpdates(env, after) {
  const accountId = env.INSTAGRAM_ACCOUNT_ID;
  const accessToken = env.INSTAGRAM_ACCESS_TOKEN;

  if (!accountId || !/^\d+$/.test(accountId) || !accessToken) {
    return instagramResponse(
      { error: "Instagram feed is not configured" },
      503,
      {}
    );
  }

  if (after && after.length > 512) {
    return instagramResponse({ error: "Invalid Instagram cursor" }, 400, {});
  }

  const isFirstPage = !after;
  const cacheKey = CACHE_KEY_PREFIX + "instagram:v2";
  let cachedFeed = null;
  if (isFirstPage) {
    try {
      cachedFeed = await env.NEWS_CACHE.get(cacheKey, { type: "json" });
    } catch (error) {
      console.error("Could not read the cached Instagram feed:", error);
    }
  }

  const fetchedAt = cachedFeed ? Number(cachedFeed.fetchedAt) : NaN;
  const cacheAge = Date.now() - fetchedAt;

  if (
    cachedFeed &&
    Array.isArray(cachedFeed.items) &&
    Number.isFinite(fetchedAt) &&
    cacheAge >= 0 &&
    cacheAge < FRESH_FOR_MS
  ) {
    return instagramResponse(
      {
        items: cachedFeed.items,
        nextCursor:
          typeof cachedFeed.nextCursor === "string" ? cachedFeed.nextCursor : null,
        fetchedAt
      },
      200,
      {
        "X-Data-Stale": "false",
        "X-Fetched-At": String(fetchedAt),
        "X-Feed-Source": "Instagram"
      }
    );
  }

  try {
    const mediaUrl = new URL(
      `https://graph.facebook.com/${INSTAGRAM_GRAPH_VERSION}/${accountId}/media`
    );
    mediaUrl.searchParams.set("fields", "id,caption,timestamp,permalink");
    mediaUrl.searchParams.set("limit", String(INSTAGRAM_MEDIA_LIMIT));
    if (after) {
      mediaUrl.searchParams.set("after", after);
    }

    const mediaResponse = await fetch(mediaUrl, {
      headers: {
        Accept: "application/json",
        Authorization: "Bearer " + accessToken
      }
    });

    if (!mediaResponse.ok) {
      throw new Error("Instagram Graph API returned HTTP " + mediaResponse.status);
    }

    const mediaData = await mediaResponse.json();
    if (!mediaData || !Array.isArray(mediaData.data)) {
      throw new Error("Instagram Graph API returned an invalid media response");
    }

    const hasNextPage =
      mediaData.paging && typeof mediaData.paging.next === "string";
    const nextCursor =
      hasNextPage &&
      mediaData.paging.cursors &&
      typeof mediaData.paging.cursors.after === "string"
        ? mediaData.paging.cursors.after
        : null;

    const items = mediaData.data
      .filter(media => media && typeof media.id === "string")
      .map(media => {
        const link = normalizeInstagramPermalink(media.permalink);
        if (!link) {
          console.warn("Skipping Instagram media without a valid permalink");
          return null;
        }

        const description =
          typeof media.caption === "string" ? media.caption.trim() : "";
        const firstLine = description
          .split(/\r?\n/)
          .find(line => line.trim()) || "Instagram update";

        return {
          title: firstLine.slice(0, 160),
          description,
          link,
          source: "Instagram",
          pubDate: typeof media.timestamp === "string" ? media.timestamp : ""
        };
      })
      .filter(Boolean);

    const refreshedAt = Date.now();
    if (isFirstPage) {
      try {
        await env.NEWS_CACHE.put(
          cacheKey,
          JSON.stringify({
            items,
            nextCursor,
            fetchedAt: refreshedAt,
            source: "Instagram"
          }),
          { expirationTtl: STALE_FOR_MS / 1000 }
        );
      } catch (error) {
        console.error("Could not save the Instagram feed to KV:", error);
      }
    }

    return instagramResponse(
      { items, nextCursor, fetchedAt: refreshedAt },
      200,
      {
        "X-Data-Stale": "false",
        "X-Fetched-At": String(refreshedAt),
        "X-Feed-Source": "Instagram"
      }
    );
  } catch (error) {
    console.error(
      "Could not refresh the Instagram feed:",
      error instanceof Error ? error.message : String(error)
    );

    if (
      cachedFeed &&
      Array.isArray(cachedFeed.items) &&
      Number.isFinite(fetchedAt) &&
      isFirstPage &&
      cacheAge >= 0 &&
      cacheAge < STALE_FOR_MS
    ) {
      return instagramResponse(
        {
          items: cachedFeed.items,
          nextCursor:
            typeof cachedFeed.nextCursor === "string" ? cachedFeed.nextCursor : null,
          fetchedAt
        },
        200,
        {
          "X-Data-Stale": "true",
          "X-Fetched-At": String(fetchedAt),
          "X-Feed-Source": cachedFeed.source || "Instagram"
        }
      );
    }

    return instagramResponse(
      { error: "Instagram feed is temporarily unavailable" },
      502,
      {}
    );
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return responseWithHeaders(null, 204, {
        "Access-Control-Max-Age": "86400"
      });
    }

    if (request.method !== "GET") {
      return responseWithHeaders(
        JSON.stringify({ error: "Method not allowed" }),
        405,
        { "Content-Type": "application/json; charset=utf-8" }
      );
    }

    const requestUrl = new URL(request.url);
    const sourceId = requestUrl.searchParams.get("source") || "hindu";
    const isInstagram = sourceId === "instagram";
    const feed = Object.prototype.hasOwnProperty.call(FEEDS, sourceId)
      ? FEEDS[sourceId]
      : null;
    if (!feed && !isInstagram) {
      return responseWithHeaders(
        JSON.stringify({ error: "Unsupported news source" }),
        400,
        { "Content-Type": "application/json; charset=utf-8" }
      );
    }

    if (!env.NEWS_CACHE) {
      return responseWithHeaders(
        JSON.stringify({ error: "The NEWS_CACHE KV binding is not configured" }),
        500,
        { "Content-Type": "application/json; charset=utf-8" }
      );
    }

    if (isInstagram) {
      return fetchInstagramUpdates(
        env,
        requestUrl.searchParams.get("after")
      );
    }

    const feedId = sourceId;
    let cachedFeed = null;
    const cacheKey = CACHE_KEY_PREFIX + feedId;
    try {
      cachedFeed = await env.NEWS_CACHE.get(cacheKey, { type: "json" });
    } catch (error) {
      console.error("Could not read the cached Andhra Pradesh feed:", error);
    }

    const fetchedAt = cachedFeed ? Number(cachedFeed.fetchedAt) : NaN;
    const cacheAge = Date.now() - fetchedAt;

    if (
      cachedFeed &&
      typeof cachedFeed.rss === "string" &&
      Number.isFinite(fetchedAt) &&
      cacheAge >= 0 &&
      cacheAge < FRESH_FOR_MS
    ) {
      return responseWithHeaders(cachedFeed.rss, 200, {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "X-Data-Stale": "false",
        "X-Fetched-At": String(fetchedAt),
        "X-Feed-Source": feed.name
      });
    }

    try {
      const feedResponse = await fetch(feed.url, {
        headers: {
          Accept: "application/rss+xml, application/xml, text/xml",
          "User-Agent": "Mozilla/5.0 (compatible; AndhraInfoUpdates/1.0)"
        }
      });

      if (!feedResponse.ok) {
        throw new Error(feed.name + " RSS returned HTTP " + feedResponse.status);
      }

      const rss = await feedResponse.text();
      if (!rss.trim()) {
        throw new Error(feed.name + " RSS feed was empty");
      }

      const refreshedAt = Date.now();
      try {
        await env.NEWS_CACHE.put(
          cacheKey,
          JSON.stringify({ rss, fetchedAt: refreshedAt, source: feed.name }),
          { expirationTtl: STALE_FOR_MS / 1000 }
        );
      } catch (error) {
        console.error("Could not save the Andhra Pradesh feed to KV:", error);
      }

      return responseWithHeaders(rss, 200, {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "X-Data-Stale": "false",
        "X-Fetched-At": String(refreshedAt),
        "X-Feed-Source": feed.name
      });
    } catch (error) {
      console.error(
        "Could not refresh the " + feed.name + " RSS feed:",
        error instanceof Error ? error.message : String(error)
      );

      if (
        cachedFeed &&
        typeof cachedFeed.rss === "string" &&
        Number.isFinite(fetchedAt) &&
        cacheAge >= 0 &&
        cacheAge < STALE_FOR_MS
      ) {
        return responseWithHeaders(cachedFeed.rss, 200, {
          "Content-Type": "application/rss+xml; charset=utf-8",
          "X-Data-Stale": "true",
          "X-Fetched-At": String(fetchedAt),
          "X-Feed-Source": cachedFeed.source || feed.name
        });
      }

      return responseWithHeaders(
        JSON.stringify({ error: "News feed is temporarily unavailable" }),
        502,
        { "Content-Type": "application/json; charset=utf-8" }
      );
    }
  }
};
