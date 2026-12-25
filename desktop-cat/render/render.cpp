// Offline sprite renderer: poses a small 3D cat rig and draws it as tens of thousands of fur strands.
// usage: render <outdir> [clip]     writes <clip>.raw (RGBA frames, W x H) and clips.txt
#include <cmath>
#include <cstdio>
#include <cstring>
#include <cstdint>
#include <string>
#include <vector>
#include <functional>
#include <algorithm>
using namespace std;
const int W = 380, H = 330, SS = 4, OX = 190, OY = 262; // OX,OY = ground point under the cat
const float PI = 3.14159265f, D2R = PI / 180;

struct V { float x = 0, y = 0, z = 0; };
V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
float len(V a) { return sqrtf(dot(a, a)); }
V nrm(V a) { float l = len(a); return l > 1e-6f ? a * (1 / l) : V{0, 1, 0}; }
V mix(V a, V b, float t) { return a + (b - a) * t; }
float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
float ease(float t) { t = clampf(t, 0, 1); return t * t * (3 - 2 * t); }
struct Rng { uint32_t s; float f() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return (s & 0xffffff) / float(0x1000000); } float n() { return f() * 2 - 1; } };

// ---------------------------------------------------------------- pose
struct Pose { // floats only, so any two poses can be blended
  float hipX = -36, hipY = 57, chX = 27, chY = 60, arch = 1;
  float hX = 27, hY = 33, hZ = 3, hYaw = 22, hPitch = 0, hRoll = 0;     // head, relative to chest
  float ft[4][3] = {{33, 0, 11}, {33, 0, -11}, {-40, 0, 12}, {-40, 0, -12}}; // foreN foreF hindN hindF
  float tA = 55, tC = 40, tZ = 0, tW = 0, tWp = 0;                      // tail base angle, curl, sideways sweep, wave
  float eye = 1, happy = 0, mouth = 0, tongue = 0, earBack = 0, fluff = 1, breath = 0, lookX = 0, lookY = 0;
  float yaw = 0, pitch = 0, roll = 0, pivY = 40, lift = 0;              // whole-cat transform
  float footDrop = 0, tailFloor = 1;
};
Pose blend(const Pose& a, const Pose& b, float t) {
  Pose r; const float *p = (const float*)&a, *q = (const float*)&b; float* o = (float*)&r;
  for (size_t i = 0; i < sizeof(Pose) / 4; i++) o[i] = p[i] + (q[i] - p[i]) * t;
  return r;
}

// ---------------------------------------------------------------- raster
struct Img {
  vector<float> z; vector<V> c;
  Img() : z(W * SS * H * SS, -1e9f), c(W * SS * H * SS) {}
  void put(int x, int y, float d, V col) {
    if (x < 0 || y < 0 || x >= W * SS || y >= H * SS) return;
    int i = y * W * SS + x; if (d > z[i]) { z[i] = d; c[i] = col; }
  }
};
struct Cat {
  Pose p; Img im; float cy, sy, cr, sr, cp, sp; const float CP = cosf(9 * D2R), SP = sinf(9 * D2R);
  V rot(V v) { // roll about long axis, pitch, yaw -> view space (x right, y up, z to viewer)
    V a{v.x, v.y * cr - v.z * sr, v.y * sr + v.z * cr};
    V b{a.x * cp - a.y * sp, a.x * sp + a.y * cp, a.z};
    V c{b.x * cy - b.z * sy, b.y, b.x * sy + b.z * cy};
    return {c.x, c.y * CP - c.z * SP, c.z * CP + c.y * SP};
  }
  V pos(V v) { V q = rot({v.x, v.y - p.pivY, v.z}); return q + V{0, (p.pivY + p.lift) * CP, (p.pivY + p.lift) * SP}; }
  static V fur(float v) {
    static const V k[4] = {{98, 104, 132}, {168, 174, 198}, {224, 227, 238}, {255, 253, 249}};
    v = clampf(v, 0, 1) * 3; int i = min(2, (int)v); return mix(k[i], k[i + 1], v - i);
  }
  static float lit(V n) { return 0.44f + 0.36f * n.y + 0.24f * n.z; }
  void ell(V c, V ax, V ay, V az, function<V(V, V)> shade, float bias = 0) { // axes scaled, view space
    float R = max(len(ax), max(len(ay), len(az)));
    float la = dot(ax, ax), lb = dot(ay, ay), lc = dot(az, az);
    V ux = ax * (1 / la), uy = ay * (1 / lb), uz = az * (1 / lc);
    int x0 = (c.x - R + OX) * SS, x1 = (c.x + R + OX) * SS, y0 = (OY - c.y - R) * SS, y1 = (OY - c.y + R) * SS;
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
      V o{(x + .5f) / SS - OX - c.x, OY - (y + .5f) / SS - c.y, 0};
      V a{dot(o, ux), dot(o, uy), dot(o, uz)}, d{ux.z, uy.z, uz.z};
      float A = dot(d, d), B = dot(a, d), C = dot(a, a) - 1, q = B * B - A * C; if (q < 0) continue;
      float t = (-B + sqrtf(q)) / A; V l = a + d * t;
      V n = nrm(ux * l.x + uy * l.y + uz * l.z);
      V col = shade(l, n); if (col.x < 0) continue;
      im.put(x, y, c.z + t + bias, col);
    }
  }
  void ball(V c, float r) { ell(c, {r, 0, 0}, {0, r, 0}, {0, 0, r}, [](V, V n) { return fur(lit(n) - .22f); }); }
  void strand(V r, V n, V comb, float L, float lift, float grav, float shade, float w = 2.4f, V tint = {1, 1, 1}) {
    V d = nrm(n * lift + comb * (1 - lift)); float l0 = lit(nrm(n + d * .35f)) + shade;
    int N = max(3, int(L * SS * .8f)); 
    for (int i = 0; i <= N; i++) {
      float s = i / float(N); V q = r + d * (L * s) + V{0, -grav * L * s * s, 0};
      if (p.tailFloor > .5f && q.y < -9) break;
      V c = fur(l0 - .17f + .30f * s); c = {c.x * tint.x, c.y * tint.y, c.z * tint.z};
      float ww = w * (1 - s * .8f); int k = max(1, (int)lroundf(ww));
      int X = (q.x + OX) * SS, Y = (OY - q.y) * SS;
      for (int a = 0; a < k; a++) for (int b = 0; b < k; b++) im.put(X + a - k / 2, Y + b - k / 2, q.z, c);
    }
  }
  void line(V a, V b, V c, float w, V col, float bias = 0) { // quadratic curve
    int N = len(b - a) * SS + len(c - b) * SS + 2; int k = max(1, (int)lroundf(w));
    for (int i = 0; i <= N; i++) { float t = i / float(N); V q = mix(mix(a, b, t), mix(b, c, t), t);
      int X = (q.x + OX) * SS, Y = (OY - q.y) * SS;
      for (int u = 0; u < k; u++) for (int v = 0; v < k; v++) im.put(X + u - k / 2, Y + v - k / 2, q.z + bias, col); }
  }
  // Furry tube through model-space rings. comb: +1 combs towards the last ring.
  struct Ring { V c; float rh, rw, L; };
  void tube(const vector<Ring>& R, int count, uint32_t seed, float comb, float lift, float grav, V down, float jitter = .28f, float sh = 0) {
    int n = R.size(); vector<V> T(n), U(n), S(n);
    for (int i = 0; i < n; i++) {
      T[i] = nrm(R[min(n - 1, i + 1)].c - R[max(0, i - 1)].c);
      if (i == 0) { V ref = fabsf(T[0].z) > .9f ? V{0, 1, 0} : V{0, 0, 1}; S[0] = nrm(ref - T[0] * dot(ref, T[0])); }
      else S[i] = nrm(S[i - 1] - T[i] * dot(S[i - 1], T[i]));
      U[i] = cross(S[i], T[i]);
    }
    for (int i = 0; i + 1 < n; i++) { int k = max(1, int(len(R[i + 1].c - R[i].c) / 2));
      for (int j = 0; j < k; j++) { float t = j / float(k); V c = mix(R[i].c, R[i + 1].c, t);
        float a = R[i].rh + (R[i + 1].rh - R[i].rh) * t, b = R[i].rw + (R[i + 1].rw - R[i].rw) * t;
        ell(pos(c), rot(T[i] * min(a, b)), rot(U[i] * a), rot(S[i] * b), [](V, V nn) { return fur(lit(nn) - .24f); }); } }
    Rng g{seed};
    vector<float> cl(400 * 3); for (auto& x : cl) x = g.n();
    vector<float> cum(n, 0); for (int i = 1; i < n; i++) cum[i] = cum[i - 1] + (len(R[i].c - R[i - 1].c) + .5f) ;
    for (int k = 0; k < count; k++) {
      float u = g.f() * (n - 1), ph = g.f() * 2 * PI, r1 = g.n(), r2 = g.n(), r3 = g.f(), r4 = g.n();
      int i = min(n - 2, (int)u); float t = u - i;
      V c = mix(R[i].c, R[i + 1].c, t), tt = nrm(mix(T[i], T[i + 1], t)), uu = nrm(mix(U[i], U[i + 1], t)), s = nrm(mix(S[i], S[i + 1], t));
      float a = R[i].rh + (R[i + 1].rh - R[i].rh) * t, b = R[i].rw + (R[i + 1].rw - R[i].rw) * t, L = R[i].L + (R[i + 1].L - R[i].L) * t;
      V nn = nrm(uu * (cosf(ph) * b) + s * (sinf(ph) * a)); V root = c + uu * (cosf(ph) * a * .96f) + s * (sinf(ph) * b * .96f);
      float e0 = 1 - clampf(u / 1.2f, 0, 1), e1 = 1 - clampf((n - 1 - u) / 1.2f, 0, 1);
      nn = nrm(nn + tt * (e1 * .9f - e0 * .9f));
      int ci = (int(u * 2.1f) * 13 + int(ph / (2 * PI) * 13)) % 400; float *q = &cl[ci * 3];
      V cm = nrm(tt * comb + down * (1 - fabsf(nn.y) * .5f) + (s * q[0] + uu * q[1] + tt * q[2] * .5f) * jitter * 1.5f + (s * r1 + uu * r2) * jitter);
      V vn = rot(nn); if (vn.z < -.75f) continue;
      strand(pos(root), vn, rot(cm), L * p.fluff * (.65f + .5f * r3), lift, grav, sh + r4 * .06f + q[1] * .05f);
    }
  }
  static V catmull(const vector<V>& P, float u) {
    int n = P.size(), i = min(n - 2, (int)u); float t = u - i;
    V a = P[max(0, i - 1)], b = P[i], c = P[i + 1], d = P[min(n - 1, i + 2)];
    return (b * 2 + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * (t * t) + (b * 3 - a - c * 3 + d) * (t * t * t)) * .5f;
  }
  static V knee(V a, V& b, float l1, float l2, float dir) { // two-bone IK in the leg's plane
    V d = b - a; float L = len(d), mx = (l1 + l2) * .995f; if (L > mx) { b = a + d * (mx / L); d = b - a; L = mx; }
    float x = (l1 * l1 - l2 * l2 + L * L) / (2 * max(L, .1f)), h = sqrtf(max(0.f, l1 * l1 - x * x));
    V t = nrm(d), pn = nrm(V{-t.y, t.x, 0}); if (pn.x * dir < 0) pn = pn * -1;
    if (fabsf(pn.x) < .05f && pn.y < 0) pn = pn * -1;
    return a + t * x + pn * h;
  }
  void paw(V ft, float drop, uint32_t seed) {
    V fw = nrm({cosf(drop), -sinf(drop), 0}), up = nrm({sinf(drop), cosf(drop), 0});
    V c = ft + V{2, 6, 0};
    ell(pos(c), rot(fw * 10), rot(up * 6.6f), rot({0, 0, 8}), [](V l, V n) {
      float v = lit(n) - .02f; for (float k : {-.36f, 0.f, .36f}) if (l.x > .62f && fabsf(l.z - k) < .06f && l.y < .55f) v -= .28f;
      return fur(v); }, .8f);
    Rng g{seed};
    for (int i = 0; i < 1100; i++) { float a = g.f() * 2 * PI, h = g.n(), r = sqrtf(1 - h * h), x = r * cosf(a), z = r * sinf(a);
      V n = nrm(fw * (x / 10) + up * (h / 6.6f) + V{0, 0, z / 8}); V q = c + fw * (x * 9.8f) + up * (h * 6.3f) + V{0, 0, z * 7.8f};
      if (x > .6f || h < -.6f) continue; strand(pos(q), rot(n), rot(nrm(fw * .7f - up * .6f + V{g.n() * .2f, 0, g.n() * .3f})), 4.5f, .2f, .1f, g.n() * .06f - .02f, 2); }
  }
  void leg(V a, V k, V b, V f, float r0, float r1, float r2, float r3, uint32_t seed, float L) {
    vector<Ring> R; auto seg = [&](V p, V q, float s, float e, bool last) { for (int i = 0; i < (last ? 5 : 4); i++) { float t = i / 4.f; float r = s + (e - s) * t; R.push_back({mix(p, q, t), r, r * .9f, 0}); } };
    seg(a, k, r0, r1, false); seg(k, b, r1, r2, false); seg(b, f, r2, r3, true);
    int n = R.size(); for (int i = 0; i < n; i++) R[i].L = L * (1 - .62f * i / (n - 1));
    vector<V> s(n); for (int it = 0; it < 2; it++) { for (int i = 0; i < n; i++) s[i] = R[i].c; for (int i = 1; i < n - 1; i++) R[i].c = (s[i - 1] + s[i] * 2 + s[i + 1]) * .25f; }
    tube(R, 4200, seed, 1, .22f, .12f, {-.15f, -.2f, 0}, .22f, -.01f);
  }
  void head(V hc) {
    float y = p.hYaw * D2R, pt = p.hPitch * D2R, rl = p.hRoll * D2R;
    auto o = [&](V v) { // F,U,S -> model
      V a{v.x, v.y * cosf(rl) - v.z * sinf(rl), v.y * sinf(rl) + v.z * cosf(rl)};
      V b{a.x * cosf(pt) - a.y * sinf(pt), a.x * sinf(pt) + a.y * cosf(pt), a.z};
      return V{b.x * cosf(y) - b.z * sinf(y), b.y, b.x * sinf(y) + b.z * cosf(y)} * 1.13f; };
    auto P = [&](V v) { return pos(hc + o(v)); }; auto R = [&](V v) { return rot(o(v)); };
    auto base = [](V, V n) { return fur(lit(n) - .04f); };
    float jaw = p.mouth * 6;
    struct E { V c, r; }; vector<E> es = {{{0, 0, 0}, {21, 20.5f, 24}}, {{6, -8, 13}, {11, 10, 11}}, {{6, -8, -13}, {11, 10, 11}},
      {{18, -6.5f, 4.3f}, {6, 5, 5.6f}}, {{18, -6.5f, -4.3f}, {6, 5, 5.6f}}, {{14.5f - jaw * .3f, -12 - jaw, 0}, {6, 4.4f, 6.5f}}};
    for (auto& e : es) ell(P(e.c), R({e.r.x, 0, 0}), R({0, e.r.y, 0}), R({0, 0, e.r.z}), base);
    if (p.mouth > .05f) ell(P({19.5f, -10 - jaw * .5f, 0}), R({5, 0, 0}), R({0, 1 + jaw * .62f, 0}), R({0, 0, 5}), [&](V l, V) { return l.y < -.1f ? V{232, 128, 140} : V{120, 44, 58}; }, 1.5f);
    if (p.tongue > .05f) ell(P({22 + 3 * p.tongue, -11.5f, 0}), R({5, 0, 0}), R({0, 1.8f, 0}), R({0, 0, 3.2f}), [&](V, V n) { return V{240, 140, 152} * (.7f + .3f * lit(n)); }, 1);
    const V eyeC[2] = {{15.2f, 3.2f, 10.2f}, {15.2f, 3.2f, -10.2f}};
    // fur
    Rng g{777};
    for (int k = 0; k < 15000; k++) {
      int w = k % 15000; const E& e = es[w < 8200 ? 0 : w < 10200 ? 1 : w < 12200 ? 2 : w < 13100 ? 3 : w < 14000 ? 4 : 5];
      float h = g.n(), a = g.f() * 2 * PI, r = sqrtf(1 - h * h), r1 = g.n(), r2 = g.n(), r3 = g.f(), r4 = g.n(); V u{r * cosf(a), h, r * sinf(a)};
      V q = e.c + V{u.x * e.r.x, u.y * e.r.y, u.z * e.r.z} * .97f, n = nrm({u.x / e.r.x, u.y / e.r.y, u.z / e.r.z});
      bool bad = false; for (auto& c : eyeC) { V d = q - c; if (d.x > -6 && d.y * d.y * 1.15f + d.z * d.z < 6.9f * 6.9f) bad = true; }
      if (q.x > 20 && fabsf(q.z) < 3.4f && q.y > -5.5f && q.y < 0) bad = true;
      if (bad) continue;
      float back = clampf((14 - q.x) / 22, 0, 1), side = clampf((fabsf(q.z) - 12) / 12, 0, 1), low = clampf((2 - q.y) / 16, 0, 1);
      float L = 2.8f + 7 * back + 13 * side * low + 6 * low * back; if (w >= 12200) L = 2.4f;
      V away = nrm(q - V{26, -3, 0}); V cm = nrm(away - n * dot(away, n) + V{-.15f, -.25f * low, 0} + V{0, r1, r2} * .22f);
      V vn = R(n); if (vn.z < -.7f) continue;
      strand(P(q), vn, R(cm), L * (.7f + .5f * r3) * (.6f + .4f * p.fluff), .18f, .12f, r4 * .05f + .07f, 2.1f);
    }
    // eyes
    for (int i = 0; i < 2; i++) {
      V c = eyeC[i]; float sgn = c.z > 0 ? 1 : -1; V f = nrm({1, 0, sgn * .34f}), up{0, 1, 0}, s = cross(f, up);
      float op = p.eye, hp = p.happy; float lx = p.lookX, ly = p.lookY;
      ell(P(c), R(f * 4.6f), R(up * 5.9f), R(s * 6.2f), [=](V l, V n) {
        float lidT = -0.95f + 1.9f * op - .22f * l.z * l.z, lidB = -.95f + .2f * l.z * l.z; if (hp > .5f) lidT = lidB = .15f - .75f * l.z * l.z;
        if (op < .12f && hp <= .5f) lidT = lidB = -.35f + .4f * l.z * l.z;
        if (l.y > lidT || l.y < lidB) { float d = min(fabsf(l.y - lidT), fabsf(l.y - lidB)); if (d < .17f) return V{74, 62, 74}; return fur(lit(n) - .02f); }
        float dz = l.z - lx * .25f, dy = l.y - ly * .2f, r = sqrtf(dz * dz + dy * dy);
        V hl{l.z + .28f, l.y - .36f, 0}; if (len(hl) < .19f) return V{255, 255, 255};
        V h2{l.z - .25f, l.y + .32f, 0}; if (len(h2) < .10f) return V{210, 235, 255};
        if (r < .43f) return V{16, 20, 34}; if (r > .86f) return V{44, 60, 92};
        float t = (r - .43f) / .43f; V ir = mix({52, 118, 190}, {138, 202, 240}, clampf(t * .7f + .35f - l.y * .45f, 0, 1));
        if (lidT - l.y < .28f) ir = ir * .72f; return ir; }, 2.0f);
    }
    // nose + mouth
    ell(P({23.6f, -2.6f, 0}), R({2, 0, 0}), R({0, 2.0f, 0}), R({0, 0, 3.0f}), [](V l, V n) { if (l.y < -.1f && fabsf(l.z) > 1 - fabsf(l.y) * .9f) return V{-1, 0, 0}; return V{238, 146, 156} * (.72f + .42f * lit(n)); }, 1.6f);
    V mc{168, 110, 124}; line(P({24, -4.4f, 0}), P({24.3f, -5.6f, 0}), P({24, -7, 0}), 2.4f, mc, 1.5f);
    for (int s : {-1, 1}) line(P({24, -7, 0}), P({23.8f, -10.2f, s * 3.2f}), P({21.6f, -7.2f, s * 6.6f}), 2.4f, mc, 1.6f);
    // ears
    for (int s : {-1, 1}) {
      V b{-1, 14.5f, s * 14.f}, up = nrm({-.12f - p.earBack * .9f, 1 - p.earBack * .55f, s * (.42f + p.earBack * .7f)}), sd = nrm(V{-.25f * 1.f, -.38f, s * 1.f}); sd = nrm(sd - up * dot(sd, up));
      V f = cross(up, sd); if (f.x < 0) f = f * -1; const float hh = 17.5f, ww = 10.5f;
      auto E2 = [&](float a, float h) { float w = ww * powf(1 - h, .72f); return b + up * (h * hh) + sd * (a * w) - f * ((1 - a * a) * 4.5f * (1 - h)); };
      bool front = R(f).z > 0;
      for (int i = 0; i <= 160; i++) for (int j = 0; j <= 150; j++) { float a = i / 80.f - 1, h = j / 150.f; V q = P(E2(a, h));
        V c = front ? mix({226, 158, 164}, {250, 212, 212}, clampf(h * .5f + a * a * .6f, 0, 1)) : fur(lit(R(f * -1)));
        if (front && fabsf(a) > .84f) c = fur(.88f); int X = (q.x + OX) * SS, Y = (OY - q.y) * SS; im.put(X, Y, q.z, c); im.put(X + 1, Y, q.z, c); im.put(X, Y + 1, q.z, c); }
      Rng e{(uint32_t)(91)};
      for (int i = 0; i < 1500; i++) { float a = e.n(), h = e.f() * .97f, r1 = e.n(), r2 = e.n(), r3 = e.f(); int m = i % 5;
        if (m < 2) a = (a > 0 ? 1 : -1) * (.86f + .14f * fabsf(a)); if (m == 2) h *= .3f;
        V dir = nrm(up * .8f + sd * (m < 2 ? a * .5f : r1 * .3f - a * .3f) + f * (m == 2 ? .55f : 0) + V{r2, r1, 0} * .15f);
        if (m > 2) strand(P(E2(a, h) - f * .8f), R(f * -1), R(dir), 5 + 2 * r3, .1f, .05f, r1 * .06f + .05f, 2);
        else strand(P(E2(a, h)), R(nrm(f + up)), R(dir), m == 2 ? 6 + 8 * r3 : 3 + 3 * r3, .1f, .05f, r1 * .06f + .12f, 1.8f); }
    }
    // whiskers
    for (int s : {-1, 1}) for (int i = 0; i < 4; i++) { float d = i - 1.5f; V a{20, -6.5f + d * 1.2f, s * 7.f}, c{14 - i * 1.f, -8 + d * 6.5f, s * 40.f}, m{20, -4.5f + d * 2.6f, s * 24.f}; line(P(a), P(m), P(c), 1.6f, {236, 238, 246}, 2); }
  }
  void build() {
    float Y = (24 + p.yaw) * D2R; cy = cosf(Y); sy = sinf(Y); cr = cosf(p.roll * D2R); sr = sinf(p.roll * D2R); cp = cosf(p.pitch * D2R); sp = sinf(p.pitch * D2R);
    V hip{p.hipX, p.hipY, 0}, ch{p.chX, p.chY, 0}, hd = ch + V{p.hX, p.hY, p.hZ}, mid = (hip + ch) * .5f + V{0, p.arch, 0};
    V ax = nrm(ch - hip); float b = 1 + p.breath * .035f;
    // body
    vector<V> C = {hip - ax * 15 + V{0, -3, 0}, hip, mid, ch, mix(ch, hd, .42f), mix(ch, hd, .8f)};
    float rh[] = {13, 24, 24.5f, 24, 19, 15}, rw[] = {13, 22.5f, 22.5f, 20.5f, 18, 15}, L[] = {17, 17, 14, 20, 25, 17};
    vector<Ring> R; for (int i = 0; i <= 20; i++) { float u = i * 5 / 20.f; int k = min(4, (int)u); float t = ease(u - k);
      float bb = (u > .5f && u < 3.4f) ? b : 1; R.push_back({catmull(C, u), (rh[k] + (rh[k + 1] - rh[k]) * t) * bb, (rw[k] + (rw[k + 1] - rw[k]) * t) * bb, L[k] + (L[k + 1] - L[k]) * t}); }
    tube(R, 26000, 4242, -1, .30f, .22f, {0, -.75f, 0});
    // ruff on the chest: long hair falling from the throat
    Rng g{99}; V nb = mix(ch, hd, .45f), fw = nrm(V{hd.x - ch.x + 22, (hd.y - ch.y) * .2f, 0});
    for (int i = 0; i < 5200; i++) { float a = g.n() * 1.75f, h = g.f(), r1 = g.n(), r2 = g.n(), r3 = g.f(), cl = sinf(int(a * 5) * 7.f + int(h * 5) * 3.f);
      V c = mix(nb, ch + V{2, -4, 0}, h); float r = 17 + 3 * sinf(h * PI); V n = nrm(fw * cosf(a) + V{0, 0, sinf(a)} + V{0, -.15f, 0});
      V vn = rot(n); if (vn.z < -.6f) continue;
      strand(pos(c + n * r), vn, rot(nrm(V{.05f, -1, 0} + V{r1, 0, r2} * .22f + V{0, 0, cl * .25f})), (15 + 11 * r3) * p.fluff, .27f, .15f, r1 * .05f + cl * .045f + .02f); }
    // legs
    for (int i = 0; i < 4; i++) {
      bool fore = i < 2; float s = i % 2 ? -1 : 1; V f{p.ft[i][0], p.ft[i][1], p.ft[i][2]}; uint32_t sd = fore ? 11 : 23;
      if (fore) { V a = ch + V{3, -9, s * 10}, w = f + V{-1 - p.footDrop * 6, 11 + p.footDrop * 2, 0}; V w0 = w, k = knee(a, w, 23, 23, -1); f = f + (w - w0); leg(a, k, w, f + V{0, 6, 0}, 13, 9.5f, 7.6f, 7, sd, 11); }
      else { V a = hip + V{0, -5, s * 9}, w = f + V{-11, 12 + p.footDrop * 2, 0}; V w0 = w, k = knee(a, w, 25, 24, 1); f = f + (w - w0); leg(a, k, w, f + V{0, 6, 0}, 18, 13.5f, 7.4f, 7, sd, 13); }
      paw(f, p.footDrop, 31);
    }
    // tail
    V t = hip - ax * 17 + V{0, 8, 0}; vector<Ring> TR; int n = 16;
    for (int i = 0; i < n; i++) { float u = i / float(n - 1); TR.push_back({t, 6.5f - 2.5f * u, 6.5f - 2.5f * u, 9 + 15 * sinf(min(1.f, u * 1.25f + .12f) * PI * .62f)});
      float a = (p.tA + p.tC * u + p.tW * sinf(u * 4.2f - p.tWp) * u) * D2R, z = p.tZ * (.25f + u * .75f) * D2R;
      t = t + V{-cosf(a) * cosf(z), sinf(a), cosf(a) * sinf(z)} * 6.6f; if (p.tailFloor > .5f && t.y < 9) t.y = 9; }
    tube(TR, 9000, 5150, 1, .40f, .16f, {0, -.1f, 0}, .22f, .01f);
    head(hd);
  }
  void out(uint8_t* o) {
    vector<float> A(W * H), Dp(W * H, 0); vector<V> C(W * H);
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { V s; float n = 0, d = 0;
      for (int j = 0; j < SS; j++) for (int i = 0; i < SS; i++) { int k = (y * SS + j) * W * SS + x * SS + i; if (im.z[k] > -1e8f) { s = s + im.c[k]; d += im.z[k]; n++; } }
      int k = y * W + x; A[k] = n / (SS * SS); if (n) { C[k] = s * (1 / n); Dp[k] = d / n; } }
    // depth based occlusion separates white limbs from the white body
    const int R = 7;
#define AT(X, Y) ((Y) * W + (X))
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { int k = AT(x, y); float occ = 0, wt = 0, hal = 0;
      for (int j = -R; j <= R; j += 1) for (int i = -R; i <= R; i += 1) { int X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; float r2 = i * i + j * j; if (r2 > R * R) continue;
        float w = 1 - r2 / (R * R + 1.f); wt += w; if (A[AT(X, Y)] > .3f) { if (A[k] > 0) occ += w * clampf((Dp[AT(X, Y)] - Dp[k] - 5) / 16, 0, 1); } 
        if (r2 <= 9) hal += (1 - r2 / 10) * A[AT(X, Y)]; }
      float m = 1 - .42f * clampf(occ / wt * 1.5f, 0, 1); V c = C[k] * m; c.z = min(255.f, c.z * (1 + (1 - m) * .16f));
      float ha = clampf(hal / 15.f, 0, 1) * .20f, a = A[k], fa = a + ha * (1 - a); V h{70, 76, 100};
      V f = fa > 0 ? (c * a + h * (ha * (1 - a))) * (1 / fa) : V{}; if (fa < .02f) fa = 0;
      o[k * 4] = clampf(f.x, 0, 255); o[k * 4 + 1] = clampf(f.y, 0, 255); o[k * 4 + 2] = clampf(f.z, 0, 255); o[k * 4 + 3] = fa * 255 + .5f; }
  }
};
#include "clips.h"
int main(int c, char** v) {
  string dir = v[1]; auto clips = makeClips(); FILE* L = nullptr; if (c < 3) L = fopen((dir + "/clips.txt").c_str(), "w");
  for (auto& k : clips) {
    if (L) fprintf(L, "%s %d %g %d %g\n", k.name.c_str(), k.n, k.fps, k.loop, k.dist);
    if (c > 2 && string(",") .append(v[2]).append(",").find("," + k.name + ",") == string::npos) continue;
    vector<uint8_t> b((size_t)k.n * W * H * 4);
#pragma omp parallel for schedule(dynamic)
    for (int i = 0; i < k.n; i++) { Cat* q = new Cat; q->p = k.f(k.loop ? i / float(k.n) : k.n > 1 ? i / float(k.n - 1) : 0); q->build(); q->out(&b[(size_t)i * W * H * 4]); delete q; }
    FILE* f = fopen((dir + "/" + k.name + ".raw").c_str(), "wb"); fwrite(b.data(), 1, b.size(), f); fclose(f); printf("%s %d\n", k.name.c_str(), k.n); fflush(stdout);
  }
  if (L) fclose(L);
}
