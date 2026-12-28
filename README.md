# Home deficiencies

A phone-friendly web app for logging problems inside and outside a house: pick a location, take one or two photos, type or speak a note, then export a PDF or Excel report. Everyone who is invited shares one list.

The page is hosted on GitHub Pages. Google sign-in and the list (photos included) are in Firebase, on its free Spark plan. No card is needed.

## One-time setup

**Firebase** (https://console.firebase.google.com)

1. Create a project. Google Analytics is not needed.
2. **Authentication > Sign-in method:** turn on **Google** only.
3. **Firestore Database:** create a database in *production mode*. Pick a location near you; it cannot be changed later.
4. **Firestore Database > Rules:** replace everything with the contents of `firestore.rules`, then **Publish**.
5. **Firestore Database > Data:** start a collection named `members`. For the document ID use the admin's Google email in lowercase. Add one field: `role`, type string, value `owner`.
6. **Project settings > General > Your apps:** add a Web app and copy its `apiKey`, `authDomain`, `projectId` and `appId` into `firebase-config.js`.

**GitHub**

7. Put these files in a repository, then **Settings > Pages:** deploy from the `main` branch, root folder.
8. Back in Firebase, **Authentication > Settings > Authorized domains:** add `YOURNAME.github.io`.

## Using it

- Open the page in Chrome on a phone or computer and sign in with Google. Tap *Add to phone* to put it on the home screen like an app.
- The admin adds people under **People and account**. Only the admin can delete issues or manage people.
- For an authenticator code at sign-in, each person turns on 2-Step Verification in their own Google Account.

## Privacy

The values in `firebase-config.js` are public identifiers, not passwords. Access is enforced by Google sign-in and `firestore.rules`. Do not commit service account keys, or anyone's email address, to this repository. Voice notes use Chrome's speech recognition, which may send audio to Google to turn it into text.

## Files

| File | Purpose |
|---|---|
| `index.html` | Screens and reports |
| `cloud.js` | Sign-in, list, photos, people, voice |
| `firebase-config.js` | Your project's details |
| `firestore.rules` | Who can do what |
