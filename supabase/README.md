# Setting up cloud sync (Supabase)

This takes about 10 minutes and costs nothing. You only do it once. Afterwards, BucketList on your
Windows PC, iPhone and Android phone all show the same data.

You'll need a web browser and an email address. You won't need to install anything.

---

## 1. Create a free Supabase account and project

1. Go to **https://supabase.com** and click **Start your project**. Sign up (GitHub sign-in or email both work).
2. Click **New project**.
3. Fill in:
   - **Name:** `BucketList`
   - **Database password:** click **Generate a password**, then save it in your password manager.
     The app never uses it, but you need it if you ever contact Supabase support.
   - **Region:** **Southeast Asia (Singapore)**
   - **Plan:** Free
4. Click **Create new project** and wait 1–2 minutes until the dashboard is ready.

## 2. Create the database table

1. In the left menu, open **SQL Editor**.
2. Click **New query** (or the **+** button).
3. Open the file `supabase/schema.sql` from this project. Select all of its text, copy it,
   and paste it into the editor.
4. Click **Run** (or press Ctrl+Enter). You should see **"Success. No rows returned"**.

Running it a second time is safe. It never deletes data.

## 3. Turn on sign-in with an email code

BucketList signs you in with a **6-digit code** sent to your email. There's no password to remember.

1. Left menu → **Authentication** → **Sign In / Providers** (older dashboards call it **Providers**).
   Make sure **Email** is **enabled**. It is on by default.
   - If you see **Email OTP Length**, set it to **6**.
   - Leave **Confirm email** switched on.
2. Left menu → **Authentication** → **Emails** (sometimes called **Email Templates**).
   You'll change **two** templates so they show the code instead of only a link:
   - **Magic Link** (sent when you sign in again). Replace the message body with:
     ```html
     <h2>Your BucketList sign-in code</h2>
     <p>Enter this code in the app:</p>
     <p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
     <p>The code expires in 1 hour. If you didn't ask for it, ignore this email.</p>
     ```
   - **Confirm signup** (sent the very first time). Replace the body with the same text.
   - Click **Save** after each one.

> **Good to know:** Supabase's built-in email sender is limited to a few emails per hour. If a
> code doesn't arrive, wait a few minutes and tap **Resend**. You only sign in once per device,
> so this rarely matters.

## 4. Allow the app's web addresses

Left menu → **Authentication** → **URL Configuration**:

1. **Site URL:** `https://fahmimafi95.github.io/BucketList/`
2. Under **Redirect URLs**, click **Add URL** and add each of these, one at a time:
   - `https://fahmimafi95.github.io/BucketList/`
   - `http://localhost:5173/BucketList/`
3. Click **Save**.

## 5. Copy the two values the app needs

1. Click **Connect** at the top of the dashboard, or go to **Project Settings** (gear icon) →
   **Data API** / **API Keys**.
2. Copy these two values:
   - **Project URL**, which looks like `https://abcdefghijkl.supabase.co`
   - **Publishable key**, which starts with `sb_publishable_…`. Older projects show it as the
     **anon public** key, a long text starting with `eyJ…`. Either one works.
3. Send both values to the developer (or paste them into `src/config.ts` as `SUPABASE_URL` and
   `SUPABASE_ANON_KEY`).

Both values are **safe to share**. They're public by design, and the database only lets each
signed-in person see their own rows. **Never** share the **secret** / **service_role** key or the
database password.

## 6. Sign in on each device

Open BucketList → **Settings** → **Sign in to sync** → enter your email → type the 6-digit code from
the email. Do this on each device with the **same email**.

- On the first device, the data already in the app is uploaded to your account.
- On the other devices, anything already in the app is merged with your cloud data. When the same
  item was changed in two places, the most recent change wins.
- The app keeps working offline. Changes sync automatically when you're back online.

---

## Things to know about the free plan

- **Pausing:** Supabase pauses free projects after about a week with no activity. If sync stops
  working after a long break, log in to supabase.com and click **Restore project**. No data is lost.
- **Backups:** the free plan has no automatic cloud backups. Keep using **Settings → Export backup**
  now and then.

---

## Google sign-in: not used

The app only uses email codes, so you don't need to set up Google. (The code supports Google
sign-in in case you ever want it, but it needs a Google Cloud project, and the owner chose not to set it up.)
