// ─────────────────────────────────────────────────────────────────────────────
//  Secret Santa Wishlist – configuration
// ─────────────────────────────────────────────────────────────────────────────
//
//  SHARED DATA (recommended):
//  To let every member see the same wishlists, paste your Firebase web config
//  below (Firebase console → Project settings → Your apps → Web app).
//  See README.md for the 5-minute setup.
//
//  If `firebase` is left as null, the site still works but saves data only in
//  the current browser (useful for trying it out, NOT shared with others).
// ─────────────────────────────────────────────────────────────────────────────

window.WISHLIST_CONFIG = {
  firebase: {
  apiKey: "AIzaSyArIkrbMLvwAFcHTlllkw2HEfjvJvj4Mdc",
  authDomain: "skartiosanta.firebaseapp.com",
  projectId: "skartiosanta",
  storageBucket: "skartiosanta.firebasestorage.app",
  messagingSenderId: "867569439164",
  appId: "1:867569439164:web:570506fa77a8ffaf4fdbb9"
},

  // Firestore collection name used to store wishlists.
  collection: 'wishlists',
};
