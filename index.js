require('./server');
const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const path = require("path");
const fs = require("fs");
const admin = require("firebase-admin");

const app = express();
const PORT = process.env.PORT || 5000;

const clientTokens = new Set();
const browserClients = new Set();
let vibrateState = false;
const clientLocations = new Map(); // id → { lat, lng, accuracy, timestamp, label }
const addressCache = new Map();
const pendingAddressLookups = new Map();

app.use(cors());
app.use(bodyParser.json());

// Header đặc biệt cho Service Worker
app.get("/sw.js", (req, res) => {
  res.setHeader("Service-Worker-Allowed", "/");
  res.setHeader("Content-Type", "application/javascript");
  res.sendFile(path.join(__dirname, "public", "sw.js"));
});

app.use(express.static(path.join(__dirname, "public")));

// ===== FIREBASE CONFIG (nhúng cứng, không cần biến môi trường) =====
const FIREBASE_SERVICE_ACCOUNT = {
  type: "service_account",
  project_id: "mayrung39",
  private_key_id: "b9d0e7dedd55067270fca5182b3c510f2adb2891",
  private_key: "-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDGntPu6XCkbQ6w\nAqJigAWoV885autkJScRHvdRwpe0uCSEDiJE36g7pLaq6s442gidBq2BH+GSZ70f\nrCuofcAi8c5Zc52+7xknz7lvyDI/edTrsEKcqFEhkZJCBHE51ygHkwrOT1hGOW43\nYj7KSfA2fbenUX0Gn8jJG8RWmSq9arBg9fzMuiag2ovA5PP4vnD02WLpj69F46BT\nBZSFBVYvWF5kZssQxPucB6/VH5xL3YRyAG4jG0VjfRRdnGU5QjbPwUwDm8PFgew5\n+5wf58gC6QuUbeJVNGwOkP8dhIgxDapOs4XueToZ1PF6ionIGWU5RIL556eSg5Gh\nh5Wz+BRnAgMBAAECggEAX5ATkCOpGrOOGYlq79GA51o4TfvvfaOShF5NyHzD2SOw\nDglu24xwuSGq8dk/l4LwGf0YhcP9GB/pks+Xwd2fEDEfg1JpV3Bavhjns6yy4G+R\nzkRkCFPDlU8g+7p/b8DhdaN9033Bjygaq3MNmu6wMMeUEWDXstQ2GuzNLo1LTw6o\n3hhUxn17Ue+XItt52N6QtlmCHmlETyFAiEIodgYIsqixhmotROHaR9bpbcYX5PQ9\nipNMQDFRav4lKhq8oPPJy2QcM/9vRooy28IMiym3OPB+MLBq1pOk4rK25NIT9hug\n/UG0M4PsI34mooXUgtNLcJpDpA6t8UA+/0vfZ2g/gQKBgQDqmD+rO68Ul/meDUit\n1trq5rXDSbvAAeo102Rk+QPk+q3CctglUJcZYXqOY9SgSMotxT8+JBjwZojGeLgS\nSYJs7LsVGAvyRUynb3Jzto8xe+SbHFmq91+pnXNKhkY2Ewf2ho8p1wvmRRxLexLM\n5emrigKZccEg0xiQ8dsPaI1tcQKBgQDYvkcqgj+ymHWOweki7T5X3lFozqlnIJit\nBwc/pyq6blz1xspGJu/lVSN6teqV0jMcfUT69/tWODmB0cwj8qLUxcgHPv4sk7ar\nhqfgb+uM3F0irpVO2qUGlncpNkw/BT9JpYB6tJrT4mg5Iu01Igiju3yXrRaQnuSN\n7GlHjxCTVwKBgQDd5Au0xssfS3ALEr1/0A1Yycd6Y692OVlyd/QpnW8VkhXwKfhP\nsx54Hz9wlvRydubkzAC5oiMEn7cXIu/YPDdlF7UMiqYiDXInnL5AvJhMUcc0/2fA\n0iJlqEt4XfDjDLUndLbM+F6E+zF8I3jw3TZbzjoPMQ1fIsvFrT1qIZZDwQKBgQC3\n6oZC6PEaIEqoz5x/uabMMucLs0mGK9/B+xPIjJYySlHxcDTV4FZyWJNZniIn7YzX\nYOj2uRR57g3GPfsmic5oFEgO9gICW3mHBSVQykeraJZTRqeFmPytoWIOA3ghhddV\nK+3gsX4ry5O64As+qdmA7ifkIMjkASBZ2cDgKuLa0wKBgEmf9nKsNgoRtv7DoLDt\nXhGRIHK0Ff4x+CEcMk0lqlxkDSgz/SEJUV1wg2+oNU4bps1D3BsfZhtF2XqTuzKU\nCcr5MtlIBmOUrc5DCk4dwbZV0XB1Hag8oLqMHiZmwnI2s1F4AwA8dxlIvEKYOqr7\nplQ+47n2FzMp02kULHc3PQaf\n-----END PRIVATE KEY-----\n",
  client_email: "firebase-adminsdk-fbsvc@mayrung39.iam.gserviceaccount.com",
  client_id: "102706168541023391765",
  auth_uri: "https://accounts.google.com/o/oauth2/auth",
  token_uri: "https://oauth2.googleapis.com/token",
  auth_provider_x509_cert_url: "https://www.googleapis.com/oauth2/v1/certs",
  client_x509_cert_url: "https://www.googleapis.com/robot/v1/metadata/x509/firebase-adminsdk-fbsvc%40mayrung39.iam.gserviceaccount.com",
  universe_domain: "googleapis.com"
};

const FIREBASE_WEB_CONFIG = {
  apiKey: process.env.FIREBASE_API_KEY || "AIzaSyAmG84JZ62p5v1B3CLb7zAB022wvi6DUFM",
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || "mayrung39.firebaseapp.com",
  projectId: process.env.FIREBASE_PROJECT_ID || "mayrung39",
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || "mayrung39.firebasestorage.app",
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "755400890573",
  appId: process.env.FIREBASE_APP_ID || "1:755400890573:web:a7f401a8a8cf10c095f184",
};

const FIREBASE_VAPID_KEY = process.env.FIREBASE_VAPID_KEY || "BDbNd_KWLlkM93jO5yoOYneGrqWV-PzBiagDKmOnhkR5mJY18C0lhjEhXlfqrF4JG5_21ISVqjEjugCkhlyMyF0";

function initializeFirebaseAdmin() {
  if (admin.apps.length > 0) return true;
  try {
    admin.initializeApp({ credential: admin.credential.cert(FIREBASE_SERVICE_ACCOUNT) });
    console.log("Firebase Admin đã khởi tạo.");
    return true;
  } catch (e) {
    console.warn("Không thể khởi tạo Firebase Admin:", e.message);
    return false;
  }
}

function getMissingKeys(config) {
  return Object.entries(config).filter(([, v]) => !v).map(([k]) => k);
}

function getAddressCacheKey(lat, lng) {
  return `${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;
}

async function reverseGeocode(lat, lng) {
  const key = getAddressCacheKey(lat, lng);
  const cached = addressCache.get(key);
  if (cached && Date.now() - cached.timestamp < 24 * 60 * 60 * 1000) {
    return cached.address;
  }

  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lng));
  url.searchParams.set("zoom", "18");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("accept-language", "vi");

  const response = await fetch(url, {
    headers: {
      "User-Agent": "may-rung-client-location/1.0",
      "Accept": "application/json",
    },
  });
  if (!response.ok) throw new Error(`Reverse geocode failed: ${response.status}`);
  const data = await response.json();
  const address = data.display_name || "Không xác định được địa chỉ";
  addressCache.set(key, { address, timestamp: Date.now() });
  return address;
}

function updateAddressForClient(id, lat, lng) {
  const key = getAddressCacheKey(lat, lng);
  if (pendingAddressLookups.has(key)) return;

  const cached = addressCache.get(key);
  if (cached && Date.now() - cached.timestamp < 24 * 60 * 60 * 1000) {
    const loc = clientLocations.get(id);
    if (loc) {
      loc.address = cached.address;
      loc.addressUpdatedAt = Date.now();
      loc.addressStatus = "ok";
    }
    return;
  }

  const lookup = reverseGeocode(lat, lng)
    .then((address) => {
      const loc = clientLocations.get(id);
      if (loc) {
        loc.address = address;
        loc.addressUpdatedAt = Date.now();
        loc.addressStatus = "ok";
      }
    })
    .catch(() => {
      const loc = clientLocations.get(id);
      if (loc) {
        loc.addressStatus = "error";
      }
    })
    .finally(() => pendingAddressLookups.delete(key));

  pendingAddressLookups.set(key, lookup);
}

function broadcastToClients(command) {
  const payload = `data: ${JSON.stringify({ command })}\n\n`;
  let sentCount = 0;
  for (const client of browserClients) {
    try {
      client.write(payload);
      if (typeof client.flush === "function") client.flush();
      sentCount++;
    } catch (e) {
      browserClients.delete(client);
    }
  }
  return sentCount;
}

async function sendFcmToAll(command, vibratePattern) {
  if (!firebaseAdminReady || clientTokens.size === 0) return 0;
  const tokens = Array.from(clientTokens);
  let success = 0;
  for (const token of tokens) {
    try {
      await admin.messaging().send({
        token,
        data: { command, pattern: JSON.stringify(vibratePattern || []) },
        android: {
          priority: "high",
          notification: {
            channelId: "vibrate_channel",
            priority: "max",
            defaultVibrateTimings: false,
            vibrateTimingsMillis: vibratePattern && vibratePattern.length > 0
              ? vibratePattern.map(String)
              : ["300","80","300","80","300"],
          },
        },
        webpush: {
          headers: { Urgency: "high" },
        },
      });
      success++;
      console.log(`FCM sent OK: ${command} → token ...${token.slice(-10)}`);
    } catch (e) {
      console.error(`FCM error: ${e.code} — ${e.message}`);
      if (
        e.code === "messaging/registration-token-not-registered" ||
        e.code === "messaging/invalid-registration-token"
      ) {
        clientTokens.delete(token);
      }
    }
  }
  return success;
}

let firebaseAdminReady = initializeFirebaseAdmin();

app.get("/", (req, res) => res.redirect("/admin"));
app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.html")));
app.get("/client", (req, res) => res.sendFile(path.join(__dirname, "public", "client.html")));

app.get("/firebase-config", (req, res) => {
  const missingKeys = getMissingKeys(FIREBASE_WEB_CONFIG);
  const fcmWebReady = missingKeys.length === 0 && Boolean(FIREBASE_VAPID_KEY);
  res.json({
    firebaseConfig: FIREBASE_WEB_CONFIG,
    vapidKey: FIREBASE_VAPID_KEY,
    configured: fcmWebReady,
    adminConfigured: firebaseAdminReady,
    missingKeys,
  });
});

app.get("/api/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  browserClients.add(res);
  res.write(`data: ${JSON.stringify({ command: "connected" })}\n\n`);

  const keepAlive = setInterval(() => {
    res.write(`: ping\n\n`);
  }, 25000);

  req.on("close", () => {
    clearInterval(keepAlive);
    browserClients.delete(res);
  });
});

app.get("/api/status", (req, res) => {
  const missingKeys = getMissingKeys(FIREBASE_WEB_CONFIG);
  res.json({
    ok: true,
    browserClientCount: browserClients.size,
    tokenCount: clientTokens.size,
    firebaseAdminConfigured: firebaseAdminReady,
    firebaseWebConfigured: missingKeys.length === 0 && Boolean(FIREBASE_VAPID_KEY),
    vibrateState,
  });
});

app.post("/api/register-token", (req, res) => {
  const { token } = req.body;
  if (!token || typeof token !== "string") {
    return res.status(400).json({ success: false, message: "Token không hợp lệ." });
  }
  clientTokens.add(token);
  res.json({ success: true, tokenCount: clientTokens.size });
});

app.get("/api/vibrate-state", (req, res) => {
  res.json({ vibrating: vibrateState });
});

const PATTERN_HOLD = [300, 80, 300, 80, 300, 80, 300, 80, 300, 80, 300, 80, 300, 80, 300, 80, 300];
const PATTERN_SHORT = [400, 100, 400];
const PATTERN_LONG = [500, 150, 500, 150, 500, 150, 500, 150, 500, 150, 500, 150, 500];

app.post("/api/vibrate-start", async (req, res) => {
  vibrateState = true;
  const sentCount = broadcastToClients("vibrate-start");
  const fcmSent = await sendFcmToAll("vibrate-start", PATTERN_HOLD).catch(() => 0);

  if (sentCount === 0 && clientTokens.size === 0) {
    return res.status(400).json({
      success: false,
      message: "Chưa có client. Hãy mở /client trên điện thoại trước.",
    });
  }
  res.json({ success: true, sentCount, fcmSent });
});

app.post("/api/vibrate-keepalive", async (req, res) => {
  if (!vibrateState) return res.json({ success: false, message: "Không ở trạng thái rung." });
  broadcastToClients("vibrate-start");
  const fcmSent = await sendFcmToAll("vibrate-start", PATTERN_HOLD).catch(() => 0);
  res.json({ success: true, fcmSent });
});

app.post("/api/vibrate-stop", async (req, res) => {
  vibrateState = false;
  broadcastToClients("vibrate-stop");
  await sendFcmToAll("vibrate-stop", []).catch(() => {});
  res.json({ success: true, message: "Đã dừng rung." });
});

app.post("/api/vibrate-short", async (req, res) => {
  broadcastToClients("vibrate-start");
  await sendFcmToAll("vibrate-short", PATTERN_SHORT).catch(() => {});
  setTimeout(() => broadcastToClients("vibrate-stop"), 900);
  res.json({ success: true });
});

app.post("/api/vibrate-long", async (req, res) => {
  broadcastToClients("vibrate-start");
  await sendFcmToAll("vibrate-long", PATTERN_LONG).catch(() => {});
  setTimeout(() => broadcastToClients("vibrate-stop"), 5000);
  res.json({ success: true });
});

app.post("/api/send-vibrate", (req, res) => {
  const sentCount = broadcastToClients("vibrate-start");
  setTimeout(() => broadcastToClients("vibrate-stop"), 1500);
  res.json({ success: true, browserSentCount: sentCount });
});

// ===== ĐỊNH VỊ GPS =====
app.post("/api/update-location", (req, res) => {
  const { id, lat, lng, accuracy, label, platform, userAgent } = req.body;
  if (!id || lat === undefined || lng === undefined) {
    return res.status(400).json({ success: false });
  }
  const parsedLat = parseFloat(lat);
  const parsedLng = parseFloat(lng);
  const parsedAccuracy = parseFloat(accuracy) || 0;
  if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
    return res.status(400).json({ success: false });
  }
  const previous = clientLocations.get(id) || {};
  clientLocations.set(id, {
    lat: parsedLat,
    lng: parsedLng,
    accuracy: parsedAccuracy,
    label: label || id.slice(0, 6),
    platform: platform || previous.platform || "",
    userAgent: userAgent || previous.userAgent || "",
    address: previous.address || "Đang cập nhật địa chỉ...",
    addressUpdatedAt: previous.addressUpdatedAt || null,
    addressStatus: previous.addressStatus || "loading",
    timestamp: Date.now(),
  });
  updateAddressForClient(id, parsedLat, parsedLng);
  res.json({ success: true });
});

app.get("/api/locations", (req, res) => {
  const now = Date.now();
  const result = [];
  for (const [id, loc] of clientLocations.entries()) {
    if (now - loc.timestamp < 30000) { // chỉ lấy vị trí cập nhật trong 30 giây
      result.push({ id, ...loc });
    } else {
      clientLocations.delete(id);
    }
  }
  res.json(result);
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server đang chạy tại port ${PORT}`);
  console.log(`Admin: http://localhost:${PORT}/admin`);
  console.log(`Client: http://localhost:${PORT}/client`);
  console.log(`Firebase Admin: ${firebaseAdminReady ? "OK" : "CHƯA CẤU HÌNH"}`);
  const missingKeys = getMissingKeys(FIREBASE_WEB_CONFIG);
  if (missingKeys.length > 0 || !FIREBASE_VAPID_KEY) {
    console.log("FCM Push (tắt màn hình): chưa đầy đủ — cần FIREBASE_API_KEY, FIREBASE_APP_ID, FIREBASE_VAPID_KEY");
  } else {
    console.log("FCM Push: SẴN SÀNG");
  }
});
