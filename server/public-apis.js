'use strict';

// RanAI - selected no-API-key public services from public-apis/public-apis.
// Mount in server.js with: app.use('/api/public', require('./public-apis'));
// These services do not require credentials; provider rate limits and terms apply.

const express = require('express');
const axios = require('axios');
const router = express.Router();

const http = axios.create({
  timeout: 12000,
  headers: { 'User-Agent': 'RanAI/1.0 (public API integration)' },
  maxContentLength: 2 * 1024 * 1024,
  maxBodyLength: 256 * 1024,
});

function textParam(value, max = 120) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function fail(res, error, status = 502) {
  return res.status(status).json({ success: false, error });
}

// GET /api/public/geocode?q=Bhopal
router.get('/geocode', async (req, res) => {
  const q = textParam(req.query.q);
  if (!q) return fail(res, 'Location query q is required.', 400);
  try {
    const { data } = await http.get('https://geocoding-api.open-meteo.com/v1/search', {
      params: { name: q, count: 5, language: 'en', format: 'json' },
    });
    return res.json({ success: true, results: (data.results || []).map((p) => ({
      name: p.name, admin1: p.admin1 || '', country: p.country || '',
      latitude: p.latitude, longitude: p.longitude, timezone: p.timezone || null,
    })) });
  } catch (err) { return fail(res, 'Geocoding service unavailable.'); }
});

// GET /api/public/weather?latitude=23.2599&longitude=77.4126
// Or use ?q=Bhopal to geocode the place first.
router.get('/weather', async (req, res) => {
  let latitude = Number(req.query.latitude);
  let longitude = Number(req.query.longitude);
  const q = textParam(req.query.q);
  try {
    if ((!Number.isFinite(latitude) || !Number.isFinite(longitude)) && q) {
      const geo = await http.get('https://geocoding-api.open-meteo.com/v1/search', {
        params: { name: q, count: 1, language: 'en', format: 'json' },
      });
      const place = geo.data.results && geo.data.results[0];
      if (!place) return fail(res, 'Location not found.', 404);
      latitude = place.latitude;
      longitude = place.longitude;
    }
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      return fail(res, 'Provide valid latitude/longitude or a location q.', 400);
    }
    const { data } = await http.get('https://api.open-meteo.com/v1/forecast', {
      params: {
        latitude, longitude,
        current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m',
        daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        forecast_days: 3, timezone: 'auto',
      },
    });
    return res.json({ success: true, weather: data });
  } catch (err) { return fail(res, 'Weather service unavailable.'); }
});

// GET /api/public/currency?from=USD&to=INR&amount=10
router.get('/currency', async (req, res) => {
  const from = textParam(req.query.from || 'USD', 3).toUpperCase();
  const to = textParam(req.query.to || 'INR', 3).toUpperCase();
  const amount = Number(req.query.amount || 1);
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) || !Number.isFinite(amount) || amount <= 0 || amount > 1e12) {
    return fail(res, 'Use valid currency codes and a positive amount.', 400);
  }
  try {
    const { data } = await http.get(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`);
    const rate = data.rates && data.rates[to];
    if (typeof rate !== 'number') return fail(res, 'Currency pair is not available.', 404);
    return res.json({ success: true, date: data.date, from, to, amount, rate, converted: amount * rate });
  } catch (err) { return fail(res, 'Currency service unavailable.'); }
});

// GET /api/public/books?q=harry+potter
router.get('/books', async (req, res) => {
  const q = textParam(req.query.q, 160);
  if (!q) return fail(res, 'Book search q is required.', 400);
  try {
    const { data } = await http.get('https://openlibrary.org/search.json', {
      params: { q, limit: 10, fields: 'key,title,author_name,first_publish_year,cover_i,isbn' },
    });
    return res.json({ success: true, total: data.numFound || 0, books: (data.docs || []).map((b) => ({
      id: b.key, title: b.title, authors: b.author_name || [],
      first_publish_year: b.first_publish_year || null,
      cover_url: b.cover_i ? `https://covers.openlibrary.org/b/id/${b.cover_i}-M.jpg` : null,
      isbn: (b.isbn || [])[0] || null,
    })) });
  } catch (err) { return fail(res, 'Book search service unavailable.'); }
});

// GET /api/public/tech-news?limit=10 (Hacker News top stories)
router.get('/tech-news', async (req, res) => {
  const limit = Math.min(20, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
  try {
    const idsResponse = await http.get('https://hacker-news.firebaseio.com/v0/topstories.json');
    const ids = (idsResponse.data || []).slice(0, limit);
    const stories = await Promise.all(ids.map(async (id) => {
      try {
        const { data } = await http.get(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
        return data ? { id: data.id, title: data.title, url: data.url || `https://news.ycombinator.com/item?id=${id}`,
          score: data.score || 0, by: data.by || '', time: data.time || null, comments: data.descendants || 0 } : null;
      } catch (_) { return null; }
    }));
    return res.json({ success: true, stories: stories.filter(Boolean) });
  } catch (err) { return fail(res, 'Tech news service unavailable.'); }
});

// GET /api/public/space-news?limit=10
router.get('/space-news', async (req, res) => {
  const limit = Math.min(20, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
  try {
    const { data } = await http.get('https://api.spaceflightnewsapi.net/v4/articles/', { params: { limit } });
    return res.json({ success: true, articles: (data.results || []).map((a) => ({
      id: a.id, title: a.title, summary: a.summary, url: a.url,
      image_url: a.image_url, published_at: a.published_at, news_site: a.news_site,
    })) });
  } catch (err) { return fail(res, 'Space news service unavailable.'); }
});

// GET /api/public/wiki?q=India
router.get('/wiki', async (req, res) => {
  const q = textParam(req.query.q, 120);
  if (!q) return fail(res, 'Wikipedia search q is required.', 400);
  try {
    const { data } = await http.get('https://en.wikipedia.org/w/api.php', {
      params: { action: 'query', list: 'search', srsearch: q, srlimit: 5, format: 'json', origin: '*' },
    });
    return res.json({ success: true, results: (data.query?.search || []).map((x) => ({
      title: x.title, snippet: x.snippet.replace(/<[^>]*>/g, ''),
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, '_'))}`,
    })) });
  } catch (err) { return fail(res, 'Wikipedia search unavailable.'); }
});

// GET /api/public/pokemon?name=pikachu
router.get('/pokemon', async (req, res) => {
  const name = textParam(req.query.name, 80).toLowerCase();
  if (!/^[a-z0-9-]+$/.test(name)) return fail(res, 'Provide a valid Pokémon name or ID.', 400);
  try {
    const { data } = await http.get(`https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(name)}`);
    return res.json({ success: true, pokemon: {
      id: data.id, name: data.name, height: data.height, weight: data.weight,
      types: data.types.map((x) => x.type.name),
      image: data.sprites?.front_default || null,
      abilities: data.abilities.map((x) => x.ability.name),
    } });
  } catch (err) { return fail(res, 'Pokémon not found or service unavailable.', 404); }
});

router.get('/health', (_req, res) => res.json({ success: true, service: 'RanAI public APIs', auth_required: false }));

module.exports = router;
