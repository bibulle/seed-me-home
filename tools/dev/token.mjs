// Opens a session without Google, for the development only: prints what to paste in the console of the browser.
// It needs the secret of the backend, so it is useless elsewhere.
// Usage: docker compose exec app node tools/dev/token.mjs [--user]   (administrator by default)
import jsonwebtoken from 'jsonwebtoken';

const isAdmin = !process.argv.includes('--user');
const user = { name: 'Dev User', given_name: 'Dev', family_name: 'User', provider: 'google', providerId: '0', isAdmin };
const token = jsonwebtoken.sign(user, process.env.AUTHENT_JWT_SECRET, { expiresIn: 3600 });

console.log(`localStorage.setItem('id_token', '${token}'); location.reload();`);
