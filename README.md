# 🎅 Skartio Secret Santa – Wishlist

A static website (`index.html`, `styles.css`, `app.js`, `config.js`) where the 18 participants share gift wishlists for their Secret Santa. Wishlists are stored in a shared **Firebase Firestore** database, so everyone sees the same, always up-to-date information.

- Fixed member list (no new members can be added); edit `MEMBERS` in `app.js` if ever needed.
- Up to 3 gift ideas per person.
- One wishlist per member (stored under their name), so duplicates are impossible.
- Each member protects their wishlist with a 4‑digit PIN, chosen the first time they save. The PIN is stored (hashed, never in plain text) in Firebase with their wishlist, so it works from any device.
- Live updates: when anyone saves, every open page refreshes automatically.

## Set up the shared database (free, ~5 minutes)

1. Go to <https://console.firebase.google.com> → **Add project** (Google Analytics not needed).
2. **Build → Firestore Database → Create database** (any region, start in production mode).
3. Open the **Rules** tab, paste the following and click **Publish**:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /wishlists/{member} {
         allow read: if true;
         allow write: if request.resource.data.items is list
                      && request.resource.data.items.size() > 0
                      && request.resource.data.items.size() <= 3
                      && request.resource.data.pinHash is string
                      // once a PIN is set, it can't be replaced from the website
                      && (resource == null
                          || !('pinHash' in resource.data)
                          || request.resource.data.pinHash == resource.data.pinHash);
       }
     }
   }
   ```

4. **Project settings (⚙️) → General → Your apps → Web (`</>`)**: register an app and copy the `firebaseConfig` values.
5. Paste them into `config.js`:

   ```js
   firebase: {
     apiKey: "…",
     authDomain: "…",
     projectId: "…",
     storageBucket: "…",
     messagingSenderId: "…",
     appId: "…",
   },
   ```

Until this is done, the site still works but saves only in your own browser.

## Run locally

```bash
python3 -m http.server 8080   # then visit http://localhost:8080
```

## Deploy

Upload the folder to any static host: Netlify (drag & drop the folder at app.netlify.com/drop), GitHub Pages, Vercel or Firebase Hosting. Share the link with everyone.

## Is the Firebase config in `config.js` secret?

No. Anyone who opens the site can see it (that's true for every Firebase website), and that's fine: it only identifies your project. What protects the data is the **Rules** from step 3. Optional extra: in Google Cloud Console → APIs & Services → Credentials, restrict the API key to your site's domain.

## PIN notes

- **Forgot PIN?** In the Firebase console → Firestore → `wishlists` → open the member's document and delete the `pinHash` field. Their wishlist stays; they set a new PIN on their next save.
- The PIN is a friendly lock suited to an office Secret Santa, not bank-grade security: the check runs in the browser, so a technical person could get around it.
