# CareFlow — Smart Medication Scheduler, FIFO Inventory, Cost Forecaster & Living Aquarium PWA (iOS 16.4+)

Aplicazione full-stack mobile-first Progressive Web App (PWA) ottimizzata per **iPhone 15 (iOS Safari 16.4+)**, progettata in **Italiano di default** con toggle completo **Italiano / English**.

## Avvio Rapido in Locale (Zero-Config + Supporto Supabase PostgreSQL)

1. Installa le dipendenze:
   ```bash
   npm install
   ```
2. Avvia il server di sviluppo:
   ```bash
   npm run dev
   ```
   > **Modalità Dual-Store Automatica:** Se `DATABASE_URL` è configurato nel file `.env` (es. progetto gratuito **Supabase PostgreSQL**), CareFlow usa **Prisma ORM su PostgreSQL**. Se `.env` non ha ancora un `DATABASE_URL` attivo, CareFlow usa automaticamente uno store JSON locale persistente (`data/careflow-local.json`) pre-popolato con le **4 terapie italiane di test** e gli elementi dell'Acquario Vivente.

## Configurazione Produzione (Supabase + Vercel Cron + Web Push VAPID)

1. Copia `.env.example` in `.env` e incolla `DATABASE_URL` e `DIRECT_URL` dal pannello Supabase.
2. Genera le chiavi VAPID per Web Push nativo iOS 16.4+:
   ```bash
   npm run vapid:generate
   ```
3. Inizializza lo schema Prisma e carica i dati seed su Supabase:
   ```bash
   npm run db:push
   npm run db:seed
   ```
4. Deploy su Vercel: `vercel.json` configura automaticamente il worker `/api/cron/notifications` ogni minuto (`* * * * *`).

## Test Unitari Motore Temporale & FIFO
```bash
npm test
```
