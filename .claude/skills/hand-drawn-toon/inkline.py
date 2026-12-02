"""inkline.py: Python port of inkline.js (hand-drawn toon ink engine).

Same rules and output as the JS version (see SKILL.md). Backends:
  * Cairo (toon-news-studio's toonkit, any pycairo renderer):
        ink = InkCairo(ctx, seed=7)
        ink.frame(f)                              # once per video frame
        ink.shape(points, "#E8B896")              # filled, inked closed shape
        ink.line(points, 2.4)                     # open ink stroke
        ink.limb([shoulder, elbow, wrist], [14, 11, 9], "#3F6FB5")
  * Geometry only (Manim, Pillow, anything): InkGeom(...).stroke(...) returns
    ribbons [{"poly": [...], "hole": [...]|None, "alpha": a}]; to_manim(ribbons)
    turns them into Manim VMobjects (imports manim lazily).

Only the standard library is required for geometry; pycairo for InkCairo.
"""
import math

TAU = math.tau


# ---------- small maths ----------
def add(a, b): return (a[0] + b[0], a[1] + b[1])
def lerp(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
def dist(a, b): return math.hypot(b[0] - a[0], b[1] - a[1])
def pol(base, length, ang):
    """point `length` from base at angle from straight down (0 = down, +ve towards +x)"""
    return (base[0] + length * math.sin(ang), base[1] + length * math.cos(ang))
def ell(cx, cy, rx, ry, n=10):
    return [(cx + rx * math.cos(i / n * TAU), cy + ry * math.sin(i / n * TAU)) for i in range(n)]


def rng(seed):
    """mulberry32, identical sequence to inkline.js"""
    state = [seed & 0xFFFFFFFF]
    def imul(a, b): return (a * b) & 0xFFFFFFFF
    def r():
        state[0] = (state[0] + 0x6D2B79F5) & 0xFFFFFFFF
        a = state[0]
        t = imul(a ^ (a >> 15), 1 | a)
        t = ((t + imul(t ^ (t >> 7), 61 | t)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296
    return r


def smooth(P, seg=7, closed=False):
    P = list(P)
    if closed: P = P + [P[0]]
    if len(P) == 2:
        n = max(5, int(dist(P[0], P[1]) / 5))
        return [lerp(P[0], P[1], i / n) for i in range(n + 1)]
    out = []
    for i in range(len(P) - 1):
        p0 = P[i - 1] if i > 0 else (P[-2] if closed else P[i])
        p1, p2 = P[i], P[i + 1]
        p3 = P[i + 2] if i + 2 < len(P) else (P[1] if closed else P[i + 1])
        for s in range(seg):
            t = s / seg; t2 = t * t; t3 = t2 * t
            out.append(tuple(.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
                                   (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3) for k in (0, 1)))
    out.append(P[-1])
    return out


def _normal(P, i):
    a0, a1 = P[max(0, i - 1)], P[min(len(P) - 1, i + 1)]
    nx, ny = -(a1[1] - a0[1]), a1[0] - a0[0]
    m = math.hypot(nx, ny) or 1
    return nx / m, ny / m


DEFAULTS = dict(seed=1, clean=False, ink="#261C16", wobble=1.0, boil_every=2,
                fill_offset=(1.6, 1.1), scale=1.0, passes=2)


class InkGeom:
    def __init__(self, **opts):
        self.o = {**DEFAULTS, **opts}
        self._r = rng(self.o["seed"])

    def frame(self, f):
        held = int(f) // max(1, self.o["boil_every"])
        s = self.o["seed"] if self.o["clean"] else self.o["seed"] * 1000003 + held * 7919 + 3
        self._r = rng(s)

    def rand(self): return self._r()

    def _wobble(self):
        r = self._r
        a = [r() * 6.3, r() * 6.3, r() * 6.3]
        f = [.02 + r() * .05, .06 + r() * .12, .2 + r() * .3]
        return lambda s: math.sin(s * f[0] + a[0]) * .9 + math.sin(s * f[1] + a[1]) * .5 + math.sin(s * f[2] + a[2]) * .25

    def stroke(self, ctrl, w=2.0, closed=False, dense=False, alpha=.95, jitter=1.0, taper=True):
        o, S0, r = self.o, self.o["scale"], self._r
        P = list(ctrl) if dense else smooth(ctrl, 7, closed)
        if len(P) < 2: return []
        if not o["clean"] and not closed and len(P) > 2:
            def ext(a, b, d):
                vx, vy = b[0] - a[0], b[1] - a[1]; m = math.hypot(vx, vy) or 1
                return (b[0] + vx / m * d, b[1] + vy / m * d)
            P = [ext(P[1], P[0], (1 + r() * 2.5) * S0)] + P + [ext(P[-2], P[-1], (1 + r() * 2.5) * S0)]
        S = [0.0]
        for i in range(1, len(P)): S.append(S[-1] + dist(P[i - 1], P[i]))
        L = S[-1] or 1
        out = []
        for ps in range(1 if o["clean"] else o["passes"]):
            jf = self._wobble()
            amp = 0 if o["clean"] else (1.1 if ps else .7) * jitter * o["wobble"] * S0
            ph = r() * 6
            dx = (r() - .5) * S0 if ps else 0
            dy = (r() - .5) * S0 if ps else 0
            Q = []
            for i, p in enumerate(P):
                nx, ny = _normal(P, i); d = jf(S[i] / S0) * amp
                Q.append((p[0] + nx * d + dx, p[1] + ny * d + dy))
            left, right = [], []
            for i, q in enumerate(Q):
                t = S[i] / L
                if o["clean"]: pr = 1
                elif closed or not taper: pr = .9 * (.8 + .2 * math.sin(S[i] * .08 / S0 + ph))
                else: pr = math.sin(math.pi * min(.98, max(.03, t))) ** .45 * (.8 + .2 * math.sin(S[i] * .08 / S0 + ph))
                width = max(.3 * S0, (2 * S0 if o["clean"] else w * S0) * pr * (.5 if ps else 1)) / 2
                nx, ny = _normal(Q, i)
                left.append((q[0] + nx * width, q[1] + ny * width)); right.append((q[0] - nx * width, q[1] - ny * width))
            a = alpha * (.3 if ps else 1)
            if closed: out.append({"poly": left, "hole": right, "alpha": a})
            else: out.append({"poly": left + right[::-1], "hole": None, "alpha": a})
        return out

    def fill_poly(self, ctrl, dense=False, no_offset=False):
        P = list(ctrl) if dense else smooth(ctrl, 7, True)
        ox, oy = (0, 0) if (self.o["clean"] or no_offset) else (self.o["fill_offset"][0] * self.o["scale"], self.o["fill_offset"][1] * self.o["scale"])
        return [(p[0] + ox, p[1] + oy) for p in P]

    def limb_outline(self, pts, ws):
        sm, n, Lf, Rt = smooth(pts, 8), len(pts) - 1, [], []
        for i, p in enumerate(sm):
            sg = min(n - 1, i // 8); f = min(1, i / 8 - sg)
            w = (ws[sg] + (ws[sg + 1] - ws[sg]) * f) * self.o["scale"]
            nx, ny = _normal(sm, i)
            Lf.append((p[0] + nx * w / 2, p[1] + ny * w / 2)); Rt.append((p[0] - nx * w / 2, p[1] - ny * w / 2))
        return {"fill": Lf + Rt[::-1], "left": Lf, "right": Rt}


def _hex(h, a=1.0):
    h = h.lstrip('#')
    return (int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255, a)


class InkCairo(InkGeom):
    """Draws straight onto a pycairo Context (e.g. toonkit's `c`)."""
    def __init__(self, ctx, **opts):
        super().__init__(**opts); self.c = ctx

    def _trace(self, poly):
        c = self.c; c.move_to(*poly[0])
        for p in poly[1:]: c.line_to(*p)
        c.close_path()

    def _ink(self, ribbons):
        import cairo
        col = "#1E1E1E" if self.o["clean"] else self.o["ink"]
        for rb in ribbons:
            self.c.new_path(); self._trace(rb["poly"])
            if rb["hole"]:
                self._trace(rb["hole"][::-1]); self.c.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
            else:
                self.c.set_fill_rule(cairo.FILL_RULE_WINDING)
            self.c.set_source_rgba(*_hex(col, rb["alpha"])); self.c.fill()
        self.c.set_fill_rule(cairo.FILL_RULE_WINDING)

    def _fill(self, poly, col, a=1.0):
        self.c.new_path(); self._trace(poly); self.c.set_source_rgba(*_hex(col, a)); self.c.fill()

    def line(self, ctrl, w=2.0, **kw): self._ink(self.stroke(ctrl, w, **kw))
    def outline(self, ctrl, w=2.0, **kw): self._ink(self.stroke(ctrl, w, closed=True, **kw))

    def shape(self, ctrl, fill=None, w=2.2, alpha=.95, fill_alpha=1.0, jitter=1.0):
        if fill: self._fill(self.fill_poly(ctrl), fill, fill_alpha)
        if w: self._ink(self.stroke(ctrl, w, closed=True, alpha=alpha, jitter=jitter))

    def limb(self, pts, ws, fill=None, lw=2.2, alpha=.95):
        lo = self.limb_outline(pts, ws)
        if fill:
            ox, oy = (0, 0) if self.o["clean"] else (self.o["fill_offset"][0] * self.o["scale"], self.o["fill_offset"][1] * self.o["scale"])
            self._fill([(p[0] + ox, p[1] + oy) for p in lo["fill"]], fill)
        self._ink(self.stroke(lo["left"], lw, dense=True, alpha=alpha))
        self._ink(self.stroke(lo["right"], lw, dense=True, alpha=alpha))

    def hatch(self, points, length=8, ang=-1.0, alpha=.4, w=.8):
        if self.o["clean"]: return
        s = self.o["scale"]
        for p in points:
            self.line([p, (p[0] + math.cos(ang) * length * s, p[1] + math.sin(ang) * length * s)], w, alpha=alpha, jitter=.5)

    def dot(self, cx, cy, rx, ry=None, fill=None):
        self._fill(self.fill_poly(ell(cx, cy, rx, ry or rx), no_offset=True), fill or self.o["ink"])

    def burst(self, cx, cy, r_in, r_out, fill="#FFD54A", spikes=8, w=2.0):
        pts = []
        for i in range(spikes * 2):
            a = i / (spikes * 2) * TAU
            rr = r_in if i % 2 else r_out + self.rand() * r_out * .15
            pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        self.shape(pts, fill, w)

    def grain(self, width, height, alpha=.7, density=1.0):
        """paper grain; call last each frame"""
        if self.o["clean"]: return
        r = rng(9)
        for _ in range(int(width * height / 130 * density)):
            self.c.set_source_rgba(80 / 255, 65 / 255, 45 / 255, (.04 + r() * .08) * alpha)
            self.c.rectangle(r() * width, r() * height, (.5 + r()) * self.o["scale"], (.5 + r()) * self.o["scale"]); self.c.fill()


def to_manim(ribbons, ink="#261C16"):
    """Ribbons -> list of Manim VMobjects (y is flipped: pass points already in Manim units)."""
    from manim import Polygon  # lazy import
    mobs = []
    for rb in ribbons:
        pts = [(x, y, 0) for x, y in rb["poly"]]
        mobs.append(Polygon(*pts, stroke_width=0, fill_color=ink, fill_opacity=rb["alpha"]))
    return mobs
