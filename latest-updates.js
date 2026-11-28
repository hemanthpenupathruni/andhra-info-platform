// ==========================================
// ANDHRA INFO - LATEST UPDATES
// Fetch and display the latest Andhra Pradesh news
// ==========================================

const updatesContainer = document.getElementById("updates-container");
const NEWS_WORKER_URL =
  "https://andhra-info-updates.phemanthkumar30.workers.dev/";
const NEWS_FEEDS = [
  { id: "hindu", sourceName: "The Hindu" },
  { id: "deccan", sourceName: "Deccan Chronicle" }
];
const TOTAL_FEED_COUNT = NEWS_FEEDS.length + 1;
const NEWS_CACHE_KEY = "andhra-info-latest-updates-v3";
const MAX_BROWSER_CACHE_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const isHomePreview = updatesContainer?.dataset.previewOnly === "true";
const configuredItemsPerPage = Number(updatesContainer?.dataset.itemsPerPage);
const ITEMS_PER_PAGE =
  Number.isInteger(configuredItemsPerPage) && configuredItemsPerPage > 0
    ? configuredItemsPerPage
    : 12;

let allNewsItems = [];
let displayedNewsCount = 0;
let nextInstagramCursor = null;
let isLoadingMore = false;
let loadMoreButton = null;
let loadMoreError = null;

function showLoading() {
  updatesContainer.innerHTML = `
    <div class="updates-loading">
      Loading latest updates...
    </div>
  `;
}

function showError(message) {
  updatesContainer.innerHTML = `
    <div class="updates-message">
      <h3>Unable to load updates right now</h3>
      <p></p>
    </div>
  `;
  updatesContainer.querySelector(".updates-message p").textContent = message;
}

function formatDate(dateString) {
  if (!dateString) return "Recently published";

  const date = new Date(dateString);

  if (isNaN(date.getTime())) {
    return "Recently published";
  }

  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function getInstagramPermalink(value) {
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

function createNewsCard(item) {
  const card = document.createElement("article");
  card.className = "update-card";

  card.innerHTML = `
    <span class="update-category">ANDHRA PRADESH</span>
    <h2></h2>
    <p></p>
    <div class="update-meta">
      <span class="update-date"></span>
      <a class="update-link" target="_blank" rel="noopener noreferrer" hidden>
        View on Instagram
      </a>
    </div>
  `;

  card.querySelector("h2").textContent = item.title || "Latest update";
  card.querySelector("p").textContent = (item.description || "")
    .replace(/<[^>]*>/g, "")
    .slice(0, 220);
  card.querySelector(".update-date").textContent = formatDate(item.pubDate);

  if (item.source === "Instagram") {
    const permalink = getInstagramPermalink(item.link);
    if (permalink) {
      const link = card.querySelector(".update-link");
      link.href = permalink;
      link.hidden = false;
    }
  }

  return card;
}

function parseNewsFeed(xmlText) {
  const documentXml = new DOMParser().parseFromString(xmlText, "application/xml");

  if (documentXml.querySelector("parsererror")) {
    throw new Error("The news service returned invalid RSS data");
  }

  return Array.from(documentXml.querySelectorAll("item"), item => ({
    title: item.querySelector("title")?.textContent.trim() || "",
    link: item.querySelector("link")?.textContent.trim() || "",
    description: item.querySelector("description")?.textContent || "",
    pubDate: item.querySelector("pubDate")?.textContent.trim() || ""
  }));
}

function readCachedNews() {
  try {
    const saved = localStorage.getItem(NEWS_CACHE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch (error) {
    console.warn("Could not read saved news from browser storage:", error);
    return null;
  }
}

function saveCachedNews(items, savedAt) {
  try {
    localStorage.setItem(NEWS_CACHE_KEY, JSON.stringify({
      savedAt,
      items
    }));
  } catch (error) {
    console.warn("Could not save news in browser storage:", error);
  }
}

function renderNews(
  items,
  savedAt,
  hasUnavailableSources,
  instagramCursor = null
) {
  updatesContainer.innerHTML = "";
  allNewsItems = items.slice();
  displayedNewsCount = 0;
  nextInstagramCursor =
    typeof instagramCursor === "string" ? instagramCursor : null;
  isLoadingMore = false;
  loadMoreButton = null;
  loadMoreError = null;

  if (savedAt || hasUnavailableSources) {
    const notice = document.createElement("div");
    notice.className = "updates-message";
    notice.textContent = savedAt
      ? `Showing saved updates from ${new Date(savedAt).toLocaleString("en-IN")} ` +
        "because live news is temporarily unavailable."
      : "Some news sources are unavailable; showing headlines from the sources that responded.";
    updatesContainer.appendChild(notice);
  }

  if (items.some(item =>
    item.source === "Instagram" && !getInstagramPermalink(item.link)
  )) {
    const notice = document.createElement("div");
    notice.className = "updates-message";
    notice.textContent =
      "Instagram post links will appear after the Worker update is deployed.";
    updatesContainer.appendChild(notice);
  }

  renderNextNewsBatch();
}

function renderNextNewsBatch() {
  allNewsItems
    .slice(displayedNewsCount, displayedNewsCount + ITEMS_PER_PAGE)
    .forEach(item => {
      updatesContainer.appendChild(createNewsCard(item));
    });
  displayedNewsCount = Math.min(
    displayedNewsCount + ITEMS_PER_PAGE,
    allNewsItems.length
  );
  if (loadMoreButton) {
    updatesContainer.appendChild(loadMoreButton);
  }
  if (loadMoreError) {
    updatesContainer.appendChild(loadMoreError);
  }
  updateLoadMoreControls();
}

function updateLoadMoreControls() {
  if (isHomePreview) return;

  const hasMoreLoadedItems = displayedNewsCount < allNewsItems.length;
  if (!hasMoreLoadedItems && !nextInstagramCursor) {
    if (loadMoreButton) {
      loadMoreButton.hidden = true;
    }
    return;
  }

  if (!loadMoreButton) {
    loadMoreButton = document.createElement("button");
    loadMoreButton.type = "button";
    loadMoreButton.className = "updates-load-more";
    loadMoreButton.addEventListener("click", loadMoreUpdates);
    updatesContainer.appendChild(loadMoreButton);
  }

  loadMoreButton.hidden = false;
  loadMoreButton.disabled = isLoadingMore;
  loadMoreButton.textContent = isLoadingMore
    ? "Loading more updates..."
    : "Load more updates";
}

function clearLoadMoreError() {
  if (loadMoreError && loadMoreError.parentNode) {
    loadMoreError.parentNode.removeChild(loadMoreError);
  }
  loadMoreError = null;
}

function showLoadMoreError() {
  if (!loadMoreError) {
    loadMoreError = document.createElement("div");
    loadMoreError.className = "updates-message updates-load-more-error";
    loadMoreError.setAttribute("role", "alert");
    updatesContainer.appendChild(loadMoreError);
  }
  loadMoreError.textContent =
    "Could not load more Instagram posts. Please try again.";
}

async function loadMoreUpdates() {
  if (isLoadingMore) return;

  isLoadingMore = true;
  clearLoadMoreError();
  updateLoadMoreControls();

  try {
    if (displayedNewsCount >= allNewsItems.length && nextInstagramCursor) {
      const requestedCursor = nextInstagramCursor;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      let page;
      try {
        page = await fetchInstagramFeed(controller.signal, requestedCursor);
      } finally {
        clearTimeout(timeoutId);
      }

      nextInstagramCursor =
        page.nextCursor === requestedCursor ? null : page.nextCursor;
      const seenTitles = new Set(
        allNewsItems.map(item => item.title.toLowerCase())
      );
      page.items.forEach(item => {
        const normalizedTitle = item.title.toLowerCase();
        if (normalizedTitle && !seenTitles.has(normalizedTitle)) {
          seenTitles.add(normalizedTitle);
          allNewsItems.push(item);
        }
      });
    }

    renderNextNewsBatch();
  } catch (error) {
    console.error("Could not load more Instagram updates:", error);
    showLoadMoreError();
  } finally {
    isLoadingMore = false;
    updateLoadMoreControls();
  }
}

async function fetchNewsFeed(feed, signal) {
  const url = new URL(NEWS_WORKER_URL);
  url.searchParams.set("source", feed.id);

  const response = await fetch(url, {
    headers: { Accept: "application/rss+xml, application/xml" },
    cache: "no-store",
    signal
  });

  if (!response.ok) {
    throw new Error(`${feed.sourceName} feed returned HTTP ${response.status}`);
  }

  const parsedItems = parseNewsFeed(await response.text());
  const filteredItems = feed.id === "deccan"
    ? parsedItems.filter(item => {
        try {
          return new URL(item.link).pathname.includes("/andhra-pradesh/");
        } catch {
          return false;
        }
      })
    : parsedItems;
  const items = filteredItems.map(item => ({
    ...item,
    source: feed.sourceName
  }));

  if (items.length === 0) {
    throw new Error(`${feed.sourceName} feed contains no updates`);
  }

  const fetchedAt = Number(response.headers.get("X-Fetched-At"));
  return {
    items,
    isStale: response.headers.get("X-Data-Stale") === "true",
    fetchedAt: Number.isFinite(fetchedAt) ? fetchedAt : Date.now()
  };
}

function interleaveNewsBySource(items) {
  const itemsBySource = new Map();
  items.forEach(item => {
    const source = item.source || "Other";
    if (!itemsBySource.has(source)) {
      itemsBySource.set(source, []);
    }
    itemsBySource.get(source).push(item);
  });

  itemsBySource.forEach(sourceItems => {
    sourceItems.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
  });

  let activeSources = Array.from(itemsBySource.keys());
  const sourceIndexes = new Map(activeSources.map(source => [source, 0]));
  const mixedItems = [];

  while (activeSources.length > 0) {
    for (let index = activeSources.length - 1; index > 0; index--) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [activeSources[index], activeSources[randomIndex]] =
        [activeSources[randomIndex], activeSources[index]];
    }

    activeSources.forEach(source => {
      const sourceIndex = sourceIndexes.get(source);
      mixedItems.push(itemsBySource.get(source)[sourceIndex]);
      sourceIndexes.set(source, sourceIndex + 1);
    });

    activeSources = activeSources.filter(
      source => sourceIndexes.get(source) < itemsBySource.get(source).length
    );
  }

  return mixedItems;
}

async function fetchInstagramFeed(signal, after = null) {
  const url = new URL(NEWS_WORKER_URL);
  url.searchParams.set("source", "instagram");
  if (typeof after === "string" && after) {
    url.searchParams.set("after", after);
  }

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal
  });

  if (!response.ok) {
    throw new Error(`Instagram feed returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  if (!payload || !Array.isArray(payload.items)) {
    throw new Error("Instagram feed returned invalid data");
  }

  const items = payload.items.flatMap(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return [];
    }

    const description =
      typeof item.description === "string" ? item.description : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const firstLine =
      description.split(/\r?\n/).find(line => line.trim()) || "";

    if (!title && !firstLine) {
      return [];
    }

    return [{
      title: title || firstLine,
      link: getInstagramPermalink(item.link),
      description,
      source: "Instagram",
      pubDate: typeof item.pubDate === "string" ? item.pubDate.trim() : ""
    }];
  });

  if (items.length === 0) {
    throw new Error("Instagram feed contains no updates");
  }

  const headerFetchedAt = Number(response.headers.get("X-Fetched-At"));
  const payloadFetchedAt = Number(payload.fetchedAt);
  const fetchedAt = Number.isFinite(headerFetchedAt) && headerFetchedAt > 0
    ? headerFetchedAt
    : payloadFetchedAt;

  return {
    items,
    nextCursor:
      typeof payload.nextCursor === "string" &&
      payload.nextCursor.length <= 512
        ? payload.nextCursor
        : null,
    isStale: response.headers.get("X-Data-Stale") === "true",
    fetchedAt: Number.isFinite(fetchedAt) && fetchedAt > 0
      ? fetchedAt
      : Date.now()
  };
}

async function fetchLatestNews() {
  if (NEWS_WORKER_URL.includes("YOUR-WORKER")) {
    throw new Error(
      "Configure NEWS_WORKER_URL in latest-updates.js after deploying the Cloudflare Worker"
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const results = await Promise.all([
      ...NEWS_FEEDS.map(async feed => {
        try {
          return await fetchNewsFeed(feed, controller.signal);
        } catch (error) {
          console.warn(`Could not load ${feed.sourceName} news:`, error);
          return null;
        }
      }),
      (async () => {
        try {
          return await fetchInstagramFeed(controller.signal);
        } catch (error) {
          console.warn("Could not load Instagram updates:", error);
          return null;
        }
      })()
    ]);
    const instagramFeed = results[NEWS_FEEDS.length];
    const availableFeeds = results.filter(Boolean);

    if (availableFeeds.length === 0) {
      throw new Error("All news sources are temporarily unavailable");
    }

    const uniqueNews = [];
    const seenTitles = new Set();

    availableFeeds.flatMap(feed => feed.items).forEach(item => {
      const normalizedTitle = item.title.toLowerCase();
      if (normalizedTitle && !seenTitles.has(normalizedTitle)) {
        seenTitles.add(normalizedTitle);
        uniqueNews.push(item);
      }
    });

    if (uniqueNews.length === 0) {
      throw new Error("The news feeds contain no usable headlines");
    }

    return {
      items: interleaveNewsBySource(uniqueNews),
      isStale: availableFeeds.some(feed => feed.isStale),
      hasUnavailableSources: availableFeeds.length < TOTAL_FEED_COUNT,
      nextInstagramCursor: instagramFeed
        ? instagramFeed.nextCursor
        : null,
      fetchedAt: Math.min(...availableFeeds.map(feed => feed.fetchedAt))
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function loadLatestUpdates() {
  showLoading();

  try {
    const news = await fetchLatestNews();
    saveCachedNews(news.items, news.fetchedAt);
    renderNews(
      news.items,
      news.isStale ? news.fetchedAt : null,
      news.hasUnavailableSources,
      news.nextInstagramCursor
    );
  } catch (error) {
    console.error("Error loading updates:", error);

    const cached = readCachedNews();
    const cacheAge = cached ? Date.now() - cached.savedAt : Infinity;
    if (
      cached &&
      Array.isArray(cached.items) &&
      cached.items.length > 0 &&
      Number.isFinite(cacheAge) &&
      cacheAge >= 0 &&
      cacheAge < MAX_BROWSER_CACHE_AGE_MS
    ) {
      renderNews(cached.items, cached.savedAt);
      return;
    }

    showError(
      NEWS_WORKER_URL.includes("YOUR-WORKER")
        ? "Deploy the Cloudflare Worker and set its URL in latest-updates.js to enable this feed."
        : "Please try again later."
    );
  }
}

if (updatesContainer) {
  loadLatestUpdates();
}
