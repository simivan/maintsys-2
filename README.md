# EMS – Evidencija Kompresora

Funkcionalna web aplikacija za vođenje evidencije o kompresorima i opremi.

## Tehnologije
- **Backend**: Node.js + Express
- **Baza podataka**: SQLite (automatski se kreira, nema instalacije potrebno)
- **Frontend**: Vanilla HTML/CSS/JS (bez build procesa)

## Pokretanje

### 1. Preduvjeti
- Node.js 18+ instaliran (https://nodejs.org)

### 2. Instalacija

```bash
# Raspakirajte arhivu, uđite u folder
cd compressor-app

# Instalirajte zavisnosti (samo jednom)
npm install
```

### 3. Start

```bash
npm start
```

Aplikacija je dostupna na: **http://localhost:3000**

---

## Funkcionalnosti

### Kartica opreme
- Prikaz osnovnih informacija (naziv, serijski broj, asset broj, lokacija...)
- Ažuriranje brojača: radni sati, potrošnja energije, proizvodnja plina, ulazni tlak
- 13 kontrolnih operacija s automatskim računanjem sljedeće operacije
- Automatsko isticanje u crveno (kasni) / žuto (uskoro)

### Dijaloški prozori
- **Izmena podataka** — zahtijeva ime operatera + PIN kod
- **Unos brojača** — unos nove vrijednosti s logovanjem
- **Kontrolna operacija** — potvrda OK / NOK
- **NOK tok** — automatsko kreiranje servisnog naloga
- **Servisni nalozi** — kreiranje i editovanje naloga

### Dnevnik rada
- Sve promjene se automatski bilježe
- Prikaz tipa (Kontrola / Brojač / Osnovno), operatera, vrijednosti i statusa
- Izvoz u CSV

### Servisni nalozi
- Automatski broj (SRV00001, SRV00002...)
- Statusi: Otvoren / U obradi / Zatvoren
- Klik na nalog otvara editovanje

---

## PIN kod
- Zadani PIN: **5551**
- Koristi se za izmjenu osnovnih podataka

---

## Struktura projekta

```
compressor-app/
├── server.js          ← Express backend + SQLite API
├── package.json
├── public/
│   └── index.html     ← Cijeli frontend (SPA)
└── compressors.db     ← Kreira se automatski pri prvom pokretanju
```

## API Endpointi

| Metoda | URL | Opis |
|--------|-----|------|
| GET | /api/equipment | Lista opreme |
| POST | /api/equipment | Dodaj opremu |
| GET | /api/equipment/:id | Detalji + brojači + kontrole |
| PUT | /api/equipment/:id | Ažuriraj osnovne podatke |
| PUT | /api/equipment/:id/counters/:cid | Ažuriraj brojač |
| PUT | /api/equipment/:id/controls/:cid | Unos kontrolne operacije |
| GET | /api/equipment/:id/logs | Dnevnik rada |
| GET | /api/equipment/:id/service-orders | Servisni nalozi |
| POST | /api/equipment/:id/service-orders | Novi servisni nalog |
| PUT | /api/equipment/:id/service-orders/:oid | Uredi servisni nalog |
| POST | /api/verify-pin | Provjera PIN koda |
| DELETE | /api/equipment/:id | Ukloni opremu |
