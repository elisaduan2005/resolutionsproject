# Resolve

A local resolution tracker with email-and-password accounts, a weekly check-in grid, and a circular completion chart.

## Run locally

Use Node.js 22.13 or later. No dependency installation is required.

```sh
npm start
```

Open [http://localhost:3000](http://localhost:3000). Select **Sign in → Create account** to start a private tracker. The guest view includes sample resolutions and saves changes in the current browser. Account trackers start empty and save in the server's SQLite database under `data/`.

Choose a duration and one of the repeat options. For **Custom interval**, set **Repeat every** to a number of days or weeks. Custom intervals count forward from the start date. Use **Jump to date** to edit past or future check-ins, and click a resolution name to change its dates or schedule.

Accounts use an email address as the sign-in identifier. The local app does not send email verification or password reset messages.

## Google sign-in

1. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) and create or select a Google Cloud project.
2. If prompted to set up Google Auth Platform, click **Get started**. Enter **Resolve** as the app name, select your support email, choose **External** for personal Gmail accounts, and enter your contact email.
3. If the app is in **Testing**, open **Audience** and add your Gmail address under **Test users** if the console offers that option.
4. Open [Clients](https://console.cloud.google.com/auth/clients). Click **Create client**, select **Web application**, and name it **Resolve Local**.
5. Under **Authorized redirect URIs**, click **Add URI**, enter `http://localhost:3000/auth/google/callback`, and click **Create**. Copy the Client ID and Client secret from the created client.
6. In the same folder as this README, create a file named `.env` and replace the placeholders with your values. This file is ignored by Git and is read by `npm start`.

   ```dotenv
   GOOGLE_CLIENT_ID=paste_client_id_here
   GOOGLE_CLIENT_SECRET=paste_client_secret_here
   ```

7. If the server is running, stop it with **Ctrl+C**, then run `npm start` again. Open [http://localhost:3000](http://localhost:3000), click **Sign in → Continue with Google**, and choose your Gmail account.

If you see `redirect_uri_mismatch`, check that the authorized redirect URI matches the address in step 5 exactly. For a different origin, register that callback in Google Cloud and set `GOOGLE_REDIRECT_URI` to the same value. Use `COOKIE_SECURE=1` when serving over HTTPS.

Google accounts and existing email/password accounts are kept separate. An email already registered with a password continues to use password sign-in.

Use the **Week**, **Month**, and **Year** buttons to switch views. Click a month or week card to drill down. Charts count scheduled check-ins in the selected period. A flexible weekly check-in belongs to the first eligible date of the week until you check it off, then it belongs to the date you checked.

The site starts in white. Open **Theme** in the header to choose a pastel palette. Your choice is saved in the current browser.
