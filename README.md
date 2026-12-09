# VBU Workshop ID Card & Meal Pass System (3,000+ Students Cloud Edition)

## Features
1. **Bulk Excel Import (3,000+ Ready):** Upload Google Form Excel (`Roll_No`, `Name`, `Department`).
2. **Batch ID Card Printing (200 Cards/Batch):** Prevents browser freeze when printing thousands of Front & Back QR ID cards.
3. **3-Day & 3-Scan/Day Enforcement:** Database-locked verification ensures each pass works only on the 3 workshop days and max 3 times per day.
4. **Live Meal Dashboard & Excel Export:** Track meals served per day and download complete logs to `.xlsx`.

## Quick Setup
1. Run `supabase_setup.sql` in your Supabase SQL Editor.
2. Add your Supabase URL and Anon Key in `src/supabaseClient.js`.
3. Update `VALID_WORKSHOP_DATES` in `src/App.jsx` if needed.
4. Run `npm install` and `npm run dev` in VS Code terminal.
