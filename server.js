const express = require("express");

const app = express();
app.disable("x-powered-by");

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.YOUTUBE_API_KEY;

const CHANNELS = {
  "UCDKCRHXgvuyjJQYGTYAtgQ": "STUDIO ASHISH HEADLINE",
  "UCnVtASXoxD1flWaup5sn6Hw": "Ashish Nayak Film",
  "UC1hg8Nf-dwUK66uo2AARd7w": "STUDIO ASHISH HEADLINES"
};

const playlistCache = new Map();
const responseCache = new Map();

async function youtubeGet(endpoint, params) {
  const url = new URL(
    "https://www.googleapis.com/youtube/v3/" + endpoint
  );

  Object.entries({ ...params, key: API_KEY }).forEach(([k, v]) => {
    if (v) url.searchParams.set(k, String(v));
  });

  const response = await fetch(url);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error?.message || "YouTube API error");
  }

  return data;
}

async function getUploadsPlaylist(channelId) {
  const cached = playlistCache.get(channelId);

  if (cached && cached.expires > Date.now()) {
    return cached.id;
  }

  const data = await youtubeGet("channels", {
    part: "contentDetails",
    id: channelId
  });

  const id = data.items?.[0]?.contentDetails
    ?.relatedPlaylists?.uploads;

  if (!id) throw new Error("Uploads playlist not found");

  playlistCache.set(channelId, {
    id,
    expires: Date.now() + 86400000
  });

  return id;
}

app.get("/health", (req, res) => {
  res.json({ ok: true, service: "YouTube API" });
});

app.get("/api/channels", (req, res) => {
  res.json({
    channels: Object.entries(CHANNELS).map(([id, name]) => ({
      id,
      name
    }))
  });
});

app.get("/api/videos", async (req, res) => {
  if (!API_KEY) {
    return res.status(503).json({
      error: "YOUTUBE_API_KEY is not configured"
    });
  }

  const channelId = String(req.query.channelId || "");
  const pageToken = String(req.query.pageToken || "");

  if (!CHANNELS[channelId]) {
    return res.status(400).json({ error: "Invalid channelId" });
  }

  if (pageToken.length > 1000) {
    return res.status(400).json({ error: "Invalid pageToken" });
  }

  const cacheKey = channelId + ":" + pageToken;
  const cached = responseCache.get(cacheKey);

  if (cached && cached.expires > Date.now()) {
    return res.json(cached.data);
  }

  try {
    const playlistId = await getUploadsPlaylist(channelId);

    const data = await youtubeGet("playlistItems", {
      part: "snippet,contentDetails",
      playlistId,
      maxResults: 50,
      pageToken
    });

    const videos = (data.items || []).map(item => {
      const videoId =
        item.contentDetails?.videoId ||
        item.snippet?.resourceId?.videoId;

      if (!videoId) return null;

      const thumbs = item.snippet?.thumbnails || {};

      return {
        videoId,
        title: item.snippet?.title || "Untitled",
        description: item.snippet?.description || "",
        publishedAt:
          item.contentDetails?.videoPublishedAt ||
          item.snippet?.publishedAt,
        thumbnail:
          thumbs.maxres?.url ||
          thumbs.standard?.url ||
          thumbs.high?.url ||
          thumbs.medium?.url ||
          thumbs.default?.url ||
          ""
      };
    }).filter(Boolean);

    const result = {
      channelId,
      channelName: CHANNELS[channelId],
      videos,
      nextPageToken: data.nextPageToken || null,
      hasMore: Boolean(data.nextPageToken)
    };

    responseCache.set(cacheKey, {
      data: result,
      expires: Date.now() + 600000
    });

    res.setHeader("Cache-Control", "public, max-age=300");
    res.json(result);

  } catch (error) {
    console.error("YouTube API error:", error.message);

    res.status(502).json({
      error: "Unable to load YouTube videos"
    });
  }
});

app.get("/", (req, res) => {
  res.send("STUDIO ASHISH HEADLINES YouTube API is running.");
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("YouTube API running on port " + PORT);
});
