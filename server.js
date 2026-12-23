// WhatsApp Full DP prototype — Sheikh Ali
// Flow: number + photo -> pairing code -> user pairs (Linked Devices)
//       -> DP set with ORIGINAL aspect ratio (no square crop)
//       -> immediate logout + session/photo delete. Nothing is stored.
const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const sharp = require('sharp');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} = require('@whiskeysockets/baileys');

const app = express();
app.set('trust proxy', 1);
// Vercel page (full-dp-by-sheikhali.vercel.app) Render backend ko call karti hai
app.use((req, res, next) => {
  const origin = req.headers.origin || '';
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '14mb' })); // base64 photo, max ~10MB image
app.use(express.static(path.join(__dirname, 'public')));

const sessions = new Map(); // id -> {status, code, error, sock, dir, timer}
const SESSION_TTL_MS = 3 * 60 * 1000; // pairing window

// --- image: original shape rakho, sirf 720x720 ke andar scale (MD bot fullpp jaisa) ---
async function prepareFullDp(buffer) {
  const meta = await sharp(buffer).metadata();
  if (!meta.width || !meta.height) throw new Error('Photo parhi nahi gayi, doosri photo try karein');
  const img = await sharp(buffer)
    .rotate() // EXIF orientation seedha
    .resize(720, 720, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 92 })
    .toBuffer();
  const preview = await sharp(buffer)
    .rotate()
    .resize(96, 96, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 70 })
    .toBuffer();
  const out = await sharp(img).metadata();
  return { img, preview, width: out.width, height: out.height, origWidth: meta.width, origHeight: meta.height };
}

// --- raw IQ stanza: updateProfilePicture square crop karta hai, ye wala nahi ---
async function setFullDp(sock, img, preview) {
  await sock.query({
    tag: 'iq',
    attrs: { to: 's.whatsapp.net', type: 'set', xmlns: 'w:profile:picture' },
    content: [
      { tag: 'picture', attrs: { type: 'image' }, content: img },
      { tag: 'picture', attrs: { type: 'preview' }, content: preview },
    ],
  });
}

function cleanup(id) {
  const s = sessions.get(id);
  if (!s) return;
  clearTimeout(s.timer);
  try { s.sock?.ws?.close(); } catch {}
  try { fs.rmSync(s.dir, { recursive: true, force: true }); } catch {}
  sessions.delete(id);
}

app.get('/health', (_req, res) => res.json({ ok: true, tool: 'full-dp', by: 'Sheikh Ali' }));

app.post('/api/start', async (req, res) => {
  try {
    const phone = String(req.body.phone || '').replace(/\D/g, '');
    if (!/^\d{10,15}$/.test(phone)) return res.status(400).json({ error: 'Number country code ke sath likhein, maslan 923143702270' });
    if (!req.body.consent) return res.status(400).json({ error: 'Pehle razamandi wala box tick karein' });
    const b64 = String(req.body.image || '').replace(/^data:image\/\w+;base64,/, '');
    if (!b64) return res.status(400).json({ error: 'Photo select karein' });
    const buffer = Buffer.from(b64, 'base64');
    if (buffer.length > 10 * 1024 * 1024) return res.status(400).json({ error: 'Photo 10MB se choti rakhein' });

    const prepared = await prepareFullDp(buffer); // photo memory mein hi, disk par nahi
    const id = crypto.randomUUID();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fulldp-'));
    const session = { status: 'connecting', code: null, error: null, sock: null, dir, timer: null, size: `${prepared.width}x${prepared.height}` };
    sessions.set(id, session);
    session.timer = setTimeout(() => { session.status = 'expired'; cleanup(id); }, SESSION_TTL_MS);

    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));

    async function connect(firstTime) {
      const { state, saveCreds } = await useMultiFileAuthState(dir);
      const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        browser: ['Full DP by Sheikh Ali', 'Chrome', '1.0'],
        syncFullHistory: false,
        markOnlineOnConnect: false,
      });
      session.sock = sock;
      sock.ev.on('creds.update', saveCreds);

      if (firstTime) {
        // pairing code (QR nahi — mobile par asaan)
        setTimeout(async () => {
          try {
            if (!sock.authState.creds.registered) {
              const code = await sock.requestPairingCode(phone);
              session.code = code?.match(/.{1,4}/g)?.join('-') || code;
              session.status = 'waiting_pair';
            }
          } catch (e) {
            session.status = 'error';
            session.error = 'Pairing code nahi bana. Number check kar ke dobara try karein.';
            setTimeout(() => cleanup(id), 5000);
          }
        }, 1500);
      }

      sock.ev.on('connection.update', async (u) => {
        if (u.connection === 'open') {
          try {
            session.status = 'setting_dp';
            await setFullDp(sock, prepared.img, prepared.preview);
            session.status = 'done';
          } catch (e) {
            session.status = 'error';
            session.error = 'DP set nahi hui: ' + (e.message || e);
          } finally {
            // DP lagte hi foran disconnect + session delete — bot connect nahi rehta
            try { await sock.logout(); } catch {}
            setTimeout(() => cleanup(id), 3000);
          }
        } else if (u.connection === 'close') {
          const code = u.lastDisconnect?.error?.output?.statusCode;
          if (session.status === 'done' || session.status === 'error') return;
          if (code === DisconnectReason.restartRequired) {
            // pairing ke baad WhatsApp restart mangta hai — wahi session dobara connect
            connect(false).catch(() => {});
          } else if (code === DisconnectReason.loggedOut) {
            session.status = 'error';
            session.error = 'WhatsApp ne session band kar diya. Dobara try karein.';
            setTimeout(() => cleanup(id), 5000);
          }
        }
      });
    }
    await connect(true);

    res.json({ id, size: session.size, orig: `${prepared.origWidth}x${prepared.origHeight}` });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Server error' });
  }
});

app.get('/api/status/:id', (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s) return res.json({ status: 'gone' });
  res.json({ status: s.status, code: s.code, error: s.error, size: s.size });
});

app.post('/api/cancel/:id', (req, res) => { cleanup(req.params.id); res.json({ ok: true }); });

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Full DP prototype on port', PORT));
