'use strict';
const express = require('express');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const path = require('path');

const APP_VERSION = '2.0';
const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const db = new Database('ems.db');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ─── SCHEMA ──────────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','menadzer','operater','gost')),
    active INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS equipment_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    sort_order INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    sort_order INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS equipment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    equipment_type_id INTEGER,
    location_id INTEGER,
    manufacturer TEXT,
    serial_number TEXT,
    asset_number TEXT,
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
    status TEXT DEFAULT 'Aktivan' CHECK(status IN ('Aktivan','Zastoj')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (equipment_type_id) REFERENCES equipment_types(id),
    FOREIGN KEY (location_id) REFERENCES locations(id)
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
`);

// ─── HELPERS ──────────────────────────────────────────────────────────────────
function hashPwd(p) { return crypto.createHash('sha256').update(p + 'ems_salt_v2').digest('hex'); }
function genToken() { return crypto.randomBytes(32).toString('hex'); }

const DEFAULT_CONTROLS = [
  { name:'Redovni servis',                  interval:500,  unit:'hrad' },
  { name:'Servis XX',                        interval:1000, unit:'hrad' },
  { name:'Servis YY',                        interval:2000, unit:'hrad' },
  { name:'Izmena ulja',                      interval:500,  unit:'hrad' },
  { name:'Odvlaživanje',                     interval:168,  unit:'h'    },
  { name:'Čišćenje kompresora',              interval:720,  unit:'h'    },
  { name:'Čišćenje stanice',                 interval:720,  unit:'h'    },
  { name:'Provera remena',                   interval:500,  unit:'hrad' },
  { name:'Vizuelni pregled (CNG)',            interval:168,  unit:'h'    },
  { name:'Provera pritiska – stepen I',      interval:168,  unit:'h'    },
  { name:'Provera pritiska – stepen II',     interval:168,  unit:'h'    },
  { name:'Provera pritiska – stepen III',    interval:168,  unit:'h'    },
  { name:'Provera pritiska – stepen IV',     interval:168,  unit:'h'    },
];
const DEFAULT_COUNTERS = [
  { name:'Radni sati',         unit:'h'   },
  { name:'Potrošnja energije', unit:'kWh' },
  { name:'Proizvodnja gasa',   unit:'m³'  },
  { name:'Ulazni pritisak',    unit:'bar' },
];

function seedEquipment(data, ctrVals, srvOrders, logRows) {
  const r = db.prepare(`INSERT INTO equipment
    (name,equipment_type_id,location_id,manufacturer,serial_number,asset_number,year,
     compressor_type,cooling_type,motor_power,max_stage,max_capacity,
     min_inlet_pressure,max_inlet_pressure,priority_panel,status)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    data.name,data.typeId,data.locId,data.mfr,data.serial,data.asset,data.year,
    data.ctype||null,data.cooling||null,data.power||null,data.maxStage||null,data.maxCap||null,
    data.minP||null,data.maxP||null,data.panel||null,data.status||'Aktivan');
  const id = r.lastInsertRowid;
  const insC = db.prepare('INSERT INTO counters(equipment_id,name,value,unit)VALUES(?,?,?,?)');
  DEFAULT_COUNTERS.forEach(c=>{
    const v = ctrVals?.[c.name] ?? 0;
    insC.run(id,c.name,v,c.unit);
  });
  const insCtrl = db.prepare('INSERT INTO control_operations(equipment_id,name,interval_value,interval_unit,last_value,next_value)VALUES(?,?,?,?,?,?)');
  DEFAULT_CONTROLS.forEach(c=>{
    const ov = data.ctrlOv?.[c.name]||{};
    insCtrl.run(id,c.name,c.interval,c.unit,ov.last||0,ov.next||0);
  });
  if(srvOrders) srvOrders.forEach(s=>{
    db.prepare('INSERT INTO service_orders(equipment_id,order_number,date,operator_name,operating_hours,service_note,status,technician,resolution,completion_date)VALUES(?,?,?,?,?,?,?,?,?,?)').run(
      id,s.num,s.date,s.op,s.hours,s.note,s.status,s.tech||'',s.res||'',s.comp||'');
  });
  if(logRows) logRows.forEach(l=>{
    db.prepare('INSERT INTO logs(equipment_id,operating_hours,operator_name,action_type,action_name,value,next_value,confirmation,notes)VALUES(?,?,?,?,?,?,?,?,?)').run(
      id,l.h,l.op,l.type,l.action,l.val,l.next||'—',l.conf||'OK',l.notes||'');
  });
  return id;
}

function nextSrvNum() {
  const r = db.prepare('SELECT order_number FROM service_orders ORDER BY id DESC LIMIT 1').get();
  if(!r) return 'SRV00001';
  return 'SRV'+String(parseInt(r.order_number.replace('SRV',''))+1).padStart(5,'0');
}

function ctrlStatus(ctrl, opH) {
  if(!ctrl.next_value||ctrl.next_value===0) return 'none';
  if(ctrl.interval_unit==='hrad') {
    const diff = ctrl.next_value - opH;
    const th = ctrl.interval_value * 0.15;
    if(opH >= ctrl.next_value) return 'kasni';
    if(diff <= th) return 'uskoro';
    return 'ok';
  }
  return 'ok';
}

// ─── SEED DATA ────────────────────────────────────────────────────────────────
if(!db.prepare('SELECT id FROM users LIMIT 1').get()) {
  const iu = db.prepare('INSERT INTO users(username,password_hash,full_name,role)VALUES(?,?,?,?)');
  iu.run('admin',    hashPwd('admin123'),    'Administrator',    'admin');
  iu.run('menadzer', hashPwd('menadzer123'), 'Petar Petrović',   'menadzer');
  iu.run('operater', hashPwd('operater123'), 'Marko Marković',   'operater');
  iu.run('gost',     hashPwd('gost123'),     'Gost Korisnik',    'gost');
}
if(!db.prepare('SELECT id FROM equipment_types LIMIT 1').get()) {
  const it = db.prepare('INSERT INTO equipment_types(name,sort_order)VALUES(?,?)');
  ['CNG kompresor','CNG dispanzer','CNG merači','CNG skladište',
   'Rezervoari tehničkih gasova','Pumpe tehničkih gasova',
   'TNG rezervoari','TNG pumpe',
   'Rezervoari tečnih goriva','Dispenzeri',
   'Ostala oprema','Rezervni delovi'].forEach((t,i)=>it.run(t,i+1));
}
if(!db.prepare('SELECT id FROM locations LIMIT 1').get()) {
  const il = db.prepare('INSERT INTO locations(name,sort_order)VALUES(?,?)');
  ['Beograd Sever','Beograd Jug','Novi Sad','Niš','Kragujevac'].forEach((l,i)=>il.run(l,i+1));
}
if(!db.prepare('SELECT id FROM equipment LIMIT 1').get()) {
  const gt = n => db.prepare('SELECT id FROM equipment_types WHERE name=?').get(n)?.id;
  const gl = n => db.prepare('SELECT id FROM locations WHERE name=?').get(n)?.id;

  seedEquipment(
    {name:'Atlas Copco NGP8+',typeId:gt('CNG kompresor'),locId:gl('Beograd Sever'),
     mfr:'Atlas Copco',serial:'AC-NGP8-190432',asset:'ACC-2024-0042',year:2021,
     ctype:'Klip, 3-stepeni',cooling:'Vazdušno',power:'22.000 W',maxStage:3,
     maxCap:'480 m³/h',minP:'1.0 bar',maxP:'6.0 bar',panel:'A',
     ctrlOv:{'Redovni servis':{last:14000,next:14500},'Servis XX':{last:14000,next:15000}}},
    {'Radni sati':14832,'Potrošnja energije':126440,'Proizvodnja gasa':1982310,'Ulazni pritisak':4.2},
    [{num:'SRV00001',date:'2025-06-17',op:'P. Petrović',hours:14820,note:'Povećana buka – provera ležajeva',status:'U obradi',tech:'T. Knežević'}],
    [{h:14832,op:'M. Marković',type:'Brojač',action:'Radni sati',val:'14832',conf:'OK'},
     {h:14820,op:'P. Petrović',type:'Kontrola',action:'Redovni servis',val:'14820',next:'15320',conf:'NOK',notes:'Buka pri radu'}]
  );
  seedEquipment(
    {name:'Bauer K-MAX 15',typeId:gt('CNG kompresor'),locId:gl('Beograd Jug'),
     mfr:'Bauer Compressors',serial:'BK15-221107',asset:'BAU-2022-0019',year:2022,
     ctype:'Klip',cooling:'Vodeno',power:'37.000 W',maxStage:4,maxCap:'900 m³/h',minP:'0.5 bar',maxP:'7.0 bar',panel:'B'},
    {'Radni sati':9214,'Potrošnja energije':84200,'Proizvodnja gasa':890000,'Ulazni pritisak':5.1},
    [{num:'SRV00002',date:'2025-05-10',op:'M. Marković',hours:9000,note:'Redovan godišnji servis',status:'Zatvoren',tech:'T. Knežević',res:'Servis završen uspešno',comp:'2025-05-12'}],
    [{h:9214,op:'M. Marković',type:'Brojač',action:'Radni sati',val:'9214',conf:'OK'}]
  );
  seedEquipment(
    {name:'Galileo NGV-C200',typeId:gt('CNG kompresor'),locId:gl('Novi Sad'),
     mfr:'Galileo Technologies',serial:'GN200-233301',asset:'GAL-2023-0007',year:2023,
     ctype:'Klip',cooling:'Vazdušno',power:'15.000 W',maxStage:3,maxCap:'350 m³/h',
     minP:'1.0 bar',maxP:'5.5 bar',panel:'C',status:'Zastoj',
     ctrlOv:{'Redovni servis':{last:4000,next:4500}}},
    {'Radni sati':4280,'Potrošnja energije':38100,'Proizvodnja gasa':412000,'Ulazni pritisak':3.8},
    [{num:'SRV00003',date:'2025-06-15',op:'M. Marković',hours:4280,note:'Planiran redovan servis',status:'Otvoren'}],
    []
  );
  seedEquipment(
    {name:'Scheidt & Bachmann CNG-1',typeId:gt('CNG dispanzer'),locId:gl('Beograd Sever'),
     mfr:'Scheidt & Bachmann',serial:'SB-CNG1-230001',asset:'SB-2023-0001',year:2023},
    {'Radni sati':2450,'Potrošnja energije':18200,'Proizvodnja gasa':245000,'Ulazni pritisak':3.5},
    [], []
  );
  seedEquipment(
    {name:'TNG Rezervoar R-1',typeId:gt('TNG rezervoari'),locId:gl('Beograd Jug'),
     mfr:'Vanzetti Engineering',serial:'VE-TNG-220101',asset:'VE-2022-0001',year:2022},
    {'Radni sati':8100,'Potrošnja energije':0,'Proizvodnja gasa':0,'Ulazni pritisak':8.5},
    [{num:'SRV00004',date:'2025-05-10',op:'M. Marković',hours:7800,note:'Redovan godišnji servis',status:'Zatvoren',tech:'T. Knežević',res:'Sve u redu',comp:'2025-05-12'}],
    []
  );
  seedEquipment(
    {name:'Rezervoar D-500 (Niš)',typeId:gt('Rezervoari tečnih goriva'),locId:gl('Niš'),
     mfr:'Emiliana Serbatoi',serial:'ES-D500-210301',asset:'ES-2021-0003',year:2021},
    {'Radni sati':12600,'Potrošnja energije':0,'Proizvodnja gasa':0,'Ulazni pritisak':0},
    [], []
  );
  seedEquipment(
    {name:'Dispanzer FMT-5 (Kragujevac)',typeId:gt('Dispenzeri'),locId:gl('Kragujevac'),
     mfr:'Gilbarco Veeder-Root',serial:'GVR-FMT5-220501',asset:'GVR-2022-0005',year:2022},
    {'Radni sati':5300,'Potrošnja energije':4800,'Proizvodnja gasa':0,'Ulazni pritisak':0},
    [{num:'SRV00005',date:'2025-06-20',op:'P. Petrović',hours:5300,note:'Kalibracija merača',status:'Otvoren'}],
    []
  );
}

// ─── AUTH MIDDLEWARE ──────────────────────────────────────────────────────────
function auth(req, res, next) {
  const token = (req.headers.authorization||'').replace('Bearer ','').trim();
  if(!token) return res.status(401).json({error:'Nije autorizovano'});
  const s = db.prepare('SELECT s.token,u.id,u.username,u.full_name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND u.active=1').get(token);
  if(!s) return res.status(401).json({error:'Nevažeća sesija'});
  req.user = s; next();
}
function role(...roles) {
  return (req,res,next) => roles.includes(req.user.role) ? next() : res.status(403).json({error:'Nemate privilegije za ovu akciju'});
}
function canWrite(req,res,next) { return role('admin','menadzer','operater')(req,res,next); }
function canManage(req,res,next) { return role('admin','menadzer')(req,res,next); }
function adminOnly(req,res,next) { return role('admin')(req,res,next); }

// ─── AUTH ROUTES ──────────────────────────────────────────────────────────────
app.get('/api/version', (_,res) => res.json({version: APP_VERSION}));

app.post('/api/login', (req,res) => {
  const {username, password} = req.body;
  if(!username||!password) return res.status(400).json({error:'Unesite korisničko ime i lozinku'});
  const u = db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(username);
  if(!u||u.password_hash!==hashPwd(password)) return res.status(401).json({error:'Pogrešno korisničko ime ili lozinka'});
  const token = genToken();
  db.prepare('INSERT INTO sessions(token,user_id)VALUES(?,?)').run(token, u.id);
  res.json({token, user:{id:u.id,username:u.username,full_name:u.full_name,role:u.role}});
});

app.post('/api/logout', auth, (req,res) => {
  db.prepare('DELETE FROM sessions WHERE token=?').run(req.headers.authorization.replace('Bearer ','').trim());
  res.json({success:true});
});

// ─── TYPES ────────────────────────────────────────────────────────────────────
app.get('/api/types', auth, (_,res) => res.json(db.prepare('SELECT * FROM equipment_types ORDER BY sort_order,name').all()));
app.post('/api/types', auth, adminOnly, (req,res) => {
  const maxOrd = db.prepare('SELECT COALESCE(MAX(sort_order),0) as m FROM equipment_types').get().m;
  const r = db.prepare('INSERT INTO equipment_types(name,sort_order)VALUES(?,?)').run(req.body.name, maxOrd+1);
  res.json({id:r.lastInsertRowid});
});
app.put('/api/types/:id', auth, adminOnly, (req,res) => {
  db.prepare('UPDATE equipment_types SET name=? WHERE id=?').run(req.body.name, req.params.id);
  res.json({success:true});
});
app.delete('/api/types/:id', auth, adminOnly, (req,res) => {
  const used = db.prepare('SELECT COUNT(*) as c FROM equipment WHERE equipment_type_id=?').get(req.params.id);
  if(used.c>0) return res.status(400).json({error:'Tip se koristi na '+used.c+' uređaja'});
  db.prepare('DELETE FROM equipment_types WHERE id=?').run(req.params.id);
  res.json({success:true});
});

// ─── LOCATIONS ────────────────────────────────────────────────────────────────
app.get('/api/locations', auth, (_,res) => res.json(db.prepare('SELECT * FROM locations ORDER BY sort_order,name').all()));
app.post('/api/locations', auth, adminOnly, (req,res) => {
  const maxOrd = db.prepare('SELECT COALESCE(MAX(sort_order),0) as m FROM locations').get().m;
  const r = db.prepare('INSERT INTO locations(name,sort_order)VALUES(?,?)').run(req.body.name, maxOrd+1);
  res.json({id:r.lastInsertRowid});
});
app.put('/api/locations/:id', auth, adminOnly, (req,res) => {
  db.prepare('UPDATE locations SET name=? WHERE id=?').run(req.body.name, req.params.id);
  res.json({success:true});
});
app.delete('/api/locations/:id', auth, adminOnly, (req,res) => {
  const used = db.prepare('SELECT COUNT(*) as c FROM equipment WHERE location_id=?').get(req.params.id);
  if(used.c>0) return res.status(400).json({error:'Lokacija se koristi na '+used.c+' uređaja'});
  db.prepare('DELETE FROM locations WHERE id=?').run(req.params.id);
  res.json({success:true});
});

// ─── EQUIPMENT LIST ───────────────────────────────────────────────────────────
app.get('/api/equipment', auth, (req,res) => {
  const {typeId, locationId} = req.query;
  let sql = `SELECT e.*,et.name as type_name,l.name as location_name,
    COALESCE((SELECT COUNT(*) FROM service_orders WHERE equipment_id=e.id AND status='Otvoren'),0) as so_open,
    COALESCE((SELECT COUNT(*) FROM service_orders WHERE equipment_id=e.id AND status='U obradi'),0) as so_inprog,
    COALESCE((SELECT COUNT(*) FROM service_orders WHERE equipment_id=e.id AND status='Zatvoren'),0) as so_closed
    FROM equipment e
    LEFT JOIN equipment_types et ON et.id=e.equipment_type_id
    LEFT JOIN locations l ON l.id=e.location_id WHERE 1=1`;
  const p=[];
  if(typeId){sql+=' AND e.equipment_type_id=?';p.push(typeId);}
  if(locationId){sql+=' AND e.location_id=?';p.push(locationId);}
  sql+=' ORDER BY l.name,et.sort_order,e.name';
  res.json(db.prepare(sql).all(...p));
});

// ─── EQUIPMENT DETAIL ─────────────────────────────────────────────────────────
app.get('/api/equipment/:id', auth, (req,res) => {
  const eq = db.prepare('SELECT e.*,et.name as type_name,et.id as type_id,l.name as location_name,l.id as loc_id FROM equipment e LEFT JOIN equipment_types et ON et.id=e.equipment_type_id LEFT JOIN locations l ON l.id=e.location_id WHERE e.id=?').get(req.params.id);
  if(!eq) return res.status(404).json({error:'Nije pronađeno'});
  const counters = db.prepare('SELECT * FROM counters WHERE equipment_id=? ORDER BY id').all(req.params.id);
  const opH = counters.find(c=>c.name==='Radni sati')?.value||0;
  const controls = db.prepare('SELECT * FROM control_operations WHERE equipment_id=? ORDER BY id').all(req.params.id).map(c=>({...c,status:ctrlStatus(c,opH)}));
  res.json({...eq, counters, controls});
});

app.post('/api/equipment', auth, adminOnly, (req,res) => {
  const b=req.body;
  const r = db.prepare(`INSERT INTO equipment(name,equipment_type_id,location_id,manufacturer,serial_number,asset_number,year,compressor_type,cooling_type,motor_power,max_stage,max_capacity,min_inlet_pressure,max_inlet_pressure,priority_panel,notes,status)VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    b.name,b.equipment_type_id||null,b.location_id||null,b.manufacturer,b.serial_number,b.asset_number,b.year,
    b.compressor_type,b.cooling_type,b.motor_power,b.max_stage,b.max_capacity,
    b.min_inlet_pressure,b.max_inlet_pressure,b.priority_panel,b.notes,b.status||'Aktivan');
  const id=r.lastInsertRowid;
  const insC=db.prepare('INSERT INTO counters(equipment_id,name,value,unit)VALUES(?,?,0,?)');
  DEFAULT_COUNTERS.forEach(c=>insC.run(id,c.name,c.unit));
  const insCtrl=db.prepare('INSERT INTO control_operations(equipment_id,name,interval_value,interval_unit)VALUES(?,?,?,?)');
  DEFAULT_CONTROLS.forEach(c=>insCtrl.run(id,c.name,c.interval,c.unit));
  res.json({id});
});

app.put('/api/equipment/:id', auth, canManage, (req,res) => {
  const b=req.body;
  db.prepare(`UPDATE equipment SET name=?,equipment_type_id=?,location_id=?,manufacturer=?,serial_number=?,asset_number=?,year=?,compressor_type=?,cooling_type=?,motor_power=?,max_stage=?,max_capacity=?,min_inlet_pressure=?,max_inlet_pressure=?,priority_panel=?,notes=? WHERE id=?`).run(
    b.name,b.equipment_type_id||null,b.location_id||null,b.manufacturer,b.serial_number,b.asset_number,b.year,
    b.compressor_type,b.cooling_type,b.motor_power,b.max_stage,b.max_capacity,
    b.min_inlet_pressure,b.max_inlet_pressure,b.priority_panel,b.notes,req.params.id);
  const opH=db.prepare('SELECT value FROM counters WHERE equipment_id=? AND name=?').get(req.params.id,'Radni sati');
  db.prepare('INSERT INTO logs(equipment_id,operating_hours,operator_name,action_type,action_name,value,confirmation)VALUES(?,?,?,?,?,?,?)').run(req.params.id,opH?.value||0,req.user.full_name,'Osnovno','Izmena podataka','—','OK');
  res.json({success:true});
});

app.put('/api/equipment/:id/status', auth, canManage, (req,res) => {
  db.prepare('UPDATE equipment SET status=? WHERE id=?').run(req.body.status, req.params.id);
  res.json({success:true});
});

app.delete('/api/equipment/:id', auth, adminOnly, (req,res) => {
  db.prepare('DELETE FROM equipment WHERE id=?').run(req.params.id);
  res.json({success:true});
});

// ─── COUNTERS ────────────────────────────────────────────────────────────────
app.put('/api/equipment/:id/counters/:cid', auth, canWrite, (req,res) => {
  const {value} = req.body;
  const c = db.prepare('SELECT * FROM counters WHERE id=? AND equipment_id=?').get(req.params.cid, req.params.id);
  if(!c) return res.status(404).json({error:'Nije pronađeno'});
  db.prepare('UPDATE counters SET value=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(value, req.params.cid);
  const opH = db.prepare('SELECT value FROM counters WHERE equipment_id=? AND name=?').get(req.params.id,'Radni sati');
  db.prepare('INSERT INTO logs(equipment_id,operating_hours,operator_name,action_type,action_name,value,confirmation)VALUES(?,?,?,?,?,?,?)').run(req.params.id,opH?.value||0,req.user.full_name,'Brojač',c.name,String(value),'OK');
  res.json({success:true});
});

// ─── CONTROLS ────────────────────────────────────────────────────────────────
app.put('/api/equipment/:id/controls/:cid', auth, canWrite, (req,res) => {
  const {value, confirmation, notes} = req.body;
  const c = db.prepare('SELECT * FROM control_operations WHERE id=? AND equipment_id=?').get(req.params.cid, req.params.id);
  if(!c) return res.status(404).json({error:'Nije pronađeno'});
  const numVal = parseFloat(value)||0;
  const nextVal = c.interval_unit==='hrad' ? numVal + c.interval_value : 0;
  db.prepare('UPDATE control_operations SET last_value=?,next_value=?,last_updated=CURRENT_TIMESTAMP WHERE id=?').run(numVal, nextVal, req.params.cid);
  const opH = db.prepare('SELECT value FROM counters WHERE equipment_id=? AND name=?').get(req.params.id,'Radni sati');
  db.prepare('INSERT INTO logs(equipment_id,operating_hours,operator_name,action_type,action_name,value,next_value,confirmation,notes)VALUES(?,?,?,?,?,?,?,?,?)').run(
    req.params.id,opH?.value||0,req.user.full_name,'Kontrola',c.name,String(value),nextVal||'—',confirmation,notes||'');
  let orderNum = null;
  if(confirmation==='NOK') {
    orderNum = nextSrvNum();
    const today = new Date().toISOString().split('T')[0];
    db.prepare('INSERT INTO service_orders(equipment_id,order_number,date,operator_name,operating_hours,service_note,status)VALUES(?,?,?,?,?,?,?)').run(
      req.params.id,orderNum,today,req.user.full_name,opH?.value||0,`${c.name}: ${notes||'NOK'}`,'Otvoren');
  }
  res.json({success:true, next_value:nextVal, order_number:orderNum});
});

// ─── LOGS ─────────────────────────────────────────────────────────────────────
app.get('/api/equipment/:id/logs', auth, (req,res) => {
  const limit = parseInt(req.query.limit)||3000;
  res.json(db.prepare('SELECT * FROM logs WHERE equipment_id=? ORDER BY id DESC LIMIT ?').all(req.params.id, limit));
});

// ─── SERVICE ORDERS ───────────────────────────────────────────────────────────
app.get('/api/equipment/:id/service-orders', auth, (req,res) => {
  res.json(db.prepare('SELECT * FROM service_orders WHERE equipment_id=? ORDER BY id DESC').all(req.params.id));
});

app.post('/api/equipment/:id/service-orders', auth, canWrite, (req,res) => {
  const b=req.body;
  const num = nextSrvNum();
  const r = db.prepare('INSERT INTO service_orders(equipment_id,order_number,date,operator_name,operating_hours,service_note,status,technician,resolution)VALUES(?,?,?,?,?,?,?,?,?)').run(
    req.params.id,num,b.date||new Date().toISOString().split('T')[0],req.user.full_name,b.operating_hours,b.service_note,b.status||'Otvoren',b.technician||'',b.resolution||'');
  res.json({id:r.lastInsertRowid,order_number:num});
});

app.put('/api/equipment/:id/service-orders/:oid', auth, canManage, (req,res) => {
  const b=req.body;
  db.prepare('UPDATE service_orders SET status=?,technician=?,resolution=?,completion_date=?,service_note=?,operating_hours=? WHERE id=? AND equipment_id=?').run(
    b.status,b.technician,b.resolution,b.completion_date,b.service_note,b.operating_hours,req.params.oid,req.params.id);
  res.json({success:true});
});

app.delete('/api/equipment/:id/service-orders/:oid', auth, adminOnly, (req,res) => {
  db.prepare('DELETE FROM service_orders WHERE id=? AND equipment_id=?').run(req.params.oid, req.params.id);
  res.json({success:true});
});

// ─── USERS (admin only) ───────────────────────────────────────────────────────
app.get('/api/users', auth, adminOnly, (_,res) => {
  res.json(db.prepare('SELECT id,username,full_name,role,active,created_at FROM users ORDER BY role,full_name').all());
});

app.post('/api/users', auth, adminOnly, (req,res) => {
  const b=req.body;
  if(!b.username||!b.password||!b.full_name||!b.role) return res.status(400).json({error:'Popunite sva polja'});
  try {
    const r = db.prepare('INSERT INTO users(username,password_hash,full_name,role)VALUES(?,?,?,?)').run(b.username,hashPwd(b.password),b.full_name,b.role);
    res.json({id:r.lastInsertRowid});
  } catch(e) { res.status(400).json({error:'Korisničko ime već postoji'}); }
});

app.put('/api/users/:id', auth, adminOnly, (req,res) => {
  const b=req.body;
  if(b.password) db.prepare('UPDATE users SET full_name=?,role=?,active=?,password_hash=? WHERE id=?').run(b.full_name,b.role,b.active??1,hashPwd(b.password),req.params.id);
  else db.prepare('UPDATE users SET full_name=?,role=?,active=? WHERE id=?').run(b.full_name,b.role,b.active??1,req.params.id);
  res.json({success:true});
});

app.delete('/api/users/:id', auth, adminOnly, (req,res) => {
  if(parseInt(req.params.id)===req.user.id) return res.status(400).json({error:'Ne možete obrisati sopstveni nalog'});
  db.prepare('DELETE FROM users WHERE id=?').run(req.params.id);
  res.json({success:true});
});

// ─── START ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT||3000;
app.listen(PORT, ()=>{
  console.log(`\n  ✅  EMS Evidencija opreme v${APP_VERSION}`);
  console.log(`  🌐  http://localhost:${PORT}`);
  console.log(`\n  Nalozi za testiranje:`);
  console.log(`  admin    / admin123`);
  console.log(`  menadzer / menadzer123`);
  console.log(`  operater / operater123`);
  console.log(`  gost     / gost123\n`);
});
