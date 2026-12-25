// Desktop Cat: a small white cat that lives on top of your Windows desktop.
// Plain Win32, no dependencies. Frames come from cat.pak (embedded resource, see render/).
#define NOMINMAX
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <windowsx.h>
#include <shellapi.h>
#include <dwmapi.h>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <deque>
#include <functional>
#include <list>
#include <map>
#include <memory>
#include <random>
#include <string>
#include <vector>
#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_NO_STDIO
#include "stb_image.h"
using std::string; using std::vector; using std::max; using std::min;

static std::mt19937 rng((unsigned)GetTickCount64());
static float rnd(float a, float b) { return std::uniform_real_distribution<float>(a, b)(rng); }
static bool chance(float p) { return rnd(0, 1) < p; }
static float clampf(float v, float a, float b) { return v < a ? a : v > b ? b : v; }
static float sgn(float v) { return v < 0 ? -1.f : 1.f; }

// ------------------------------------------------------------------ assets
#pragma pack(push, 1)
struct ClipRec { char name[16]; uint32_t first, count; float fps; uint32_t loop; float dist; };
struct FrameRec { int16_t dx, dy, w, h; uint32_t off, size; };
#pragma pack(pop)
struct Sprite { int dx, dy, w, h; vector<uint32_t> px; }; // premultiplied BGRA, already scaled
struct Assets {
  const uint8_t* d = nullptr; const FrameRec* fr = nullptr; std::map<string, ClipRec> clips;
  struct Key { int f; int s; bool operator<(const Key& o) const { return f != o.f ? f < o.f : s < o.s; } };
  std::map<Key, std::pair<std::shared_ptr<Sprite>, uint64_t>> cache; uint64_t tick = 0;
  bool load() {
    HRSRC r = FindResource(nullptr, MAKEINTRESOURCE(2), RT_RCDATA); if (!r) return false;
    d = (const uint8_t*)LockResource(LoadResource(nullptr, r)); if (!d || memcmp(d, "CATP", 4)) return false;
    uint32_t n = *(const uint32_t*)(d + 4); const ClipRec* c = (const ClipRec*)(d + 12);
    for (uint32_t i = 0; i < n; i++) clips[c[i].name] = c[i];
    fr = (const FrameRec*)(c + n); return true;
  }
  const ClipRec& clip(const string& n) { return clips.at(n); }
  std::shared_ptr<Sprite> get(int f, float scale) {
    Key k{f, int(scale * 1000)}; auto it = cache.find(k); if (it != cache.end()) { it->second.second = ++tick; return it->second.first; }
    if (cache.size() > 260) { auto o = cache.begin(); for (auto i = cache.begin(); i != cache.end(); ++i) if (i->second.second < o->second.second) o = i; cache.erase(o); }
    auto s = make(f, scale); cache[k] = {s, ++tick}; return s;
  }
  std::shared_ptr<Sprite> make(int f, float scale) { // decode, premultiply, separable tent-filter resample
    const FrameRec& R = fr[f]; auto s = std::make_shared<Sprite>(); int w, h, n;
    stbi_uc* p = stbi_load_from_memory(d + R.off, R.size, &w, &h, &n, 4);
    float L = R.dx * scale, T = R.dy * scale; s->dx = (int)floorf(L); s->dy = (int)floorf(T);
    s->w = max(1, (int)ceilf(L + R.w * scale) - s->dx); s->h = max(1, (int)ceilf(T + R.h * scale) - s->dy); s->px.assign(s->w * s->h, 0);
    if (!p) return s;
    vector<float> src(w * h * 4), mid(s->w * h * 4, 0.f);
    for (int i = 0; i < w * h; i++) { float a = p[i * 4 + 3] / 255.f; src[i * 4] = p[i * 4 + 2] * a; src[i * 4 + 1] = p[i * 4 + 1] * a; src[i * 4 + 2] = p[i * 4] * a; src[i * 4 + 3] = p[i * 4 + 3]; }
    stbi_image_free(p); float sup = max(1.f, 1 / scale);
    auto axis = [&](int out, int in, float org, int o0, auto put) { for (int i = 0; i < out; i++) { float c = (i + o0 + .5f - org) / scale - .5f; int a = (int)ceilf(c - sup), b = (int)floorf(c + sup); float t = 0;
        for (int j = a; j <= b; j++) t += 1 - fabsf(j - c) / sup; for (int j = max(0, a); j <= min(in - 1, b); j++) put(i, j, (1 - fabsf(j - c) / sup) / t); } };
    axis(s->w, w, L, s->dx, [&](int i, int j, float k) { for (int y = 0; y < h; y++) for (int c = 0; c < 4; c++) mid[(y * s->w + i) * 4 + c] += src[(y * w + j) * 4 + c] * k; });
    vector<float> o(s->w * s->h * 4, 0.f);
    axis(s->h, h, T, s->dy, [&](int i, int j, float k) { float *q = &o[i * s->w * 4], *m = &mid[j * s->w * 4]; for (int x = 0; x < s->w * 4; x++) q[x] += m[x] * k; });
    for (int i = 0; i < s->w * s->h; i++) { uint32_t a = (uint32_t)clampf(o[i * 4 + 3] + .5f, 0, 255); auto c = [&](int k) { return min(a, (uint32_t)clampf(o[i * 4 + k] + .5f, 0, 255)); }; s->px[i] = a << 24 | c(2) << 16 | c(1) << 8 | c(0); }
    return s;
  }
} A;

// ------------------------------------------------------------------ layered windows
static HINSTANCE gInst; static bool gHidden = false;
struct Layer { // borderless, per-pixel transparent, never takes focus
  HWND h = nullptr; HDC dc = nullptr; HBITMAP bmp = nullptr; HGDIOBJ old = nullptr; uint32_t* bits = nullptr; int cw = 0, ch = 0; bool thru = true, vis = false;
  Layer(const wchar_t* cls, bool clickThrough) { thru = clickThrough;
    h = CreateWindowEx(WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | (thru ? WS_EX_TRANSPARENT : 0), cls, L"Desktop Cat", WS_POPUP, 0, 0, 1, 1, nullptr, nullptr, gInst, nullptr); }
  Layer(const Layer&) = delete;
  ~Layer() { DestroyWindow(h); drop(); }
  void drop() { if (dc) { SelectObject(dc, old); DeleteObject(bmp); DeleteDC(dc); dc = nullptr; } }
  void through(bool t) { if (t == thru) return; thru = t; LONG_PTR e = GetWindowLongPtr(h, GWL_EXSTYLE); SetWindowLongPtr(h, GWL_EXSTYLE, t ? e | WS_EX_TRANSPARENT : e & ~(LONG_PTR)WS_EX_TRANSPARENT); }
  void begin(int w, int hh) { if (w > cw || hh > ch) { drop(); cw = max(w, cw); ch = max(hh, ch); BITMAPINFO b{}; b.bmiHeader = {sizeof(BITMAPINFOHEADER), cw, -ch, 1, 32, BI_RGB};
      dc = CreateCompatibleDC(nullptr); bmp = CreateDIBSection(dc, &b, DIB_RGB_COLORS, (void**)&bits, nullptr, 0); old = SelectObject(dc, bmp); }
    for (int y = 0; y < hh; y++) memset(bits + y * cw, 0, w * 4); }
  void present(int x, int y, int w, int hh, float alpha = 1) { POINT p{x, y}, z{0, 0}; SIZE s{w, hh}; BLENDFUNCTION b{AC_SRC_OVER, 0, (BYTE)clampf(alpha * 255, 0, 255), AC_SRC_ALPHA}; GdiFlush();
    UpdateLayeredWindow(h, nullptr, &p, &s, dc, &z, 0, &b, ULW_ALPHA); show(!gHidden); }
  void show(bool v) { if (v != vis) { vis = v; ShowWindow(h, v ? SW_SHOWNOACTIVATE : SW_HIDE); } }
  void sprite(const Sprite& s, int x, int y, float alpha = 1) { begin(s.w, s.h); for (int r = 0; r < s.h; r++) memcpy(bits + r * cw, &s.px[r * s.w], s.w * 4); present(x + s.dx, y + s.dy, s.w, s.h, alpha); }
  void top() { SetWindowPos(h, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER); }
};

// ------------------------------------------------------------------ world: taskbar, monitors, window tops
struct Plat { float x0, x1, y; HWND h; };
static vector<Plat> plats; static HWND gMain;
static RECT workAt(float x, float y) { MONITORINFO m{sizeof m}; GetMonitorInfo(MonitorFromPoint(POINT{(LONG)x, (LONG)y}, MONITOR_DEFAULTTONEAREST), &m); return m.rcWork; }
static bool frameRect(HWND h, RECT& r) { return SUCCEEDED(DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &r, sizeof r)) || GetWindowRect(h, &r); }
static bool realWindow(HWND h) {
  if (!IsWindowVisible(h) || IsIconic(h)) return false; DWORD pid; GetWindowThreadProcessId(h, &pid); if (pid == GetCurrentProcessId()) return false;
  int cl = 0; if (SUCCEEDED(DwmGetWindowAttribute(h, DWMWA_CLOAKED, &cl, sizeof cl)) && cl) return false;
  if (GetWindowLongPtr(h, GWL_EXSTYLE) & (WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW)) return false;
  wchar_t c[64] = L""; GetClassName(h, c, 64); for (auto n : {L"Progman", L"WorkerW", L"Shell_TrayWnd", L"Shell_SecondaryTrayWnd"}) if (!wcscmp(c, n)) return false; return true; }
static void scanWorld(float s) {
  plats.clear();
  EnumDisplayMonitors(nullptr, nullptr, [](HMONITOR m, HDC, LPRECT, LPARAM) -> BOOL { MONITORINFO i{sizeof i}; GetMonitorInfo(m, &i); plats.push_back({(float)i.rcWork.left, (float)i.rcWork.right, (float)i.rcWork.bottom, nullptr}); return TRUE; }, 0);
  vector<HWND> all; EnumWindows([](HWND h, LPARAM p) -> BOOL { if (realWindow(h)) ((vector<HWND>*)p)->push_back(h); return TRUE; }, (LPARAM)&all);
  vector<RECT> above; // front to back: a ledge only counts where no other window covers it
  for (HWND h : all) { RECT r; if (!frameRect(h, r)) continue; RECT w = workAt((r.left + r.right) / 2.f, r.top + 5.f);
    if (r.right - r.left >= 180 * s && r.top > w.top + 110 * s && r.top < w.bottom - 60 * s && !IsZoomed(h)) {
      vector<std::pair<float, float>> v{{(float)max(r.left, w.left), (float)min(r.right, w.right)}};
      for (auto& q : above) if (q.top <= r.top && q.bottom > r.top) { vector<std::pair<float, float>> o; for (auto& k : v) { if (q.left > k.first) o.push_back({k.first, min(k.second, (float)q.left)}); if (q.right < k.second) o.push_back({max(k.first, (float)q.right), k.second}); if (q.left <= k.first && q.right >= k.second) {} } v = o; }
      for (auto& k : v) if (k.second - k.first > 130 * s) plats.push_back({k.first, k.second, (float)r.top, h}); }
    above.push_back(r); }
}

// ------------------------------------------------------------------ little things: hearts, paw prints, yarn, mug
static float S = .7f; // current scale: size setting * monitor DPI
struct Fx { std::unique_ptr<Layer> l; int f; float x, y, vx, vy, g, life, age, wob; };
static std::list<Fx> fxs;
static void fx(const char* n, float x, float y, float vx, float vy, float life, float g = 0, float wob = 0, int k = 0) {
  if (fxs.size() > 40) return; auto& c = A.clip(n); fxs.push_back({std::make_unique<Layer>(L"CatFx", true), int(c.first + k % c.count), x, y, vx * S, vy * S, g * S, life, 0, wob}); }
static void stepFx(float dt) { for (auto i = fxs.begin(); i != fxs.end();) { i->age += dt; if (i->age >= i->life) { i = fxs.erase(i); continue; } i->vy += i->g * dt; i->x += i->vx * dt; i->y += i->vy * dt;
    float u = i->age / i->life, al = clampf(i->age / .12f, 0, 1) * clampf((1 - u) / .45f, 0, 1);
    i->l->sprite(*A.get(i->f, S * 1.1f), int(i->x + i->wob * S * sinf(i->age * 4)), (int)i->y, al); ++i; } }
struct Prop { enum { YARN, MUG } type; float x, y, vx = 0, vy = 0, ang = 0, life, alpha = 0; bool grab = false, kicked = false; int seen[4] = {-1}; std::unique_ptr<Layer> l; float r() const { return (type == YARN ? 19 : 17) * S; } };
static std::unique_ptr<Prop> prop;
static void spawn(int t, float x, float y, float life) { prop.reset(new Prop{t ? Prop::MUG : Prop::YARN, x, y}); prop->life = life; prop->l = std::make_unique<Layer>(L"CatYarn", t == 1); }
static void shatter() { for (int i = 0; i < 9; i++) fx("p_shard", prop->x + rnd(-10, 10) * S, prop->y, rnd(-170, 170), rnd(-330, -90), 1.0f, 900, 0, i); prop.reset(); }
static void stepProp(float dt) {
  if (!prop) return; Prop& p = *prop; p.life -= dt; p.alpha = clampf(p.life < .6f ? p.life / .6f : p.alpha + dt * 4, 0, 1); if (p.life <= 0) { prop.reset(); return; }
  if (!p.grab) {
    float py = p.y; bool loose = p.type == Prop::YARN || p.kicked; if (loose) p.vy += 1900 * S * dt; p.x += p.vx * dt; p.y += p.vy * dt; RECT w = workAt(p.x, p.y);
    float L = GetSystemMetrics(SM_XVIRTUALSCREEN) + p.r(), R = GetSystemMetrics(SM_XVIRTUALSCREEN) + GetSystemMetrics(SM_CXVIRTUALSCREEN) - p.r(); if (p.x < L) { p.x = L; p.vx = fabsf(p.vx) * .7f; } if (p.x > R) { p.x = R; p.vx = -fabsf(p.vx) * .7f; }
    float gy = 1e9f; if (p.y + p.r() >= w.bottom) gy = (float)w.bottom; for (auto& q : plats) if (p.x > q.x0 && p.x < q.x1 && p.vy >= 0 && py + p.r() <= q.y + 3 && p.y + p.r() >= q.y) gy = min(gy, q.y);
    if (gy < 1e8f && loose) { p.y = gy - p.r(); if (p.type == Prop::MUG && p.vy > 160 * S) { shatter(); return; } p.vy = p.vy > 130 * S ? -p.vy * .52f : 0; p.vx *= expf(-dt * (p.type == Prop::YARN ? .9f : 3.f)); if (fabsf(p.vx) < 6) p.vx = 0; }
    p.ang += (p.type == Prop::YARN ? p.vx / p.r() : p.kicked ? p.vx / p.r() * .6f + 3 * sgn(p.vx) : 0) * dt * 57.3f;
  }
  auto& c = A.clip(p.type == Prop::YARN ? "p_yarn" : "p_mug"); int k = (int)floorf(p.ang / 15 + .5f) % (int)c.count; if (k < 0) k += c.count; int now[4] = {k, (int)p.x, (int)p.y, int(p.alpha * 255)}; if (memcmp(now, p.seen, sizeof now)) { memcpy(p.seen, now, sizeof now); p.l->sprite(*A.get(c.first + k, S), now[1], now[2], p.alpha); }
}

// ------------------------------------------------------------------ the cat
enum Hub { STAND, SIT, LIE, SLEEP, PET, GROOM, CROUCH, REAR, BACK };
static const struct { int parent; const char *in, *loop; } HUB[] = {{-1, "", "stand"}, {STAND, "stand_sit", "sit"}, {SIT, "sit_lie", "lie"}, {LIE, "lie_sleep", "sleep"}, {SIT, "sit_pet", "pet"}, {SIT, "sit_groom", "groom"}, {STAND, "stand_crouch", "wiggle"}, {STAND, "stand_rear", "scratch"}, {STAND, "stand_back", "back"}};
struct Step { enum K { HOLD, ONE, MOVE, JUMP, CHASE, WATCH, CLIMB, YARNPLAY, DO } k; int hub = 0; string clip; float a = 0, b = 0, t = 0; std::function<void()> fn; bool started = false; int n = 0; };
static bool optChase = true, optNaughty = true, optGhost = false, optHideFS = false; static float optSize = .7f;

struct Cat {
  enum Mode { GROUND, AIR, HELD, CLIMB } mode = AIR; float x = 0, y = 0, vx = 0, vy = 0; int face = 1, hub = STAND, rot = 0; // rot: +1 on a right wall, -1 on a left wall
  string clip = "air"; float fr = 0; bool rev = false, busy = false, flipAfter = false; int hubAfter = STAND; float midAt = -1; std::function<void()> mid;
  std::shared_ptr<Sprite> cur, old; int curFlip = 1, curRot = 0, oldFlip = 1, oldRot = 0; float fade = 1, fadeLen = .1f; int drawn = -1; float dx_ = 1e9f, dy_ = 0;
  std::deque<Step> q; HWND on = nullptr; float onX = 0, onY = 0; float ty = -1e9f, vref = 1, energy = .8f, anger = 0, fxT = 0, spd = 0, trail = 0; bool muddy = false; int lastAct = -1; float climbTo = 0, pauseT = 0;
  POINT cur0{}; float cursorSpeed = 0, stroke = 0, sinceMove = 0, sincePet = 9; std::unique_ptr<Layer> l;

  // ---- animation
  void play(const string& c, bool r = false, float xf = .1f) { if (cur && xf > 0) { old = cur; oldFlip = curFlip; oldRot = curRot; fade = 0; fadeLen = xf; } clip = c; rev = r; fr = 0; }
  void loop(const string& c, float xf = .12f) { if (clip != c || rev || busy) play(c, false, xf); }
  void once(const string& c, int after, bool r = false, bool flip = false, float xf = .08f) { play(c, r, xf); busy = true; hubAfter = after; flipAfter = flip; midAt = -1; }
  bool toHub(int h) { if (hub == h) return true; int c = h; while (c != -1 && HUB[c].parent != hub) c = HUB[c].parent; if (c != -1) once(HUB[c].in, c); else once(HUB[hub].in, HUB[hub].parent, true); return false; }
  bool toFace(int d) { if (face == d) return true; if (!toHub(STAND)) return false; once("turn", STAND, false, true, .05f); return false; }
  void animate(float dt, float moved) {
    auto& c = A.clip(clip); if (clip == "watch" || clip == "air") { } else { fr += c.dist > 0 ? c.count * moved / (c.dist * S) : c.fps * dt; }
    if (c.loop) { while (fr >= c.count) fr -= c.count; }
    else if (busy) { if (midAt >= 0 && fr >= midAt * c.count) { midAt = -1; auto m = mid; if (m) m(); }
      if (fr >= c.count) { fr = c.count - .01f; busy = false; hub = hubAfter; if (flipAfter) { face = -face; flipAfter = false; spd = 0; loop("stand", 0); } } }
    fade = min(1.f, fade + dt / fadeLen);
  }
  void draw() {
    auto& c = A.clip(clip); int i = (int)clampf(fr, 0, c.count - 1.f); if (rev) i = c.count - 1 - i; int f = c.first + i;
    if (f == drawn && fade >= 1 && !old && floorf(x) == dx_ && floorf(y) == dy_ && curFlip == face && curRot == rot && l->vis != gHidden) return;
    cur = A.get(f, S); curFlip = face; curRot = rot; drawn = f; dx_ = floorf(x); dy_ = floorf(y); if (fade >= 1) old.reset();
    auto box = [](const Sprite& s, int fl, int r) { int x0 = fl > 0 ? s.dx : -s.dx - s.w, y0 = s.dy; if (r > 0) return RECT{y0, -x0 - s.w, y0 + s.h, -x0}; if (r < 0) return RECT{-y0 - s.h, x0, -y0, x0 + s.w}; return RECT{x0, y0, x0 + s.w, y0 + s.h}; };
    RECT b = box(*cur, face, rot); if (old) { RECT o = box(*old, oldFlip, oldRot); b = {min(b.left, o.left), min(b.top, o.top), max(b.right, o.right), max(b.bottom, o.bottom)}; }
    int w = b.right - b.left, h = b.bottom - b.top; l->begin(w, h);
    auto blit = [&](const Sprite& s, int fl, int r, int k) { RECT o = box(s, fl, r); int ox = o.left - b.left, oy = o.top - b.top; // k: 0..256 weight, added
      for (int sy = 0; sy < s.h; sy++) for (int sx = 0; sx < s.w; sx++) { uint32_t p = s.px[sy * s.w + sx]; if (!p) continue; int u = fl > 0 ? sx : s.w - 1 - sx, X, Y; if (!r) X = u, Y = sy; else if (r > 0) X = sy, Y = s.w - 1 - u; else X = s.h - 1 - sy, Y = u;
        if (k < 256) p = (((p & 0xff00ff) * k >> 8) & 0xff00ff) | (((p >> 8) & 0xff00ff) * k & 0xff00ff00); l->bits[(Y + oy) * l->cw + X + ox] += p; } };
    int k = old ? int(fade * 256) : 256; blit(*cur, face, rot, k); if (old) blit(*old, oldFlip, oldRot, 256 - k);
    l->present((int)dx_ + b.left, (int)dy_ + b.top, w, h);
  }
  // ---- queue helpers
  void hold(int h, float t) { Step s{Step::HOLD}; s.hub = h; s.t = t; q.push_back(s); }
  void one(const string& c, int h, float at = -1, std::function<void()> f = nullptr) { Step s{Step::ONE}; s.clip = c; s.hub = h; s.a = at; s.fn = f; q.push_back(s); }
  void move(float to, bool run) { Step s{Step::MOVE}; s.a = to; s.b = run; q.push_back(s); }
  void jump(float tx, float tyy, float wig) { Step s{Step::JUMP}; s.a = tx; s.b = tyy; s.t = wig; q.push_back(s); }
  void act(Step::K k, float t = 0) { Step s{k}; s.t = t; q.push_back(s); }
  void run(std::function<void()> f) { Step s{Step::DO}; s.fn = f; q.push_back(s); }
  void clear() { q.clear(); muddy = false; }
  Plat* plat() { Plat* b = nullptr; for (auto& p : plats) if (p.h == on && fabsf(p.y - y) < 6 && x >= p.x0 - 12 * S && x <= p.x1 + 12 * S) b = &p; return b; }
  float edge(float v) { Plat* p = plat(); if (!p) return x; float m = 50 * S; if (p->x1 - p->x0 < 2 * m) return (p->x0 + p->x1) / 2; return clampf(v, p->x0 + m, p->x1 - m); }
  float headX() { return x + face * 42 * S; } float headY() { return y - (hub == SLEEP ? 40 : hub == LIE ? 75 : 110) * S; }

  // ---- physics
  void launch(float tx, float tyy) { float g = 2300 * S, up = y - tyy, h = max(45 * S, up + 38 * S); vy = -sqrtf(2 * g * h); float t = -vy / g + sqrtf(2 * (h - up) / g); vx = (tx - x) / t; ty = tyy; vref = -vy; mode = AIR; on = nullptr; play("air", false, .05f); }
  void drop() { mode = AIR; vx = 0; vy = 0; ty = -1e9f; vref = 500 * S; on = nullptr; rot = 0; busy = false; spd = 0; for (auto i = q.begin(); i != q.end(); i = q.erase(i)) {} play("air", false, .1f); fr = 6; }
  void land(float gy, HWND h) { y = gy; on = h; RECT r; if (h && frameRect(h, r)) { onX = (float)r.left; onY = (float)r.top; } mode = GROUND; vx = vy = 0; hub = STAND; spd = 0; once("land", STAND, false, false, .06f); }
  void air(float dt) {
    float py = y; vy += 2300 * S * dt; vy = min(vy, 1700 * S); x += vx * dt; y += vy * dt; float L = (float)GetSystemMetrics(SM_XVIRTUALSCREEN), R = L + GetSystemMetrics(SM_CXVIRTUALSCREEN), m = 45 * S; if (x < L + m) { x = L + m; vx = fabsf(vx) * .3f; } if (x > R - m) { x = R - m; vx = -fabsf(vx) * .3f; }
    if (fabsf(vx) > 60 * S) face = vx > 0 ? 1 : -1;
    float want = clampf((vy / max(vref, 300 * S) + 1) / 2, 0, 1) * (A.clip("air").count - 1); fr += clampf(want - fr, -40 * dt, 40 * dt); clip = "air"; rev = false;
    if (vy > 0) { Plat* b = nullptr; for (auto& p : plats) if (x > p.x0 && x < p.x1 && py <= p.y + 2 && y >= p.y && p.y >= ty - 6 && (!b || p.y < b->y)) b = &p; if (b) { land(b->y, b->h); return; } }
    RECT w = workAt(x, min(py, y) - 8); if (y >= w.bottom) land((float)w.bottom, nullptr);
  }
  void follow() { // ride along on the window we are sitting on, or fall when it disappears
    if (!on) { RECT w = workAt(x, y - 8); if (fabsf(w.bottom - y) > 1) { if (w.bottom < y || fabsf(w.bottom - y) < 90 * S) y = (float)w.bottom; else drop(); } return; }
    RECT r; if (!IsWindow(on) || !realWindow(on) || IsZoomed(on) || !frameRect(on, r) || fabsf(r.top - onY) > 90 * S || fabsf(r.left - onX) > 160 * S) { drop(); return; }
    x += r.left - onX; y += r.top - onY; onX = (float)r.left; onY = (float)r.top; if (r.top != (LONG)y) y = (float)r.top; if (x < r.left - 10 || x > r.right + 10) drop(); }
  void prints(float mv) { if (!muddy) return; trail += mv; if (trail > 44 * S) { trail = 0; fx("p_paw", x - face * 20 * S, y - rnd(4, 16) * S, 0, 0, 6); } }

  // ---- running the current step
  float walkTo(float to, bool run, float dt) { // returns distance moved, sets spd to 0 on arrival
    int d = to > x ? 1 : -1; if (fabsf(to - x) < 4 * S) { spd = 0; loop("stand"); return 0; } if (!toFace(d) || !toHub(STAND)) return 0;
    float top = (run ? 455 : 98) * S, rest = fabsf(to - x); top = min(top, 60 * S + rest * 4); spd += clampf(top - spd, -1400 * S * dt, (run ? 1100 : 320) * S * dt); float mv = min(rest, spd * dt); x += d * mv; loop(run && spd > 170 * S ? "run" : "walk", .1f); prints(mv); return mv; }
  float step(float dt) {
    if (busy) return 0; if (q.empty()) { think(); if (q.empty()) { loop(HUB[hub].loop); return 0; } }
    Step& s = q.front(); float mv = 0; bool done = false;
    switch (s.k) {
    case Step::HOLD: if (!toHub(s.hub)) break; loop(HUB[s.hub].loop); s.t -= dt; fxT -= dt; done = s.t <= 0;
      if (hub == SLEEP) { energy = min(1.f, energy + dt * .012f); if (fxT <= 0) { fxT = 1.9f; fx("p_zzz", headX() + face * 8 * S, headY() - 6 * S, 9.f * face, -24, 2.6f, 0, 7); } }
      if (hub == PET && fxT <= 0) { fxT = .55f; fx("p_heart", headX() + rnd(-26, 26) * S, headY() - 22 * S, rnd(-12, 12), -48, 1.5f, 0, 5); }
      if (hub == REAR && fxT <= 0) { fxT = .5f; fx("p_scratch", x + face * rnd(44, 74) * S, y - rnd(70, 104) * S, 0, 0, 5); } break;
    case Step::ONE: if (s.started) { done = true; break; } if (!toHub(s.hub)) break; { string c = s.clip; float a = s.a; auto f = s.fn; int h = s.hub; s.started = true; once(c, h); midAt = a; mid = f; } break;
    case Step::MOVE: { float to = edge(s.a); if (fabsf(to - x) < 4 * S) { done = true; break; } mv = walkTo(to, s.b > 0, dt); energy -= mv * (s.b > 0 ? 3e-5f : 5e-6f); } break;
    case Step::JUMP: if (fabsf(s.a - x) > 14 * S && !toFace(s.a > x ? 1 : -1)) break; if (!s.started) { if (!toHub(CROUCH)) break; loop("wiggle"); s.t -= dt; if (s.t <= 0) { s.started = true; once("leap", STAND, false, false, .05f); } break; }
      { float tx = s.a, tyy = s.b; q.pop_front(); launch(tx, tyy); energy -= .02f; } return 0;
    case Step::CHASE: { POINT c; GetCursorPos(&c); s.t -= dt; float d = c.x - x, up = y - c.y; if (s.t <= 0 || s.n >= 4) { done = true; if (chance(.5f)) one("yawn", SIT); break; }
      if (fabsf(d) > 95 * S && fabsf(edge((float)c.x) - x) > 12 * S) { mv = walkTo(edge((float)c.x - sgn(d) * 70 * S), fabsf(d) > 260 * S || cursorSpeed > 200, dt); break; }
      spd = 0; if (fabsf(d) > 20 * S && !toFace(d > 0 ? 1 : -1)) break; s.n++;
      if (up > 95 * S && up < 520 * S) { Step j{Step::JUMP}; j.a = edge((float)c.x); j.b = c.y + 55 * S; j.t = rnd(.45f, .9f); q.push_front(j); }
      else if (up <= 95 * S && up > -40 * S) { Step w{Step::ONE}; w.clip = "swipe"; w.hub = SIT; q.push_front(w); }
      else { Step w{Step::WATCH}; w.t = 2.5f; q.push_front(w); } } return mv;
    case Step::WATCH: { POINT c; GetCursorPos(&c); s.t -= dt; if (s.t <= 0) { done = true; break; } float d = c.x - x; if (fabsf(d) > 70 * S && !toFace(d > 0 ? 1 : -1)) break; if (!toHub(SIT)) break;
      float a = atan2f(y - 95 * S - c.y, max(30.f, fabsf(d))) * 57.3f, want = clampf((a + 28) / 78, 0, 1) * 14; if (clip != "watch") { play("watch", false, .16f); fr = 5; } fr += clampf(want - fr, -16 * dt, 16 * dt); } break;
    case Step::CLIMB: { float to = s.a; if (!toFace((int)s.b)) break; if (!toHub(REAR)) break; float h = s.t; q.pop_front(); mode = CLIMB; rot = face; x = to; y -= 72 * S; climbTo = h; pauseT = rnd(.5f, 1.8f); on = nullptr; play("walk", false, .22f); } return 0;
    case Step::YARNPLAY: { s.t -= dt; if (!prop || prop->type != Prop::YARN || s.t <= 0) { done = true; if (prop && !prop->grab) prop->life = min(prop->life, 1.5f); break; } float d = prop->x - x, up = y - prop->y;
      if (prop->grab) { if (fabsf(d) > 60 * S && !toFace(d > 0 ? 1 : -1)) break; if (!toHub(CROUCH)) break; loop("wiggle"); break; }
      if (fabsf(d) > 62 * S && fabsf(edge(prop->x) - x) > 8 * S) { mv = walkTo(edge(prop->x - sgn(d) * 46 * S), true, dt); energy -= mv * 2e-5f; break; }
      spd = 0; if (up > 90 * S || up < -30 * S) { if (up < -30 * S) { Step j{Step::JUMP}; j.a = prop->x; j.b = prop->y; j.t = .3f; q.push_front(j); break; } loop("stand"); break; }
      if (!toFace(d > 0 ? 1 : -1)) break; int dir = face; auto kick = [dir] { if (prop && !prop->grab) { prop->vx = dir * rnd(260, 680) * S; prop->vy = -rnd(180, 620) * S; } };
      if (chance(.45f)) { Step w{Step::ONE}; w.clip = "swipe"; w.hub = SIT; w.a = .42f; w.fn = kick; q.push_front(w); } else { kick(); Step j{Step::JUMP}; j.a = edge(x + dir * rnd(60, 130) * S); j.b = y; j.t = .12f; q.push_front(j); } } return mv;
    case Step::DO: { auto f = s.fn; q.pop_front(); if (f) f(); } return 0;
    }
    if (done && !q.empty()) q.pop_front(); return mv;
  }
  float climb(float dt) { if (y > climbTo) { float mv = 88 * S * dt; y -= mv; loop("walk"); return mv; } pauseT -= dt; if (pauseT > 0) return 0; float d = (float)-face; x += d * 70 * S; rot = 0; drop(); face = (int)d; vx = d * rnd(160, 420) * S; vy = -160 * S; return 0; }

  // ---- brain
  Plat* ledge(bool any) { vector<Plat*> v; for (auto& p : plats) { if (p.h == on && fabsf(p.y - y) < 6 && x >= p.x0 && x <= p.x1) continue; float up = y - p.y; if (up > 640 * S) continue; if (any || p.h) v.push_back(&p); } return v.empty() ? nullptr : v[(size_t)rnd(0, v.size() - .001f)]; }
  void leapTo(Plat* p) { float m = min(60 * S, (p->x1 - p->x0) / 2), tx = clampf(x + rnd(-260, 260) * S, p->x0 + m, p->x1 - m); if (p->y > y + 20) { Plat* c = plat(); if (c) { bool r = c->x1 + 90 * S < p->x1 && (chance(.5f) || c->x0 - 90 * S < p->x0); tx = r ? c->x1 + 80 * S : max(p->x0 + m, c->x0 - 80 * S); move(r ? c->x1 : c->x0, false); } }
    else move(tx - sgn(tx - x) * 130 * S, false); jump(tx, p->y, rnd(.4f, 1.f)); }
  bool perform(const string& a) {
    if (a == "stroll") move(x + (chance(.5f) ? 1 : -1) * rnd(150, 900) * S, false), hold(STAND, rnd(.6f, 2));
    else if (a == "zoomies") { bool m = optNaughty && chance(.6f); run([this, m] { muddy = m; }); int n = (int)rnd(2, 5); float d = chance(.5f) ? 1.f : -1.f; for (int i = 0; i < n; i++, d = -d) move(x + d * rnd(400, 1100) * S, true); run([this] { muddy = false; }); hold(STAND, 1); }
    else if (a == "sit") hold(SIT, rnd(4, 9)); else if (a == "watch") act(Step::WATCH, rnd(5, 11));
    else if (a == "groom") { hold(SIT, .6f); hold(GROOM, rnd(4, 8)); hold(SIT, 1.5f); } else if (a == "yawn") { one("yawn", SIT); hold(SIT, 1); } else if (a == "stretch") { one("stretch", STAND); hold(STAND, .8f); }
    else if (a == "loaf") hold(LIE, rnd(8, 18)); else if (a == "roll") { hold(BACK, rnd(4, 9)); hold(STAND, .5f); }
    else if (a == "nap") { one("yawn", SIT); hold(LIE, 2.5f); hold(SLEEP, rnd(35, 90)); hold(LIE, 1.5f); one("yawn", SIT); one("stretch", STAND); }
    else if (a == "hop") jump(edge(x + face * rnd(90, 260) * S), y, rnd(.2f, .6f));
    else if (a == "ledge") { Plat* p = ledge(on != nullptr); if (!p) return false; leapTo(p); }
    else if (a == "climb") { if (on) return false; int d = chance(.5f) ? 1 : -1; Plat* p = plat(); if (!p) return false; float wall = d > 0 ? p->x1 : p->x0; for (auto& o : plats) if (!o.h && &o != p && fabsf((d > 0 ? o.x0 : o.x1) - wall) < 4) return false; // another monitor continues here
      RECT w = workAt(x, y - 8); move(wall - d * 46 * S, true); Step s{Step::CLIMB}; s.a = wall; s.b = (float)d; s.t = y - rnd(.3f, .75f) * (w.bottom - w.top); q.push_back(s); }
    else if (a == "scratch") { hold(REAR, rnd(2, 3.6f)); hold(SIT, 2); }
    else if (a == "mug") { if (prop) return false; Plat* p = plat(); if (!p) return false; int d = chance(.5f) ? 1 : -1; if (on) move((d > 0 ? p->x1 : p->x0) - d * 95 * S, false); else move(x + d * rnd(80, 300) * S, false);
      run([this] { Plat* p = plat(); if (!p) return; float mx = x + face * 68 * S; if (mx < p->x0 || mx > p->x1) return; spawn(1, mx, y - 17 * S, 25); }); act(Step::DO); hold(SIT, 1.6f); one("swipe", SIT, .42f, [this] { if (prop && prop->type == Prop::MUG) prop->x += face * 5 * S; }); hold(SIT, 1.1f);
      one("swipe", SIT, .42f, [this] { if (prop && prop->type == Prop::MUG) { prop->kicked = true; prop->vx = face * 330 * S; prop->vy = -260 * S; } }); hold(SIT, 2); if (chance(.5f)) hold(GROOM, 3); }
    else if (a == "yarn") { if (!prop) { RECT w = workAt(x, y - 8); spawn(0, clampf(x + face * 260 * S, w.left + 40.f, w.right - 40.f), w.top + (w.bottom - w.top) * .35f, 40); } act(Step::YARNPLAY, rnd(16, 26)); one("yawn", SIT); }
    else if (a == "chase") act(Step::CHASE, rnd(9, 15)); else if (a == "hiss") one("hiss", STAND, .15f, [this] { fx("p_anger", headX(), headY() - 14 * S, 0, -16, 1.1f); }); else if (a == "pet") { hold(PET, 3.5f); hold(SIT, 1.5f); }
    else return false; return true; }
  void think() {
    struct O { const char* n; float w; }; bool lively = sinceMove < 4; float e = energy;
    vector<O> o = {{"stroll", 20}, {"sit", 9}, {"watch", lively ? 12.f : 4.f}, {"groom", 10}, {"yawn", 3}, {"stretch", 5}, {"loaf", 8}, {"roll", 7}, {"hop", 5}, {"zoomies", 9 * e}, {"nap", 3 + 22 * (1 - e)}, {"ledge", on ? 12.f : 10.f}, {"yarn", 6 * e}};
    if (optChase && lively) o.push_back({"chase", 13 * e}); if (optNaughty) { o.push_back({"scratch", 5}); o.push_back({"mug", 5}); o.push_back({"climb", 6 * e}); }
    float t = 0; for (size_t i = 0; i < o.size(); i++) { if ((int)i == lastAct) o[i].w *= .15f; t += o[i].w; } t = rnd(0, t); for (size_t i = 0; i < o.size(); i++) if ((t -= o[i].w) <= 0) { if (perform(o[i].n)) lastAct = (int)i; return; } }

  // ---- being touched
  void click() {
    if (mode != GROUND) { fx("p_heart", headX(), headY(), 0, -40, 1.2f); return; } bool asleep = hub == SLEEP; anger += 1; clear();
    if (asleep) { hold(LIE, 1); one("yawn", SIT); one("stretch", STAND); anger = 0; return; }
    if (anger >= 5) { anger = 1; perform("hiss"); move(x + (chance(.5f) ? 1 : -1) * 700 * S, true); hold(SIT, 2); return; }
    float r = rnd(0, 1); if (r < .5f) perform("pet"); else if (r < .7f) perform("roll"); else if (r < .85f) { jump(x, y - 1, 0); act(Step::WATCH, 4); } else { one("swipe", SIT); hold(PET, 2.5f); } }
  void grab() { clear(); mode = HELD; rot = 0; busy = false; spd = 0; on = nullptr; hub = STAND; play("held", false, .12f); }
  void hang(POINT c, float dt) { float nx = c.x - face * 12.f * S, ny = c.y + 118 * S; float k = 1 - expf(-dt * 22), ox = x, oy = y; x += (nx - x) * k; y += (ny - y) * k; if (dt > 0) { vx = vx * .8f + (x - ox) / dt * .2f; vy = vy * .8f + (y - oy) / dt * .2f; } }
  void release() { float a = clampf(vx, -1100 * S, 1100 * S), b = clampf(vy, -1100 * S, 600 * S); RECT w = workAt(x, y - 40 * S); if (y > w.bottom) y = (float)w.bottom - 1; drop(); vx = a; vy = b; vref = 700 * S; }
  void stroked(float d) { stroke += d; if (stroke > 260 && mode == GROUND && sincePet > 4) { stroke = 0; sincePet = 0; if (hub == SLEEP) { fx("p_heart", headX(), headY(), 0, -40, 1.4f); return; } if (!q.empty() && (q.front().k == Step::CHASE || q.front().hub == PET)) return; clear(); perform("pet"); } }

  void tick(float dt) {
    POINT c; GetCursorPos(&c); float d = hypotf((float)c.x - cur0.x, (float)c.y - cur0.y); cur0 = c; cursorSpeed = cursorSpeed * .85f + d / max(dt, .001f) * .15f; sinceMove = d > 1 ? 0 : sinceMove + dt; sincePet += dt; stroke = max(0.f, stroke - 90 * dt); anger = max(0.f, anger - dt * .3f); energy = clampf(energy, .05f, 1);
    float mv = 0; if (mode == GROUND) { follow(); if (mode == GROUND) mv = step(dt); } else if (mode == AIR) air(dt); else if (mode == CLIMB) mv = climb(dt); else hang(c, dt);
    animate(dt, mv); bool hunting = mode == AIR; for (auto& s : q) if (s.k == Step::CHASE) hunting = true; l->through(optGhost || (hunting && mode != HELD)); draw(); }
} cat;

// ------------------------------------------------------------------ settings, tray, windows
static const wchar_t *KEY = L"Software\\DesktopCat", *RUNKEY = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";
static DWORD rd(const wchar_t* n, DWORD def) { DWORD v = def, s = sizeof v; RegGetValue(HKEY_CURRENT_USER, KEY, n, RRF_RT_REG_DWORD, nullptr, &v, &s); return v; }
static void wr(const wchar_t* n, DWORD v) { RegSetKeyValue(HKEY_CURRENT_USER, KEY, n, REG_DWORD, &v, sizeof v); }
static void save() { wr(L"size", DWORD(optSize * 100 + .5f)); wr(L"chase", optChase); wr(L"naughty", optNaughty); wr(L"ghost", optGhost); wr(L"hidefs", optHideFS); }
static bool autostart() { return RegGetValue(HKEY_CURRENT_USER, RUNKEY, L"DesktopCat", RRF_RT_REG_SZ, nullptr, nullptr, nullptr) == ERROR_SUCCESS; }
static void setAutostart(bool on) { if (on) { wchar_t p[MAX_PATH + 2] = L"\"", f[MAX_PATH]; GetModuleFileName(nullptr, f, MAX_PATH); lstrcat(p, f); lstrcat(p, L"\""); RegSetKeyValue(HKEY_CURRENT_USER, RUNKEY, L"DesktopCat", REG_SZ, p, (lstrlen(p) + 1) * 2); } else RegDeleteKeyValue(HKEY_CURRENT_USER, RUNKEY, L"DesktopCat"); }
static void rescale() { static auto dpiFor = (UINT(WINAPI*)(HWND))(void*)GetProcAddress(GetModuleHandle(L"user32"), "GetDpiForWindow"); UINT d = dpiFor ? dpiFor(cat.l->h) : 96; float s = optSize * (d ? d : 96) / 96.f; if (fabsf(s - S) > .001f) { S = s; cat.old.reset(); cat.cur.reset(); cat.drawn = -1; A.cache.clear(); } }
static NOTIFYICONDATA nid{}; static UINT wmTaskbar;
static void menu() {
  HMENU m = CreatePopupMenu(), z = CreatePopupMenu(); auto add = [](HMENU h, int id, const wchar_t* t, bool chk = false) { AppendMenu(h, MF_STRING | (chk ? MF_CHECKED : 0), id, t); };
  add(m, 1, L"Come here"); add(m, 2, L"Throw yarn"); add(m, 3, L"Pet the cat"); add(m, 4, L"Zoomies!"); add(m, 5, cat.hub == SLEEP ? L"Wake up" : L"Take a nap"); AppendMenu(m, MF_SEPARATOR, 0, nullptr);
  const wchar_t* sn[] = {L"Tiny", L"Small", L"Medium", L"Large", L"Huge"}; const float sv[] = {.38f, .52f, .7f, .95f, 1.3f}; for (int i = 0; i < 5; i++) add(z, 20 + i, sn[i], fabsf(sv[i] - optSize) < .02f); AppendMenu(m, MF_POPUP, (UINT_PTR)z, L"Size");
  add(m, 10, L"Chase my cursor", optChase); add(m, 11, L"Naughty mode", optNaughty); add(m, 12, L"Clicks pass through the cat", optGhost); add(m, 13, L"Hide during full-screen apps", optHideFS); add(m, 14, L"Start with Windows", autostart()); AppendMenu(m, MF_SEPARATOR, 0, nullptr); add(m, 99, L"Quit");
  POINT p; GetCursorPos(&p); HWND prev = GetForegroundWindow(); SetForegroundWindow(gMain); int r = TrackPopupMenu(m, TPM_RETURNCMD | TPM_NONOTIFY | TPM_RIGHTBUTTON, p.x, p.y, 0, gMain, nullptr); PostMessage(gMain, WM_NULL, 0, 0); DestroyMenu(m); if (prev && r != 99) SetForegroundWindow(prev);
  bool g = cat.mode == Cat::GROUND, nap = cat.hub == SLEEP; auto fresh = [&] { cat.clear(); }; 
  switch (r) { case 1: fresh(); if (g) { cat.move((float)p.x, true); cat.act(Step::WATCH, 5); } break; case 2: fresh(); if (prop) prop.reset(); if (g) cat.perform("yarn"); break; case 3: fresh(); cat.perform("pet"); break; case 4: fresh(); cat.energy = 1; cat.perform("zoomies"); break;
    case 5: fresh(); if (nap) { cat.energy = max(cat.energy, .8f); cat.one("yawn", SIT); cat.one("stretch", STAND); } else cat.perform("nap"); break;
    case 10: optChase = !optChase; if (!optChase) fresh(); break; case 11: optNaughty = !optNaughty; break; case 12: optGhost = !optGhost; break; case 13: optHideFS = !optHideFS; break; case 14: setAutostart(!autostart()); break; case 99: DestroyWindow(gMain); return; default: if (r >= 20 && r < 25) { optSize = sv[r - 20]; rescale(); } }
  if (r) save(); }
static bool fullscreenApp() { HWND f = GetForegroundWindow(); if (!f || !realWindow(f)) return false; RECT r; GetWindowRect(f, &r); MONITORINFO m{sizeof m}; GetMonitorInfo(MonitorFromWindow(f, MONITOR_DEFAULTTONEAREST), &m); return r.left <= m.rcMonitor.left && r.top <= m.rcMonitor.top && r.right >= m.rcMonitor.right && r.bottom >= m.rcMonitor.bottom; }

static LRESULT CALLBACK catProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  static bool down = false; static POINT p0, last;
  switch (m) {
  case WM_MOUSEACTIVATE: return MA_NOACTIVATE; case WM_SETCURSOR: SetCursor(LoadCursor(nullptr, IDC_HAND)); return TRUE;
  case WM_LBUTTONDOWN: down = true; GetCursorPos(&p0); SetCapture(h); return 0;
  case WM_MOUSEMOVE: { POINT p; GetCursorPos(&p); if (down) { if (cat.mode != Cat::HELD && hypotf((float)p.x - p0.x, (float)p.y - p0.y) > 7) cat.grab(); } else { float d = hypotf((float)p.x - last.x, (float)p.y - last.y); if (d < 120) cat.stroked(d); } last = p; } return 0;
  case WM_LBUTTONUP: if (down) { down = false; ReleaseCapture(); if (cat.mode == Cat::HELD) cat.release(); else cat.click(); } return 0;
  case WM_CAPTURECHANGED: if (down) { down = false; if (cat.mode == Cat::HELD) cat.release(); } return 0;
  case WM_RBUTTONUP: menu(); return 0; }
  return DefWindowProc(h, m, w, l); }
static LRESULT CALLBACK yarnProc(HWND h, UINT m, WPARAM w, LPARAM l) { // the yarn can be grabbed and thrown
  static POINT last; static ULONGLONG t0;
  switch (m) { case WM_MOUSEACTIVATE: return MA_NOACTIVATE; case WM_SETCURSOR: SetCursor(LoadCursor(nullptr, IDC_HAND)); return TRUE;
  case WM_LBUTTONDOWN: if (prop) { prop->grab = true; prop->vx = prop->vy = 0; prop->life = max(prop->life, 25.f); GetCursorPos(&last); t0 = GetTickCount64(); SetCapture(h); } return 0;
  case WM_MOUSEMOVE: if (prop && prop->grab) { POINT p; GetCursorPos(&p); ULONGLONG t = GetTickCount64(); float dt = max(1.f, float(t - t0)) / 1000; if (t - t0 >= 8) { prop->vx = prop->vx * .5f + (p.x - last.x) / dt * .5f; prop->vy = prop->vy * .5f + (p.y - last.y) / dt * .5f; t0 = t; last = p; } prop->x = (float)p.x; prop->y = (float)p.y; } return 0;
  case WM_LBUTTONUP: ReleaseCapture(); return 0;
  case WM_CAPTURECHANGED: if (prop && prop->grab) { prop->grab = false; if (GetTickCount64() - t0 > 90) prop->vx = prop->vy = 0; prop->vx = clampf(prop->vx, -1800, 1800); prop->vy = clampf(prop->vy, -1800, 1800); } return 0; }
  return DefWindowProc(h, m, w, l); }
static void frame() {
  static LARGE_INTEGER f, t0; static float scan = 0, topT = 0; static int rate = 0; if (!f.QuadPart) { QueryPerformanceFrequency(&f); QueryPerformanceCounter(&t0); } LARGE_INTEGER t; QueryPerformanceCounter(&t); float dt = clampf(float(double(t.QuadPart - t0.QuadPart) / f.QuadPart), 0, .05f); t0 = t;
  if ((scan -= dt) <= 0) { scan = .3f; rescale(); scanWorld(S); bool hide = optHideFS && fullscreenApp(); if (hide != gHidden) { gHidden = hide; cat.l->show(!hide); if (prop) prop->l->show(!hide); for (auto& x : fxs) x.l->show(!hide); } }
  if ((topT -= dt) <= 0) { topT = 1; if (prop) prop->l->top(); cat.l->top(); }
  stepProp(dt); cat.tick(dt); stepFx(dt);
  int want = (cat.hub == SLEEP && cat.mode == Cat::GROUND && !cat.busy && !prop) ? 45 : 15; if (want != rate) SetTimer(gMain, 1, rate = want, nullptr); }
static LRESULT CALLBACK mainProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (m == wmTaskbar && wmTaskbar) { Shell_NotifyIcon(NIM_ADD, &nid); return 0; }
  switch (m) { case WM_TIMER: frame(); return 0; case WM_APP: if (LOWORD(l) == WM_RBUTTONUP || LOWORD(l) == WM_LBUTTONUP) menu(); return 0; case WM_DESTROY: Shell_NotifyIcon(NIM_DELETE, &nid); PostQuitMessage(0); return 0; }
  return DefWindowProc(h, m, w, l); }

int WINAPI wWinMain(HINSTANCE inst, HINSTANCE, PWSTR cmd, int) {
  gInst = inst; CreateMutex(nullptr, TRUE, L"DesktopCat.SingleInstance"); if (GetLastError() == ERROR_ALREADY_EXISTS) return 0;
  if (!A.load()) { MessageBox(nullptr, L"The cat's animations are missing from this file.", L"Desktop Cat", MB_ICONERROR); return 1; }
  optSize = clampf(rd(L"size", 70) / 100.f, .3f, 2); optChase = rd(L"chase", 1); optNaughty = rd(L"naughty", 1); optGhost = rd(L"ghost", 0); optHideFS = rd(L"hidefs", 0);
  WNDCLASS c{}; c.hInstance = inst; c.hIcon = LoadIcon(inst, MAKEINTRESOURCE(1)); c.lpszClassName = L"CatMain"; c.lpfnWndProc = mainProc; RegisterClass(&c); c.lpszClassName = L"CatBody"; c.lpfnWndProc = catProc; RegisterClass(&c); c.lpszClassName = L"CatYarn"; c.lpfnWndProc = yarnProc; RegisterClass(&c); c.lpszClassName = L"CatFx"; c.lpfnWndProc = DefWindowProc; RegisterClass(&c);
  gMain = CreateWindowEx(WS_EX_TOOLWINDOW, L"CatMain", L"Desktop Cat", WS_POPUP, 0, 0, 0, 0, nullptr, nullptr, inst, nullptr); wmTaskbar = RegisterWindowMessage(L"TaskbarCreated");
  nid.cbSize = sizeof nid; nid.hWnd = gMain; nid.uID = 1; nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP; nid.uCallbackMessage = WM_APP; nid.hIcon = c.hIcon; lstrcpy(nid.szTip, L"Desktop Cat"); Shell_NotifyIcon(NIM_ADD, &nid);
  RECT w; SystemParametersInfo(SPI_GETWORKAREA, 0, &w, 0); cat.l = std::make_unique<Layer>(L"CatBody", false); rescale(); scanWorld(S); GetCursorPos(&cat.cur0); cat.x = w.left + (w.right - w.left) * rnd(.3f, .7f); cat.y = (float)w.top + 60; cat.drop(); cat.vref = 900;
  // "DesktopCat.exe /do stretch,mug,climb" performs those first
  if (cmd && !wcsncmp(cmd, L"/do ", 4)) { string a; for (PWSTR p = cmd + 4; *p; p++) a += (char)*p; a += ","; size_t i = 0, j; while ((j = a.find(',', i)) != string::npos) { string n = a.substr(i, j - i); i = j + 1; cat.run([n] { std::deque<Step> rest; rest.swap(cat.q); cat.perform(n); for (auto& s : rest) cat.q.push_back(s); }); } }
  SetTimer(gMain, 1, 15, nullptr); MSG m; while (GetMessage(&m, nullptr, 0, 0) > 0) { TranslateMessage(&m); DispatchMessage(&m); }
  prop.reset(); fxs.clear(); cat.l.reset(); return 0; }
