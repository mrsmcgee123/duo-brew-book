# Duo Brew Book

Our shared coffee log for the De'Longhi Magnifica Duo, made to live on our iPhone home screens.
No Claude account needed. Just the link and the household passcode.

## What's in this folder

| File | What it is |
|---|---|
| `index.html` | The page itself: the skeleton the phone loads first |
| `styles.css` | How it looks: colors, fonts, spacing |
| `app.js` | What it does: the screens, the log form, syncing |
| `config.js` | Where the data lives (Supabase address + public key) |
| `manifest.webmanifest`, `icons/` | Makes it behave like an app on the home screen |
| `supabase/schema.sql` | One-time database setup (tables, passcode, access rules) |
| `supabase/import-from-claude.sql` | Copies the old brews from the Claude artifact |

## How it works (the 30-second version)

- **Frontend** (the files above) runs on each phone.
- **Backend** is Supabase. The shared log lives there.
- The app never touches the tables directly. It calls three database functions
  (`load_all`, `save_item`, `delete_item`), and each one checks the passcode first.
- Every change is saved on the phone first, then sent. With no signal it waits
  in an outbox and syncs later, so nothing gets lost.

## Status

- [x] App rebuilt to run without Claude
- [x] Database set up in Supabase, old brews imported, passcode set
- [x] Household names moved out of the code and into the database (migration 002)
- [ ] Put it online with GitHub Pages
- [ ] Add to both home screens: open the link in Safari → Share → Add to Home Screen

## Database changes (migrations)

Run in order in Supabase → SQL Editor. `schema.sql` is the full setup for a brand-new database;
files in `supabase/migrations/` are updates for an existing one.

| # | File | What it does |
|---|---|---|
| 002 | `migrations/002_household_names.sql` | `load_all` also returns the household names |

## Changing the passcode later

In Supabase → SQL Editor, run:

```sql
update app_settings set value = 'new-passcode-here' where key = 'passcode';
```

Both phones will ask for the new one the next time they sync.
