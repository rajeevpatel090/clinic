// Sets the admin password from ADMIN_EMAIL and ADMIN_PASSWORD. Stop the app first when using the embedded database.
import { config } from './config.js';
import { connect, migrate, one, q, close } from './db.js';
import { hashPassword } from './lib.js';
if (!config.adminEmail || config.adminPassword.length < 10)
  throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of 10 or more characters.');
await connect();
await migrate();
const u = await one(
  "insert into users(name,email,role,password_hash,email_verified) values('Platform Admin',$1,'super_admin',$2,true) on conflict(email) do update set password_hash=$2 where users.role='super_admin' returning id",
  [config.adminEmail, await hashPassword(config.adminPassword)],
);
if (u) await q('delete from sessions where user_id=$1', [u.id]);
console.log(
  u ? 'Admin password saved.' : 'That email belongs to an account that is not an admin. Nothing changed.',
);
await close();
