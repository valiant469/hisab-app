# Deploy Hisab ₹ for Free (Turso Cloud SQLite + Render Free Tier)

Because Render's free tier wipes local files on restart, Hisab ₹ uses **Turso** (free cloud SQLite) in production and falls back to local `data/hisab.sqlite` when running on your PC.

## Step 1: Create a Free Turso Database (1 minute)
1. Sign up at https://turso.tech (free plan, no credit card).
2. Create a database (e.g. `hisab`).
3. Copy:
   - **Database URL** (`libsql://...turso.io`)
   - **Auth Token** (create a Read & Write token)

## Step 2: Deploy to Render Free Tier (2 minutes)
1. Push the `hisab-app` folder to a GitHub repository (private or public).
2. Go to https://dashboard.render.com → **New +** → **Web Service** (or **Blueprint** using `render.yaml`).
3. Set:
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npm run start`
   - **Plan:** `Free`
4. Under **Environment Variables**, add:
   - `NODE_ENV` = `production`
   - `TURSO_DATABASE_URL` = *(your `libsql://...` URL from Turso)*
   - `TURSO_AUTH_TOKEN` = *(your Turso token)*
5. Click **Deploy Web Service**.

Once live, open the `https://...onrender.com` link on your **Android** or **iOS** phone and tap **Add to Home Screen / Install App**!
