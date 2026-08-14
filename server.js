// Simple Express backend for yt-atomate
require('dotenv').config();
const express = require('express');
const axios = require('axios');
const xml2js = require('xml2js');
const path = require('path');
const cors = require('cors');
const fs = require('fs');
const { google } = require('googleapis');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Env expectations (see .env.template)
const MOONSHOT_BASE_URL = process.env.MOONSHOT_BASE_URL || 'https://api.openai.com';
const MOONSHOT_API_KEY = process.env.MOONSHOT_API_KEY || '';
const MOONSHOT_MODEL = 'moonshot-v1-8k';
const PEXELS_API_KEY = process.env.PEXELS_API_KEY || '';
const POLLINATIONS_URL = process.env.POLLINATIONS_URL || 'https://image.pollinations.ai/prompt/';
const YT_CLIENT_ID = process.env.YT_CLIENT_ID || '';
const YT_CLIENT_SECRET = process.env.YT_CLIENT_SECRET || '';
const YT_REFRESH_TOKEN = process.env.YT_REFRESH_TOKEN || '';

/**
 * 1) Fetch trending AI topic via Google Trends RSS (free)
 */
async function fetchTrendingTopic() {
  try {
    const rssUrl = 'https://trends.google.com/trends/trendingsearches/daily/rss?geo=US';
    const resp = await axios.get(rssUrl);
    const parsed = await xml2js.parseStringPromise(resp.data);
    const items = parsed?.rss?.channel?.[0]?.item || [];
    if (items.length === 0) return 'artificial intelligence trends';
    // take first item and fallback safely
    const title = items[0].title?.[0] || 'AI trends';
    return title;
  } catch (err) {
    console.error('trends error', err.message);
    return 'artificial intelligence trends';
  }
}

/**
 * 2) Call the LLM (OpenAI-compatible HTTP interface)
 *    We send a system+user prompt and ask for a JSON response.
 */
async function callMoonshot(promptTopic) {
  const url = (MOONSHOT_BASE_URL || '').replace(/\/+$/, '') + '/v1/chat/completions';
  const systemPrompt = `You are an assistant that writes YouTube-ready content. Return a JSON object with keys: title (string), description (string), tags (array of strings), script (string). The script should be ~5 minutes of spoken content (~650-800 words). Make the title SEO-optimized, the description include hashtags and an actionable first line, and tags be an array of relevant tags.`;
  const userMessage = `Topic: ${promptTopic}\n\nProduce the JSON only.`;

  try {
    const resp = await axios.post(
      url,
      {
        model: MOONSHOT_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage }
        ],
        temperature: 0.7,
        max_tokens: 2500
      },
      {
        headers: {
          Authorization: `Bearer ${MOONSHOT_API_KEY}`,
          'Content-Type': 'application/json'
        },
        timeout: 60000
      }
    );

    // Try to parse content: either in resp.data.choices[0].message.content or resp.data.choices[0].text
    const choice = resp?.data?.choices?.[0];
    const raw = choice?.message?.content || choice?.text || '';
    // Attempt to find the first { ... } JSON block
    const jsonMatch = raw.match(/\{[\s\S]*\}$/);
    const jsonText = jsonMatch ? jsonMatch[0] : raw;
    const parsed = JSON.parse(jsonText);
    return parsed;
  } catch (err) {
    console.error('LLM call failed', err.message || err);
    // return a safe fallback
    return {
      title: `${promptTopic} — What You Need to Know`,
      description: `Learn the latest about ${promptTopic}.\n\n#AI #MachineLearning`,
      tags: ['AI', 'machine learning', 'technology'],
      script: `Intro: Today we're talking about ${promptTopic}. ... (placeholder 5-minute script)`
    };
  }
}

/**
 * 3) Extract 5 visual keywords from the script (naive extractor)
 */
function extractVisualKeywords(script, count = 5) {
  const stopwords = new Set([
    'the','and','that','this','with','from','about','have','your','you','are','for','will',
    'can','but','not','what','when','which','they','their','them','there','were','was','had',
    'has','it's','its','a','an','in','on','of','to','is','as','by','be','or'
  ]);
  const words = script
    .replace(/[^\w\s]/g, ' ')
    .toLowerCase()
    .split(/\s+/)
    .filter(w => w.length > 4 && !stopwords.has(w));
  const freq = {};
  for (const w of words) freq[w] = (freq[w] || 0) + 1;
  const sorted = Object.keys(freq).sort((a,b) => freq[b]-freq[a]);
  return sorted.slice(0, count);
}

/**
 * 4) Call Pexels API to fetch videos for each keyword
 */
async function fetchPexelsVideos(keywords) {
  if (!PEXELS_API_KEY) {
    return keywords.map(k => ({ keyword: k, videos: [] }));
  }
  const results = [];
  for (const k of keywords) {
    try {
      const resp = await axios.get('https://api.pexels.com/videos/search', {
        params: { query: k, per_page: 3 },
        headers: { Authorization: PEXELS_API_KEY }
      });
      const videos = (resp.data?.videos || []).map(v => {
        // pick a file link (preferes MP4)
        const file = v.video_files?.find(f => f.file_type === 'video/mp4') || v.video_files?.[0];
        return {
          id: v.id,
          url: v.url,
          file_url: file?.link || null,
          duration: v.duration
        };
      });
      results.push({ keyword: k, videos });
    } catch (err) {
      console.warn('Pexels call failed for', k, err.message);
      results.push({ keyword: k, videos: [] });
    }
  }
  return results;
}

/**
 * 5) Pollinations thumbnail URL builder (URL-based generation)
 */
function buildPollinationsUrl(prompt) {
  // User should provide POLLINATIONS_URL like: https://image.pollinations.ai/prompt/
  const base = POLLINATIONS_URL.endsWith('/') ? POLLINATIONS_URL : POLLINATIONS_URL + '/';
  return base + encodeURIComponent(prompt);
}

/**
 * API: generate all assets
 */
app.post('/api/generate', async (req, res) => {
  try {
    const topic = req.body.topic || await fetchTrendingTopic();
    const llmResult = await callMoonshot(topic);

    // Ensure fields exist
    const title = llmResult.title || `${topic} — Quick Overview`;
    const description = llmResult.description || '';
    const tags = Array.isArray(llmResult.tags) ? llmResult.tags.slice(0, 15) : [];
    const script = llmResult.script || '';

    const visualKeywords = extractVisualKeywords(script, 5);
    const pexelsResults = await fetchPexelsVideos(visualKeywords);

    const thumbnailPrompt = `YouTube thumbnail for: ${title}. Visual keywords: ${visualKeywords.join(', ')}. Style: bold text, bright colors, close-up subject, cinematic, 1280x720`;
    const thumbnail_url = buildPollinationsUrl(thumbnailPrompt);

    // Flatten top 5 video links from pexelsResults
    const videoLinks = [];
    for (const r of pexelsResults) {
      for (const v of r.videos) {
        if (v.file_url) videoLinks.push({ keyword: r.keyword, file_url: v.file_url });
        if (videoLinks.length >= 5) break;
      }
      if (videoLinks.length >= 5) break;
    }

    res.json({
      topic,
      title,
      description,
      tags,
      script,
      visualKeywords,
      thumbnail_prompt: thumbnailPrompt,
      thumbnail_url,
      videoLinks
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'generation_failed', details: err.message });
  }
});

/**
 * Upload endpoint: attempts to download the first Pexels video and upload to YouTube
 * IMPORTANT: You must provide YT_CLIENT_ID, YT_CLIENT_SECRET and YT_REFRESH_TOKEN in env.
 * The refresh token must be acquired by running an OAuth flow for the YouTube scope offline access.
 */
app.post('/api/upload', async (req, res) => {
  if (!YT_CLIENT_ID || !YT_CLIENT_SECRET || !YT_REFRESH_TOKEN) {
    return res.status(400).json({ error: 'YouTube credentials not configured' });
  }
  const { title, description, tags, videoUrl, privacyStatus = 'public' } = req.body;
  if (!videoUrl) return res.status(400).json({ error: 'missing videoUrl' });

  try {
    const oauth2Client = new google.auth.OAuth2(YT_CLIENT_ID, YT_CLIENT_SECRET);
    oauth2Client.setCredentials({ refresh_token: YT_REFRESH_TOKEN });

    // Refresh and get access token
    const tokens = await oauth2Client.getAccessToken();
    const accessToken = tokens.token;
    if (!accessToken) throw new Error('Failed to get access token');

    const youtube = google.youtube({ version: 'v3', auth: oauth2Client });

    // Download the video into a temp file (stream)
    const tmpPath = path.join(__dirname, 'tmp_upload.mp4');
    const writer = fs.createWriteStream(tmpPath);
    const resp = await axios.get(videoUrl, { responseType: 'stream', timeout: 120000 });
    await new Promise((resolve, reject) => {
      resp.data.pipe(writer);
      let error = null;
      writer.on('error', err => { error = err; writer.close(); reject(err); });
      writer.on('close', () => { if (!error) resolve(); });
    });

    // Now upload
    const fileSize = fs.statSync(tmpPath).size;
    const resUpload = await youtube.videos.insert({
      part: ['snippet','status'],
      requestBody: {
        snippet: {
          title,
          description,
          tags
        },
        status: {
          privacyStatus
        }
      },
      media: {
        body: fs.createReadStream(tmpPath)
      }
    }, {
      // Use onUploadProgress for progress if desired
      maxBodyLength: Infinity,
      maxContentLength: Infinity
    });

    // cleanup
    try { fs.unlinkSync(tmpPath); } catch(e){}

    res.json({ uploaded: true, youtubeResponse: resUpload.data });
  } catch (err) {
    console.error('upload error', err);
    res.status(500).json({ error: 'upload_failed', details: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`yt-atomate server running on http://localhost:${PORT}`);
});
