import bcrypt from 'bcryptjs';
import { Writable } from 'node:stream';
import readline from 'node:readline/promises';

const SALT_ROUNDS = 12;

async function promptHidden(label) {
  let muted = false;
  const mutableStdout = new Writable({
    write(chunk, encoding, callback) {
      if (!muted) {
        process.stdout.write(chunk, encoding);
      }
      callback();
    },
  });

  const rl = readline.createInterface({
    input: process.stdin,
    output: mutableStdout,
    terminal: true,
  });

  try {
    process.stdout.write(label);
    muted = true;
    const answer = await rl.question('');
    process.stdout.write('\n');
    return answer;
  } finally {
    rl.close();
  }
}

async function readStdinPassword() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
}

async function main() {
  let password = '';

  if (process.stdin.isTTY) {
    password = await promptHidden('Enter admin password (hidden): ');
    const confirm = await promptHidden('Confirm admin password (hidden): ');
    if (password !== confirm) {
      console.error('Error: Passwords do not match.');
      process.exit(1);
    }
  } else {
    password = await readStdinPassword();
  }

  if (password.length < 8) {
    console.error('Error: Admin password must be at least 8 characters long.');
    process.exit(1);
  }

  if (Buffer.byteLength(password, 'utf8') > 72) {
    console.error('Error: Admin password must not exceed 72 UTF-8 bytes for bcrypt.');
    process.exit(1);
  }

  const hash = await bcrypt.hash(password, SALT_ROUNDS);
  console.log('\nGenerated bcrypt hash (12 salt rounds):\n');
  console.log(`ADMIN_PASSWORD_HASH='${hash}'`);
  console.log('\nAdd ADMIN_USER_ID and ADMIN_PASSWORD_HASH to your server .env or hosting Secrets (without quotes if pasting into a cloud UI).');
}

main().catch((err) => {
  console.error('Failed to generate password hash:', err instanceof Error ? err.message : err);
  process.exit(1);
});
