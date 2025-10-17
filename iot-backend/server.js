import express from "express";
import axios from "axios";
import dotenv from "dotenv";
import cors from "cors";
import pkg from "pg";
const { Pool } = pkg;

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// -------------------------
// PostgreSQL connection
// -------------------------
const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
});

// -------------------------
// Create tokens table if not exists
// -------------------------
async function createTokensTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS zoho_tokens (
        id SERIAL PRIMARY KEY,
        access_token TEXT NOT NULL,
        refresh_token TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    console.log("zoho_tokens table ready");
  } catch (err) {
    console.error("Table creation error:", err.message);
  }
}
createTokensTable();

// -------------------------
// Save or update tokens
// -------------------------
async function saveTokens(access_token, refresh_token) {
  if (!access_token) return console.error("Cannot save null access token");

  try {
    const exists = await pool.query("SELECT * FROM zoho_tokens LIMIT 1");

    if (exists.rows.length > 0) {
      await pool.query(
        "UPDATE zoho_tokens SET access_token=$1, refresh_token=$2, updated_at=NOW() WHERE id=$3",
        [access_token, refresh_token || exists.rows[0].refresh_token, exists.rows[0].id]
      );
      console.log("Tokens updated in DB");
    } else {
      await pool.query(
        "INSERT INTO zoho_tokens (access_token, refresh_token) VALUES ($1, $2)",
        [access_token, refresh_token]
      );
      console.log("Tokens inserted into DB");
    }
  } catch (err) {
    console.error("DB Save Error:", err.message);
  }
}

// -------------------------
// Get tokens
// -------------------------
async function getTokens() {
  const result = await pool.query("SELECT * FROM zoho_tokens LIMIT 1");
  return result.rows[0] || null;
}

// -------------------------
// Refresh access token automatically
// -------------------------
async function refreshAccessTokenIfNeeded() {
  const tokens = await getTokens();
  if (!tokens) return null;

  try {
    const params = new URLSearchParams();
    params.append("refresh_token", tokens.refresh_token);
    params.append("client_id", process.env.ZOHO_CLIENT_ID);
    params.append("client_secret", process.env.ZOHO_CLIENT_SECRET);
    params.append("grant_type", "refresh_token");

    const response = await axios.post(
      "https://accounts.zoho.in/oauth/v2/token",
      params,
      { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
    );

    const { access_token } = response.data;
    if (access_token) {
      await saveTokens(access_token, tokens.refresh_token);
      console.log("Access token auto-refreshed");
      return access_token;
    }

    return tokens.access_token;
  } catch (error) {
    console.error("Auto-refresh failed:", error.response?.data || error.message);
    return tokens.access_token;
  }
}

// -------------------------
// Step 1: Redirect to Zoho OAuth
// -------------------------
app.get("/auth/zoho", (req, res) => {
  const url = `https://accounts.zoho.in/oauth/v2/auth?scope=${encodeURIComponent(
    process.env.ZOHO_SCOPES
  )}&client_id=${process.env.ZOHO_CLIENT_ID}&response_type=code&access_type=offline&redirect_uri=${
    process.env.ZOHO_REDIRECT_URI
  }`;
  res.redirect(url);
});

// -------------------------
// Step 2: OAuth callback
// -------------------------
app.get("/auth/zoho/callback", async (req, res) => {
  const { code } = req.query;
  if (!code) return res.status(400).json({ error: "No authorization code provided" });

  try {
    const params = new URLSearchParams();
    params.append("code", code);
    params.append("client_id", process.env.ZOHO_CLIENT_ID);
    params.append("client_secret", process.env.ZOHO_CLIENT_SECRET);
    params.append("redirect_uri", process.env.ZOHO_REDIRECT_URI);
    params.append("grant_type", "authorization_code");

    const response = await axios.post(
      "https://accounts.zoho.in/oauth/v2/token",
      params,
      { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
    );

    const { access_token, refresh_token } = response.data;
    await saveTokens(access_token, refresh_token);

    res.json({ message: "Zoho OAuth Successful!", access_token, refresh_token });
  } catch (err) {
    console.error("OAuth Error:", err.response?.data || err.message);
    res.status(500).json({ error: "OAuth Failed" });
  }
});

// -------------------------
// Helper: Fetch Zoho IoT data
// -------------------------
const API_BASE = "https://app18568mfkvj.zohoiot.in/iot/v1";

async function fetchFromZoho(endpoint, accessToken) {
  const url = `${API_BASE}/${endpoint}`;
  console.log("Fetching:", url);

  const response = await axios.get(url, {
    headers: {
      Authorization: `Zoho-oauthtoken ${accessToken}`,
      "Content-Type": "application/json",
    },
  });

  return response.data;
}

// -------------------------
// Devices Endpoint
// -------------------------
app.get("/api/devices", async (req, res) => {
  try {
    let tokens = await getTokens();
    if (!tokens) return res.status(401).json({ error: "Not authenticated with Zoho yet" });

    let accessToken = tokens.access_token;

    try {
      const data = await fetchFromZoho("devices", accessToken);
      res.json(data);
    } catch (error) {
      if (error.response?.status === 401) {
        accessToken = await refreshAccessTokenIfNeeded();
        const data = await fetchFromZoho("devices", accessToken);
        res.json(data);
      } else throw error;
    }
  } catch (error) {
    console.error("Devices fetch error:", error.response?.data || error.message);
    res.status(500).json({ error: "Failed to fetch devices" });
  }
});

// -------------------------
// Assets Endpoint
// -------------------------
app.get("/api/assets", async (req, res) => {
  try {
    let tokens = await getTokens();
    if (!tokens) return res.status(401).json({ error: "Not authenticated with Zoho yet" });

    let accessToken = tokens.access_token;

    try {
      const data = await fetchFromZoho("assets", accessToken);
      res.json(data);
    } catch (error) {
      if (error.response?.status === 401) {
        accessToken = await refreshAccessTokenIfNeeded();
        const data = await fetchFromZoho("assets", accessToken);
        res.json(data);
      } else throw error;
    }
  } catch (error) {
    console.error("Assets fetch error:", error.response?.data || error.message);
    res.status(500).json({ error: "Failed to fetch assets" });
  }
});

// -------------------------
// Manual token refresh
// -------------------------
app.get("/auth/zoho/refresh", async (req, res) => {
  try {
    const tokens = await getTokens();
    if (!tokens) return res.status(400).json({ error: "No refresh token available" });

    const newAccessToken = await refreshAccessTokenIfNeeded();
    res.json({ message: "Access token refreshed", access_token: newAccessToken });
  } catch (error) {
    console.error("Token Refresh Error:", error.response?.data || error.message);
    res.status(500).json({ error: "Failed to refresh token" });
  }
});

// -------------------------
// Start server
// -------------------------
const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`));
