// Lists the logins, then sets a new password for one of them, on the LIVE server.
// Run inside the container (as root):
//   cd /opt/epro-trips/app && runuser -u eprotrips -- node deploy/reset-password.cjs
// The password is typed in (not saved anywhere else) and stored hashed.
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const readline = require('readline');

const DB = process.env.DB_PATH || '/var/lib/epro-trips/trips.db';
const db = new Database(DB);
console.table(db.prepare('SELECT username, display_name, role, is_active FROM users').all());

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('Username to reset: ', (username) => {
  rl.question('New password (10+ characters): ', (password) => {
    rl.close();
    if (password.length < 10) return console.log('Too short. Nothing changed.');
    const r = db.prepare('UPDATE users SET password = ? WHERE username = ?').run(bcrypt.hashSync(password, 10), username.trim());
    console.log(r.changes ? 'Done. Sign in with the new password.' : 'User not found. Nothing changed.');
  });
});
