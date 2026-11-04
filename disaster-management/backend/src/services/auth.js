'use strict';
/** JWT auth with role-based access (authority | rescue | citizen). */
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const S = require('./serialize');
const { newPerson } = require('./factories');
const { HttpError } = require('./rescue');

const DEMO_USERS = [
  { role: 'authority', name: 'Control Room', phone: '+919000000001' },
  { role: 'rescue', name: 'Rescue Team Alpha', phone: '+919000000002', teamName: 'Alpha' },
  { role: 'citizen', name: 'Priya (Citizen)', phone: '+919000000003',
    homeAddress: { text: 'Registered home address (reference only)', lat: null, lng: null } },
];

class AuthService {
  constructor(ctx) { this.ctx = ctx; }

  sign(user) {
    return jwt.sign({ sub: user._id, role: user.role }, this.ctx.config.jwtSecret, { expiresIn: this.ctx.config.jwtExpiresIn });
  }

  /** Returns the user document for a token, or throws 401. */
  async verify(token) {
    if (!token) throw new HttpError(401, 'missing token');
    let claims;
    try { claims = jwt.verify(token, this.ctx.config.jwtSecret); } catch { throw new HttpError(401, 'invalid token'); }
    const user = await this.ctx.store.users.get(claims.sub);
    if (!user) throw new HttpError(401, 'unknown user');
    return user;
  }

  async register({ name, phone, password, role = 'citizen', teamName, homeAddress }, { allowAuthority = false } = {}) {
    const { store } = this.ctx;
    if (!name || !phone || !password) throw new HttpError(400, 'name, phone and password are required');
    if (String(password).length < 6) throw new HttpError(400, 'password must be at least 6 characters');
    if (!['citizen', 'rescue', 'authority'].includes(role)) throw new HttpError(400, 'invalid role');
    if (role === 'authority' && !allowAuthority) throw new HttpError(403, 'authority accounts are provisioned by the server');
    if (await store.users.findOne({ phone })) throw new HttpError(409, 'phone already registered');
    const user = await store.users.insert({
      name, phone, role, teamName: teamName || null, passwordHash: await bcrypt.hash(String(password), 10), pushTokens: [], personId: null,
    });
    if (role !== 'authority') {
      const person = await store.people.insert(newPerson({
        userId: user._id, name: role === 'rescue' ? (teamName ? `Team ${teamName}` : name) : name, phone,
        kind: role === 'rescue' ? 'rescue_team' : 'citizen', origin: 'app',
        homeAddress: homeAddress || null, // reference only, never a current location
      }));
      return store.users.update(user._id, { personId: person._id });
    }
    return user;
  }

  async login({ phone, password }) {
    const user = phone && await this.ctx.store.users.findOne({ phone });
    if (!user || !(await bcrypt.compare(String(password || ''), user.passwordHash))) throw new HttpError(401, 'invalid phone or password');
    return { token: this.sign(user), user: S.user(user) };
  }

  async addPushToken(user, token, platform) {
    if (!token) throw new HttpError(400, 'token required');
    const { store } = this.ctx;
    // A device token belongs to one account: remove it from anyone else (shared demo phones).
    for (const other of await store.users.find({})) {
      if (other._id !== user._id && (other.pushTokens || []).some((t) => t.token === token)) {
        await store.users.update(other._id, { pushTokens: other.pushTokens.filter((t) => t.token !== token) });
      }
    }
    const fresh = await store.users.get(user._id);
    const tokens = (fresh.pushTokens || []).filter((t) => t.token !== token);
    await store.users.update(user._id, { pushTokens: [...tokens, { token, platform: platform || 'unknown' }].slice(-5) });
  }

  async seedDemoUsers() {
    const { config, store } = this.ctx;
    if (!config.seedDemoUsers || !config.demoPassword) return [];
    const created = [];
    for (const u of DEMO_USERS) {
      if (await store.users.findOne({ phone: u.phone })) continue;
      await this.register({ ...u, password: config.demoPassword }, { allowAuthority: true });
      created.push(u.phone);
    }
    if (created.length) console.log(`[seed] demo users created: ${created.join(', ')}`);
    return created;
  }
}

module.exports = { AuthService, DEMO_USERS };
