const axios = require('axios');

const MOONSHOT_BASE_URL = process.env.MOONSHOT_BASE_URL || '';
const MOONSHOT_API_KEY = process.env.MOONSHOT_API_KEY || '';
const MOONSHOT_MODEL = 'moonshot-v1-8k';

async function generateContent(topic) {
  const url = MOONSHOT_BASE_URL.replace(/\/+$/, '') + '/chat/completions';

  const systemPrompt = `You are a YouTube content creator assistant. Return ONLY a valid JSON object (no markdown, no extra text) with these exact keys:
{
  "title": "SEO optimized title",
  "description": "YouTube description with hashtags",
  "tags": ["tag1","tag2","..."],
  "script": "Full ~700 word narration script for a 5 minute video",
  "scenePrompts": ["visual description for scene 1", "visual description for scene 2", "... total 5 scenes"],
  "thumbnailPrompt": "A short vivid description for a 16:9 YouTube thumbnail image, bold and eye-catching"
}`;

  const userMessage = `Topic: ${topic}\nGenerate the JSON now.`;

  try {
    const resp = await axios.post(url, {
      model: MOONSHOT_MODEL,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage }
      ],
      temperature: 0.7,
      max_tokens: 3000
    }, {
      headers: {
        Authorization: `Bearer ${MOONSHOT_API_KEY}`,
        'Content-Type': 'application/json'
      },
      timeout: 90000
    });

    const raw = resp?.data?.choices?.[0]?.message?.content || '';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const jsonText = jsonMatch ? jsonMatch[0] : raw;
    const parsed = JSON.parse(jsonText);

    // basic safety defaults
    parsed.tags = Array.isArray(parsed.tags) ? parsed.tags : [];
    parsed.scenePrompts = Array.isArray(parsed.scenePrompts) ? parsed.scenePrompts : [topic];
    parsed.script = parsed.script || '';
    parsed.thumbnailPrompt = parsed.thumbnailPrompt || `Thumbnail for ${topic}`;

    return parsed;
  } catch (err) {
    console.error('LLM error:', err.message);
    return {
      title: `${topic} — Explained`,
      description: `Learn about ${topic}.\n#AI #Trending`,
      tags: ['AI', 'technology'],
      script: `Today we talk about ${topic}. This is placeholder content because the AI call failed.`,
      scenePrompts: [topic, topic, topic],
      thumbnailPrompt: `Bold thumbnail about ${topic}`
    };
  }
}

module.exports = { generateContent };
