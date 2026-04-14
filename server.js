const express = require('express');
const cors = require('cors');
const path = require('path');
const admin = require('firebase-admin');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

let firebaseInitialized = false;

function initFirebase() {
  if (firebaseInitialized) return;
  try {
    const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT
      ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
      : null;

    if (serviceAccount) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      firebaseInitialized = true;
      console.log('Firebase Admin initialized.');
    } else {
      console.warn('FIREBASE_SERVICE_ACCOUNT env not set. FCM disabled.');
    }
  } catch (err) {
    console.error('Firebase init error:', err.message);
  }
}

initFirebase();

const deviceTokens = new Map();
const locationHistory = new Map();
const geocodeCache = new Map();

async function reverseGeocode(lat, lng) {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (geocodeCache.has(key)) return geocodeCache.get(key);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&accept-language=vi`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'AndroidVibrationApp/1.0' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const address = data.display_name || null;
    geocodeCache.set(key, address);
    return address;
  } catch {
    return null;
  }
}

app.post('/api/register', (req, res) => {
  const { token, deviceId, deviceInfo } = req.body;
  if (!token || !deviceId) {
    return res.status(400).json({ error: 'token and deviceId required' });
  }
  deviceTokens.set(deviceId, { token, deviceInfo: deviceInfo || {}, registeredAt: new Date().toISOString() });
  console.log(`Device registered: ${deviceId}`);
  res.json({ success: true });
});

app.get('/api/devices', (req, res) => {
  const list = [];
  deviceTokens.forEach((info, deviceId) => {
    const loc = locationHistory.get(deviceId);
    list.push({ deviceId, ...info, location: loc ? loc[loc.length - 1] : null });
  });
  res.json(list);
});

app.post('/api/locations', async (req, res) => {
  const { deviceId, latitude, longitude, accuracy, altitude, heading, speed, timestamp, deviceInfo } = req.body;
  if (!deviceId || latitude == null || longitude == null) {
    return res.status(400).json({ error: 'deviceId, latitude, longitude required' });
  }

  const address = await reverseGeocode(parseFloat(latitude), parseFloat(longitude));

  const entry = {
    latitude: parseFloat(latitude),
    longitude: parseFloat(longitude),
    accuracy: accuracy ? parseFloat(accuracy) : null,
    altitude: altitude ? parseFloat(altitude) : null,
    heading: heading ? parseFloat(heading) : null,
    speed: speed ? parseFloat(speed) : null,
    timestamp: timestamp || new Date().toISOString(),
    address,
    deviceInfo: deviceInfo || {},
  };

  if (!locationHistory.has(deviceId)) locationHistory.set(deviceId, []);
  const hist = locationHistory.get(deviceId);
  hist.push(entry);
  if (hist.length > 100) hist.shift();

  if (!deviceTokens.has(deviceId)) {
    deviceTokens.set(deviceId, { token: null, deviceInfo: deviceInfo || {}, registeredAt: new Date().toISOString() });
  }

  res.json({ success: true, address });
});

app.get('/api/locations', (req, res) => {
  const result = {};
  locationHistory.forEach((history, deviceId) => {
    const latest = history[history.length - 1];
    result[deviceId] = latest;
  });
  res.json(result);
});

app.get('/api/locations/:deviceId', (req, res) => {
  const { deviceId } = req.params;
  const history = locationHistory.get(deviceId) || [];
  res.json(history);
});

app.post('/api/vibrate', async (req, res) => {
  const { deviceId, duration, pattern, message } = req.body;

  if (!firebaseInitialized) {
    return res.status(503).json({ error: 'Firebase not initialized. Set FIREBASE_SERVICE_ACCOUNT env.' });
  }

  const targets = [];

  if (deviceId && deviceId !== 'all') {
    const device = deviceTokens.get(deviceId);
    if (!device || !device.token) {
      return res.status(404).json({ error: 'Device not found or no token' });
    }
    targets.push({ deviceId, token: device.token });
  } else {
    deviceTokens.forEach((info, id) => {
      if (info.token) targets.push({ deviceId: id, token: info.token });
    });
  }

  if (targets.length === 0) {
    return res.status(404).json({ error: 'No devices with tokens found' });
  }

  const results = [];
  for (const t of targets) {
    try {
      const messagePayload = {
        token: t.token,
        data: {
          type: 'VIBRATE',
          duration: String(duration || 1000),
          pattern: pattern ? JSON.stringify(pattern) : '',
          message: message || '',
        },
        android: {
          priority: 'high',
        },
      };
      const msgId = await admin.messaging().send(messagePayload);
      results.push({ deviceId: t.deviceId, success: true, messageId: msgId });
    } catch (err) {
      results.push({ deviceId: t.deviceId, success: false, error: err.message });
    }
  }

  res.json({ results });
});

app.post('/api/command', async (req, res) => {
  const { deviceId, command, payload } = req.body;

  if (!firebaseInitialized) {
    return res.status(503).json({ error: 'Firebase not initialized.' });
  }

  const targets = [];

  if (deviceId && deviceId !== 'all') {
    const device = deviceTokens.get(deviceId);
    if (!device || !device.token) {
      return res.status(404).json({ error: 'Device not found or no token' });
    }
    targets.push({ deviceId, token: device.token });
  } else {
    deviceTokens.forEach((info, id) => {
      if (info.token) targets.push({ deviceId: id, token: info.token });
    });
  }

  const results = [];
  for (const t of targets) {
    try {
      const messagePayload = {
        token: t.token,
        data: {
          type: command || 'COMMAND',
          ...(payload || {}),
        },
        android: { priority: 'high' },
      };
      const msgId = await admin.messaging().send(messagePayload);
      results.push({ deviceId: t.deviceId, success: true, messageId: msgId });
    } catch (err) {
      results.push({ deviceId: t.deviceId, success: false, error: err.message });
    }
  }

  res.json({ results });
});

app.use('/admin', express.static(path.join(__dirname, 'public/admin')));
app.use('/client', express.static(path.join(__dirname, 'public/client')));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/admin/index.html'));
});

app.get('/client', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/client/index.html'));
});

app.get('/', (req, res) => {
  res.redirect('/admin');
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Admin: http://localhost:${PORT}/admin`);
  console.log(`Client: http://localhost:${PORT}/client`);
});

module.exports = app;
