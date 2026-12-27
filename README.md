# Self-Hosting Plated (Installation Guide)

Deploy your own personal, mobile-first instance of **Plated** in about 10 minutes using **GitHub**, **Netlify**, and **Firebase**—all on free tiers with zero build tools or servers to maintain.

---

## Repository Structure

```text
Plated-Recipes/
├── index.html                        # Complete mobile-first web app (UI, Firebase sync, cooking mode)
├── INSTALL.md                        # This setup guide
├── install.html                      # Styled web version of this guide
└── netlify/
    └── functions/
        └── parse-recipe.mjs          # Zero-dependency Netlify Function served at /api/parse-recipe
```

---

## Prerequisites (All Free)

* **GitHub account** — to fork and store your own copy of the code.
* **Netlify account** — for free HTTPS hosting and the serverless URL recipe parser.
* **Firebase account (Spark Plan)** — free cloud database and authentication (no credit card required).
* *(Optional, recommended)* **Scrape.do account** — free tier (1,000 requests/month, no credit card) so Plated can import from strict recipe sites (like Allrecipes and Budget Bytes) that block cloud server IPs.

---

## Step 1: Fork the Repository

1. Click **Fork** in the top-right corner of this GitHub repository to create your own copy.
2. *(Optional)* If you want to test Plated locally before setting up Firebase, you can open `index.html` directly in a browser—it runs immediately in **Local Mode** using `localStorage`.

---

## Step 2: Set Up Firebase (Cloud Database & Login)

1. Go to the [Firebase Console](https://console.firebase.google.com/) and click **Create a project**.
2. Name it (e.g., `plated-recipes`), disable Google Analytics if you prefer, and finish creation. It starts on the free **Spark plan**.

### Enable Realtime Database
1. In the left sidebar, go to **Build → Realtime Database** and click **Create Database**.
2. Choose your region and start in **Locked mode**.
3. Open the **Rules** tab, paste one of the rulesets below, and click **Publish**:

**Option A (Recommended) — Owner / Household Email Whitelist (only Whitelisted emails can view or edit):**
```json
{
  "rules": {
    ".read": "auth != null && (auth.token.email === 'you@example.com' || auth.token.email === 'partner@example.com')",
    ".write": "auth != null && (auth.token.email === 'you@example.com' || auth.token.email === 'partner@example.com')"
  }
}
```

**Option B — Fully private (anyone signed in can view or edit):**
```json
{
  "rules": {
    ".read": "auth != null",
    ".write": "auth != null"
  }
}
```

### Enable Authentication
1. Go to **Build → Authentication** and click **Get started**.
2. Under **Sign-in method**, enable **Email/Password** and **Google**, then click **Save**.

### Copy Your `firebaseConfig` into `index.html`
1. Click the gear icon next to **Project Overview** → **Project settings**.
2. Scroll to **Your apps**, click the **`</>` (Web)** icon, give it a nickname (`Plated`), and click **Register app** (skip Firebase Hosting).
3. Under **SDK setup and configuration**, select **Config** and copy the `firebaseConfig` object.
   * *Check:* Make sure a `databaseURL` line (ending in `.firebaseio.com` or `.firebasedatabase.app`) is included. If it's missing, copy the URL from the top of **Build → Realtime Database → Data**.
4. Open `index.html` in your forked GitHub repo, find `const FIREBASE_CONFIG = { ... }` near the top of the `<script type="module">` section, paste your values, and commit the change.

---

## Step 3: Deploy to Netlify

1. Log in to [Netlify](https://app.netlify.com/) and click **Add new project → Import an existing project → GitHub**.
2. Select your forked **Plated** repository.
3. Confirm the build settings:
   * **Base directory:** *(leave blank)*
   * **Build command:** *(leave blank)*
   * **Publish directory:** `.` *(or leave blank)*
4. Click **Deploy**.

### Important: Whitelist `index.html` from Netlify's Secrets Scanner
Your first deploy may fail with **`Exposed secrets detected`**. This is a known false positive: Netlify's scanner flags Firebase's public Web `apiKey` (`AIza...`), which is designed to be public in browser code (your actual security comes from Firebase Database Rules and Authorized Domains).

1. In Netlify, go to **Project configuration → Environment variables → Add a variable**.
2. Set **Key** to `SECRETS_SCAN_OMIT_PATHS` and **Value** to `index.html`, then click **Create variable**.
3. *(Optional)* If GitHub also emails you a secret scanning alert for `index.html`, open your repo's **Security → Secret scanning alerts** tab and close it as **Won't fix**.

### Optional (Recommended): Add a Free Proxy Token for Blocked Recipe Sites
Many major recipe sites use Cloudflare or ad-network firewalls that block direct fetches from cloud servers (returning `HTTP 403`). Plated's parser tries a direct fetch first and only falls back to Scrape.do when a site returns `403` or `429`.

1. Sign up for a free account at [scrape.do](https://scrape.do/) and copy your API token.
2. In Netlify, go to **Project configuration → Environment variables → Add a variable**.
3. Set **Key** to `SCRAPE_DO_TOKEN` and **Value** to your token.
4. Make sure **All scopes** (or at least **Functions**) is checked, then save.
5. Go to **Deploys → Trigger deploy → Deploy site** so Netlify publishes with the new environment variables.

---

## Step 4: Authorize Your Domain for Google Sign-In

Without this step, tapping **Sign in with Google** will show `Firebase: Error (auth/unauthorized-domain)`.

1. Open [Firebase Console](https://console.firebase.google.com/) → **Authentication → Settings → Authorized domains**.
2. Click **Add domain** and enter your bare Netlify domain (e.g., `your-plated-site.netlify.app` — do **not** include `https://` or a trailing slash).
3. *(If using a custom domain later, add that domain here too.)*

---

## Step 5: Verify Your Installation

1. **Guest & Demo Flow:** Opening your live URL while signed out immediately displays the Sign In modal to keep your imported recipes private. Visitors can tap **See Demo** to preview Plated using the 4 built-in starter recipes (temporary and read-only to your cloud database), while signing in loads your private library.

2. **Test the URL Parser:** Visit the following link in your browser (replacing `your-plated-site` with your Netlify subdomain):
   ```text
   https://your-plated-site.netlify.app/api/parse-recipe?url=https://www.allrecipes.com/air-fryer-sweet-potato-chips-recipe-7510177
   ```
   You should see a JSON response containing `title`, `prepTime`, `cookTime`, `ingredients`, and `instructions`.
3. **Test Cloud Sync:** Open your live Plated site, tap **Sign In** in the top-right corner, and sign in with Google or Email. The status pill next to the logo should switch to green (**Cloud Synced**).

---

## Step 6 (Optional): iPhone "Save to Plated" Share Sheet Shortcut

Plated listens for `?import=<encoded-url>` on load, letting you send any recipe from Safari, Chrome, or social apps straight into Plated in two taps.

1. Open the Apple **Shortcuts** app on your iPhone and tap **+** to create a new shortcut.
2. Name it **Save to Plated**.
3. Tap the **(i)** info icon at the bottom, turn on **Show in Share Sheet**, and tap **Done**.
4. At the top of the editor, tap **Any** in *"Receive Any input from Share Sheet"*, tap **Clear**, and select only **URLs**.
5. Add these **3 actions** in exact order:
   1. **URL Encode:** Set to `Encode` **`Shortcut Input`**.
   2. **Text** *(use **Text**, not **URL**, so iOS doesn't convert `?` into `%3F`)*:
      Type `https://your-plated-site.netlify.app/?import=` and immediately insert the **`URL Encoded Text`** variable after `=`.
   3. **Open URLs:** Confirm it opens **`Text`** from Step 2.
6. Tap **Done**. On any recipe webpage in Safari, tap **Share → Save to Plated** to auto-open and import the recipe.

---

## Troubleshooting

| Issue | Cause & Fix |
| :--- | :--- |
| **Deploy failed: Exposed secrets detected** | Add `SECRETS_SCAN_OMIT_PATHS` = `index.html` in Netlify **Environment variables** and trigger a new deploy. |
| **This account is not authorized to view this library.** | You are signed in with an email that isn't listed in your Firebase Realtime Database rules. Add your email address to the whitelist in **Firebase Console** → **Realtime Database** → **Rules** and click **Publish**.
| **`404 Page Not Found` on `/api/parse-recipe`** | Verify the file path in GitHub is all lowercase (`netlify/functions/parse-recipe.mjs`) and that your latest Netlify deploy shows **Published**. |
| **`HTTP 403` when importing a recipe URL** | The target site blocks cloud server IPs. Add `SCRAPE_DO_TOKEN` in Netlify **Environment variables** (with **Functions** scope enabled) and redeploy, or use Plated's **Paste Text / HTML** tab. |
| **`auth/unauthorized-domain` on Google Sign-In** | Add your bare Netlify domain (`your-site.netlify.app`) under **Firebase Console → Authentication → Settings → Authorized domains**. |
| **iPhone Shortcut opens `?` as `%3Fimport=`** | Replace the **URL** action in Apple Shortcuts with a **Text** action so iOS doesn't double-encode the question mark. |