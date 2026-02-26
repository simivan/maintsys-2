# EMS – Evidencija opreme v2.0

Kompletna web aplikacija za evidenciju tehničke opreme sa login sistemom,
role-based pristupom i interaktivnim dashboard-om.

## Brzo pokretanje

```bash
# 1. Instalirajte zavisnosti (jednom)
npm install

# 2. Pokrenite aplikaciju
npm start

# 3. Otvorite browser
# http://localhost:3000
```

## Testni nalozi

| Korisnik   | Lozinka       | Uloga         |
|------------|---------------|---------------|
| admin      | admin123      | Administrator |
| menadzer   | menadzer123   | Menadžer      |
| operater   | operater123   | Operater      |
| gost       | gost123       | Gost          |

## Prava pristupa

### Gost
- Pregled svih podataka (oprema, dnevnik, servisni nalozi)
- Nema pravo menjanja ičega

### Operater
- Sve što i Gost, plus:
- Unos vrednosti brojača (radni sati, energija, itd.)
- Unos kontrolnih operacija (OK / NOK)
- Kreiranje servisnih naloga

### Menadžer
- Sve što i Operater, plus:
- Izmena osnovnih podataka opreme
- Izmena i zatvaranje servisnih naloga
- Promena statusa opreme (Aktivan / Zastoj)

### Administrator
- Sve što i Menadžer, plus:
- **Admin panel** (dugme u gornjem baru):
  - Kreiranje, izmena i brisanje korisnika
  - Upravljanje lokacijama
  - Upravljanje tipovima opreme
- Dodavanje i brisanje opreme

## Tipovi opreme (12 fiksnih)
1. CNG kompresor
2. CNG dispanzer
3. CNG merači
4. CNG skladište
5. Rezervoari tehničkih gasova
6. Pumpe tehničkih gasova
7. TNG rezervoari
8. TNG pumpe
9. Rezervoari tečnih goriva
10. Dispenzeri
11. Ostala oprema
12. Rezervni delovi

## Lokacije (podrazumevane)
- Beograd Sever
- Beograd Jug
- Novi Sad
- Niš
- Kragujevac

*Admin može dodavati i brisati lokacije i tipove opreme.*

## Funkcionalnosti

### Levi sidebar (accordion)
- Oprema razvrstana po tipu u proširive meniije
- Pretraga opreme
- Obojene tačke statusa (zelena=OK, žuta=upozorenje, crvena=kasni servis)

### Dashboard (interaktivni)
- Filter po tipu opreme i lokaciji
- 4 kartice: ukupno opreme, status (u funkciji/zastoj), ratio servisnih naloga, broj naloga
- Dashboard se **automatski ažurira** prema filtriranoj listi
- Lista opreme grupovana po lokacijama

### Kartica opreme
- 3 panela: Osnovne informacije | Brojači | Status kontrola
- Dnevnik rada sa dugmetom za **prošireni prikaz** u novom prozoru
- Servisni nalozi sa dugmetom za **prošireni prikaz** i dugmetom **Novi nalog**
- Sortiranje zapisa klikom na zaglavlje kolone (u proširenim prozorima)
- Isticanje crvenom/žutom bojom za zakasnjele/predstojeće servise
- NOK tok: automatski kreira servisni nalog

### Servisni nalozi
- Automatski broj (SRV00001, SRV00002...)
- Statusi: Otvoren / U obradi / Zatvoren
- Menadžer i admin mogu editovati i zatvarati naloge

### CSV izvoz
- Dnevnik rada → CSV
- Servisni nalozi → CSV

## Tehnologije
- **Backend**: Node.js + Express
- **Baza podataka**: SQLite (better-sqlite3) – automatski se kreira
- **Frontend**: Vanilla HTML/CSS/JS (bez build procesa, bez framework-a)
- **Auth**: Token-based (SHA256 hashing)

## Struktura fajlova
```
ems-app/
├── server.js              ← Express backend + API
├── package.json
├── public/
│   └── index.html         ← Kompletni SPA frontend
└── ems.db                 ← SQLite baza (kreira se automatski)
```
