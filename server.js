const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const db = new Database('compressors.db');
db.pragma('journal_mode = WAL');

// ─── DATABASE INIT ──────────────────────────────────────────────────────────

db.exec(`
  CREATE TABLE IF NOT EXISTS equipment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    manufacturer TEXT,
    serial_number TEXT,
    asset_number TEXT,
    location TEXT,
    year INTEGER,
    compressor_type TEXT,
    cooling_type TEXT,
    motor_power TEXT,
    max_stage INTEGER,
    max_capacity TEXT,
    min_inlet_pressure TEXT,
    max_inlet_pressure TEXT,
    priority_panel TEXT,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS counters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    equipment_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    value REAL DEFAULT 0,
    unit TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (equipment_id) REFERENCES equipment(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS control_operations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    equipment_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    interval_value REAL DEFAULT 0,
    interval_unit TEXT DEFAULT 'hrad',
    last_value REAL DEFAULT 0,
    next_value REAL DEFAULT 0,
    last_updated DATETIME,
    FOREIGN KEY (equipment_id) REFERENCES equipment(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    equipment_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    operating_hours REAL DEFAULT 0,
    operator_name TEXT,
    action_type TEXT,
    action_name TEXT,
    value TEXT,
    next_value TEXT,
    confirmation TEXT DEFAULT 'OK',
    notes TEXT,
    FOREIGN KEY (equipment_id) REFERENCES equipment(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS service_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    equipment_id INTEGER NOT NULL,
    order_number TEXT UNIQUE,
    date TEXT,
    operator_name TEXT,
    operating_hours REAL DEFAULT 0,
    service_note TEXT,
    status TEXT DEFAULT 'Otvoren',
    technician TEXT,
    resolution TEXT,
    completion_date TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (equipment_id) REFERENCES equipment(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`);

// Default PIN
const existingPin = db.prepare('SELECT value FROM settings WHERE key=?').get('pin');
if (!existingPin) db.prepare('INSERT INTO settings (key,value) VALUES (?,?)').run('pin', '5551');

// ─── SEED DATA ─────────────────────────────────────────────────────────────

const DEFAULT_CONTROLS = [
  { name: 'Redovni servis',           interval: 500,  unit: 'hrad' },
  { name: 'Servis XX',                interval: 1000, unit: 'hrad' },
  { name: 'Servis YY',                interval: 2000, unit: 'hrad' },
  { name: 'Izmjena ulja',             interval: 500,  unit: 'hrad' },
  { name: 'Odvlaživanje',             interval: 168,  unit: 'h' },
  { name: 'Čišćenje kompresora',      interval: 720,  unit: 'h' },
  { name: 'Čišćenje stanice',         interval: 720,  unit: 'h' },
  { name: 'Provjera remena',          interval: 500,  unit: 'hrad' },
  { name: 'Vizualni pregled (CNG)',   interval: 168,  unit: 'h' },
  { name: 'Provjera tlaka – stupanj I',   interval: 168, unit: 'h' },
  { name: 'Provjera tlaka – stupanj II',  interval: 168, unit: 'h' },
  { name: 'Provjera tlaka – stupanj III', interval: 168, unit: 'h' },
  { name: 'Provjera tlaka – stupanj IV',  interval: 168, unit: 'h' },
];

const DEFAULT_COUNTERS = [
  { name: 'Radni sati',         unit: 'h' },
  { name: 'Potrošnja energije', unit: 'kWh' },
  { name: 'Proizvodnja plina',  unit: 'm³' },
  { name: 'Ulazni tlak',        unit: 'bar' },
];

function seedEquipment(data, countersData) {
  const stmt = db.prepare(`INSERT INTO equipment
    (name, manufacturer, serial_number, asset_number, location, year,
     compressor_type, cooling_type, motor_power, max_stage, max_capacity,
     min_inlet_pressure, max_inlet_pressure, priority_panel)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const r = stmt.run(
    data.name, data.manufacturer, data.serial, data.asset, data.location,
    data.year, data.ctype, data.cooling, data.power, data.maxStage,
    data.maxCap, data.minP, data.maxP, data.panel
  );
  const id = r.lastInsertRowid;
  const ci = db.prepare('INSERT INTO control_operations (equipment_id, name, interval_value, interval_unit) VALUES (?,?,?,?)');
  DEFAULT_CONTROLS.forEach(c => ci.run(id, c.name, c.interval, c.unit));
  const cnt = db.prepare('INSERT INTO counters (equipment_id, name, value, unit) VALUES (?,?,?,?)');
  countersData.forEach(c => cnt.run(id, c.name, c.value, c.unit));
  return id;
}

const eqCount = db.prepare('SELECT COUNT(*) as c FROM equipment').get();
if (eqCount.c === 0) {
  const id1 = seedEquipment(
    { name:'Atlas Copco NGP8+', manufacturer:'Atlas Copco', serial:'AC-NGP8-190432', asset:'ACC-2024-0042', location:'ZG-Zapad', year:2021, ctype:'Klip, 3-stupanjski', cooling:'Zrakom', power:'22.000 W', maxStage:3, maxCap:'480 m³/h', minP:'1.0 bar', maxP:'6.0 bar', panel:'A' },
    [{ name:'Radni sati', value:14832, unit:'h' }, { name:'Potrošnja energije', value:126440, unit:'kWh' }, { name:'Proizvodnja plina', value:1982310, unit:'m³' }, { name:'Ulazni tlak', value:4.2, unit:'bar' }]
  );
  // Seed some controls for demo
  const ctrl = db.prepare('UPDATE control_operations SET last_value=?, next_value=? WHERE equipment_id=? AND name=?');
  ctrl.run(14000, 14500, id1, 'Redovni servis');
  ctrl.run(14000, 15000, id1, 'Servis XX');
  ctrl.run(13000, 15000, id1, 'Izmjena ulja');

  seedEquipment(
    { name:'Bauer K-MAX 15', manufacturer:'Bauer Compressors', serial:'BK15-221107', asset:'BAU-2022-0019', location:'ZG-Istok', year:2022, ctype:'Klip', cooling:'Vodom', power:'37.000 W', maxStage:4, maxCap:'900 m³/h', minP:'0.5 bar', maxP:'7.0 bar', panel:'B' },
    [{ name:'Radni sati', value:9214, unit:'h' }, { name:'Potrošnja energije', value:84200, unit:'kWh' }, { name:'Proizvodnja plina', value:890000, unit:'m³' }, { name:'Ulazni tlak', value:5.1, unit:'bar' }]
  );
  seedEquipment(
    { name:'Galileo NGV-C200', manufacturer:'Galileo Technologies', serial:'GN200-233301', asset:'GAL-2023-0007', location:'ZG-Centar', year:2023, ctype:'Klip', cooling:'Zrakom', power:'15.000 W', maxStage:3, maxCap:'350 m³/h', minP:'1.0 bar', maxP:'5.5 bar', panel:'C' },
    [{ name:'Radni sati', value:4280, unit:'h' }, { name:'Potrošnja energije', value:38100, unit:'kWh' }, { name:'Proizvodnja plina', value:412000, unit:'m³' }, { name:'Ulazni tlak', value:3.8, unit:'bar' }]
  );

  // Seed some logs for demo
  const log = db.prepare('INSERT INTO logs (equipment_id, operating_hours, operator_name, action_type, action_name, value, next_value, confirmation, notes) VALUES (?,?,?,?,?,?,?,?,?)');
  log.run(id1, 14832, 'M. Horvat', 'Brojač', 'Radni sati', '14832', '—', 'OK', '');
  log.run(id1, 14820, 'A. Novak', 'Kontrola', 'Redovni servis', '14820', '15320', 'NOK', 'Povećana buka pri radu');
  log.run(id1, 14810, 'M. Horvat', 'Kontrola', 'Provjera tlaka – stupanj I', '4.8', '—', 'OK', '');
  log.run(id1, 14795, 'B. Perić', 'Osnovno', 'Ažuriranje podataka', '—', '—', 'OK', '');

  // Seed service order
  db.prepare('INSERT INTO service_orders (equipment_id, order_number, date, operator_name, operating_hours, service_note, status, technician) VALUES (?,?,?,?,?,?,?,?)')
    .run(id1, 'SRV00128', '2025-06-17', 'A. Novak', 14820, 'Povećana buka pri radu – provjera ležajeva', 'U obradi', 'T. Knežević');
}

// ─── HELPERS ────────────────────────────────────────────────────────────────

function calcControlStatus(ctrl, operatingHours) {
  if (ctrl.next_value === 0) return 'none';
  if (ctrl.interval_unit === 'hrad') {
    const diff = ctrl.next_value - operatingHours;
    const threshold = ctrl.interval_value * 0.15;
    if (operatingHours >= ctrl.next_value) return 'overdue';
    if (diff <= threshold) return 'warning';
    return 'ok';
  }
  return 'ok';
}

function nextOrderNumber() {
  const last = db.prepare('SELECT order_number FROM service_orders ORDER BY id DESC LIMIT 1').get();
  if (!last) return 'SRV00001';
  const num = parseInt(last.order_number.replace('SRV', '')) + 1;
  return 'SRV' + String(num).padStart(5, '0');
}

function fmtDate(dt) {
  if (!dt) return '';
  return dt.substring(0, 16).replace('T', ' ');
}

// ─── API ROUTES ─────────────────────────────────────────────────────────────

// Equipment list
app.get('/api/equipment', (req, res) => {
  const list = db.prepare('SELECT id, name, location, manufacturer FROM equipment ORDER BY name').all();
  res.json(list);
});

// Single equipment (full)
app.get('/api/equipment/:id', (req, res) => {
  const eq = db.prepare('SELECT * FROM equipment WHERE id=?').get(req.params.id);
  if (!eq) return res.status(404).json({ error: 'Not found' });

  const counters = db.prepare('SELECT * FROM counters WHERE equipment_id=?').all(req.params.id);
  const controls = db.prepare('SELECT * FROM control_operations WHERE equipment_id=?').all(req.params.id);

  const opHours = counters.find(c => c.name === 'Radni sati')?.value || 0;
  const enrichedControls = controls.map(c => ({
    ...c,
    status: calcControlStatus(c, opHours)
  }));

  res.json({ ...eq, counters, controls: enrichedControls });
});

// Create equipment
app.post('/api/equipment', (req, res) => {
  const b = req.body;
  const r = db.prepare(`INSERT INTO equipment
    (name, manufacturer, serial_number, asset_number, location, year,
     compressor_type, cooling_type, motor_power, max_stage, max_capacity,
     min_inlet_pressure, max_inlet_pressure, priority_panel, notes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    b.name, b.manufacturer, b.serial_number, b.asset_number, b.location, b.year,
    b.compressor_type, b.cooling_type, b.motor_power, b.max_stage, b.max_capacity,
    b.min_inlet_pressure, b.max_inlet_pressure, b.priority_panel, b.notes
  );
  const id = r.lastInsertRowid;
  const ci = db.prepare('INSERT INTO control_operations (equipment_id, name, interval_value, interval_unit) VALUES (?,?,?,?)');
  DEFAULT_CONTROLS.forEach(c => ci.run(id, c.name, c.interval, c.unit));
  const cnt = db.prepare('INSERT INTO counters (equipment_id, name, value, unit) VALUES (?,?,0,?)');
  DEFAULT_COUNTERS.forEach(c => cnt.run(id, c.name, c.unit));
  res.json({ id });
});

// Update equipment basic info
app.put('/api/equipment/:id', (req, res) => {
  const b = req.body;
  db.prepare(`UPDATE equipment SET
    name=?, manufacturer=?, serial_number=?, asset_number=?, location=?, year=?,
    compressor_type=?, cooling_type=?, motor_power=?, max_stage=?, max_capacity=?,
    min_inlet_pressure=?, max_inlet_pressure=?, priority_panel=?, notes=?
    WHERE id=?`).run(
    b.name, b.manufacturer, b.serial_number, b.asset_number, b.location, b.year,
    b.compressor_type, b.cooling_type, b.motor_power, b.max_stage, b.max_capacity,
    b.min_inlet_pressure, b.max_inlet_pressure, b.priority_panel, b.notes,
    req.params.id
  );
  const opH = db.prepare('SELECT value FROM counters WHERE equipment_id=? AND name=?').get(req.params.id, 'Radni sati');
  db.prepare('INSERT INTO logs (equipment_id, operating_hours, operator_name, action_type, action_name, value, confirmation) VALUES (?,?,?,?,?,?,?)')
    .run(req.params.id, opH?.value || 0, b.operator_name, 'Osnovno', 'Ažuriranje podataka', '—', 'OK');
  res.json({ success: true });
});

// Update counter
app.put('/api/equipment/:id/counters/:cid', (req, res) => {
  const { value, operator_name } = req.body;
  const counter = db.prepare('SELECT * FROM counters WHERE id=?').get(req.params.cid);
  if (!counter) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE counters SET value=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(value, req.params.cid);
  const opH = db.prepare('SELECT value FROM counters WHERE equipment_id=? AND name=?').get(req.params.id, 'Radni sati');
  db.prepare('INSERT INTO logs (equipment_id, operating_hours, operator_name, action_type, action_name, value, confirmation) VALUES (?,?,?,?,?,?,?)')
    .run(req.params.id, opH?.value || 0, operator_name, 'Brojač', counter.name, value, 'OK');
  res.json({ success: true });
});

// Update control operation
app.put('/api/equipment/:id/controls/:cid', (req, res) => {
  const { value, operator_name, confirmation, notes } = req.body;
  const ctrl = db.prepare('SELECT * FROM control_operations WHERE id=?').get(req.params.cid);
  if (!ctrl) return res.status(404).json({ error: 'Not found' });

  const numVal = parseFloat(value) || 0;
  const nextVal = ctrl.interval_unit === 'hrad' ? numVal + ctrl.interval_value : 0;

  db.prepare('UPDATE control_operations SET last_value=?, next_value=?, last_updated=CURRENT_TIMESTAMP WHERE id=?')
    .run(numVal, nextVal, req.params.cid);

  const opH = db.prepare('SELECT value FROM counters WHERE equipment_id=? AND name=?').get(req.params.id, 'Radni sati');
  db.prepare('INSERT INTO logs (equipment_id, operating_hours, operator_name, action_type, action_name, value, next_value, confirmation, notes) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.params.id, opH?.value || 0, operator_name, 'Kontrola', ctrl.name, value, nextVal || '—', confirmation, notes || '');

  let orderNumber = null;
  if (confirmation === 'NOK') {
    orderNumber = nextOrderNumber();
    const today = new Date().toISOString().split('T')[0];
    db.prepare('INSERT INTO service_orders (equipment_id, order_number, date, operator_name, operating_hours, service_note, status) VALUES (?,?,?,?,?,?,?)')
      .run(req.params.id, orderNumber, today, operator_name, opH?.value || 0, `${ctrl.name}: ${notes || 'NOK'}`, 'Otvoren');
  }
  res.json({ success: true, next_value: nextVal, order_number: orderNumber });
});

// Get logs
app.get('/api/equipment/:id/logs', (req, res) => {
  const logs = db.prepare('SELECT * FROM logs WHERE equipment_id=? ORDER BY id DESC LIMIT 500').all(req.params.id);
  res.json(logs);
});

// Get service orders
app.get('/api/equipment/:id/service-orders', (req, res) => {
  const orders = db.prepare('SELECT * FROM service_orders WHERE equipment_id=? ORDER BY id DESC').all(req.params.id);
  res.json(orders);
});

// Create service order
app.post('/api/equipment/:id/service-orders', (req, res) => {
  const b = req.body;
  const orderNumber = nextOrderNumber();
  const today = new Date().toISOString().split('T')[0];
  const r = db.prepare('INSERT INTO service_orders (equipment_id, order_number, date, operator_name, operating_hours, service_note, status, technician, resolution) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.params.id, orderNumber, b.date || today, b.operator_name, b.operating_hours, b.service_note, b.status || 'Otvoren', b.technician || '', b.resolution || '');
  res.json({ id: r.lastInsertRowid, order_number: orderNumber });
});

// Update service order
app.put('/api/equipment/:id/service-orders/:oid', (req, res) => {
  const b = req.body;
  db.prepare('UPDATE service_orders SET status=?, technician=?, resolution=?, completion_date=? WHERE id=?')
    .run(b.status, b.technician, b.resolution, b.completion_date, req.params.oid);
  res.json({ success: true });
});

// Verify PIN
app.post('/api/verify-pin', (req, res) => {
  const stored = db.prepare('SELECT value FROM settings WHERE key=?').get('pin');
  res.json({ valid: stored?.value === req.body.pin });
});

// Delete equipment
app.delete('/api/equipment/:id', (req, res) => {
  db.prepare('DELETE FROM equipment WHERE id=?').run(req.params.id);
  res.json({ success: true });
});

// ─── START ───────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n  ✅  Kompressor EMS pokrenut`);
  console.log(`  🌐  http://localhost:${PORT}`);
  console.log(`  🔑  Zadani PIN: 5551\n`);
});
