# WhatsApp Full DP — prototype (Sheikh Ali)

Original aspect-ratio WhatsApp DP, square crop ke baghair. MD bots (fullpp) wala tareeqa:
pairing code se kuch seconds pair → raw `w:profile:picture` IQ se DP set → foran logout,
session + photo delete. Photo disk par save nahi hoti (memory mein rehti hai).

## Chalana
```
npm install
npm start        # http://localhost:3000
```

## Sach / limits
- Photo shape asal rehti hai, lekin bari photo 720×720 ke andar scale hoti hai
  (exact original pixels lazmi nahi) — MD bots bhi yehi karte hain.
- Baileys official library nahi. Ban risk DP se nahi, bot ke connect rehne se hota hai;
  ye tool DP laga kar foran disconnect kar deta hai, phir bhi zero risk ka dawa nahi.
- Server chahiye (browser-only tool nahi ban sakta). Free server so sakta hai /
  band ho sakta hai — code apna hai, doosre server par dobara chal jayega.
- Pehla test test-number par karein, main number par nahi.
- Baar baar DP na badlein, WhatsApp unusual activity flag kar sakta hai.

## Free server options (Dec 2026 check)
- **Render free**: 750 hrs/month, 512MB, card nahi; 15 min idle par so jata hai,
  pehla user ~1 min wait karega. Sab se asaan shuruaat.
- **Railway free**: $5/month usage, card nahi; 5–10 min idle par sota hai.
- **Koyeb free**: 512MB, 1 ghanta idle; card + $29 hold mangta hai — skip.
Deploy: repo GitHub par → Render "New Web Service" → build `npm install`, start `npm start`.

## Deploy (Dec 23, 2026)
- Repo: `ladlasheikh2402/full-dp` (GitHub web UI se banana hai, connector 403 deta hai)
- Backend: Render free web service `full-dp-by-sheikhali` (render.yaml blueprint),
  URL `https://full-dp-by-sheikhali.onrender.com`, health `/health`
- Page: Vercel project `full-dp-by-sheikhali`, domain
  `https://full-dp-by-sheikhali.vercel.app`, output `public/`,
  `/api/*` rewrite Render backend par (vercel.json)
