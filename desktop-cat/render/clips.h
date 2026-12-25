// Every animation the cat knows. Clips start and end on shared hub poses so they join seamlessly.
struct Clip { string name; int n; float fps; int loop; float dist; function<Pose(float)> f; };
static float sn(float t) { return sinf(2 * PI * t); }
static float cs(float t) { return cosf(2 * PI * t); }
static float bump(float t, float a, float b) { return t <= a || t >= b ? 0 : sinf((t - a) / (b - a) * PI); }
static float seg(float t, float a, float b) { return ease((t - a) / (b - a)); }
static float blink(float t, float at) { float d = fabsf(t - at) / .035f; return d < 1 ? d : 1; }
static void feet(Pose& p, int i, float x, float y, float z) { p.ft[i][0] = x; p.ft[i][1] = y; p.ft[i][2] = z; }

static Pose STAND() { return Pose(); }
static Pose SIT() { Pose p; p.hipX = -22; p.hipY = 27; p.chX = 14; p.chY = 55; p.arch = 5; p.hX = 13; p.hY = 38; p.hZ = 4; p.hYaw = 34;
  feet(p, 0, 25, 0, 9); feet(p, 1, 25, 0, -9); feet(p, 2, 4, 0, 17); feet(p, 3, 4, 0, -17); p.tA = -12; p.tC = 8; p.tZ = 60; return p; }
static Pose LIE() { Pose p; p.hipX = -32; p.hipY = 25; p.chX = 20; p.chY = 28; p.arch = 4; p.hX = 24; p.hY = 32; p.hZ = 4; p.hYaw = 34;
  feet(p, 0, 48, 0, 10); feet(p, 1, 44, 0, -10); feet(p, 2, -8, 0, 21); feet(p, 3, -8, 0, -21); p.tA = -6; p.tC = 4; p.tZ = 85; return p; }
static Pose SLEEP() { Pose p = LIE(); p.hipY = 23; p.chX = 14; p.chY = 24; p.arch = 7; p.hX = 28; p.hY = -2; p.hZ = 14; p.hYaw = 48; p.hPitch = -14; p.hRoll = -12; p.eye = 0; p.tZ = 172; p.tA = -5;
  feet(p, 0, 34, 0, 20); feet(p, 1, 38, 0, -4); feet(p, 2, -4, 0, 21); return p; }
static Pose CROUCH() { Pose p; p.hipX = -36; p.hipY = 35; p.chX = 24; p.chY = 27; p.arch = 3; p.hX = 31; p.hY = 14; p.hYaw = 14; p.hPitch = 4;
  feet(p, 0, 36, 0, 12); feet(p, 1, 36, 0, -12); feet(p, 2, -30, 0, 15); feet(p, 3, -30, 0, -15); p.tA = 6; p.tC = 20; p.earBack = .12f; return p; }
static Pose BACK() { Pose p = STAND(); p.roll = -146; p.pivY = 38; p.lift = -8; p.hipY = 42; p.chY = 42; p.hY = 10; p.hX = 40; p.hZ = -4; p.hYaw = -44; p.hRoll = 24; p.hPitch = -6; p.arch = 0;
  feet(p, 0, 34, 0, 13); feet(p, 1, 28, -2, -13); feet(p, 2, -34, 0, 16); feet(p, 3, -40, 2, -16); p.footDrop = .8f; p.tA = 40; p.tC = -30; p.tZ = 40; p.tailFloor = 0; return p; }
static Pose REAR() { Pose p; p.hipX = -14; p.hipY = 34; p.chX = 10; p.chY = 88; p.arch = 0; p.hX = 10; p.hY = 36; p.hYaw = 8; p.hPitch = 14;
  feet(p, 0, 40, 104, 10); feet(p, 1, 40, 96, -10); feet(p, 2, -8, 0, 15); feet(p, 3, -8, 0, -15); p.tA = 0; p.tC = 26; p.tZ = 20; p.footDrop = -.7f; return p; }
static Pose HELD() { Pose p; p.hipX = -13; p.hipY = 46; p.chX = 4; p.chY = 100; p.arch = 0; p.hX = 13; p.hY = 34; p.hYaw = 32; p.lift = 14;
  feet(p, 0, 28, 68, 11); feet(p, 1, 28, 66, -11); feet(p, 2, 10, 8, 13); feet(p, 3, 8, 6, -13); p.footDrop = 1.0f; p.tA = -52; p.tC = -18; p.tailFloor = 0; p.earBack = .3f; return p; }
static Pose ARCH() { Pose p; p.hipX = -26; p.hipY = 58; p.chX = 20; p.chY = 56; p.arch = 19; p.hX = 30; p.hY = 12; p.hYaw = 26; p.earBack = 1; p.fluff = 1.45f; p.mouth = .75f; p.eye = .85f;
  feet(p, 0, 27, 0, 10); feet(p, 1, 27, 0, -10); feet(p, 2, -22, 0, 11); feet(p, 3, -22, 0, -11); p.tA = 86; p.tC = 10; return p; }
static Pose BOW() { Pose p; p.hipX = -36; p.hipY = 58; p.chX = 22; p.chY = 26; p.arch = -7; p.hX = 28; p.hY = 24; p.hPitch = 16; p.hYaw = 24;
  feet(p, 0, 60, 0, 11); feet(p, 1, 57, 0, -11); p.tA = 78; p.tC = 40; return p; }

static Pose WALK(float t) { Pose p; const float S = 42, D = .62f, ph[4] = {.25f, .75f, 0, .5f}, rx[4] = {31, 31, -36, -36};
  for (int i = 0; i < 4; i++) { float q = t + ph[i]; q -= floorf(q); float x, y = 0; if (q < D) x = S / 2 - S * q / D; else { float u = (q - D) / (1 - D); x = -S / 2 + S * ease(u); y = 11 * sinf(u * PI); } feet(p, i, rx[i] + x, y, (i % 2 ? -1 : 1) * 9.5f); }
  p.hipY += 1.4f * cs(2 * t); p.chY += 1.4f * cs(2 * t + .5f); p.hY -= 1.0f * cs(2 * t + .5f); p.hPitch = 1.5f * sn(2 * t); p.hYaw = 17; p.tA = 62; p.tC = 28; p.tZ = 12 * sn(t); p.tW = 14; p.tWp = 2 * PI * t; return p; }
static Pose RUN(float t) { Pose p; const float S = 66, D = .36f, ph[4] = {.50f, .60f, 0, .08f}, rx[4] = {34, 34, -30, -30};
  for (int i = 0; i < 4; i++) { float q = t + ph[i]; q -= floorf(q); float x, y = 0; if (q < D) x = S / 2 - S * q / D; else { float u = (q - D) / (1 - D); x = -S / 2 + S * ease(u); y = 17 * sinf(u * PI); } feet(p, i, rx[i] + x, y, (i % 2 ? -1 : 1) * 9.f); }
  float g = cs(t - .1f); p.hipX = -33 + 5 * g; p.chX = 27 - 3 * g; p.arch = 1 + 7 * g; p.hipY = 54 + 4 * sn(t + .1f); p.chY = 55 - 4 * sn(t + .1f); p.lift = 3 + 3 * cs(2 * t + .3f);
  p.hX = 33; p.hY = 22 + 3 * sn(t + .1f); p.hYaw = 10; p.earBack = .35f; p.tA = 24 + 10 * sn(t); p.tC = 14; p.tW = 12; p.tWp = 2 * PI * t; return p; }
static Pose AIR(float t) { // 0 = taking off, 1 = about to land
  Pose p; p.pitch = 34 - 66 * t; p.pivY = 45; p.hipX = -38; p.chX = 30; p.arch = 1 + 5 * bump(t, .2f, .8f); p.hX = 33; p.hY = 23 + 6 * t; p.hYaw = 14; p.hPitch = -16 + 36 * t; p.tailFloor = 0;
  float k = bump(t, 0, 1); feet(p, 0, 56 - 16 * k, 28 - 16 * t, 10); feet(p, 1, 50 - 16 * k, 25 - 16 * t, -10); feet(p, 2, -62 + 34 * seg(t, .2f, .9f), 2 + 10 * k, 11); feet(p, 3, -66 + 34 * seg(t, .2f, .9f), 4 + 10 * k, -11);
  p.footDrop = .7f * (1 - t); p.tA = -4 + 70 * t; p.tC = 22; p.earBack = .3f * (1 - t); return p; }
static Pose sitLive(float t) { Pose p = SIT(); p.breath = sn(2 * t); p.hY += .5f * sn(2 * t); p.eye = min(blink(t, .3f), blink(t, .78f)); p.tW = 22 * bump(t, .4f, .95f); p.tWp = 4 * PI * t; p.tZ += 9 * sn(t); p.hRoll = 7 * bump(t, .5f, .9f); return p; }
static Pose lieLive(float t) { Pose p = LIE(); p.breath = sn(t); p.hY += .6f * sn(t); p.eye = min(.8f, blink(t, .5f)); p.tZ += 8 * sn(t); return p; }
static Pose sleepLive(float t) { Pose p = SLEEP(); p.breath = 1.6f * sn(t); p.hY += .8f * sn(t - .05f); p.arch += .8f * sn(t); p.earBack = .25f * bump(t, .6f, .7f); return p; }
static Pose backLive(float t) { Pose p = BACK(); p.roll += 7 * sn(t); p.pitch = 3 * sn(t + .2f); p.hRoll += 10 * sn(t + .1f); feet(p, 0, 34 + 8 * sn(2 * t), 8 * sn(2 * t + .2f), 13); feet(p, 1, 30 + 8 * sn(2 * t + .5f), 8 * sn(2 * t + .7f), -13);
  feet(p, 2, -34 + 7 * sn(t + .3f), 5 * sn(t), 16); feet(p, 3, -38 - 7 * sn(t + .3f), -5 * sn(t), -16); p.tW = 25; p.tWp = 2 * PI * t; p.eye = min(1.f, blink(t, .5f)); p.breath = sn(2 * t); return p; }
static Pose groom0() { Pose p = SIT(); feet(p, 0, 45, 60, 13); p.footDrop = 0; p.hX = 16; p.hY = 32; p.hPitch = -22; p.hYaw = 38; p.eye = .35f; return p; }
static Pose pet0() { Pose p = SIT(); p.hPitch = 20; p.hY = 40; p.hRoll = 8; p.happy = 1; p.eye = 1; p.tA = 0; return p; }

static vector<Clip> makeClips() {
  vector<Clip> c; auto add = [&](const char* n, int k, float fps, int loop, function<Pose(float)> f, float dist = 0) { c.push_back({n, k, fps, loop, dist, f}); };
  auto tr = [&](const char* n, int k, Pose a, Pose b, float hop = 0, float fps = 30) { // eyes snap through a blink, not a half-lidded stare
    add(n, k, fps, 0, [=](float t) { Pose p = blend(a, b, ease(t)); p.happy = t > .5f ? b.happy : a.happy; for (int i = 0; i < 4; i++) p.ft[i][1] += hop * bump(t, .12f * i, .55f + .12f * i); return p; }); };
  add("stand", 40, 20, 1, [](float t) { Pose p = STAND(); p.breath = sn(2 * t); p.hY += .6f * sn(2 * t); p.tZ = 16 * sn(t); p.tW = 12 * sn(t) ; p.eye = blink(t, .6f); return p; });
  add("walk", 24, 30, 1, WALK, 42 / .62f);
  add("run", 16, 34, 1, RUN, 66 / .36f);
  add("turn", 12, 34, 0, [](float t) { Pose p = STAND(); float e = ease(t); p.yaw = 132 * e; p.hYaw = 22 - 44 * e; p.hZ = 3 - 6 * e; for (int i = 0; i < 4; i++) p.ft[i][1] = 6 * bump(t, .1f * i, .5f + .1f * i); return p; });
  tr("stand_sit", 14, STAND(), SIT());
  add("sit", 60, 20, 1, sitLive);
  add("watch", 15, 30, 0, [](float t) { Pose p = SIT(); float a = -28 + 78 * t; p.hPitch = a; p.hYaw = 30; p.lookY = clampf(a / 40, -1, 1) * .8f; p.hX += -a * .06f; p.hY += a * .03f; return p; });
  tr("sit_groom", 9, SIT(), groom0());
  add("groom", 20, 24, 1, [](float t) { Pose p = groom0(); float u = sn(2 * t); p.hPitch += 7 * u; p.hY += 1.8f * u; p.tongue = clampf(.5f + .7f * u, 0, 1); p.ft[0][1] -= 1.5f * u; p.hRoll = 5 * sn(t); return p; });
  add("swipe", 18, 32, 0, [](float t) { Pose p = SIT(); float w = seg(t, 0, .3f) * (1 - seg(t, .75f, 1)), s = seg(t, .32f, .5f); feet(p, 0, 25 + w * (15 + 18 * s), w * (56 - 26 * s), 9 + 6 * w); p.chX += 5 * w * s; p.hPitch = -8 * w; p.hYaw = 34 - 14 * w; p.earBack = .2f * w; p.tW = 25 * w; p.tWp = 6 * t; return p; });
  tr("sit_pet", 8, SIT(), pet0());
  add("pet", 36, 24, 1, [](float t) { Pose p = pet0(); p.hRoll = 8 + 8 * sn(t); p.hYaw += 7 * sn(t + .2f); p.hY += 1.2f * sn(2 * t); p.breath = sn(3 * t); p.tZ += 14 * sn(t); p.chX += 1.5f * sn(t); return p; });
  add("yawn", 40, 22, 0, [](float t) { Pose p = SIT(); float w = seg(t, .08f, .4f) * (1 - seg(t, .68f, .95f)); p.mouth = w; p.hPitch = 22 * w; p.eye = 1 - w; p.earBack = .5f * w; p.chY += 2 * w; return p; });
  tr("sit_lie", 16, SIT(), LIE());
  add("lie", 48, 18, 1, lieLive);
  tr("lie_sleep", 20, LIE(), SLEEP(), 0, 24);
  add("sleep", 48, 14, 1, sleepLive);
  add("stretch", 56, 26, 0, [](float t) { float w = seg(t, 0, .28f) * (1 - seg(t, .74f, 1)); Pose p = blend(STAND(), BOW(), w); float y = bump(t, .3f, .72f); p.mouth = y; p.eye = 1 - clampf(y * 1.3f, 0, 1); p.earBack = .5f * y; p.chY -= 1.5f * y; p.hipY += 2 * y; p.tW = 10 * y; p.tWp = 9 * t; return p; });
  tr("stand_crouch", 9, STAND(), CROUCH());
  add("wiggle", 16, 30, 1, [](float t) { Pose p = CROUCH(); p.hipX += 2.2f * sn(t); p.hipY += 1.8f * sn(2 * t); p.yaw = 3.2f * sn(t); p.tW = 34; p.tWp = 2 * PI * t; return p; });
  add("leap", 6, 34, 0, [](float t) { Pose a = CROUCH(), b = AIR(0); Pose p = blend(a, b, ease(t)); return p; });
  add("air", 14, 30, 0, AIR);
  add("land", 12, 32, 0, [](float t) { Pose c = CROUCH(); return t < .35f ? blend(AIR(1), c, ease(t / .35f)) : blend(c, STAND(), ease((t - .35f) / .65f)); });
  add("stand_back", 22, 30, 0, [](float t) { Pose l = LIE(); l.pivY = 38; return t < .45f ? blend(STAND(), l, ease(t / .45f)) : blend(l, BACK(), ease((t - .45f) / .55f)); });
  add("back", 36, 24, 1, backLive);
  tr("stand_rear", 13, STAND(), REAR());
  add("scratch", 14, 30, 1, [](float t) { Pose p = REAR(); p.ft[0][1] = 98 + 13 * sn(t); p.ft[1][1] = 98 - 13 * sn(t); p.chX += 1.2f * sn(2 * t); p.hRoll = 4 * sn(t); p.earBack = .3f; p.tW = 22; p.tWp = 2 * PI * t; return p; });
  add("held", 32, 24, 1, [](float t) { Pose p = HELD(); float s = sn(t); p.pivY = 125; p.pitch = 5 * s; p.ft[2][0] += 4 * sn(t + .1f); p.ft[3][0] -= 4 * sn(t + .1f); p.ft[0][1] += 3 * sn(t + .3f); p.ft[1][1] -= 3 * sn(t + .3f); p.tZ = 14 * sn(t - .15f); p.eye = blink(t, .4f); return p; });
  add("hiss", 34, 28, 0, [](float t) { float w = seg(t, 0, .16f) * (1 - seg(t, .78f, 1)); Pose p = blend(STAND(), ARCH(), w); p.chX += 1.0f * w * sn(t * 9); p.tW = 8 * w; p.tWp = 40 * t; return p; });
  return c;
}
