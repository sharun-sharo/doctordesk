/**
 * Seed demo clinical records for the Admin user (admin@doctordesk.com):
 * patients, appointments, prescriptions, and invoices.
 *
 * Run after the admin user exists: npm run seed:demo
 * npm run seed calls this after creating that user.
 * Re-running does not duplicate rows. If the demo patients or INV-DEMO-* invoices
 * are already present, the script leaves them in place.
 * The Admin user is the doctor and creator, so they see this data after login.
 * This does not create any other users.
 */
require('dotenv').config();
const { pool } = require('../config/database');

const DEFAULT_ADMIN_EMAIL = 'admin@doctordesk.com';

const DEMO_PATIENTS = [
  { name: 'Demo Patient One', phone: '9876543210', email: 'demo1@example.com', gender: 'male' },
  { name: 'Demo Patient Two', phone: '9876543211', email: 'demo2@example.com', gender: 'female' },
  { name: 'Demo Patient Three', phone: '9876543212', email: null, gender: 'other' },
  { name: 'Ravi Kumar', phone: '9876543213', email: 'ravi@example.com', gender: 'male' },
  { name: 'Sneha Patel', phone: '9876543214', email: 'sneha@example.com', gender: 'female' },
];

const DEMO_INVOICE_NUMBERS = ['INV-DEMO-001', 'INV-DEMO-002', 'INV-DEMO-003'];

function isoDate(offsetDays) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

async function demoDataExists(email) {
  const phones = DEMO_PATIENTS.map((p) => p.phone);
  const [rows] = await pool.execute(
    `SELECT
       (SELECT COUNT(*) FROM invoices WHERE invoice_number IN (${DEMO_INVOICE_NUMBERS.map(() => '?').join(',')}) AND deleted_at IS NULL) AS invoices,
       (SELECT COUNT(*) FROM patients WHERE phone IN (${phones.map(() => '?').join(',')}) AND deleted_at IS NULL) AS patients`,
    [...DEMO_INVOICE_NUMBERS, ...phones]
  );
  const invoices = Number(rows[0].invoices) || 0;
  const patients = Number(rows[0].patients) || 0;
  if (invoices > 0 || patients > 0) {
    console.log(
      `Demo data already present (${patients} demo patient(s), ${invoices} demo invoice(s)). Skipping.`
    );
    console.log(`Log in as ${email} / Admin@123 to see it.`);
    return true;
  }
  return false;
}

async function seedDemoData(adminEmail) {
  const email = String(adminEmail || process.env.SEED_DEMO_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL)
    .trim()
    .toLowerCase();

  const [adminRows] = await pool.execute(
    'SELECT id FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1',
    [email]
  );
  if (!adminRows.length) {
    throw new Error(`Admin user not found: ${email}. Run "npm run seed" first.`);
  }
  const adminId = adminRows[0].id;

  if (await demoDataExists(email)) {
    return { skipped: true, adminId };
  }

  console.log(`Using admin id ${adminId} (${email}) for demo data.\n`);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const patientIds = [];
    for (const p of DEMO_PATIENTS) {
      const [r] = await conn.execute(
        `INSERT INTO patients (name, phone, email, gender, created_by) VALUES (?, ?, ?, ?, ?)`,
        [p.name, p.phone, p.email || null, p.gender || null, adminId]
      );
      patientIds.push(r.insertId);
    }
    console.log(`Created ${patientIds.length} demo patients.`);

    const today = isoDate(0);
    const yesterday = isoDate(-1);
    const tomorrow = isoDate(1);

    const appointments = [
      { date: today, start: '09:00:00', end: '09:30:00', status: 'scheduled', patientIdx: 0 },
      { date: today, start: '10:00:00', end: '10:30:00', status: 'completed', patientIdx: 1 },
      { date: today, start: '11:00:00', end: '11:30:00', status: 'cancelled', patientIdx: 2 },
      { date: yesterday, start: '14:00:00', end: '14:30:00', status: 'completed', patientIdx: 0 },
      { date: yesterday, start: '15:00:00', end: '15:30:00', status: 'completed', patientIdx: 3 },
      { date: tomorrow, start: '09:30:00', end: '10:00:00', status: 'scheduled', patientIdx: 4 },
      { date: tomorrow, start: '16:00:00', end: '16:30:00', status: 'scheduled', patientIdx: 1 },
    ];

    const appointmentIds = [];
    for (const a of appointments) {
      const [r] = await conn.execute(
        `INSERT INTO appointments (patient_id, doctor_id, appointment_date, start_time, end_time, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [patientIds[a.patientIdx], adminId, a.date, a.start, a.end, a.status, adminId]
      );
      appointmentIds.push(r.insertId);
    }
    console.log(`Created ${appointmentIds.length} demo appointments.`);

    const medicinesJson = JSON.stringify([
      { medicine_id: null, name: 'Paracetamol', dosage: '500mg', duration: '5 days', instructions: 'After food' },
      { medicine_id: null, name: 'Cetirizine', dosage: '10mg', duration: '3 days', instructions: 'At night' },
    ]);

    await conn.execute(
      `INSERT INTO prescriptions (patient_id, doctor_id, appointment_id, diagnosis, notes, medicines)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [patientIds[0], adminId, appointmentIds[0], 'Fever', 'Rest advised.', medicinesJson]
    );
    await conn.execute(
      `INSERT INTO prescriptions (patient_id, doctor_id, appointment_id, diagnosis, notes, medicines)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [patientIds[1], adminId, appointmentIds[1], 'Cold', null, medicinesJson]
    );
    await conn.execute(
      `INSERT INTO prescriptions (patient_id, doctor_id, diagnosis, notes, medicines)
       VALUES (?, ?, ?, ?, ?)`,
      [patientIds[3], adminId, 'Follow-up', 'Routine check.', '[]']
    );
    console.log('Created 3 demo prescriptions.');

    const invoiceIds = [];
    for (let i = 0; i < 3; i++) {
      const subtotal = [500, 1200, 350][i];
      const tax = Math.round(subtotal * 0.05);
      const total = subtotal + tax;
      const status = i === 0 ? 'paid' : 'pending';
      const paidAmount = i === 0 ? total : 0;
      const [r] = await conn.execute(
        `INSERT INTO invoices (invoice_number, patient_id, appointment_id, subtotal, tax_percent, tax_amount, discount, total, payment_status, paid_amount, created_by)
         VALUES (?, ?, ?, ?, 5, ?, 0, ?, ?, ?, ?)`,
        [
          DEMO_INVOICE_NUMBERS[i],
          patientIds[i],
          i === 0 ? appointmentIds[0] : null,
          subtotal,
          tax,
          total,
          status,
          paidAmount,
          adminId,
        ]
      );
      invoiceIds.push(r.insertId);
    }
    for (let i = 0; i < 3; i++) {
      await conn.execute(
        `INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total)
         VALUES (?, 'consultation', ?, 1, ?, ?)`,
        [invoiceIds[i], 'Consultation', [500, 1200, 350][i], [500, 1200, 350][i]]
      );
    }
    console.log('Created 3 demo invoices with items.');

    await conn.commit();
    console.log('\nDemo data seeded successfully.');
    console.log(`Log in as ${email} / Admin@123 to see the data.`);
    return { skipped: false, adminId, patients: patientIds.length, appointments: appointmentIds.length };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  seedDemoData()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed demo failed:', err.message);
      process.exit(1);
    });
}

module.exports = { seedDemoData };
