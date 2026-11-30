/**
 * Seed exactly one Admin user for sign-in.
 * Run after schema: npm run seed
 * Re-running updates this same user (password, name, role, active) and does not insert a duplicate.
 *
 * Login: admin@doctordesk.com / Admin@123
 * Role: admin (roles.id = 2, from database/schema.sql)
 *
 * Roles and the default clinic_settings row come from the schema. This script does not
 * create other users. It also loads that admin's demo patients, appointments,
 * prescriptions, and invoices (same records as npm run seed:demo).
 */
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { pool } = require('../config/database');
const { ROLES } = require('../config/roles');
const { seedDemoData } = require('./seedDemoData');

const ADMIN = {
  email: 'admin@doctordesk.com',
  password: 'Admin@123',
  name: 'Clinic Admin',
  role_id: ROLES.ADMIN,
};

async function seed() {
  const email = ADMIN.email.trim().toLowerCase();

  const [roles] = await pool.execute('SELECT id, name FROM roles WHERE id = ?', [ADMIN.role_id]);
  if (!roles.length || roles[0].name !== 'admin') {
    throw new Error(
      'Admin role (id 2, name admin) is missing. Import database/schema.sql or run npm run migrate before npm run seed.'
    );
  }

  const hashedPassword = await bcrypt.hash(ADMIN.password, 12);
  const [existing] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
  if (existing.length > 0) {
    // Keep the current display name. Production already uses this email as Sophia.
    await pool.execute(
      `UPDATE users SET password = ?, role_id = ?, is_active = 1, deleted_at = NULL WHERE id = ?`,
      [hashedPassword, ADMIN.role_id, existing[0].id]
    );
    console.log(`Admin ready (updated): ${email}`);
  } else {
    await pool.execute(
      `INSERT INTO users (email, password, name, role_id, is_active) VALUES (?, ?, ?, ?, 1)`,
      [email, hashedPassword, ADMIN.name, ADMIN.role_id]
    );
    console.log(`Admin ready (created): ${email}`);
  }

  await seedDemoData(email);

  console.log('\nLogin credentials:');
  console.log(`  Admin: ${email} / Admin@123`);
  console.log('\nChange the password after first login.');
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
