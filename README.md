# Resolve

A local resolution tracker with email-and-password accounts, a weekly check-in grid, and a circular completion chart.

## Live demo

[Open Resolve](https://resolutionsproject.onrender.com)

## Run locally

Use Node.js 22.13 or later. Install dependencies before starting Resolve.

```sh
npm ci
npm start
```

Open [http://localhost:3000](http://localhost:3000). Select **Create account** to start a tracker or **Sign in** to return to yours. Account trackers start empty and save in the server's SQLite database under `data/`.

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

If your verified Google email matches an existing password account, enter your Resolve password once to link them. You can then sign in either way. Resolve renews your 30-day session when you reopen the app in the same browser. Signing out revokes that session.

Use the **Week**, **Month**, and **Year** buttons to switch views. Click a month or week card to drill down. Tick an empty box to log a check-in. Untick the checked box to undo one. You can log multiple check-ins on any day within a resolution’s dates. Progress shows your total check-ins and how many count toward your scheduled targets.

Open **Theme** in the header to choose a pastel palette. Each account starts in white and restores its saved palette when you sign in, including on another device.

## Google Calendar

In the same Google Cloud project used for Google sign-in, [enable the Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com). In Google Auth Platform under **Data Access**, add `https://www.googleapis.com/auth/calendar.app.created`. Calendar setup uses the same OAuth client and callback URL as Google sign-in.

Open **Progress → Google Calendar**, turn on sync and choose a Google account. Resolve sends your own resolutions to a separate **Resolve** calendar. Sync includes previous dates and upcoming schedules across all filters. Flexible weekly resolutions appear on the first eligible day of the week. Check-ins logged outside a scheduled occurrence also appear on their recorded dates.

Choose **Sync now** to verify the Resolve calendar and restore missing dates, including individually cancelled dates in a scheduled series. Turn the switch off to pause updates and leave existing events in place.

External Google OAuth apps in **Testing** issue Calendar refresh tokens that expire after seven days, at which point you can reconnect. For public access, set the OAuth audience to **External** and publish the app **In production**. Complete Google verification for any Calendar scopes that require it so the unverified-app user cap does not block new users. [Google OAuth audience and publishing status](https://support.google.com/cloud/answer/15549945). Changing the OAuth client secret requires calendar users to reconnect.

## Friends

Choose a unique username after signing in, or choose one later in Settings. Select **Send friend request** on a profile, send a request by username or create an invite link and use **Copy invite** to paste the message into a text. A username request becomes a friendship when the other person accepts it. An invite link opens on Weekly check-in and prompts recipients to create an account and choose a username if needed. The link expires after seven days. Open **Chat** to see your friends and pending requests.

In **Friend resolutions**, choose a friend from the side column and open **Manage sharing**. Check the resolutions you want that friend to see. Friends can see the title, category, and dates of the selected resolutions. Uncheck a pending resolution and save to withdraw its invitation. Once a friend accepts, use **Leave shared resolution** to leave. If the creator leaves, anyone who accepted keeps a personal copy in their planner. If an invited friend leaves, the creator and other participants keep their access. Sunflower progress cards show each person’s weekly completion for accepted shared resolutions. Individual check-in dates stay private.

Use **New friend resolution** to create a resolution from the **Friend resolutions** tab. Choose the friends who should see it under **Share with**. Each friend gets an invitation on **Weekly check-in**. Once they accept, the resolution appears in both weekly planners for its scheduled dates, labeled with the other person’s username. The recipient sees the schedule, and the creator manages the resolution and check-ins. Existing shares also require acceptance after the update.

Share invites from the same hosted Resolve site your friends use. Links from `localhost` work on your own device.

In **Chat**, choose an accepted friend to open your conversation. Conversations are visible to the two participants and refresh while Chat is open. **Share invite** and **Copy invite** both include the full invitation text and link.

### Feedback inbox

Signed-in users can select **Give feedback** in the footer or About Resolve. The database stores the message, submission time and the signed-in account’s email for replies. Feedback stays in the app. The inbox in Settings loads the newest 20 entries first and offers older pages. Selecting a reply address opens the owner's email app.

Inbox access is specific to each database. When setting up a separate deployment, verify the intended owner’s account ID in that database and add that ID to the `feedback_owner` table using the database console. Avoid copying IDs between environments. Removing the row revokes inbox access.

### Friend notification emails

Resolve queues friend request emails as soon as a request is sent. Message reminders are eligible after a message stays unread for at least 24 hours. Both emails link to **Chat**, and message reminders open the relevant conversation. **Unsubscribe** turns off both types of email for that address.

To enable delivery, set these variables in the hosted service’s environment. Create a sending API key and use a sender on a verified domain. [Resend domain setup](https://resend.com/docs/dashboard/domains/introduction)

```dotenv
RESEND_API_KEY=your_sending_api_key
RESOLVE_EMAIL_FROM="Resolve <notifications@your-domain.example>"
RESOLVE_PUBLIC_URL=https://resolutionsproject.onrender.com
```

Resolve checks for reminders once a minute while the server is running. If the host spins down, queued notifications and overdue reminders are checked when it starts again.

## Render deployment

Create a **Free Web Service** from the GitHub repository using the Node runtime and the `main` branch. Set the build command to `npm ci` and the start command to `npm start`. In the service’s **Environment** tab, set `HOST=0.0.0.0` and `COOKIE_SECURE=1`.

To enable Google sign-in on the deployed app, add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in Render’s **Environment** tab. Set `GOOGLE_REDIRECT_URI` to `https://resolutionsproject.onrender.com/auth/google/callback` and register that same URL under **Authorized redirect URIs** for the matching OAuth client in Google Cloud. Render's public URL supplies the callback origin when `GOOGLE_REDIRECT_URI` is unset. Use **Save and deploy**, then test **Sync with Google Calendar** with a Google account outside the project's test-user list. Add a scheduled resolution and verify that it appears in the **Resolve** calendar.

Render uses HTTPS-only session cookies. Existing hosted users may need to sign in again after the cookie name changes. If Google Safe Browsing flags the site, check [Search Console’s Security Issues report](https://support.google.com/webmasters/answer/9044101) for affected URLs. After deploying and confirming the fix on those URLs, request a review in that report.

If you create a new Render service for a shorter URL, use the exact hostname Render assigns. Update the demo link above and the Google redirect URI in both Render and Google Cloud.

Render’s free filesystem is temporary. Account data in SQLite can be lost when the service spins down, restarts, or redeploys. Guest check-ins stay in the same browser.

[Render deployment guide](https://render.com/docs/your-first-deploy) · [Free tier limits](https://render.com/docs/free)


### Keep data on Render Free with Turso

Resolve uses a local SQLite file by default. Set both Turso credentials to use the hosted database instead. Render Free can still take time to wake up, while the Turso database persists across deploys.

1. Before deploying, select the SQLite backup that contains the accounts and history you want to keep. A local backup only contains data from that local database. If the live Render service contains newer data, preserve a copy before replacing the service's database.
2. Install the [Turso CLI](https://docs.turso.tech/cli/installation), sign in, and import the SQLite backup into a new database. Replace the file path below if you have a newer source.
   ```sh
   turso auth login
   turso db create resolve --from-file ./data/resolve-turso-import.sqlite --wait
   turso db shell resolve "SELECT count(*) AS accounts FROM accounts;"
   turso db show resolve --url
   turso db tokens create resolve
   ```
3. In the existing Render service's **Environment** tab, set `TURSO_DATABASE_URL` to the database URL, `TURSO_AUTH_TOKEN` to the token, and `TURSO_REQUIRED=1` to prevent a deployment from falling back to temporary storage if the credentials are missing. Keep the token and SQLite backup private. Keep the existing Google OAuth settings for the hosted app.
4. After the environment variables and updated app are deployed, sign in, confirm the expected data is present, then verify a new check-in survives another deploy.

[Turso SQLite import docs](https://docs.turso.tech/cli/db/create#examples)

## Resolve start page and Chrome new tab

Use `/start` as a browser startup URL. The dashboard uses the current Resolve session. Wallpaper choices and custom photos stay in browser storage. Selecting a built-in background clears the saved custom photo.

Run `node build-extension.mjs` with zip installed to build `dist/resolve.zip`. The production package only requests access to resolutionsproject.onrender.com. The server permits browser-extension writes only for the two check-in actions and kudos from the configured Chrome ID. The server defaults to Chrome Web Store ID `flindgjejejdnjmdcjloffdnpjemgkno`. The `RESOLVE_EXTENSION_ID` environment variable overrides this default for testing. Smoke-test the registered build with a signed-in test account before submission. An unpacked development install has its own ID. Never use that ID in production. Submit the listing with screenshots, privacy disclosures and the host permission explanation. Sign-in, check-ins, shared challenges, avatars and leaderboard use Resolve's existing APIs.
